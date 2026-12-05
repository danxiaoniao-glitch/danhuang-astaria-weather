const { esc } = require('../host/domUtils');
const { extractShortGradeLabel } = require('../units/loreArticleUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioClampNum,
  studioNormalizeImageUrlInput,
  studioValidateHttpImageUrl,
  studioRenderImagePreviewHtml,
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
  resolveStudioEffectiveGeo,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds,
  xsmYamlMerge,
  xsmYamlGet,
  xsmYamlSet,
  xsmYamlEqual
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { readLoreDossier, getLoreAuthorSource } = require('../../loreScanner');
const { biomeLexTable, biomeLexResolve, biomeLexScan } = require('../../biomeLexicon');
const { parseW3ResourceEntries: floraMaterialParseW3ResourceEntries } = require('../../floraMaterialPool');

const PHENO_SLOT_MAX = 155;

const PHENO_STUDIO_SEASONS = ['初春', '盛夏', '金秋', '寒冬', '全年'];
const PHENO_STUDIO_VALENCES = [
  ['良性', '良性（祥瑞/宜人）'],
  ['中性', '中性（时序风物）'],
  ['恶性', '恶性（灾兆/严酷）']
];
const PHENO_STUDIO_SLOTS = [
  ['heat', '炽暖'],
  ['cold', '严寒'],
  ['drought', '旱燥'],
  ['mana', '魔力'],
  ['imbalance', '生态失衡']
];
const PHENO_STUDIO_STAGES = [
  ['低平稳定', '低平稳定 [0..44]'],
  ['趋势渐浓', '趋势渐浓 [45..87]'],
  ['积压爆发', '积压爆发 [>=88]']
];
const PHENO_STUDIO_SECONDARY_TRENDS = [
  ['', '无副趋势'],
  ['平稳（其余四槽在低位）', '平稳（其余四槽在低位）'],
  ['炽暖', '炽暖'],
  ['严寒', '严寒'],
  ['旱燥', '旱燥'],
  ['魔力', '魔力'],
  ['失衡', '生态失衡']
];
const PHENO_STUDIO_SEVERITIES = ['极轻度', '轻度', '中度', '剧烈', '极端剧烈'];
const PHENO_DEFAULT_WEIGHT_BY_SEVERITY = {
  '极轻度': 1.25,
  '轻度': 1,
  '中度': 0.75,
  '剧烈': 0.45,
  '极端剧烈': 0.08,
  '极度剧烈': 0.08
};
const PHENO_SAFETY_PRESETS = [
  ['unbounded', '不限', '', ''],
  ['calm', '安稳 ≥65', '65', ''],
  ['ok', '尚可 ≥50', '50', ''],
  ['unrest', '动荡 ≤55', '', '55'],
  ['danger', '高危 ≤40', '', '40']
];

const PHENO_VALENCE_TO_RULE = { '良性': 'good', '中性': 'neutral', '恶性': 'bad', '好': 'good', '中': 'neutral', '坏': 'bad' };
const PHENO_SEVERITY_TO_RULE = { '极轻度': 'trace', '轻度': 'light', '中度': 'moderate', '剧烈': 'severe', '极端剧烈': 'extreme', '极度剧烈': 'extreme' };

function phenoStudioStripEntryHeader(text, name) {
  return String(text || '').replace(/^背后的故事\s*[：:].*(?:\r?\n)/, '')
    .replace(new RegExp(`^${String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：][^\\r\\n]*(?:\\r?\\n)?`), '');
}

function phenoExtractTextSafetyBounds(text) {
  const raw = String(text || '').trim();
  const bounds = { min: '', max: '' };
  if (!raw || raw === '不限') return bounds;
  const bands = { '安稳': ['min', '65'], '尚可': ['min', '50'], '动荡': ['max', '55'], '高危': ['max', '40'] };
  const bandMatch = /^(安稳|尚可|动荡|高危)(?:\s*[（(]([^）)]+)[）)])?$/.exec(raw);
  if (bandMatch && bands[bandMatch[1]]) {
    const [k, v] = bands[bandMatch[1]];
    bounds[k] = v;
    return bounds;
  }
  const cmpMatch = /^(>=|<=|≥|≤)\s*([+-]?\d+(?:\.\d+)?)$/.exec(raw);
  if (cmpMatch) {
    const isMin = cmpMatch[1] === '>=' || cmpMatch[1] === '≥';
    bounds[isMin ? 'min' : 'max'] = String(Number(cmpMatch[2]));
    return bounds;
  }
  const intervalMatch = /^(?:[\[［]\s*)?([+-]?\d+(?:\.\d+)?)\s*(?:[,，~～至]|\.\.|-)\s*([+-]?\d+(?:\.\d+)?)(?:\s*[\]］])?$/.exec(raw);
  if (intervalMatch) {
    bounds.min = String(Number(intervalMatch[1]));
    bounds.max = String(Number(intervalMatch[2]));
  }
  return bounds;
}

function phenoFormatSafetyFieldText(minVal, maxVal) {
  const hasMin = minVal !== '' && minVal != null && Number.isFinite(Number(minVal));
  const hasMax = maxVal !== '' && maxVal != null && Number.isFinite(Number(maxVal));
  if (!hasMin && !hasMax) return '';
  if (hasMin && hasMax) return `[${Number(minVal)}, ${Number(maxVal)}]`;
  if (hasMin) return `≥ ${Number(minVal)}`;
  return `≤ ${Number(maxVal)}`;
}

function createDefaultPhenologyRuleUi() {
  return {
    slotOrder: [],
    slots: {
      heat: { enabled: false, min: 0, max: 45, explicitMax155: false },
      cold: { enabled: false, min: 0, max: 45, explicitMax155: false },
      drought: { enabled: false, min: 0, max: 45, explicitMax155: false },
      mana: { enabled: false, min: 0, max: 45, explicitMax155: false },
      imbalance: { enabled: false, min: 0, max: 45, explicitMax155: false }
    },
    weight: '',
    safetyMin: '',
    safetyMax: '',
    hadSafetyField: false,
    hadConditionSafety: false,
    hadExplicitSafetyMin: false,
    hadExplicitSafetyMax: false
  };
}

function createPhenologyStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;

  function ensurePhenologyRuleUi(pf) {
    if (!pf._ruleUi || typeof pf._ruleUi !== 'object') {
      pf._ruleUi = createDefaultPhenologyRuleUi();
    }
    if (!Array.isArray(pf._ruleUi.slotOrder)) {
      pf._ruleUi.slotOrder = [];
    }
    if (!pf._ruleUi.slots || typeof pf._ruleUi.slots !== 'object') {
      pf._ruleUi.slots = createDefaultPhenologyRuleUi().slots;
    }
    PHENO_STUDIO_SLOTS.forEach(([sid]) => {
      const cur = pf._ruleUi.slots[sid];
      if (!cur || typeof cur !== 'object') {
        pf._ruleUi.slots[sid] = { enabled: false, min: 0, max: 45, explicitMax155: false };
      } else {
        const lo = studioClampNum(cur.min, 0, PHENO_SLOT_MAX - 1, 0);
        const hi = studioClampNum(cur.max, lo + 1, PHENO_SLOT_MAX, 45);
        cur.enabled = Boolean(cur.enabled);
        cur.min = lo;
        cur.max = hi;
        cur.explicitMax155 = Boolean(cur.explicitMax155 && hi === PHENO_SLOT_MAX);
      }
    });
    if (pf._ruleUi.weight == null) pf._ruleUi.weight = '';
    if (pf._ruleUi.safetyMin == null) pf._ruleUi.safetyMin = '';
    if (pf._ruleUi.safetyMax == null) pf._ruleUi.safetyMax = '';
    if (!pf._preservedRuleBase || typeof pf._preservedRuleBase !== 'object') {
      pf._preservedRuleBase = {};
    }
    if (!pf._preservedExtraFields || typeof pf._preservedExtraFields !== 'object') {
      pf._preservedExtraFields = {};
    }
    return pf._ruleUi;
  }

  function countEnabledRuleSlots(pf) {
    const r = ensurePhenologyRuleUi(pf);
    return PHENO_STUDIO_SLOTS.reduce((acc, [sid]) => acc + (r.slots[sid] && r.slots[sid].enabled ? 1 : 0), 0);
  }

  function seedPhenoRuleSlotsFromQuickChips(pf, enableMatched) {
    const r = ensurePhenologyRuleUi(pf);
    const mainPair = PHENO_STUDIO_SLOTS.find(([, lbl]) =>
      lbl === pf.slotLabel || (lbl === '生态失衡' && pf.slotLabel === '失衡')
    ) || ['mana', '魔力'];
    const mainId = mainPair[0];
    const stg = String(pf.stage || '低平稳定');
    const mainRange = (/高|积压|爆发/.test(stg))
      ? [88, PHENO_SLOT_MAX]
      : ((/中|渐浓/.test(stg)) ? [45, 88] : [0, 45]);

    const sec = String(pf.secondaryTrend || '').trim();
    const isStableAll = sec.startsWith('平稳');
    const secPair = !isStableAll && sec
      ? PHENO_STUDIO_SLOTS.find(([, lbl]) => sec.startsWith(lbl) || (lbl === '生态失衡' && sec.startsWith('失衡')))
      : null;
    const secId = secPair ? secPair[0] : '';

    PHENO_STUDIO_SLOTS.forEach(([sid]) => {
      if (sid === mainId) {
        r.slots[sid] = { enabled: Boolean(enableMatched), min: mainRange[0], max: mainRange[1], explicitMax155: false };
      } else if (isStableAll) {
        r.slots[sid] = { enabled: Boolean(enableMatched), min: 0, max: sid === 'imbalance' ? 38 : 55, explicitMax155: false };
      } else if (sid === secId) {
        const secRange = /低谷/.test(sec)
          ? [0, 35]
          : (/温和/.test(sec) ? [25, 65] : [mainRange[0] >= 88 ? 55 : 45, PHENO_SLOT_MAX]);
        r.slots[sid] = { enabled: Boolean(enableMatched), min: secRange[0], max: secRange[1], explicitMax155: false };
      } else {
        r.slots[sid] = { enabled: false, min: 0, max: 45, explicitMax155: false };
      }
    });
  }

  function createDefaultPhenologyForm(baseBook) {
    const pf = {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚世界现象拓展》',
      bindGlobal: Boolean(baseBook && baseBook.bindGlobal),
      ruleFormat: 'preserve',
      dirtyPaths: [],
      name: '',
      imageUrl: '',
      allRegions: true,
      regionIds: [],
      subRegionIds: [],
      subRegionIdsEdited: false,
      subRegionsText: '',
      season: '初春',
      seasonCustomText: '',
      valence: '中性',
      slotLabel: '魔力',
      stage: '低平稳定',
      secondaryTrend: '',
      severity: '中度',
      travelerNoteLabel: '',
      note: '',
      quote: '',
      scene: '',
      hook: '',
      statusMsg: '',
      _ruleUi: createDefaultPhenologyRuleUi(),
      _preservedRuleBase: {},
      _preservedExtraFields: {}
    };
    seedPhenoRuleSlotsFromQuickChips(pf, false);
    return pf;
  }

  function resolveSnapshotDefaultSafety() {
    const UI = getUI();
    const opts = getOpts();
    const snap = UI.snapshot || (opts.api?.environment?.getCurrentSnapshot ? opts.api.environment.getCurrentSnapshot() : null);
    const s = snap && snap.environment && snap.environment.axes ? snap.environment.axes.safety : undefined;
    return (s !== undefined && s !== null && s !== '' && Number.isFinite(Number(s)))
      ? Math.max(0, Math.min(100, Math.round(Number(s))))
      : undefined;
  }

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devPhenologyForm) UI.devPhenologyForm = createDefaultPhenologyForm(UI.devForm);
    if (!UI.devPhenologyForm.ruleFormat) UI.devPhenologyForm.ruleFormat = 'preserve';
    if (!Array.isArray(UI.devPhenologyForm.dirtyPaths)) UI.devPhenologyForm.dirtyPaths = [];
    ensurePhenologyRuleUi(UI.devPhenologyForm);
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    if (UI.devPhenoSimSafety === undefined) {
      const snapS = resolveSnapshotDefaultSafety();
      if (snapS !== undefined) UI.devPhenoSimSafety = snapS;
    }
    return UI.devPhenologyForm;
  }

  function takePhenologyFormSnapshot(pf) {
    const r = ensurePhenologyRuleUi(pf);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const slotsSnap = {};
    PHENO_STUDIO_SLOTS.forEach(([sid]) => {
      const g = r.slots[sid] || { enabled: false, min: 0, max: 45, explicitMax155: false };
      slotsSnap[sid] = {
        enabled: Boolean(g.enabled),
        min: Number(g.min) || 0,
        max: Number(g.max ?? 45),
        explicitMax155: Boolean(g.explicitMax155)
      };
    });
    return {
      name: String(pf.name || ''),
      imageUrl: String(pf.imageUrl || ''),
      allRegions: Boolean(pf.allRegions),
      regionIds: Array.isArray(pf.regionIds) ? pf.regionIds.slice() : [],
      subRegionIds: normalizeStudioSubRegionIds(pf.subRegionIds || [], opts),
      subRegionIdsEdited: Boolean(pf.subRegionIdsEdited),
      subRegionsText: String(pf.subRegionsText || ''),
      season: String(pf.season || '全年'),
      seasonCustomText: String(pf.seasonCustomText || ''),
      valence: String(pf.valence || '中性'),
      slotLabel: String(pf.slotLabel || '魔力'),
      stage: String(pf.stage || '低平稳定'),
      secondaryTrend: String(pf.secondaryTrend || ''),
      severity: String(pf.severity || '中度'),
      travelerNoteLabel: String(pf.travelerNoteLabel || ''),
      note: String(pf.note || pf.quote || ''),
      scene: String(pf.scene || ''),
      hook: String(pf.hook || ''),
      ruleUi: {
        slots: slotsSnap,
        weight: String(r.weight != null ? r.weight : '').trim(),
        safetyMin: String(r.safetyMin != null ? r.safetyMin : '').trim(),
        safetyMax: String(r.safetyMax != null ? r.safetyMax : '').trim()
      }
    };
  }

  function buildOrderedSlotGatesFromUi(pf) {
    const r = ensurePhenologyRuleUi(pf);
    const allSlotIds = PHENO_STUDIO_SLOTS.map(([sid]) => sid);
    const orderedIds = [
      ...(Array.isArray(r.slotOrder) ? r.slotOrder.filter(sid => allSlotIds.includes(sid)) : []),
      ...allSlotIds.filter(sid => !Array.isArray(r.slotOrder) || !r.slotOrder.includes(sid))
    ];
    const slotGates = [];
    orderedIds.forEach(slotId => {
      const g = r.slots[slotId];
      if (!g || !g.enabled) return;
      const lo = studioClampNum(g.min, 0, PHENO_SLOT_MAX - 1, 0);
      const hi = studioClampNum(g.max, lo + 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
      if (hi >= PHENO_SLOT_MAX) {
        if (g.explicitMax155) {
          slotGates.push({
            slot: slotId,
            stage: 'custom',
            min: lo,
            max: PHENO_SLOT_MAX
          });
        } else {
          slotGates.push({
            slot: slotId,
            stage: lo >= 88 ? 'high' : 'custom',
            min: lo
          });
        }
      } else {
        slotGates.push({
          slot: slotId,
          stage: hi <= 45 ? 'low' : (lo >= 88 ? 'high' : 'custom'),
          min: lo,
          max: hi
        });
      }
    });
    return slotGates;
  }

  function buildPhenologyRule(pf) {
    const r = ensurePhenologyRuleUi(pf);
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const snap = pf._hydratedSnapshot;

    if (snap && typeof pf.sourceContent === 'string') {
      const ru = snap.ruleUi;
      const sources = pf._sources || {};
      const isStructSource = pf._sourceFormat === 'yaml' || pf._sourceFormat === 'ejs' || pf._sourceFormat === 'mixed';
      const wantsStruct = isStructSource || (pf.ruleFormat && pf.ruleFormat !== 'preserve');

      let slotsChanged = false;
      PHENO_STUDIO_SLOTS.forEach(([sid]) => {
        const curG = r.slots[sid];
        const oldG = ru.slots[sid];
        if (!curG || !oldG) return;
        if (
          Boolean(curG.enabled) !== Boolean(oldG.enabled) ||
          (curG.enabled && (Number(curG.min) !== Number(oldG.min) || Number(curG.max) !== Number(oldG.max) || Boolean(curG.explicitMax155) !== Boolean(oldG.explicitMax155)))
        ) {
          slotsChanged = true;
        }
      });
      if (slotsChanged) studioMarkDirtyPath(pf, 'slotGates');

      const curW = String(r.weight != null ? r.weight : '').trim();
      if (curW !== ru.weight) studioMarkDirtyPath(pf, 'weight');

      const curSMin = String(r.safetyMin != null ? r.safetyMin : '').trim();
      const curSMax = String(r.safetyMax != null ? r.safetyMax : '').trim();
      if (curSMin !== ru.safetyMin || curSMax !== ru.safetyMax) {
        if (curSMin !== ru.safetyMin) studioMarkDirtyPath(pf, 'safetyMin');
        if (curSMax !== ru.safetyMax) studioMarkDirtyPath(pf, 'safetyMax');
        if (sources.safetyMin || sources.safetyMax || pf._sourceFormat === 'yaml' || pf._sourceFormat === 'mixed') {
          studioMarkDirtyPath(pf, 'safetyMin', 'safetyMax');
        }
      }

      const normSubs = normalizeStudioSubRegionIds(pf.subRegionIds || [], opts);
      if (pf.subRegionIdsEdited || !xsmYamlEqual(normSubs, snap.subRegionIds)) {
        studioMarkDirtyPath(pf, 'subRegions');
        if (!pf.allRegions && Array.isArray(pf.regionIds) && pf.regionIds.length > 0) {
          studioMarkDirtyPath(pf, 'regions', 'wholeRegionIds');
        }
      }
      if (Boolean(pf.allRegions) !== snap.allRegions || !xsmYamlEqual(pf.regionIds || [], snap.regionIds)) {
        if (sources.regions || wantsStruct || pf.subRegionIdsEdited) {
          studioMarkDirtyPath(pf, 'regions');
        } else {
          studioMarkDirtyPath(pf, 'fields.适用大区');
        }
      }
      if (String(pf.valence || '') !== snap.valence) {
        if (sources.valence || wantsStruct) studioMarkDirtyPath(pf, 'valence');
        else studioMarkDirtyPath(pf, 'fields.现象分类');
      }
      if (String(pf.severity || '') !== snap.severity) {
        if (sources.severity || wantsStruct) studioMarkDirtyPath(pf, 'severity');
        else studioMarkDirtyPath(pf, 'fields.现象烈度');
      }

      const merged = xsmYamlMerge(pf._baselineExplicitRule || {});
      const dirtyRules = (pf.dirtyPaths || []).filter(p => !p.startsWith('fields.'));

      if (dirtyRules.includes('slotGates')) {
        const gates = buildOrderedSlotGatesFromUi(pf);
        if (gates.length > 0) merged.slotGates = gates;
        else delete merged.slotGates;
      }

      if (dirtyRules.includes('weight')) {
        const numW = curW === '' ? NaN : Number(curW);
        if (Number.isFinite(numW) && numW > 0) merged.weight = numW;
        else delete merged.weight;
      }

      if (dirtyRules.includes('safetyMin') || dirtyRules.includes('safetyMax')) {
        const hasSMin = curSMin !== '' && Number.isFinite(Number(curSMin));
        const hasSMax = curSMax !== '' && Number.isFinite(Number(curSMax));
        const hasOtherRuleKeys = Object.keys(merged).some(k => k !== 'safetyMin' && k !== 'safetyMax');
        const shouldWriteStructSafety = Boolean(
          hasOtherRuleKeys ||
          r.hadExplicitSafetyMin ||
          r.hadExplicitSafetyMax ||
          wantsStruct
        );
        if (shouldWriteStructSafety) {
          if (hasSMin) merged.safetyMin = Number(curSMin);
          else if (r.hadExplicitSafetyMin && (r.hadSafetyField || r.hadConditionSafety)) merged.safetyMin = null;
          else delete merged.safetyMin;

          if (hasSMax) merged.safetyMax = Number(curSMax);
          else if (r.hadExplicitSafetyMax && (r.hadSafetyField || r.hadConditionSafety)) merged.safetyMax = null;
          else delete merged.safetyMax;
        }
      }

      if (dirtyRules.includes('subRegions') || dirtyRules.includes('regions') || dirtyRules.includes('wholeRegionIds')) {
        const explicitMacros = (!pf.allRegions && Array.isArray(pf.regionIds)) ? pf.regionIds.slice() : [];
        if (normSubs.length > 0) {
          const geo = resolveStudioEffectiveGeo(opts);
          const subParents = new Set(normSubs.map(sid => geo.subRegionById && geo.subRegionById[sid] && geo.subRegionById[sid].regionId).filter(Boolean));
          merged.subRegions = normSubs;
          if (explicitMacros.length > 0) merged.regions = explicitMacros;
          else delete merged.regions;
          const wholeIds = explicitMacros.filter(rid => !subParents.has(rid));
          if (wholeIds.length > 0) {
            merged.wholeRegionIds = wholeIds;
            merged.geoMode = 'union';
          } else {
            delete merged.wholeRegionIds;
          }
        } else {
          delete merged.subRegions;
          delete merged.wholeRegionIds;
          delete merged.geoMode;
          if (dirtyRules.includes('regions')) {
            if (explicitMacros.length > 0) merged.regions = explicitMacros;
            else delete merged.regions;
          }
        }
      }

      if (dirtyRules.includes('valence') && PHENO_VALENCE_TO_RULE[pf.valence]) {
        merged.valence = PHENO_VALENCE_TO_RULE[pf.valence];
      }
      if (dirtyRules.includes('severity') && PHENO_SEVERITY_TO_RULE[pf.severity]) {
        merged.severity = PHENO_SEVERITY_TO_RULE[pf.severity];
      }

      return Object.keys(merged).length > 0 ? merged : undefined;
    }

    // Fresh draft or fallback
    const base = (pf._preservedRuleBase && typeof pf._preservedRuleBase === 'object')
      ? Object.assign({}, pf._preservedRuleBase)
      : {};
    delete base.slotGates;
    delete base.weight;
    delete base.safetyMin;
    delete base.safetyMax;

    const slotGates = buildOrderedSlotGatesFromUi(pf);
    if (slotGates.length > 0) {
      base.slotGates = slotGates;
    }

    const rawW = String(r.weight != null ? r.weight : '').trim();
    const numW = rawW === '' ? NaN : Number(rawW);
    if (Number.isFinite(numW) && numW > 0) {
      base.weight = numW;
    }

    if (pf.subRegionIdsEdited) {
      const normSubs = normalizeStudioSubRegionIds(pf.subRegionIds || [], opts);
      if (normSubs.length > 0) {
        const geo = resolveStudioEffectiveGeo(opts);
        const subParents = new Set(normSubs.map(sid => geo.subRegionById && geo.subRegionById[sid] && geo.subRegionById[sid].regionId).filter(Boolean));
        const explicitMacros = (!pf.allRegions && Array.isArray(pf.regionIds)) ? pf.regionIds.slice() : [];
        base.subRegions = normSubs;
        if (explicitMacros.length > 0) {
          base.regions = explicitMacros;
        } else {
          delete base.regions;
        }
        const wholeIds = explicitMacros.filter(rid => !subParents.has(rid));
        if (wholeIds.length > 0) {
          base.wholeRegionIds = wholeIds;
          base.geoMode = 'union';
        } else {
          delete base.wholeRegionIds;
        }
      } else {
        delete base.subRegions;
        delete base.wholeRegionIds;
        delete base.geoMode;
      }
    }

    const rawSMin = String(r.safetyMin != null ? r.safetyMin : '').trim();
    const rawSMax = String(r.safetyMax != null ? r.safetyMax : '').trim();
    const hasSMin = rawSMin !== '' && Number.isFinite(Number(rawSMin));
    const hasSMax = rawSMax !== '' && Number.isFinite(Number(rawSMax));

    const hasOtherRuleKeys = Object.keys(base).length > 0;
    const shouldWriteStructuredSafety = Boolean(hasOtherRuleKeys || r.hadExplicitSafetyMin || r.hadExplicitSafetyMax || (pf.ruleFormat && pf.ruleFormat !== 'preserve'));
    if (shouldWriteStructuredSafety) {
      if (hasSMin) base.safetyMin = Number(rawSMin);
      else if (r.hadExplicitSafetyMin && (r.hadSafetyField || r.hadConditionSafety)) base.safetyMin = null;
      if (hasSMax) base.safetyMax = Number(rawSMax);
      else if (r.hadExplicitSafetyMax && (r.hadSafetyField || r.hadConditionSafety)) base.safetyMax = null;
    }

    return Object.keys(base).length > 0 ? base : undefined;
  }

  function buildPayload(pf, forEval) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    if (pf._hydratedSnapshot && String(pf.imageUrl || '') !== String(pf._hydratedSnapshot.imageUrl || '')) {
      studioMarkDirtyPath(pf, 'fields.图鉴配图');
    }
    const cleanName = String(pf.name || '').trim() || (forEval ? '示例现象' : '');
    const comment = (pf.sourceEntry && pf.sourceEntry.comment && (!cleanName || pf.sourceEntry.comment.includes(cleanName)))
      ? pf.sourceEntry.comment
      : `[DLC][现象][${cleanName || '未命名现象'}]`;

    if (typeof pf._rawOverrideContent === 'string') {
      const reInspected = studioInspectEntry('phenology', { name: cleanName, comment, content: pf._rawOverrideContent }, opts);
      return {
        bookMode: pf.bookMode,
        targetBook: pf.targetBook,
        newBookName: pf.newBookName,
        bindGlobal: pf.bindGlobal,
        name: cleanName,
        comment,
        content: pf._rawOverrideContent,
        sourceContent: pf._rawOverrideContent,
        sourceEntry: pf.sourceEntry,
        ruleFormat: pf.ruleFormat || 'preserve',
        dirtyPaths: pf.dirtyPaths || [],
        fields: {},
        ...(reInspected && Object.keys(reInspected.explicitRule || {}).length ? { rule: xsmYamlMerge(reInspected.explicitRule) } : {})
      };
    }

    let subRegsText = String(pf.subRegionsText || '').trim();
    if (!subRegsText && Array.isArray(pf.subRegionIds) && pf.subRegionIds.length > 0) {
      const names = resolveSubRegionNamesList(pf.subRegionIds, opts);
      if (names.length) subRegsText = names.join('、');
    }
    const regionText = (!pf.allRegions && (!pf.regionIds || !pf.regionIds.length) && subRegsText)
      ? '无（仅限特定子区）'
      : ((pf.allRegions || !pf.regionIds || !pf.regionIds.length)
        ? '全大陆'
        : pf.regionIds.map(id => (REGIONS.find(r => r.id === id) || {}).shortName).filter(Boolean).join('、') || '全大陆');
    const noteText = String(pf.note || pf.quote || '').trim().replace(/^["“]|["”]$/g, '');
    const noteKey = String(pf.travelerNoteLabel || pf.noteLabel || '旅人手记').trim() || '旅人手记';
    const valenceNormMap = { '好': '良性', '中': '中性', '坏': '恶性', good: '良性', neutral: '中性', bad: '恶性' };
    const stageNormMap = { '低': '低平稳定', '中': '趋势渐浓', '高': '积压爆发', low: '低平稳定', mid: '趋势渐浓', high: '积压爆发' };
    const sevNormMap = { '极度剧烈': '极端剧烈', trace: '极轻度', light: '轻度', moderate: '中度', severe: '剧烈', extreme: '极端剧烈' };

    const stageLabel = stageNormMap[pf.stage] || pf.stage || '低平稳定';
    const mainSlot = pf.slotLabel || '魔力';
    const secTrend = String(pf.secondaryTrend || '').trim();
    const trendText = secTrend
      ? `主趋势：${mainSlot} / 副趋势：${secTrend}`
      : `主趋势：${mainSlot}`;

    const r = ensurePhenologyRuleUi(pf);
    const extra = (pf._preservedExtraFields && typeof pf._preservedExtraFields === 'object')
      ? pf._preservedExtraFields
      : {};
    const managedKeys = new Set(['名称', '现象分类', '现象性质', '显现时机', '现象烈度', '关联趋势', '适用大区', '适用子区', '时令倾向', '安全度', '景象', '叙事钩子', '旅途钩子', '旅人手记', '纪要', '手记', '背后的故事', noteKey]);
    const imageAliases = ['图鉴配图', '配图', '插图', '图片'];
    const fields = Object.assign({}, extra);
    if (!(pf.dirtyPaths || []).includes('fields.图鉴配图') && pf._sourceImageField) {
      fields[pf._sourceImageField.key] = pf._sourceImageField.value;
    }
    imageAliases.forEach(key => {
      if (!(pf.dirtyPaths || []).includes('fields.图鉴配图')) return;
      delete fields[key];
    });
    const sourceHeader = typeof (pf.sourceEntry?.content || pf.sourceContent) === 'string'
      ? /^背后的故事\s*[：:][^\r\n]*(?:\r?\n|$)/.exec(pf.sourceEntry?.content || pf.sourceContent)
      : null;
    if (noteText && !sourceHeader) {
      fields[noteKey] = noteText;
    }
    if (extra['现象归卷']) {
      fields['现象归卷'] = extra['现象归卷'];
    }
    fields['现象分类'] = valenceNormMap[pf.valence] || pf.valence || '中性';
    fields['显现时机'] = stageLabel;
    fields['现象烈度'] = sevNormMap[pf.severity] || pf.severity || '中度';
    fields['关联趋势'] = trendText;
    const checkedImage = studioValidateHttpImageUrl(pf.imageUrl);
    if ((pf.dirtyPaths || []).includes('fields.图鉴配图') && !checkedImage.empty && checkedImage.ok) fields['图鉴配图'] = checkedImage.url;
    fields['适用大区'] = regionText;
    fields['适用子区'] = subRegsText || '适用大区全境';
    fields['时令倾向'] = String(pf.seasonCustomText || pf.season || '全年').trim();
    if (extra['出现条件']) {
      const rawCond = String(extra['出现条件']).trim();
      const hasSafetyEdited = r.safetyMin !== '' || r.safetyMax !== '' || r.hadSafetyField || r.hadConditionSafety;
      const cleanedCond = hasSafetyEdited
        ? rawCond.split(/[，,；;]/).map(s => s.trim()).filter(s => s && !/^安全度\s*[:：]/.test(s)).join('，')
        : rawCond;
      if (cleanedCond) fields['出现条件'] = cleanedCond;
    }
    const safetyFieldTxt = phenoFormatSafetyFieldText(r.safetyMin, r.safetyMax);
    if (safetyFieldTxt) {
      fields['安全度'] = safetyFieldTxt;
    }
    fields['景象'] = String(pf.scene || '').trim() || (forEval ? '微光浮尘在风口缓缓盘旋，草叶凝出细碎露珠。' : '');
    fields['叙事钩子'] = String(pf.hook || '').trim();
    if (extra['跨槽改写']) {
      fields['跨槽改写'] = extra['跨槽改写'];
    }

    const ruleObj = buildPhenologyRule(pf);

    const snap = pf._hydratedSnapshot;
    if (snap && typeof pf.sourceContent === 'string') {
      if (String(pf.imageUrl || '') !== snap.imageUrl) studioMarkDirtyPath(pf, 'fields.图鉴配图');
      if (String(pf.name || '') !== snap.name) studioMarkDirtyPath(pf, 'fields.名称');
      if (String(pf.note || pf.quote || '') !== snap.note) studioMarkDirtyPath(pf, `fields.${noteKey}`);
      if (String(pf.scene || '') !== snap.scene) studioMarkDirtyPath(pf, 'fields.景象');
      if (String(pf.hook || '') !== snap.hook) studioMarkDirtyPath(pf, 'fields.叙事钩子');
      if (String(pf.season || '') !== snap.season || String(pf.seasonCustomText || '') !== snap.seasonCustomText) {
        studioMarkDirtyPath(pf, 'fields.时令倾向');
      }
      if (String(pf.slotLabel || '') !== snap.slotLabel || String(pf.stage || '') !== snap.stage || String(pf.secondaryTrend || '') !== snap.secondaryTrend) {
        studioMarkDirtyPath(pf, 'fields.关联趋势');
      }
      if (String(pf.subRegionsText || '') !== snap.subRegionsText && !pf.subRegionIdsEdited) {
        studioMarkDirtyPath(pf, 'fields.适用子区');
      }
      const curSMin = String(r.safetyMin != null ? r.safetyMin : '').trim();
      const curSMax = String(r.safetyMax != null ? r.safetyMax : '').trim();
      if (
        (curSMin !== snap.ruleUi.safetyMin || curSMax !== snap.ruleUi.safetyMax) &&
        pf.ruleFormat !== 'yaml' &&
        (pf._sourceFormat === 'plain' || (pf._sourceFormat === 'ejs' && (r.hadSafetyField || r.hadConditionSafety)))
      ) {
        studioMarkDirtyPath(pf, 'fields.安全度');
      }
    }

    const preservedHeader = sourceHeader
      ? (noteText ? `背后的故事：“${noteText.replace(/^["“]|["”]$/g, '')}”` : '')
      : '';
    const builtFlatLines = [preservedHeader, `${cleanName || '未命名现象'}:`, ...Object.entries(fields)
      .filter(([, v]) => v != null && String(v).trim() !== '')
      .map(([k, v]) => `  ${k}: ${v}`)].filter(Boolean).join('\n');
    const hasNarrativeDirty = (pf.dirtyPaths || []).some(p => p.startsWith('fields.'));
    const out = {
      bookMode: pf.bookMode,
      targetBook: pf.targetBook,
      newBookName: pf.newBookName,
      bindGlobal: pf.bindGlobal,
      name: cleanName,
      comment,
      fields,
      ruleFormat: pf.ruleFormat || 'preserve',
      dirtyPaths: (pf.dirtyPaths || []).slice()
    };
    if (typeof pf.sourceContent === 'string') {
      out.sourceContent = pf.sourceContent;
      out.sourceEntry = pf.sourceEntry;
      out.content = studioComposeContentWithSourceRules('phenology', pf.sourceContent, builtFlatLines, hasNarrativeDirty);
    }
    if (ruleObj) {
      out.rule = ruleObj;
    }
    return out;
  }

  function applyEntryToDraft(entry) {
    const pf = ensureDraft();
    if (!entry) return pf;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) pf.targetBook = srcBook;

    pf._domain = 'phenology';
    const inspected = studioInspectEntry('phenology', entry, opts);
    const effEntry = (inspected && inspected.entry) || entry;
    const explicitRule = (inspected && inspected.explicitRule) || {};
    const finalRule = (effEntry && effEntry.rule) || (entry && entry.rule) || explicitRule || {};
    studioResetAuthoringState(pf, inspected, entry, opts);

    // Reset all entry-specific and optional fields first so no stale values leak across entries
    pf.name = entry.name || effEntry.name || '';
    pf.imageUrl = '';
    pf.allRegions = true;
    pf.regionIds = [];
    pf.subRegionIds = [];
    pf.subRegionIdsEdited = false;
    pf.subRegionsText = '';
    pf.season = '全年';
    pf.seasonCustomText = '';
    pf.valence = '中性';
    pf.slotLabel = '魔力';
    pf.stage = '低平稳定';
    pf.secondaryTrend = '';
    pf.severity = '中度';
    pf.travelerNoteLabel = '';
    pf.noteLabel = '';
    pf.note = '';
    pf.quote = '';
    pf.scene = '';
    pf.hook = '';
    pf._ruleUi = createDefaultPhenologyRuleUi();
    pf._preservedRuleBase = {};
    pf._preservedExtraFields = {};

    const narrativeSource = (inspected && typeof inspected.narrativeContent === 'string' && inspected.narrativeContent)
      ? inspected.narrativeContent
      : (entry.body || entry.content || '');
    const dossier = narrativeSource
      ? readLoreDossier(narrativeSource, 'phenology', pf.name)
      : { fields: {}, travelerNoteLabel: '', travelerNote: '' };
    const parsed = parseStudioYamlFields(phenoStudioStripEntryHeader(narrativeSource, pf.name), 'phenology');
    const fd = Object.assign({}, parsed.fields, dossier.fields || {}, effEntry.fields || {}, entry.fields || {});
    delete fd[pf.name];
    pf.imageUrl = studioNormalizeImageUrlInput(effEntry?.imageUrl || entry?.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '');
    const sourceImageKey = ['图鉴配图', '配图', '插图', '图片'].find(key => fd[key] != null && String(fd[key]).trim()) || '';
    pf._sourceImageField = sourceImageKey ? { key: sourceImageKey, value: String(fd[sourceImageKey]).trim() } : null;
    const valenceMap = { good: '良性', neutral: '中性', bad: '恶性', '好': '良性', '中': '中性', '坏': '恶性' };
    const severityMap = { trace: '极轻度', light: '轻度', moderate: '中度', severe: '剧烈', extreme: '极端剧烈', '极度剧烈': '极端剧烈' };
    const stageMap = { low: '低平稳定', mid: '趋势渐浓', high: '积压爆发', stable: '低平稳定', '低': '低平稳定', '中': '趋势渐浓', '高': '积压爆发' };

    const noteLabel = String(effEntry.travelerNoteLabel || entry.travelerNoteLabel || dossier.travelerNoteLabel || '').trim();
    const rawNote = (effEntry.travelerNote != null && effEntry.travelerNote !== '')
      ? effEntry.travelerNote
      : ((entry.travelerNote != null && entry.travelerNote !== '')
        ? entry.travelerNote
        : (dossier.travelerNote
          ? dossier.travelerNote
          : (fd['旅人手记'] != null ? fd['旅人手记'] : (fd['纪要'] != null ? fd['纪要'] : (fd['手记'] != null ? fd['手记'] : '')))));
    pf.travelerNoteLabel = noteLabel;
    pf.noteLabel = noteLabel;
    pf.note = String(rawNote).replace(/^["“]|["”]$/g, '');
    pf.quote = pf.note;

    const rawValence = String(fd['现象分类'] || fd['现象性质'] || explicitRule.valence || finalRule.valence || effEntry.categoryLabel || entry.categoryLabel || entry.category || '').trim();
    if (rawValence) {
      if ( valenceMap[rawValence]) pf.valence = valenceMap[rawValence];
      else if (rawValence.includes('好') || rawValence.includes('良')) pf.valence = '良性';
      else if (rawValence.includes('坏') || rawValence.includes('恶')) pf.valence = '恶性';
      else if (rawValence.includes('中')) pf.valence = '中性';
      else pf.valence = rawValence;
    }

    const rawSeverity = String(fd['现象烈度'] || explicitRule.severity || finalRule.severity || effEntry.severityLabel || entry.severityLabel || '').trim();
    if (rawSeverity) {
      if (severityMap[rawSeverity]) pf.severity = severityMap[rawSeverity];
      else if (rawSeverity === '极端剧烈' || rawSeverity === '极度剧烈') pf.severity = '极端剧烈';
      else pf.severity = PHENO_STUDIO_SEVERITIES.find(s => s === rawSeverity) || rawSeverity;
    }

    const rawSeason = String(fd['时令倾向'] || fd['时令'] || '').trim();
    if (rawSeason) {
      pf.seasonCustomText = rawSeason;
      if (rawSeason.startsWith('全年')) {
        pf.season = '全年';
      } else {
        const matchedSeason = PHENO_STUDIO_SEASONS.find(s => rawSeason.includes(s))
          || (rawSeason.includes('春') ? '初春'
            : (rawSeason.includes('夏') ? '盛夏'
              : (rawSeason.includes('秋') ? '金秋'
                : (rawSeason.includes('冬') ? '寒冬' : '全年'))));
        pf.season = matchedSeason;
      }
    } else if (Array.isArray(finalRule.months) && finalRule.months.length) {
      pf.seasonCustomText = `${finalRule.months.join('/')}月`;
      pf.season = '全年';
    } else if (Array.isArray(finalRule.seasons) && finalRule.seasons.length === 1) {
      const sMap = ['初春', '盛夏', '金秋', '寒冬'];
      if (sMap[finalRule.seasons[0]]) pf.season = sMap[finalRule.seasons[0]];
    }

    const rawTiming = String(fd['显现时机'] || '').trim();
    const rawTrend = String(fd['关联趋势'] || '').trim();
    const findSlotInText = txt => {
      if (!txt) return null;
      return PHENO_STUDIO_SLOTS.find(([, lbl]) => txt.includes(lbl) || (lbl === '生态失衡' && txt.includes('失衡')));
    };
    const mainTrendMatch = /主趋势\s*[:：]\s*([^\s/（(]+)/.exec(rawTrend);
    const slotFromText = findSlotInText(rawTiming)
      || (mainTrendMatch && findSlotInText(mainTrendMatch[1]))
      || findSlotInText(rawTrend);
    if (slotFromText) {
      pf.slotLabel = slotFromText[1];
    } else if (Array.isArray(finalRule.slotGates) && finalRule.slotGates[0]) {
      const gate = finalRule.slotGates[0];
      const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === gate.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
    } else if (Array.isArray(effEntry.requirements) && effEntry.requirements[0]) {
      const req = effEntry.requirements[0];
      const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === req.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
    }

    const secMatch = /副趋势\s*[:：]\s*(.+)$/.exec(rawTrend);
    if (secMatch && secMatch[1]) {
      const rawSec = secMatch[1].trim();
      if (rawSec.startsWith('平稳')) {
        pf.secondaryTrend = rawSec;
      } else {
        const secSlotMatch = /^(炽暖|严寒|旱燥|魔力|生态失衡|失衡)/.exec(rawSec);
        if (secSlotMatch && !/低谷|温和/.test(rawSec)) {
          pf.secondaryTrend = secSlotMatch[1] === '生态失衡' ? '失衡' : secSlotMatch[1];
        } else {
          pf.secondaryTrend = rawSec;
        }
      }
    }

    const stageText = `${rawTiming} ${mainTrendMatch ? rawTrend.split('/')[0] : ''}`;
    if (rawTiming) {
      if (/高|积压|爆发|满溢|宣泄/.test(stageText)) pf.stage = '积压爆发';
      else if (/中|渐浓|盈盛/.test(stageText)) pf.stage = '趋势渐浓';
      else if (/低|初显|稳定|平稳/.test(stageText)) pf.stage = '低平稳定';
    } else if (Array.isArray(finalRule.slotGates) && finalRule.slotGates[0]) {
      const gate = finalRule.slotGates[0];
      if (stageMap[gate.stage]) pf.stage = stageMap[gate.stage];
      else if (Number(gate.min) >= 88) pf.stage = '积压爆发';
      else if (Number(gate.min) >= 45) pf.stage = '趋势渐浓';
    } else if (Array.isArray(effEntry.requirements) && effEntry.requirements[0]) {
      const req = effEntry.requirements[0];
      const minVal = Number(req.min || 0);
      pf.stage = minVal >= 88 ? '积压爆发' : (minVal >= 45 ? '趋势渐浓' : '低平稳定');
    }

    if (fd['适用子区'] != null) {
      pf.subRegionsText = String(fd['适用子区']).trim();
    }

    if (fd['景象']) pf.scene = fd['景象'];
    else if (effEntry.summary || entry.summary) pf.scene = effEntry.summary || entry.summary;
    if (fd['叙事钩子'] != null || fd['旅途钩子'] != null) {
      pf.hook = String(fd['叙事钩子'] != null ? fd['叙事钩子'] : fd['旅途钩子']);
    } else if (effEntry.hook || entry.hook) {
      pf.hook = String(effEntry.hook || entry.hook);
    }

    const rawArea = String(fd['适用大区'] || fd['常见地带'] || fd['显现地带'] || '').trim();
    const ruleRegs = Array.isArray(explicitRule.regions)
      ? explicitRule.regions
      : (Array.isArray(finalRule.regions) ? finalRule.regions : []);
    let regIds = ruleRegs.slice();
    if (!regIds.length && rawArea && !rawArea.startsWith('全大陆') && !rawArea.startsWith('无')) {
      regIds = REGIONS
        .filter(r => rawArea.includes(r.shortName) || rawArea.includes(r.name))
        .map(r => r.id);
    }
    if (rawArea.startsWith('无') && pf.subRegionsText) {
      pf.allRegions = false;
      pf.regionIds = [];
    } else if (!regIds.length || regIds.length >= REGIONS.length) {
      pf.allRegions = true;
      pf.regionIds = [];
    } else {
      pf.allRegions = false;
      pf.regionIds = regIds;
    }

    // Step 1 default: pre-position slider cursors from quick chips (all disabled)
    seedPhenoRuleSlotsFromQuickChips(pf, false);

    // Step 2: preserve non-UI rule keys from explicitRule
    const preservedBase = {};
    Object.keys(explicitRule).forEach(k => {
      if (k !== 'slotGates' && k !== 'weight' && k !== 'safetyMin' && k !== 'safetyMax') {
        preservedBase[k] = xsmYamlMerge({ v: explicitRule[k] }).v;
      }
    });
    pf._preservedRuleBase = preservedBase;

    if (Array.isArray(explicitRule.subRegions)) {
      pf.subRegionIds = explicitRule.subRegions.slice();
      pf.subRegionIdsEdited = true;
    } else if (Array.isArray(finalRule.subRegions) && finalRule.subRegions.length) {
      pf.subRegionIds = finalRule.subRegions.slice();
    } else if (pf.subRegionsText) {
      pf.subRegionIds = parseSubRegionTextToIds(pf.subRegionsText, opts);
    }

    const preservedExtra = {};
    const managedKeys = new Set(['名称', '现象分类', '现象性质', '显现时机', '现象烈度', '关联趋势', '适用大区', '适用子区', '时令倾向', '安全度', '景象', '叙事钩子', '旅途钩子', '旅人手记', '纪要', '手记', '背后的故事', noteLabel, '图鉴配图', '配图', '插图', '图片']);
    Object.keys(fd).forEach(key => {
      if (!managedKeys.has(key) && fd[key] != null && String(fd[key]).trim() !== '') {
        preservedExtra[key] = String(fd[key]).trim();
      }
    });
    if (!preservedExtra['现象归卷'] && (explicitRule.volume || effEntry.volume || entry.volume)) {
      preservedExtra['现象归卷'] = String(explicitRule.volume || effEntry.volume || entry.volume).trim();
    }
    if (!preservedExtra['跨槽改写'] && (effEntry.aftermath || entry.aftermath)) {
      preservedExtra['跨槽改写'] = String(effEntry.aftermath || entry.aftermath).trim();
    }
    pf._preservedExtraFields = preservedExtra;

    // Hydrate safety bounds
    const rawSafetyField = String(fd['安全度'] || '').trim();
    const rawCondField = String(fd['出现条件'] || '').trim();
    const condSafetyClause = rawCondField
      ? rawCondField.split(/[，,；;]/).map(s => s.trim()).find(c => /^安全度\s*[:：]/.test(c))
      : '';
    const condSafetyText = condSafetyClause ? condSafetyClause.replace(/^安全度\s*[:：]\s*/, '').trim() : '';
    const textSafetyBounds = phenoExtractTextSafetyBounds(rawSafetyField || condSafetyText);
    pf._ruleUi.hadSafetyField = Boolean(rawSafetyField);
    pf._ruleUi.hadConditionSafety = Boolean(condSafetyText);
    pf._ruleUi.hadExplicitSafetyMin = Object.prototype.hasOwnProperty.call(explicitRule, 'safetyMin');
    pf._ruleUi.hadExplicitSafetyMax = Object.prototype.hasOwnProperty.call(explicitRule, 'safetyMax');
    pf._ruleUi.safetyMin = textSafetyBounds.min;
    pf._ruleUi.safetyMax = textSafetyBounds.max;

    if (Object.prototype.hasOwnProperty.call(explicitRule, 'safetyMin')) {
      pf._ruleUi.safetyMin = explicitRule.safetyMin == null ? '' : String(explicitRule.safetyMin);
    } else if (finalRule.safetyMin != null && pf._ruleUi.safetyMin === '') {
      pf._ruleUi.safetyMin = String(finalRule.safetyMin);
    }
    if (Object.prototype.hasOwnProperty.call(explicitRule, 'safetyMax')) {
      pf._ruleUi.safetyMax = explicitRule.safetyMax == null ? '' : String(explicitRule.safetyMax);
    } else if (finalRule.safetyMax != null && pf._ruleUi.safetyMax === '') {
      pf._ruleUi.safetyMax = String(finalRule.safetyMax);
    }

    if (Array.isArray(explicitRule.slotGates) && explicitRule.slotGates.length > 0) {
      PHENO_STUDIO_SLOTS.forEach(([sid]) => {
        pf._ruleUi.slots[sid].enabled = false;
        pf._ruleUi.slots[sid].explicitMax155 = false;
      });
      pf._ruleUi.slotOrder = explicitRule.slotGates.map(g => g && g.slot).filter(Boolean);
      const stageDefRange = {
        low: [45, 65],
        mid: [65, 88],
        high: [88, PHENO_SLOT_MAX],
        stable: [0, 55],
        trough: [0, 35],
        gentle: [25, 65]
      };
      explicitRule.slotGates.forEach((g, idx) => {
        if (!g || !g.slot || !pf._ruleUi.slots[g.slot]) return;
        const defPair = stageDefRange[g.stage] || [0, PHENO_SLOT_MAX];
        const lo = studioClampNum(g.min != null ? g.min : defPair[0], 0, PHENO_SLOT_MAX - 1, 0);
        const hasExplicitMax155 = Number(g.max) === PHENO_SLOT_MAX;
        const rawMax = g.max != null ? g.max : defPair[1];
        const hi = (!Number.isFinite(Number(rawMax)) || Number(rawMax) >= PHENO_SLOT_MAX)
          ? PHENO_SLOT_MAX
          : studioClampNum(rawMax, lo + 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
        pf._ruleUi.slots[g.slot] = { enabled: true, min: lo, max: hi, explicitMax155: hasExplicitMax155 };
        if (idx === 0) {
          const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === g.slot);
          if (slotFound) pf.slotLabel = slotFound[1];
          if (!rawTiming) {
            pf.stage = lo >= 88 ? '积压爆发' : (lo >= 45 || hi > 45 ? '趋势渐浓' : '低平稳定');
          }
        }
      });
      const UI = getUI();
      UI.devPhenoRuleBoxOpen = true;
    }

    const rawExplicitWeight = explicitRule.weight != null
      ? explicitRule.weight
      : (entry.rawEntry && entry.rawEntry.weight != null ? entry.rawEntry.weight : fd['稀有权重']);
    const numExplicitWeight = (rawExplicitWeight !== '' && rawExplicitWeight != null) ? Number(rawExplicitWeight) : NaN;
    pf._ruleUi.weight = (Number.isFinite(numExplicitWeight) && numExplicitWeight > 0) ? String(numExplicitWeight) : '';

    pf._hydratedSnapshot = takePhenologyFormSnapshot(pf);
    pf.dirtyPaths = [];
    return pf;
  }

  function buildPhenologyUpperSchema() {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    return [
      { key: 'name', type: 'text', label: '现象名称', placeholder: '如：霜叶初凝', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="name"' },
      {
        type: 'region-select',
        key: 'regionIds',
        allKey: 'allRegions',
        allLabel: '全大陆',
        allAttrs: 'data-aw-dev-p-all-regions="1"',
        chipAttr: 'data-aw-dev-p-region',
        label: '维度 1 · 适用大区（多选）',
        options: resolveStudioRegionOptions(opts)
      },
      {
        key: 'subRegionIds',
        type: 'multiselect',
        enhancedGroupSearch: true,
        label: '精细适用子区限定（可多选，留空为所选大区全境）',
        options: resolveStudioSubRegionOptions(opts),
        rowClass: 'aw-dev-row',
        chipAttr: 'data-aw-dev-p-subreg'
      },
      { key: 'subRegionsText', type: 'text', label: '适用子区文本 / 排除补充（可选，支持「适用大区全境」或「除…外」句式）', placeholder: '适用大区全境 / 指定子区（如：烬骨谷与炽岭火山带）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="subRegionsText"' },
      { key: 'season', type: 'chip-select', label: '维度 2 · 时令倾向（快捷点选或下方补充完整表述）', options: PHENO_STUDIO_SEASONS, chipAttr: 'data-aw-dev-p-season' },
      { key: 'seasonCustomText', type: 'text', hideLabel: true, placeholder: '可选完整时令倾向（如：全年（尤以4月、10月最盛），留空则使用上方所选时令）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="seasonCustomText"' },
      { key: 'valence', type: 'chip-select', label: '维度 3 · 现象分类（良性 / 中性 / 恶性）', options: PHENO_STUDIO_VALENCES, chipAttr: 'data-aw-dev-p-valence' },
      { key: 'slotLabel', type: 'chip-select', label: '维度 4 · 显现时机与关联趋势（主趋势五槽 × 三阶时机）', options: PHENO_STUDIO_SLOTS.map(([, lbl]) => [lbl, lbl]), chipAttr: 'data-aw-dev-p-slot' },
      { key: 'stage', type: 'chip-select', bareChips: true, options: PHENO_STUDIO_STAGES, chipAttr: 'data-aw-dev-p-stage' },
      { key: 'secondaryTrend', type: 'chip-select', label: '副趋势（可选，组合多槽或其余四槽平稳条件）', options: PHENO_STUDIO_SECONDARY_TRENDS, chipAttr: 'data-aw-dev-p-sectrend' },
      { key: 'severity', type: 'chip-select', label: '维度 5 · 现象烈度（五档）', options: PHENO_STUDIO_SEVERITIES, chipAttr: 'data-aw-dev-p-severity' },
      { key: 'imageUrl', type: 'text', label: '图鉴配图外链', placeholder: 'https://…（直链 URL，留空则无配图）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="imageUrl"' }
    ];
  }

  const PHENOLOGY_LOWER_SCHEMA = [
    { key: 'note', type: 'textarea', label: '旅人手记（第一视角见闻，不进正文提示词、仅作图鉴展示）', placeholder: '第一视角旅途见闻（仅在图鉴展示，不进正文提示词）…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="note"' },
    { key: 'scene', type: 'textarea', label: '景象描写', placeholder: '田野、市集或草木呈现的现象风貌…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="scene"' },
    { key: 'hook', type: 'textarea', label: '叙事钩子', placeholder: '旅人或当地居民的反应与行动…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="hook"' }
  ];

  function formatGateRangeLabel(slotLabel, g, enabledCount) {
    if (g && g.enabled) {
      if (g.max >= PHENO_SLOT_MAX) {
        return g.explicitMax155
          ? `${slotLabel} [${g.min}..${PHENO_SLOT_MAX})`
          : `${slotLabel} [${g.min}..${PHENO_SLOT_MAX}+)`;
      }
      return `${slotLabel} [${g.min}..${g.max})`;
    }
    return `${slotLabel} ${enabledCount > 0 ? '[不限]' : '[随上方]'}`;
  }

  function renderPhenologyRuleBoxHtml(pf, UI) {
    const r = ensurePhenologyRuleUi(pf);
    const enabledCount = countEnabledRuleSlots(pf);
    const isOpen = UI.devPhenoRuleBoxOpen !== false;
    const modeText = enabledCount > 0
      ? `已启用 ${enabledCount} 槽精确门控（未勾选槽位视为「不限 0..∞」）`
      : '当前未启用显式槽位覆盖（默认按上方维度 4 快捷档解析）';
    const curSeverityDefaultWeight = PHENO_DEFAULT_WEIGHT_BY_SEVERITY[pf.severity] ?? 0.75;

    const rowsHtml = PHENO_STUDIO_SLOTS.map(([slotId, slotLabel]) => {
      const g = r.slots[slotId] || { enabled: false, min: 0, max: 45, explicitMax155: false };
      const lblTxt = formatGateRangeLabel(slotLabel, g, enabledCount);
      return `<div class="aw-dev-range-row aw-dev-range-row--pheno ${g.enabled ? '' : 'is-disabled'}" data-aw-dev-p-gate-row="${slotId}">
        <label class="aw-dev-gate-chk">
          <input type="checkbox" data-aw-dev-p-gate-flag="${slotId}" ${g.enabled ? 'checked' : ''}>
          <span data-aw-dev-p-gate-lbl="${slotId}">${esc(lblTxt)}</span>
        </label>
        <input type="number" class="aw-dev-range-num" min="0" max="${PHENO_SLOT_MAX - 1}" step="1" value="${g.min}" data-aw-dev-p-gate-num-min="${slotId}" aria-label="${esc(slotLabel)}下限">
        <input type="range" class="aw-slider" min="0" max="${PHENO_SLOT_MAX}" value="${g.min}" data-aw-dev-p-gate-min="${slotId}">
        <input type="range" class="aw-slider" min="0" max="${PHENO_SLOT_MAX}" value="${g.max}" data-aw-dev-p-gate-max="${slotId}">
        <input type="number" class="aw-dev-range-num" min="1" max="${PHENO_SLOT_MAX}" step="1" value="${g.max}" data-aw-dev-p-gate-num-max="${slotId}" aria-label="${esc(slotLabel)}上限(155为不封顶)">
      </div>`;
    }).join('');

    const safetyTextPreview = phenoFormatSafetyFieldText(r.safetyMin, r.safetyMax) || '不限（未声明硬门）';
    const safetyPresetChipsHtml = PHENO_SAFETY_PRESETS.map(([pid, plbl, pMin, pMax]) => {
      const isMatch = String(r.safetyMin || '') === pMin && String(r.safetyMax || '') === pMax;
      return `<button type="button" class="aw-chip ${isMatch ? 'aw-chip--on' : ''}" data-aw-dev-p-safety-preset="${esc(pid)}">${esc(plbl)}</button>`;
    }).join('');

    return `<details class="aw-dev-rule-box" data-aw-dev-p-rulebox="1"${isOpen ? ' open' : ''}>
      <summary>显式五槽门控、安全度门槛与单卡权重（按所选格式同步写入自然 YAML 或 &lt;%# astaria-phenology-rules:v1 %&gt;）</summary>
      <div class="aw-dev-rule-body">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <span class="aw-note-muted" data-aw-dev-p-rule-mode="1">${esc(modeText)}</span>
          <div class="aw-chip-row">
            <button type="button" class="aw-chip" data-aw-dev-p-seed-gates="1">⇄ 按上方快捷档带入初值</button>
            <button type="button" class="aw-chip" data-aw-dev-p-clear-gates="1">↺ 清空显式门控</button>
          </div>
        </div>
        <div class="aw-dev-range-grid" data-aw-dev-p-gate-grid="1">${rowsHtml}</div>
        <div class="aw-dev-row" style="margin-top:4px;padding:7px 9px;border:1px dashed rgba(139,115,85,0.34);border-radius:7px;background:rgba(139,115,85,0.05)" data-aw-dev-p-safety-box="1">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:4px">
            <label style="margin:0;font-weight:700">环境治安门槛 · 安全度门控（闭区间 0..100，独立于五槽蓄压）</label>
            <span class="aw-tag-pill" data-aw-dev-p-safety-badge="1">当前门槛：${esc(safetyTextPreview)}</span>
          </div>
          <div class="aw-chip-row" style="margin-bottom:5px">${safetyPresetChipsHtml}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center">
            <div style="display:flex;align-items:center;gap:6px;font-size:11px">
              <span style="flex-shrink:0">下限 safetyMin (≥)</span>
              <input type="number" class="aw-dev-inp" min="0" max="100" step="1" placeholder="不限 (0..100)" value="${esc(String(r.safetyMin != null ? r.safetyMin : ''))}" data-aw-dev-p-safety-min="1">
            </div>
            <div style="display:flex;align-items:center;gap:6px;font-size:11px">
              <span style="flex-shrink:0">上限 safetyMax (≤)</span>
              <input type="number" class="aw-dev-inp" min="0" max="100" step="1" placeholder="不限 (0..100)" value="${esc(String(r.safetyMax != null ? r.safetyMax : ''))}" data-aw-dev-p-safety-max="1">
            </div>
          </div>
        </div>
        <div class="aw-dev-row" style="margin-top:2px">
          <label>单卡基础权重 weight（可选，写入 rule.weight；留空按现象烈度默认底权结算）</label>
          <div style="display:grid;grid-template-columns:150px 1fr;gap:8px;align-items:center">
            <input type="number" class="aw-dev-inp" min="0.01" max="20" step="0.01"
              placeholder="留空默认 (${curSeverityDefaultWeight})"
              value="${esc(String(r.weight || ''))}"
              data-aw-dev-p-weight="1">
            <span class="aw-note-muted" data-aw-dev-p-weight-hint="1">
              默认底权对照：极轻 1.25 · 轻度 1 · 中度 0.75 · 剧烈 0.45 · <b>极端剧烈 0.08</b>（155 顶格代表不封上限 ∞）
            </span>
          </div>
        </div>
      </div>
    </details>`;
  }

  function syncPhenoRuleBoxDom(formDiv, pf, activeControl) {
    if (!formDiv || typeof formDiv.querySelector !== 'function') return;
    const r = ensurePhenologyRuleUi(pf);
    const enabledCount = countEnabledRuleSlots(pf);
    const modeEl = formDiv.querySelector('[data-aw-dev-p-rule-mode="1"]');
    if (modeEl) {
      modeEl.textContent = enabledCount > 0
        ? `已启用 ${enabledCount} 槽精确门控（未勾选槽位视为「不限 0..∞」）`
        : '当前未启用显式槽位覆盖（默认按上方维度 4 快捷档解析）';
    }
    PHENO_STUDIO_SLOTS.forEach(([slotId, slotLabel]) => {
      const g = r.slots[slotId];
      if (!g) return;
      const rowEl = formDiv.querySelector(`[data-aw-dev-p-gate-row="${slotId}"]`);
      if (rowEl && rowEl.classList) {
        if (g.enabled) rowEl.classList.remove('is-disabled');
        else rowEl.classList.add('is-disabled');
      }
      const flagEl = formDiv.querySelector(`[data-aw-dev-p-gate-flag="${slotId}"]`);
      if (flagEl) flagEl.checked = Boolean(g.enabled);
      const lblEl = formDiv.querySelector(`[data-aw-dev-p-gate-lbl="${slotId}"]`);
      if (lblEl) lblEl.textContent = formatGateRangeLabel(slotLabel, g, enabledCount);

      const nMin = formDiv.querySelector(`[data-aw-dev-p-gate-num-min="${slotId}"]`);
      if (nMin && (nMin !== activeControl || Number(nMin.value) !== g.min)) nMin.value = String(g.min);
      const sMin = formDiv.querySelector(`[data-aw-dev-p-gate-min="${slotId}"]`);
      if (sMin && (sMin !== activeControl || Number(sMin.value) !== g.min)) sMin.value = String(g.min);
      const sMax = formDiv.querySelector(`[data-aw-dev-p-gate-max="${slotId}"]`);
      if (sMax && (sMax !== activeControl || Number(sMax.value) !== g.max)) sMax.value = String(g.max);
      const nMax = formDiv.querySelector(`[data-aw-dev-p-gate-num-max="${slotId}"]`);
      if (nMax && (nMax !== activeControl || Number(nMax.value) !== g.max)) nMax.value = String(g.max);
    });
    const wInp = formDiv.querySelector('[data-aw-dev-p-weight="1"]');
    if (wInp) {
      const defW = PHENO_DEFAULT_WEIGHT_BY_SEVERITY[pf.severity] ?? 0.75;
      if (typeof wInp.setAttribute === 'function') wInp.setAttribute('placeholder', `留空默认 (${defW})`);
      wInp.placeholder = `留空默认 (${defW})`;
      if (wInp !== activeControl && wInp.value !== String(r.weight || '')) {
        wInp.value = String(r.weight || '');
      }
    }
    const sMinInp = formDiv.querySelector('[data-aw-dev-p-safety-min="1"]');
    if (sMinInp && sMinInp !== activeControl && sMinInp.value !== String(r.safetyMin != null ? r.safetyMin : '')) {
      sMinInp.value = String(r.safetyMin != null ? r.safetyMin : '');
    }
    const sMaxInp = formDiv.querySelector('[data-aw-dev-p-safety-max="1"]');
    if (sMaxInp && sMaxInp !== activeControl && sMaxInp.value !== String(r.safetyMax != null ? r.safetyMax : '')) {
      sMaxInp.value = String(r.safetyMax != null ? r.safetyMax : '');
    }
    const sBadge = formDiv.querySelector('[data-aw-dev-p-safety-badge="1"]');
    if (sBadge) {
      const safetyTextPreview = phenoFormatSafetyFieldText(r.safetyMin, r.safetyMax) || '不限（未声明硬门）';
      sBadge.textContent = `当前门槛：${safetyTextPreview}`;
    }
    if (typeof formDiv.querySelectorAll === 'function') {
      formDiv.querySelectorAll('[data-aw-dev-p-safety-preset]').forEach(btn => {
        const pid = btn.getAttribute('data-aw-dev-p-safety-preset');
        const preset = PHENO_SAFETY_PRESETS.find(p => p[0] === pid);
        if (!preset) return;
        const isMatch = String(r.safetyMin || '') === preset[2] && String(r.safetyMax || '') === preset[3];
        if (btn.classList) {
          if (isMatch) btn.classList.add('aw-chip--on');
          else btn.classList.remove('aw-chip--on');
        }
      });
    }
  }

  function bindPhenologyRuleBoxEvents(formDiv, previewDiv, pf) {
    if (!formDiv || typeof formDiv.querySelector !== 'function') return;
    const UI = getUI();
    ensurePhenologyRuleUi(pf);

    const ruleBox = formDiv.querySelector('[data-aw-dev-p-rulebox="1"]');
    if (ruleBox && typeof ruleBox.addEventListener === 'function') {
      ruleBox.addEventListener('toggle', () => {
        UI.devPhenoRuleBoxOpen = Boolean(ruleBox.open);
      });
    }

    const seedBtn = formDiv.querySelector('[data-aw-dev-p-seed-gates="1"]');
    if (seedBtn) {
      seedBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        pf._rawOverrideContent = null;
        seedPhenoRuleSlotsFromQuickChips(pf, true);
        studioMarkDirtyPath(pf, 'slotGates');
        syncPhenoRuleBoxDom(formDiv, pf, null);
        renderPreview(previewDiv, pf, true);
      };
    }

    const clearBtn = formDiv.querySelector('[data-aw-dev-p-clear-gates="1"]');
    if (clearBtn) {
      clearBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        pf._rawOverrideContent = null;
        const curR = ensurePhenologyRuleUi(pf);
        seedPhenoRuleSlotsFromQuickChips(pf, false);
        curR.weight = '';
        curR.safetyMin = '';
        curR.safetyMax = '';
        studioMarkDirtyPath(pf, 'slotGates', 'weight', 'safetyMin', 'safetyMax');
        syncPhenoRuleBoxDom(formDiv, pf, null);
        renderPreview(previewDiv, pf, true);
      };
    }

    const sMinInp = formDiv.querySelector('[data-aw-dev-p-safety-min="1"]');
    if (sMinInp) {
      const onSMin = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        pf._rawOverrideContent = null;
        const curR = ensurePhenologyRuleUi(pf);
        curR.safetyMin = String(sMinInp.value != null ? sMinInp.value : '').trim();
        studioMarkDirtyPath(pf, 'safetyMin');
        syncPhenoRuleBoxDom(formDiv, pf, sMinInp);
        renderPreview(previewDiv, pf, true);
      };
      sMinInp.oninput = onSMin;
      sMinInp.onchange = onSMin;
    }

    const sMaxInp = formDiv.querySelector('[data-aw-dev-p-safety-max="1"]');
    if (sMaxInp) {
      const onSMax = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        pf._rawOverrideContent = null;
        const curR = ensurePhenologyRuleUi(pf);
        curR.safetyMax = String(sMaxInp.value != null ? sMaxInp.value : '').trim();
        studioMarkDirtyPath(pf, 'safetyMax');
        syncPhenoRuleBoxDom(formDiv, pf, sMaxInp);
        renderPreview(previewDiv, pf, true);
      };
      sMaxInp.oninput = onSMax;
      sMaxInp.onchange = onSMax;
    }

    if (typeof formDiv.querySelectorAll === 'function') {
      formDiv.querySelectorAll('[data-aw-dev-p-safety-preset]').forEach(btn => {
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          pf._rawOverrideContent = null;
          const pid = btn.getAttribute('data-aw-dev-p-safety-preset');
          const preset = PHENO_SAFETY_PRESETS.find(p => p[0] === pid);
          if (!preset) return;
          const curR = ensurePhenologyRuleUi(pf);
          curR.safetyMin = preset[2];
          curR.safetyMax = preset[3];
          studioMarkDirtyPath(pf, 'safetyMin', 'safetyMax');
          syncPhenoRuleBoxDom(formDiv, pf, null);
          renderPreview(previewDiv, pf, true);
        };
      });
    }

    PHENO_STUDIO_SLOTS.forEach(([slotId]) => {
      const flagEl = formDiv.querySelector(`[data-aw-dev-p-gate-flag="${slotId}"]`);
      if (flagEl) {
        flagEl.onchange = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          pf._rawOverrideContent = null;
          const g = ensurePhenologyRuleUi(pf).slots[slotId];
          g.enabled = Boolean(flagEl.checked);
          studioMarkDirtyPath(pf, 'slotGates');
          syncPhenoRuleBoxDom(formDiv, pf, flagEl);
          renderPreview(previewDiv, pf, true);
        };
      }

      const handleMinChange = (ctrl, rawVal) => {
        pf._rawOverrideContent = null;
        const g = ensurePhenologyRuleUi(pf).slots[slotId];
        const v = studioClampNum(rawVal, 0, PHENO_SLOT_MAX - 1, 0);
        g.enabled = true;
        g.min = v;
        if (g.max <= g.min) g.max = Math.min(PHENO_SLOT_MAX, g.min + 1);
        studioMarkDirtyPath(pf, 'slotGates');
        syncPhenoRuleBoxDom(formDiv, pf, ctrl);
        renderPreview(previewDiv, pf, true);
      };

      const handleMaxChange = (ctrl, rawVal) => {
        pf._rawOverrideContent = null;
        const g = ensurePhenologyRuleUi(pf).slots[slotId];
        const v = studioClampNum(rawVal, 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
        g.enabled = true;
        g.max = v;
        g.explicitMax155 = false;
        if (g.min >= g.max) g.min = Math.max(0, g.max - 1);
        studioMarkDirtyPath(pf, 'slotGates');
        syncPhenoRuleBoxDom(formDiv, pf, ctrl);
        renderPreview(previewDiv, pf, true);
      };

      const sMin = formDiv.querySelector(`[data-aw-dev-p-gate-min="${slotId}"]`);
      if (sMin) {
        const onMin = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); handleMinChange(sMin, sMin.value); };
        sMin.oninput = onMin;
        sMin.onchange = onMin;
      }
      const nMin = formDiv.querySelector(`[data-aw-dev-p-gate-num-min="${slotId}"]`);
      if (nMin) {
        const onNumMin = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); handleMinChange(nMin, nMin.value); };
        nMin.oninput = onNumMin;
        nMin.onchange = onNumMin;
      }
      const sMax = formDiv.querySelector(`[data-aw-dev-p-gate-max="${slotId}"]`);
      if (sMax) {
        const onMax = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); handleMaxChange(sMax, sMax.value); };
        sMax.oninput = onMax;
        sMax.onchange = onMax;
      }
      const nMax = formDiv.querySelector(`[data-aw-dev-p-gate-num-max="${slotId}"]`);
      if (nMax) {
        const onNumMax = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); handleMaxChange(nMax, nMax.value); };
        nMax.oninput = onNumMax;
        nMax.onchange = onNumMax;
      }
    });

    const wInp = formDiv.querySelector('[data-aw-dev-p-weight="1"]');
    if (wInp) {
      const onWeight = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        pf._rawOverrideContent = null;
        ensurePhenologyRuleUi(pf).weight = String(wInp.value != null ? wInp.value : '').trim();
        studioMarkDirtyPath(pf, 'weight');
        renderPreview(previewDiv, pf, true);
      };
      wInp.oninput = onWeight;
      wInp.onchange = onWeight;
    }
  }

  function renderPreview(previewEl, form, onlyDynamic) {
    const pf = form || ensureDraft();
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    if (UI.devPhenoSimSafety === undefined) {
      const snapS = resolveSnapshotDefaultSafety();
      if (snapS !== undefined) UI.devPhenoSimSafety = snapS;
    }
    const slots = UI.devPhenoSimSlots;
    const hasExplicitSimSafety = UI.devPhenoSimSafety !== undefined && UI.devPhenoSimSafety !== null && Number.isFinite(Number(UI.devPhenoSimSafety));
    const evalOpt = hasExplicitSimSafety
      ? { slots, safety: studioClampNum(UI.devPhenoSimSafety, 0, 100, 75) }
      : { slots };
    const payload = buildPayload(pf, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry('phenology', payload)
      : { title: payload.comment, content: payload.content || '', diagnostics: pf._sourceDiagnostics || [], canSave: true };

    let live = null;
    if (opts.api?.authoring?.evaluateDraftLive) {
      try { live = opts.api.authoring.evaluateDraftLive('phenology', payload, evalOpt); } catch (e) { live = null; }
    }
    const simSafety = hasExplicitSimSafety
      ? studioClampNum(UI.devPhenoSimSafety, 0, 100, 75)
      : (live && live.safetyGate && live.safetyGate.value != null && Number.isFinite(Number(live.safetyGate.value))
        ? Math.max(0, Math.min(100, Math.round(Number(live.safetyGate.value))))
        : 75);

    const reqSlots = new Set(((live && live.requirements) || []).map(r => r.slot));
    const gaugeDims = PHENO_STUDIO_SLOTS.map(([id, label]) => {
      const rawV = studioClampNum(slots[id], 0, PHENO_SLOT_MAX, 0);
      return {
        id,
        label,
        value: rawV,
        threshold: 88,
        focused: reqSlots.has(id),
        color: rawV >= 88 ? '#b91c1c' : (rawV >= 45 ? '#d97706' : '#2f6f4e'),
        trend: rawV >= 88 ? '积压爆发' : (rawV >= 45 ? '趋势渐浓' : '低平稳定')
      };
    });

    const gaugesHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-dev-live-radar="phenology"',
      title: '◎ 现象五槽蓄压推演（0~44 低平稳定 · 45~87 趋势渐浓 · 88+ 积压爆发）',
      dimensions: gaugeDims,
      cue: (live && live.cue) || ''
    });

    const isActive = Boolean(live && live.active);
    const reqsHtml = ((live && live.requirements) || []).map(req => {
      const slotName = (PHENO_STUDIO_SLOTS.find(x => x[0] === req.slot) || [req.slot, req.slot])[1];
      const maxStr = (req.max === Infinity || req.max >= PHENO_SLOT_MAX)
        ? (req.max === PHENO_SLOT_MAX ? String(PHENO_SLOT_MAX) : `${PHENO_SLOT_MAX}+`)
        : String(req.max);
      return `<span class="aw-lore-chip" style="color:${req.met ? '#2f6f4e' : '#b45309'}">${req.met ? '✓' : '✕'} ${esc(slotName)} ${req.value} ∈ [${req.min}..${maxStr})</span>`;
    }).join('');

    const sg = live && live.safetyGate;
    const ruleErr = (live && live.ruleError) || '';
    let safetyGateHtml = '';
    if (sg) {
      const hasBound = sg.min != null || sg.max != null;
      const boundText = (sg.min != null && sg.max != null)
        ? `[${sg.min}..${sg.max}]`
        : (sg.min != null ? `≥ ${sg.min}` : (sg.max != null ? `≤ ${sg.max}` : '不限'));
      const curSVal = Number.isFinite(Number(sg.value)) ? Math.round(Number(sg.value)) : simSafety;
      safetyGateHtml = `<span class="aw-lore-chip" data-aw-dev-pheno-safety-gate="${sg.met ? '1' : '0'}" style="color:${sg.met ? '#2f6f4e' : '#b91c1c'}">${sg.met ? '✓' : '✕'} 安全度 ${curSVal} ${hasBound ? `（要求 ${esc(boundText)}）` : '（不限）'}</span>`;
    }
    const ruleErrorHtml = ruleErr
      ? `<div class="aw-tag-pill aw-tag-pill--warn" data-aw-dev-pheno-rule-error="1" style="margin-bottom:5px;color:#b91c1c">规则校验错误：${esc(ruleErr)}</div>`
      : '';

    const previewDiags = (preview && Array.isArray(preview.diagnostics))
      ? preview.diagnostics
      : ((live && Array.isArray(live.diagnostics) && live.diagnostics.length) ? live.diagnostics : (pf._sourceDiagnostics || []));
    const canSave = preview && typeof preview.canSave === 'boolean'
      ? preview.canSave
      : !previewDiags.some(d => d && d.severity === 'error');
    const rawContent = preview.content != null ? preview.content : (payload.content || '');
    const entryTitle = preview.title || payload.comment;

    const topHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:12px">现象五槽实时激活沙盘</b>
        <span class="aw-dev-active-badge ${isActive ? 'is-active' : ''}" data-aw-dev-pheno-active="${isActive ? '1' : '0'}">${isActive ? '✓ 当前槽位下已亮起激活' : '○ 当前槽位未达触发门槛'}</span>
      </div>
      ${gaugesHtml}
    `;

    const bottomHtml = `
      ${studioRenderImagePreviewHtml(pf.imageUrl)}
      ${live ? `<div class="aw-lore-sec" style="border-style:solid;padding:7px 9px;font-size:11px;margin-bottom:8px">
        ${ruleErrorHtml}
        <div class="aw-chip-row" style="margin-bottom:5px">${reqsHtml}${safetyGateHtml}</div>
        <div class="aw-note-muted">基础权重：<b>${esc(String(live.baseWeight ?? ''))}</b> ｜ 产出标签：<b>${esc((live.worldTags || []).join(', '))}</b> ｜ 环境契合：<b>${live.siteMatches ? '✓ 满足' : '✕ 未满'}</b></div>
        <div style="margin-top:4px;white-space:pre-wrap"><b>提示词预览：</b>${esc(live.cue || '')}</div>
      </div>` : ''}
      ${studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, 'phenology')}
      ${renderStudioExportedJsonBlock(UI)}
    `;

    const bindBottomDiagnosticsAndEditor = () => {
      studioBindRawEditorAndDiagnostics({
        previewEl,
        formDiv: previewEl.parentElement,
        form: pf,
        domain: 'phenology',
        diagnostics: previewDiags,
        canSave,
        onRawChange: (nextRaw, rawEditorEl) => {
          const reInspected = studioInspectEntry('phenology', { name: pf.name, comment: entryTitle, content: nextRaw }, opts);
          if (reInspected) {
            pf._baselineExplicitRule = xsmYamlMerge(reInspected.explicitRule || {});
            pf._sourceFormat = reInspected.sourceFormat || 'plain';
            pf._sources = reInspected.sources || {};
            pf._sourceDiagnostics = reInspected.diagnostics || [];
          }
          const rawDiv = previewEl.querySelector('[data-aw-dev-raw="1"]');
          const nextPayload = buildPayload(pf, true);
          const nextPreview = opts.api?.authoring?.previewEntry
            ? opts.api.authoring.previewEntry('phenology', nextPayload)
            : { content: nextRaw, diagnostics: reInspected?.diagnostics || [], canSave: !(reInspected?.diagnostics || []).some(d => d.severity === 'error') };
          if (rawDiv) rawDiv.textContent = nextPreview.content || nextRaw;
          const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
          if (diagBox) {
            studioMountDiagnosticsDom(diagBox, nextPreview.diagnostics || [], ln => studioFocusRawLine(previewEl, ln));
          }
          pf._lastDiagnostics = nextPreview.diagnostics || [];
          pf._lastCanSave = nextPreview.canSave !== false;
          if (rawEditorEl && typeof rawEditorEl.focus === 'function') rawEditorEl.focus();
        }
      });
    };

    const topZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-top="1"]') : null;
    const bottomZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-bottom="1"]') : null;
    if (topZone && bottomZone) {
      topZone.innerHTML = topHtml;
      bottomZone.innerHTML = bottomHtml;
      bindBottomDiagnosticsAndEditor();
      return;
    }

    const simSlidersHtml = PHENO_STUDIO_SLOTS.map(([id, label]) => {
      const v = studioClampNum(slots[id], 0, PHENO_SLOT_MAX, 0);
      return `<div class="aw-dev-sim-row">
        <span>${esc(label)}</span>
        <input type="range" class="aw-slider" min="0" max="${PHENO_SLOT_MAX}" value="${v}" data-aw-dev-sim-slot="${id}">
        <b class="aw-dev-sim-val" data-aw-dev-sim-val="${id}">${v}</b>
      </div>`;
    }).join('');

    previewEl.innerHTML = `
      <div data-aw-dev-pheno-top="1">${topHtml}</div>
      <div class="aw-dev-sim-box">
        <div class="aw-sec-label" style="margin-bottom:2px">模拟调节五槽蓄压值（0..155）与当地动态安全度（0..100）</div>
        ${simSlidersHtml}
        <div class="aw-dev-sim-row" style="margin-top:4px;padding-top:4px;border-top:1px dashed rgba(139,115,85,0.28)" data-aw-dev-sim-safety-row="1">
          <span>安全度</span>
          <input type="range" class="aw-slider" min="0" max="100" value="${simSafety}" data-aw-dev-sim-safety="1">
          <input type="number" class="aw-dev-range-num" min="0" max="100" step="1" value="${simSafety}" data-aw-dev-sim-safety-num="1" aria-label="模拟安全度">
        </div>
      </div>
      <div data-aw-dev-pheno-bottom="1">${bottomHtml}</div>
    `;

    bindBottomDiagnosticsAndEditor();

    previewEl.querySelectorAll('[data-aw-dev-sim-slot]').forEach(inp => {
      inp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = inp.getAttribute('data-aw-dev-sim-slot');
        if (k) {
          const nextV = studioClampNum(inp.value, 0, PHENO_SLOT_MAX, 0);
          UI.devPhenoSimSlots[k] = nextV;
          const valEl = previewEl.querySelector(`[data-aw-dev-sim-val="${k}"]`);
          if (valEl) valEl.textContent = String(nextV);
          renderPreview(previewEl, pf, true);
        }
      };
    });

    const simSafetyRange = previewEl.querySelector('[data-aw-dev-sim-safety="1"]');
    const simSafetyNum = previewEl.querySelector('[data-aw-dev-sim-safety-num="1"]');
    const syncSimSafety = (rawVal, srcCtrl) => {
      const nextS = studioClampNum(rawVal, 0, 100, 75);
      UI.devPhenoSimSafety = nextS;
      if (simSafetyRange && simSafetyRange !== srcCtrl) simSafetyRange.value = String(nextS);
      if (simSafetyNum && simSafetyNum !== srcCtrl) simSafetyNum.value = String(nextS);
      renderPreview(previewEl, pf, true);
    };
    if (simSafetyRange) {
      const onSRange = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); syncSimSafety(simSafetyRange.value, simSafetyRange); };
      simSafetyRange.oninput = onSRange;
      simSafetyRange.onchange = onSRange;
    }
    if (simSafetyNum) {
      const onSNum = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); syncSimSafety(simSafetyNum.value, simSafetyNum); };
      simSafetyNum.oninput = onSNum;
      simSafetyNum.onchange = onSNum;
    }
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const opts = getOpts();
    const pf = ensureDraft();
    if (!pf.note && pf.quote) pf.note = pf.quote;
    if (!pf.targetBook && books.length) pf.targetBook = books[0];

    const upperSchema = buildPhenologyUpperSchema();
    const fullSchema = [...upperSchema, ...PHENOLOGY_LOWER_SCHEMA];

    formDiv.innerHTML = `${renderStudioWorldbookSection(pf, books)}${studioRenderFormatBarHtml(pf)}${renderSchemaFormHtml(upperSchema, pf)}${renderPhenologyRuleBoxHtml(pf, UI)}${renderSchemaFormHtml(PHENOLOGY_LOWER_SCHEMA, pf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">保存现象到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, pf);
    syncBooksAsync(pf);

    bindStudioWorldbookEvents(formDiv, pf, rebuildStudio);
    studioBindFormatBarEvents(formDiv, pf, () => {
      renderPreview(previewDiv, pf, true);
    });
    bindPhenologyRuleBoxEvents(formDiv, previewDiv, pf);
    bindSchemaFormEvents(formDiv, fullSchema, pf, (_vals, changedKey, meta) => {
      pf._rawOverrideContent = null;
      if (changedKey === 'imageUrl') {
        pf.imageUrl = studioNormalizeImageUrlInput(pf.imageUrl);
        studioMarkDirtyPath(pf, 'fields.图鉴配图');
      }
      pf.quote = pf.note || '';
      if (changedKey === 'subRegionIds') {
        pf.subRegionIdsEdited = true;
        studioMarkDirtyPath(pf, 'subRegions');
        const exclMatch = /([（(]?(?:除|不含|不包括)[^）)]+[）)]?)/.exec(String(pf.subRegionsText || ''));
        const exclClause = exclMatch ? exclMatch[1] : '';
        const names = resolveSubRegionNamesList(pf.subRegionIds || [], opts);
        const geo = resolveStudioEffectiveGeo(opts);
        const subParents = new Set((pf.subRegionIds || []).map(sid => geo.subRegionById && geo.subRegionById[sid] && geo.subRegionById[sid].regionId).filter(Boolean));
        const hasWholeMacro = !pf.allRegions && Array.isArray(pf.regionIds) && pf.regionIds.some(rid => !subParents.has(rid));
        let nextTxt = '';
        if (names.length > 0) {
          nextTxt = (hasWholeMacro ? `适用大区全境、${names.join('、')}` : names.join('、')) + (exclClause ? `（${exclClause.replace(/^[（(]|[）)]$/g, '')}）` : '');
        } else if (exclClause) {
          nextTxt = `适用大区全境（${exclClause.replace(/^[（(]|[）)]$/g, '')}）`;
        }
        pf.subRegionsText = nextTxt;
        const srTxtInp = formDiv.querySelector('[data-aw-dev-p-inp="subRegionsText"]');
        if (srTxtInp) srTxtInp.value = nextTxt;
      } else if (changedKey === 'subRegionsText') {
        pf.subRegionIds = parseSubRegionTextToIds(pf.subRegionsText, opts);
      } else if (changedKey === 'season') {
        pf.seasonCustomText = '';
        const scInp = formDiv.querySelector('[data-aw-dev-p-inp="seasonCustomText"]');
        if (scInp) scInp.value = '';
      }
      if ((changedKey === 'slotLabel' || changedKey === 'stage' || changedKey === 'secondaryTrend') && countEnabledRuleSlots(pf) === 0) {
        seedPhenoRuleSlotsFromQuickChips(pf, false);
        syncPhenoRuleBoxDom(formDiv, pf, null);
      } else if (changedKey === 'severity') {
        syncPhenoRuleBoxDom(formDiv, pf, null);
      }
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, pf, true);
    });

    const resetP = formDiv.querySelector('[data-aw-dev-p-reset="1"]');
    if (resetP) {
      resetP.onclick = ev => {
        ev.stopPropagation();
        UI.devPhenologyForm = createDefaultPhenologyForm(pf);
        studioResetAuthoringState(UI.devPhenologyForm, null, null);
        UI.devPhenologyForm._hydratedSnapshot = null;
        rebuildStudio();
      };
    }

    const saveP = formDiv.querySelector('[data-aw-dev-p-save="1"]');
    if (saveP) {
      saveP.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(pf, false);
        if (!payload.name) { setActiveStatus(formDiv, 'phenology', '请填写现象名称'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, 'phenology', '当前环境缺少 authoring.saveEntry 接口'); return; }
        if (pf._lastCanSave === false) {
          const firstErr = (pf._lastDiagnostics || []).find(d => d && d.severity === 'error');
          setActiveStatus(formDiv, 'phenology', `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`);
          return;
        }
        Promise.resolve(opts.api.authoring.saveEntry('phenology', payload)).then(res => {
          if (!res || !res.ok) {
            if (res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
              pf._exportErrorDiagnostics = res.diagnostics;
              renderPreview(previewDiv, pf, true);
            }
            const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
            setActiveStatus(formDiv, 'phenology', (res && res.error) || (firstDiag && firstDiag.message) || '写入失败：存在未修正的规则错误');
            return;
          }
          syncSavedEntryToCodex('phenology', payload.name);
          setActiveStatus(formDiv, 'phenology', `✓ 已${res.replaced ? '更新' : '新增'}现象 ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  function buildExportSpec() {
    const pf = ensureDraft();
    return { domain: 'phenology', entries: [buildPayload(pf, true)], manifest: null, fileName: pf.name || pf.newBookName || 'astaria-phenology' };
  }

  return {
    id: 'phenology',
    ensureDraft,
    buildPayload,
    applyEntryToDraft,
    renderPreview,
    mountPane,
    buildExportSpec
  };
}

  const PHENO_RESOURCE_IMAGE_ALIASES = ['图鉴配图', '配图', '插图', '图片'];

  function w3ResStudioDefaultForm(domainId, baseBook) {
    const isPlant = domainId === 'plant';
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: isPlant ? '《阿斯塔利亚植物拓展》' : '《阿斯塔利亚材料拓展》',
      bindGlobal: false, ruleFormat: 'preserve', dirtyPaths: [], name: '', imageUrl: '',
      category: '', grade: '', refreshMode: '', sourceCreature: '', allRegions: true, regionIds: [],
      subRegionIds: [], subRegionsText: '', citiesText: '', terrains: [], seasonText: '全年皆可', periodsText: '',
      noteLabel: '', note: '', appearance: '', physicalTraits: '', acquisition: '', usage: '', statusMsg: '',
      _preservedExtraFields: {}, _preservedExtraLines: [], _topStoryHeader: '', _hydratedSnapshot: null
    };
  }

  function w3ResStudioSnapshot(form) {
    return Object.fromEntries(['name', 'imageUrl', 'category', 'grade', 'refreshMode', 'sourceCreature', 'allRegions', 'regionIds', 'terrains',
      'subRegionsText', 'citiesText', 'seasonText', 'periodsText', 'noteLabel', 'note', 'appearance', 'physicalTraits', 'acquisition', 'usage']
      .map(key => [key, Array.isArray(form[key]) ? form[key].slice() : (typeof form[key] === 'boolean' ? form[key] : String(form[key] == null ? '' : form[key]))]));
  }

  function w3ResStudioSource(domainId, entry) {
    const direct = getLoreAuthorSource && getLoreAuthorSource(entry);
    return direct || entry?.rawEntry || entry?.sourceEntry || (typeof entry?.content === 'string' && !entry?.rule ? entry : null)
      || (typeof entry?.sourceContent === 'string' ? { content: entry.sourceContent, comment: entry.comment || entry.title } : null);
  }

  function w3ResStudioBuildPayload(domainId, form, forEval) {
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const isPlant = domainId === 'plant';
    const cleanName = String(form.name || '').trim() || (forEval ? `示例${isPlant ? '植物' : '材料'}` : '');
    const prefix = isPlant ? '[DLC][植物]' : '[DLC][材料]';
    const comment = form.sourceEntry?.comment && (!cleanName || form.sourceEntry.comment.includes(cleanName))
      ? form.sourceEntry.comment : `${prefix}[${cleanName || '未命名'}]`;
    if (typeof form._rawOverrideContent === 'string') {
      return { ...form, _rawOverrideContent: undefined, name: cleanName, comment, content: form._rawOverrideContent,
        sourceContent: form._rawOverrideContent, fields: {}, sourceEntry: form.sourceEntry };
    }
    const snap = form._hydratedSnapshot;
    const managed = ['名称', isPlant ? '植物分类' : '材料分类', '品质与层级', '刷新模式', '来源生物', '出现大区',
      '出现子区', '出现城市/区域', '出现地貌', '时令', '触发时段', '背后的故事', '旅人手记', form.noteLabel,
      '外观特征', '物理性状', isPlant ? '获取与生长环境' : '获取与保存方式', '特性与用途', ...PHENO_RESOURCE_IMAGE_ALIASES];
    const fields = Object.assign({}, form._preservedExtraFields || {});
    const regionNames = (!form.allRegions && Array.isArray(form.regionIds) && form.regionIds.length
      ? form.regionIds.map(id => (REGIONS.find(r => r.id === id) || {}).shortName).filter(Boolean) : []);
    const subNames = String(form.subRegionsText || '').trim() || resolveSubRegionNamesList(form.subRegionIds || [], opts).join('、');
    fields[isPlant ? '植物分类' : '材料分类'] = String(form.category || '').trim();
    fields['品质与层级'] = String(form.grade || '').trim();
    if (String(form.refreshMode || '').trim()) fields['刷新模式'] = String(form.refreshMode).trim();
    if (!isPlant && String(form.sourceCreature || '').trim()) fields['来源生物'] = String(form.sourceCreature).trim();
    fields['出现大区'] = form.allRegions ? '全大陆' : (regionNames.length ? regionNames.join('、') : '无');
    if (subNames) fields['出现子区'] = subNames;
    if (String(form.citiesText || '').trim()) fields['出现城市/区域'] = String(form.citiesText).trim();
    const terrainText = (form.terrains || []).map(t => (biomeLexTable.find(row => row.id === t) || {}).label || t).join('、');
    if (terrainText) fields['出现地貌'] = terrainText;
    if (String(form.seasonText || '').trim()) fields['时令'] = String(form.seasonText).trim();
    if (String(form.periodsText || '').trim()) fields['触发时段'] = String(form.periodsText).trim();
    const hasTopStory = Boolean(form._topStoryHeader);
    const cleanNote = String(form.note || '').trim().replace(/^["“]|["”]$/g, '');
    if (cleanNote && !hasTopStory) fields[String(form.noteLabel || '旅人手记')] = cleanNote;
    ['appearance', 'physicalTraits', 'acquisition', 'usage'].forEach(key => {
      if (String(form[key] || '').trim()) fields[key === 'physicalTraits' ? '物理性状' : key === 'acquisition' ? (isPlant ? '获取与生长环境' : '获取与保存方式') : key === 'usage' ? '特性与用途' : '外观特征'] = String(form[key]).trim();
    });
    const checked = studioValidateHttpImageUrl(form.imageUrl);
    if (checked.ok && !checked.empty) fields['图鉴配图'] = checked.url;
    else delete fields['图鉴配图'];
    Object.keys(fields).forEach(key => { if (fields[key] == null || !String(fields[key]).trim()) delete fields[key]; });
    if (snap) {
      const pairs = { name: '名称', imageUrl: '图鉴配图', category: isPlant ? '植物分类' : '材料分类', grade: '品质与层级',
        refreshMode: '刷新模式', sourceCreature: '来源生物', subRegionsText: '出现子区', citiesText: '出现城市/区域',
        seasonText: '时令', periodsText: '触发时段', note: form.noteLabel || '旅人手记', appearance: '外观特征',
        physicalTraits: '物理性状', acquisition: isPlant ? '获取与生长环境' : '获取与保存方式', usage: '特性与用途' };
      Object.entries(pairs).forEach(([key, field]) => { if (!xsmYamlEqual(form[key] || '', snap[key] || '')) studioMarkDirtyPath(form, `fields.${field}`); });
      if (Boolean(form.allRegions) !== snap.allRegions || !xsmYamlEqual(form.regionIds || [], snap.regionIds || [])) studioMarkDirtyPath(form, 'fields.出现大区');
      if (!xsmYamlEqual(form.terrains || [], snap.terrains || [])) studioMarkDirtyPath(form, 'fields.出现地貌');
      if (String(form.noteLabel || '') !== snap.noteLabel) studioMarkDirtyPath(form, `fields.${form.noteLabel || '旅人手记'}`);
    }
    const topHeaderLine = hasTopStory ? (cleanNote ? `背后的故事：“${cleanNote}”` : '') : '';
    const lines = [topHeaderLine, `${cleanName || '未命名'}:`, ...Object.entries(fields).map(([key, value]) => `  ${key}: ${value}`)];
    const content = lines.filter(line => line !== '').join('\n');
    const hasDirty = Boolean((form.dirtyPaths || []).length);
    return { ...form, name: cleanName, comment, content: hasDirty ? content : (form.sourceContent ?? content),
      sourceContent: form.sourceContent, sourceEntry: form.sourceEntry, fields, dirtyPaths: (form.dirtyPaths || []).slice() };
  }

  function w3ResStudioApplyEntry(domainId, form, entry) {
    if (!entry) return form;
    const opts = typeof getOpts === 'function' ? getOpts() : null;
    const raw = w3ResStudioSource(domainId, entry);
    const sourceContent = typeof raw?.content === 'string' ? raw.content : (entry.sourceContent || entry.body || '');
    const parsedRow = floraMaterialParseW3ResourceEntries([{ ...(raw || entry), comment: raw?.comment || entry.comment || entry.title || entry.name,
      content: sourceContent }]).all[0];
    const eff = parsedRow || entry;
    const parsed = parseStudioYamlFields(phenoStudioStripEntryHeader(sourceContent, entry.name || eff.name || ''));
    const fd = Object.assign({}, parsed.fields, entry.fields || {}, eff.fields || {});
    const isPlant = domainId === 'plant';
    const fresh = w3ResStudioDefaultForm(domainId, form);
    fresh.targetBook = entry._world || entry.world || entry.book || form.targetBook || '';
    fresh.name = entry.name || eff.name || '';
    fresh.sourceContent = sourceContent;
    fresh.sourceEntry = raw || undefined;
    fresh._domain = domainId;
    fresh.imageUrl = studioNormalizeImageUrlInput(eff.imageUrl || entry.imageUrl || fd['图鉴配图'] || fd['配图'] || fd['插图'] || fd['图片'] || '');
    fresh.category = fd[isPlant ? '植物分类' : '材料分类'] || eff.classification || entry.category || '';
    fresh.grade = fd['品质与层级'] || eff.grade || entry.grade || '';
    fresh.refreshMode = fd['刷新模式'] || '';
    fresh.sourceCreature = fd['来源生物'] || eff.sourceCreature || '';
    const rawRegionField = String(fd['出现大区'] || '').trim();
    fresh.allRegions = !rawRegionField || /^全大陆/.test(rawRegionField);
    fresh.regionIds = fresh.allRegions ? [] : (Array.isArray(eff.regionIds) && eff.regionIds.length ? eff.regionIds.slice() : REGIONS.filter(r => rawRegionField.includes(r.shortName) || rawRegionField.includes(r.name)).map(r => r.id));
    fresh.subRegionIds = Array.isArray(eff.subRegionIds) ? eff.subRegionIds.slice() : parseSubRegionTextToIds(fd['出现子区'], opts);
    fresh.subRegionsText = fd['出现子区'] || '';
    fresh.citiesText = fd['出现城市/区域'] || '';
    fresh.terrains = Array.isArray(eff.biomeIds) && eff.biomeIds.length ? eff.biomeIds.map(id => biomeLexResolve(id) || id) : biomeLexScan(fd['出现地貌']);
    fresh.seasonText = fd['时令'] || '全年皆可';
    fresh.periodsText = fd['触发时段'] || '';
    fresh.note = fd['旅人手记'] || fd['背后的故事'] || eff.travelerNote || entry.travelerNote || '';
    fresh.noteLabel = eff.travelerNoteLabel || entry.travelerNoteLabel || (fd['旅人手记'] != null ? '旅人手记' : (fd['背后的故事'] != null ? '背后的故事' : ''));
    fresh.appearance = fd['外观特征'] || eff.summary || entry.summary || '';
    fresh.physicalTraits = fd['物理性状'] || '';
    fresh.acquisition = fd[isPlant ? '获取与生长环境' : '获取与保存方式'] || '';
    fresh.usage = fd['特性与用途'] || '';
    fresh._topStoryHeader = (/^背后的故事\s*[：:].*$/m.exec(sourceContent) || [''])[0];
    const managed = new Set(['名称', isPlant ? '植物分类' : '材料分类', '品质与层级', '刷新模式', '来源生物', '出现大区', '出现子区',
      '出现城市/区域', '出现地貌', '时令', '触发时段', '背后的故事', '旅人手记', fresh.noteLabel, '外观特征', '物理性状',
      isPlant ? '获取与生长环境' : '获取与保存方式', '特性与用途', ...PHENO_RESOURCE_IMAGE_ALIASES]);
    fresh._preservedExtraFields = Object.fromEntries(Object.entries(fd).filter(([key, value]) => !managed.has(key) && value != null && String(value).trim()));
    fresh._hydratedSnapshot = w3ResStudioSnapshot(fresh);
    Object.assign(form, fresh);
    return form;
  }

  function w3ResStudioDiagnostics(domainId, form, preview) {
    const diagnostics = (preview && Array.isArray(preview.diagnostics) ? preview.diagnostics : []).slice();
    if (!String(form.name || '').trim()) diagnostics.push({ code: 'EMPTY_NAME', severity: 'error', line: 1, fieldPath: '名称', message: '请填写条目名称' });
    const image = studioValidateHttpImageUrl(form.imageUrl);
    if (!image.ok) diagnostics.push({ code: 'INVALID_IMAGE_URL', severity: 'error', line: 1, fieldPath: '图鉴配图', message: image.reason });
    return diagnostics;
  }

  function createW3ResourceStudioPlugin(domainId, deps) {
    if (!['plant', 'material'].includes(domainId)) throw new TypeError('Resource studio domain must be plant or material');
    const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;
    const isPlant = domainId === 'plant';
    const label = isPlant ? '植物' : '材料';
    const draftKey = isPlant ? 'devPlantStudioForm' : 'devMaterialStudioForm';
    function ensureDraft() {
      const UI = getUI();
      if (!UI[draftKey]) UI[draftKey] = w3ResStudioDefaultForm(domainId, UI.devForm);
      return UI[draftKey];
    }
    function buildPayload(form, forEval) { return w3ResStudioBuildPayload(domainId, form || ensureDraft(), forEval); }
    function applyEntryToDraft(entry) { return w3ResStudioApplyEntry(domainId, ensureDraft(), entry); }
    function buildSchema() {
      const opts = typeof getOpts === 'function' ? getOpts() : null;
      return [
        { key: 'name', type: 'text', label: `${label}名称`, rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: `data-aw-dev-${isPlant ? 'pl' : 'mat'}-inp="name"` },
        { key: 'category', type: 'text', label: isPlant ? '植物分类' : '材料分类', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'grade', type: 'text', label: '品质与层级', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'imageUrl', type: 'text', label: '图鉴配图外链', placeholder: 'https://…（直链 URL，留空则无配图）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'refreshMode', type: 'select', label: '刷新模式', options: [['', '默认按需伴生'], ['仅图鉴', '仅图鉴']], rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel' },
        ...(!isPlant ? [{ key: 'sourceCreature', type: 'text', label: '来源生物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' }] : []),
        { key: 'regionIds', type: 'region-select', allKey: 'allRegions', allLabel: '全大陆', label: '出现大区（多选）', options: resolveStudioRegionOptions(opts) },
        { key: 'subRegionIds', type: 'multiselect', label: '出现子区', options: resolveStudioSubRegionOptions(opts), rowClass: 'aw-dev-row' },
        { key: 'subRegionsText', type: 'text', label: '子区文本补充', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'citiesText', type: 'text', label: '出现城市/区域', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'terrains', type: 'multiselect', label: '出现地貌（19 类多选）', options: biomeLexTable.map(row => [row.id, row.label]), rowClass: 'aw-dev-row' },
        { key: 'seasonText', type: 'text', label: '时令', placeholder: '全年皆可 / -3月、-4月', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'periodsText', type: 'text', label: '触发时段', placeholder: '清晨、正午、黄昏、夜晚', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp' },
        { key: 'note', type: 'textarea', label: '背后的故事 / 旅人手记', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        { key: 'appearance', type: 'textarea', label: '外观特征', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        ...(!isPlant ? [{ key: 'physicalTraits', type: 'textarea', label: '物理性状', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' }] : []),
        { key: 'acquisition', type: 'textarea', label: isPlant ? '获取与生长环境' : '获取与保存方式', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' },
        { key: 'usage', type: 'textarea', label: '特性与用途', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta' }
      ];
    }
    function renderPreview(previewEl, form, onlyDynamic) {
      const rf = form || ensureDraft();
      if (!previewEl) return;
      const UI = getUI(), opts = getOpts();
      const payload = buildPayload(rf, true);
      const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry(domainId, payload) : { content: payload.content, diagnostics: [], canSave: true };
      const diagnostics = w3ResStudioDiagnostics(domainId, rf, preview);
      const canSave = !diagnostics.some(d => d.severity === 'error');
      const shortGrade = extractShortGradeLabel({ grade: rf.grade }, domainId) || rf.grade || '未定品级';
      const displaySeason = String(rf.seasonText || '全年皆可').replace(/(^|[、,，\s])-(\d{1,2}月)/g, '$1$2');
      const html = `${studioRenderImagePreviewHtml(rf.imageUrl)}
        <div class="aw-chip-row" style="margin:7px 0">
          <span class="aw-tag-pill">${esc(rf.category || (isPlant ? '未分类植物' : '未分类材料'))}</span>
          <span class="aw-tag-pill">${esc(shortGrade)}</span>
          <span class="aw-tag-pill">${esc(rf.refreshMode === '仅图鉴' ? '仅图鉴' : '按需唤醒')}</span>
          <span class="aw-tag-pill">${esc(displaySeason)}</span>
        </div>
        <div class="aw-creature-dossier">${Object.entries(payload.fields || {}).filter(([key]) => !PHENO_RESOURCE_IMAGE_ALIASES.includes(key)).map(([key, value]) => `<section><h4>${esc(key)}</h4><div style="white-space:pre-wrap">${esc(value)}</div></section>`).join('')}</div>
        ${studioRenderRawAndDiagnosticsHtml(preview.title || payload.comment, preview.content || payload.content || '', domainId)}
        ${renderStudioExportedJsonBlock(UI)}`;
      if (onlyDynamic && previewEl.querySelector('[data-aw-w3res-preview="1"]')) previewEl.querySelector('[data-aw-w3res-preview="1"]').innerHTML = html;
      else previewEl.innerHTML = `<div data-aw-w3res-preview="1">${html}</div>`;
      studioBindRawEditorAndDiagnostics({ previewEl, formDiv: previewEl.parentElement, form: rf, domain: domainId, diagnostics, canSave,
        onRawChange: raw => { rf._rawOverrideContent = raw; } });
    }
    function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
      const rf = ensureDraft(), opts = getOpts();
      if (!rf.targetBook && books.length) rf.targetBook = books[0];
      const schema = buildSchema();
      formDiv.innerHTML = `${renderStudioWorldbookSection(rf, books)}${studioRenderFormatBarHtml(rf)}${renderSchemaFormHtml(schema, rf)}<div>
        <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-w3res-save="1">保存${label}到所选世界书</button>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-w3res-reset="1">清空表单</button>
        <span class="aw-note-muted" data-aw-dev-status="1">${esc(rf.statusMsg || '')}</span></div>`;
      renderPreview(previewDiv, rf);
      syncBooksAsync(rf);
      bindStudioWorldbookEvents(formDiv, rf, rebuildStudio);
      studioBindFormatBarEvents(formDiv, rf, () => renderPreview(previewDiv, rf, true));
      bindSchemaFormEvents(formDiv, schema, rf, (_values, changedKey) => {
        if (changedKey === 'imageUrl') { rf.imageUrl = studioNormalizeImageUrlInput(rf.imageUrl); studioMarkDirtyPath(rf, 'fields.图鉴配图'); }
        if (changedKey === 'subRegionsText') rf.subRegionIds = parseSubRegionTextToIds(rf.subRegionsText, opts);
        renderPreview(previewDiv, rf, true);
      });
      const reset = formDiv.querySelector('[data-aw-dev-w3res-reset="1"]');
      if (reset) reset.onclick = ev => { ev.stopPropagation(); getUI()[draftKey] = w3ResStudioDefaultForm(domainId, rf); rebuildStudio(); };
      const save = formDiv.querySelector('[data-aw-dev-w3res-save="1"]');
      if (save) save.onclick = ev => {
        ev.stopPropagation();
        const payload = buildPayload(rf, false), diagnostics = w3ResStudioDiagnostics(domainId, rf, null);
        if (diagnostics.some(d => d.severity === 'error')) { setActiveStatus(formDiv, domainId, diagnostics.find(d => d.severity === 'error').message); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, domainId, '当前环境缺少 authoring.saveEntry 接口'); return; }
        Promise.resolve(opts.api.authoring.saveEntry(domainId, payload)).then(res => {
          if (!res?.ok) { setActiveStatus(formDiv, domainId, res?.error || '保存失败'); return; }
          syncSavedEntryToCodex(domainId, payload.name);
          setActiveStatus(formDiv, domainId, `✓ 已${res.replaced ? '更新' : '新增'}${label} ${res.entryName} -> ${res.bookName || res.book || ''}`);
        }).catch(error => setActiveStatus(formDiv, domainId, `保存失败：${error.message || error}`));
      };
    }
    return { id: domainId, ensureDraft, buildPayload, applyEntryToDraft, renderPreview, mountPane,
      buildExportSpec() { const rf = ensureDraft(); return { domain: domainId, entries: [buildPayload(rf, true)], manifest: null, fileName: rf.name || rf.newBookName }; } };
  }

module.exports = {
  createPhenologyStudioPlugin,
  createW3ResourceStudioPlugin
};
