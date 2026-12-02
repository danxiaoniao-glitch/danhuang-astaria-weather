const { esc } = require('../host/domUtils');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioClampNum,
  parseStudioYamlFields,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents
} = require('./studioShared');
const { REGIONS } = require('../../regions');
const { readLoreDossier } = require('../../loreScanner');
const { readAstariaRuleBlock } = require('../../weatherRuleEngine');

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

function createDefaultPhenologyRuleUi() {
  return {
    slots: {
      heat: { enabled: false, min: 0, max: 45 },
      cold: { enabled: false, min: 0, max: 45 },
      drought: { enabled: false, min: 0, max: 45 },
      mana: { enabled: false, min: 0, max: 45 },
      imbalance: { enabled: false, min: 0, max: 45 }
    },
    weight: ''
  };
}

function createPhenologyStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;

  function ensurePhenologyRuleUi(pf) {
    if (!pf._ruleUi || typeof pf._ruleUi !== 'object') {
      pf._ruleUi = createDefaultPhenologyRuleUi();
    }
    if (!pf._ruleUi.slots || typeof pf._ruleUi.slots !== 'object') {
      pf._ruleUi.slots = createDefaultPhenologyRuleUi().slots;
    }
    PHENO_STUDIO_SLOTS.forEach(([sid]) => {
      const cur = pf._ruleUi.slots[sid];
      if (!cur || typeof cur !== 'object') {
        pf._ruleUi.slots[sid] = { enabled: false, min: 0, max: 45 };
      } else {
        const lo = studioClampNum(cur.min, 0, PHENO_SLOT_MAX - 1, 0);
        const hi = studioClampNum(cur.max, lo + 1, PHENO_SLOT_MAX, 45);
        cur.enabled = Boolean(cur.enabled);
        cur.min = lo;
        cur.max = hi;
      }
    });
    if (pf._ruleUi.weight == null) pf._ruleUi.weight = '';
    if (!pf._preservedRuleBase || typeof pf._preservedRuleBase !== 'object') {
      pf._preservedRuleBase = {};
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
        r.slots[sid] = { enabled: Boolean(enableMatched), min: mainRange[0], max: mainRange[1] };
      } else if (isStableAll) {
        r.slots[sid] = { enabled: Boolean(enableMatched), min: 0, max: sid === 'imbalance' ? 38 : 55 };
      } else if (sid === secId) {
        const secRange = /低谷/.test(sec)
          ? [0, 35]
          : (/温和/.test(sec) ? [25, 65] : [mainRange[0] >= 88 ? 55 : 45, PHENO_SLOT_MAX]);
        r.slots[sid] = { enabled: Boolean(enableMatched), min: secRange[0], max: secRange[1] };
      } else {
        r.slots[sid] = { enabled: false, min: 0, max: 45 };
      }
    });
  }

  function createDefaultPhenologyForm(baseBook) {
    const pf = {
      bookMode: (baseBook && baseBook.bookMode) || 'existing',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚世界现象拓展》',
      bindGlobal: Boolean(baseBook && baseBook.bindGlobal),
      name: '',
      allRegions: true,
      regionIds: [],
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
      _preservedRuleBase: {}
    };
    seedPhenoRuleSlotsFromQuickChips(pf, false);
    return pf;
  }

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devPhenologyForm) UI.devPhenologyForm = createDefaultPhenologyForm(UI.devForm);
    ensurePhenologyRuleUi(UI.devPhenologyForm);
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    return UI.devPhenologyForm;
  }

  function buildPhenologyRule(pf) {
    const r = ensurePhenologyRuleUi(pf);
    const base = (pf._preservedRuleBase && typeof pf._preservedRuleBase === 'object')
      ? Object.assign({}, pf._preservedRuleBase)
      : {};
    delete base.slotGates;
    delete base.weight;

    const slotGates = [];
    PHENO_STUDIO_SLOTS.forEach(([slotId]) => {
      const g = r.slots[slotId];
      if (!g || !g.enabled) return;
      const lo = studioClampNum(g.min, 0, PHENO_SLOT_MAX - 1, 0);
      const hi = studioClampNum(g.max, lo + 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
      if (hi >= PHENO_SLOT_MAX) {
        slotGates.push({
          slot: slotId,
          stage: lo >= 88 ? 'high' : 'custom',
          min: lo
        });
      } else {
        slotGates.push({
          slot: slotId,
          stage: hi <= 45 ? 'low' : (lo >= 88 ? 'high' : 'custom'),
          min: lo,
          max: hi
        });
      }
    });
    if (slotGates.length > 0) {
      base.slotGates = slotGates;
    }

    const rawW = String(r.weight != null ? r.weight : '').trim();
    const numW = rawW === '' ? NaN : Number(rawW);
    if (Number.isFinite(numW) && numW > 0) {
      base.weight = numW;
    }

    return Object.keys(base).length > 0 ? base : undefined;
  }

  function buildPayload(pf, forEval) {
    const cleanName = String(pf.name || '').trim() || (forEval ? '示例现象' : '');
    const subRegsText = String(pf.subRegionsText || '').trim();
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

    const fields = {};
    if (noteText) {
      fields[noteKey] = noteText;
    }
    fields['现象分类'] = valenceNormMap[pf.valence] || pf.valence || '中性';
    fields['显现时机'] = stageLabel;
    fields['现象烈度'] = sevNormMap[pf.severity] || pf.severity || '中度';
    fields['关联趋势'] = trendText;
    fields['适用大区'] = regionText;
    fields['适用子区'] = subRegsText || '适用大区全境';
    fields['时令倾向'] = String(pf.seasonCustomText || pf.season || '全年').trim();
    fields['景象'] = String(pf.scene || '').trim() || (forEval ? '微光浮尘在风口缓缓盘旋，草叶凝出细碎露珠。' : '');
    fields['叙事钩子'] = String(pf.hook || '').trim();
    const out = {
      bookMode: pf.bookMode,
      targetBook: pf.targetBook,
      newBookName: pf.newBookName,
      bindGlobal: pf.bindGlobal,
      name: cleanName,
      comment: `[DLC][现象][${cleanName || '未命名现象'}]`,
      fields
    };
    const ruleObj = buildPhenologyRule(pf);
    if (ruleObj) {
      out.rule = ruleObj;
    }
    return out;
  }

  function applyEntryToDraft(entry) {
    const pf = ensureDraft();
    if (!entry) return pf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) pf.targetBook = srcBook;

    // Reset all entry-specific and optional fields first so no stale values leak across entries
    pf.name = entry.name || '';
    pf.allRegions = true;
    pf.regionIds = [];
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

    const rawBody = entry.body || entry.content || '';
    const dossier = rawBody
      ? readLoreDossier(rawBody, 'phenology', entry.name)
      : { fields: {}, travelerNoteLabel: '', travelerNote: '' };
    const parsed = parseStudioYamlFields(rawBody);
    const fd = Object.assign({}, parsed.fields, dossier.fields || {}, entry.fields || {});
    const valenceMap = { good: '良性', neutral: '中性', bad: '恶性', '好': '良性', '中': '中性', '坏': '恶性' };
    const severityMap = { trace: '极轻度', light: '轻度', moderate: '中度', severe: '剧烈', extreme: '极端剧烈', '极度剧烈': '极端剧烈' };
    const stageMap = { low: '低平稳定', mid: '趋势渐浓', high: '积压爆发', stable: '低平稳定', '低': '低平稳定', '中': '趋势渐浓', '高': '积压爆发' };

    const noteLabel = String(entry.travelerNoteLabel || dossier.travelerNoteLabel || '').trim();
    const rawNote = (entry.travelerNote != null && entry.travelerNote !== '')
      ? entry.travelerNote
      : (dossier.travelerNote
        ? dossier.travelerNote
        : (fd['旅人手记'] != null ? fd['旅人手记'] : (fd['纪要'] != null ? fd['纪要'] : (fd['手记'] != null ? fd['手记'] : ''))));
    pf.travelerNoteLabel = noteLabel;
    pf.noteLabel = noteLabel;
    pf.note = String(rawNote).replace(/^["“]|["”]$/g, '');
    pf.quote = pf.note;

    const rawValence = String(fd['现象分类'] || fd['现象性质'] || entry.categoryLabel || entry.category || '').trim();
    if (rawValence) {
      if (rawValence.includes('好') || rawValence.includes('良')) pf.valence = '良性';
      else if (rawValence.includes('坏') || rawValence.includes('恶')) pf.valence = '恶性';
      else if (rawValence.includes('中')) pf.valence = '中性';
      else pf.valence = valenceMap[rawValence] || rawValence;
    } else if (entry.rule && valenceMap[entry.rule.valence]) {
      pf.valence = valenceMap[entry.rule.valence];
    }

    const rawSeverity = String(fd['现象烈度'] || entry.severityLabel || '').trim();
    if (rawSeverity) {
      pf.severity = (rawSeverity === '极端剧烈' || rawSeverity === '极度剧烈')
        ? '极端剧烈'
        : (PHENO_STUDIO_SEVERITIES.find(s => s === rawSeverity) || severityMap[rawSeverity] || rawSeverity);
    } else if (entry.rule && severityMap[entry.rule.severity]) {
      pf.severity = severityMap[entry.rule.severity];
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
    } else if (entry.rule && Array.isArray(entry.rule.seasons) && entry.rule.seasons.length === 1) {
      const sMap = ['初春', '盛夏', '金秋', '寒冬'];
      if (sMap[entry.rule.seasons[0]]) pf.season = sMap[entry.rule.seasons[0]];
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
    } else if (entry.rule && Array.isArray(entry.rule.slotGates) && entry.rule.slotGates[0]) {
      const gate = entry.rule.slotGates[0];
      const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === gate.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
    } else if (Array.isArray(entry.requirements) && entry.requirements[0]) {
      const req = entry.requirements[0];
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
    } else if (entry.rule && Array.isArray(entry.rule.slotGates) && entry.rule.slotGates[0]) {
      const gate = entry.rule.slotGates[0];
      if (stageMap[gate.stage]) pf.stage = stageMap[gate.stage];
    } else if (Array.isArray(entry.requirements) && entry.requirements[0]) {
      const req = entry.requirements[0];
      const minVal = Number(req.min || 0);
      pf.stage = minVal >= 88 ? '积压爆发' : (minVal >= 45 ? '趋势渐浓' : '低平稳定');
    }

    if (fd['适用子区'] != null) {
      pf.subRegionsText = String(fd['适用子区']).trim();
    }

    if (fd['景象']) pf.scene = fd['景象'];
    else if (entry.summary) pf.scene = entry.summary;
    if (fd['叙事钩子'] != null || fd['旅途钩子'] != null) {
      pf.hook = String(fd['叙事钩子'] != null ? fd['叙事钩子'] : fd['旅途钩子']);
    } else if (entry.hook) {
      pf.hook = String(entry.hook);
    }

    const rawArea = String(fd['适用大区'] || fd['常见地带'] || fd['显现地带'] || '').trim();
    const ruleRegs = (entry.rule && Array.isArray(entry.rule.regions)) ? entry.rule.regions : [];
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

    // Step 2 (Highest Priority): explicit <%# astaria-phenology-rules:v1 %> rule block
    const rawFullContent = (entry.rawEntry && entry.rawEntry.content) || entry.content || entry.body || '';
    const explicitRule = (entry.explicitRule && typeof entry.explicitRule === 'object')
      ? entry.explicitRule
      : (readAstariaRuleBlock(rawFullContent, 'phenology-rules') || {});
    const preservedBase = {};
    Object.keys(explicitRule).forEach(k => {
      if (k !== 'slotGates' && k !== 'weight') {
        preservedBase[k] = explicitRule[k];
      }
    });
    pf._preservedRuleBase = preservedBase;

    if (Array.isArray(explicitRule.slotGates) && explicitRule.slotGates.length > 0) {
      PHENO_STUDIO_SLOTS.forEach(([sid]) => {
        pf._ruleUi.slots[sid].enabled = false;
      });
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
        const rawMax = g.max != null ? g.max : defPair[1];
        const hi = (!Number.isFinite(Number(rawMax)) || Number(rawMax) >= PHENO_SLOT_MAX)
          ? PHENO_SLOT_MAX
          : studioClampNum(rawMax, lo + 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
        pf._ruleUi.slots[g.slot] = { enabled: true, min: lo, max: hi };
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

    return pf;
  }

  const PHENOLOGY_UPPER_SCHEMA = [
    { key: 'name', type: 'text', label: '现象名称', placeholder: '如：霜叶初凝', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="name"' },
    {
      type: 'region-select',
      key: 'regionIds',
      allKey: 'allRegions',
      allLabel: '全大陆',
      allAttrs: 'data-aw-dev-p-all-regions="1"',
      chipAttr: 'data-aw-dev-p-region',
      label: '维度 1 · 适用大区（多选）',
      options: REGIONS.map(r => [r.id, r.shortName])
    },
    { key: 'subRegionsText', type: 'text', label: '适用子区（可选，留空默认为适用大区全境）', placeholder: '适用大区全境 / 指定子区（如：烬骨谷与炽岭火山带）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="subRegionsText"' },
    { key: 'season', type: 'chip-select', label: '维度 2 · 时令倾向（快捷点选或下方补充完整表述）', options: PHENO_STUDIO_SEASONS, chipAttr: 'data-aw-dev-p-season' },
    { key: 'seasonCustomText', type: 'text', hideLabel: true, placeholder: '可选完整时令倾向（如：全年（尤以4月、10月最盛），留空则使用上方所选时令）', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-p-inp="seasonCustomText"' },
    { key: 'valence', type: 'chip-select', label: '维度 3 · 现象分类（良性 / 中性 / 恶性）', options: PHENO_STUDIO_VALENCES, chipAttr: 'data-aw-dev-p-valence' },
    { key: 'slotLabel', type: 'chip-select', label: '维度 4 · 显现时机与关联趋势（主趋势五槽 × 三阶时机）', options: PHENO_STUDIO_SLOTS.map(([, lbl]) => [lbl, lbl]), chipAttr: 'data-aw-dev-p-slot' },
    { key: 'stage', type: 'chip-select', bareChips: true, options: PHENO_STUDIO_STAGES, chipAttr: 'data-aw-dev-p-stage' },
    { key: 'secondaryTrend', type: 'chip-select', label: '副趋势（可选，组合多槽或其余四槽平稳条件）', options: PHENO_STUDIO_SECONDARY_TRENDS, chipAttr: 'data-aw-dev-p-sectrend' },
    { key: 'severity', type: 'chip-select', label: '维度 5 · 现象烈度（五档）', options: PHENO_STUDIO_SEVERITIES, chipAttr: 'data-aw-dev-p-severity' }
  ];

  const PHENOLOGY_LOWER_SCHEMA = [
    { key: 'note', type: 'textarea', label: '旅人手记（第一视角见闻，不进正文提示词、仅作图鉴展示）', placeholder: '第一视角旅途见闻（仅在图鉴展示，不进正文提示词）…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="note"' },
    { key: 'scene', type: 'textarea', label: '景象描写', placeholder: '田野、市集或草木呈现的现象风貌…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="scene"' },
    { key: 'hook', type: 'textarea', label: '叙事钩子', placeholder: '旅人或当地居民的反应与行动…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="hook"' }
  ];

  const PHENOLOGY_SCHEMA = [...PHENOLOGY_UPPER_SCHEMA, ...PHENOLOGY_LOWER_SCHEMA];

  function formatGateRangeLabel(slotLabel, g, enabledCount) {
    if (g && g.enabled) {
      return g.max >= PHENO_SLOT_MAX
        ? `${slotLabel} [${g.min}..${PHENO_SLOT_MAX}+)`
        : `${slotLabel} [${g.min}..${g.max})`;
    }
    return `${slotLabel} ${enabledCount > 0 ? '[不限]' : '[随上方]'}`;
  }

  function renderPhenologyRuleBoxHtml(pf, UI) {
    const r = ensurePhenologyRuleUi(pf);
    const enabledCount = countEnabledRuleSlots(pf);
    const isOpen = UI.devPhenoRuleBoxOpen !== false;
    const modeText = enabledCount > 0
      ? `⚡ 已启用 ${enabledCount} 槽精确门控（未勾选槽位视为「不限 0..∞」）`
      : '当前未启用显式槽位覆盖（默认按上方维度 4 快捷档解析）';
    const curSeverityDefaultWeight = PHENO_DEFAULT_WEIGHT_BY_SEVERITY[pf.severity] ?? 0.75;

    const rowsHtml = PHENO_STUDIO_SLOTS.map(([slotId, slotLabel]) => {
      const g = r.slots[slotId] || { enabled: false, min: 0, max: 45 };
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

    return `<details class="aw-dev-rule-box" data-aw-dev-p-rulebox="1"${isOpen ? ' open' : ''}>
      <summary>⚙ 显式五槽门控与单卡权重（实时同步写入 &lt;%# astaria-phenology-rules:v1 %&gt;）</summary>
      <div class="aw-dev-rule-body">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <span class="aw-note-muted" data-aw-dev-p-rule-mode="1">${esc(modeText)}</span>
          <div class="aw-chip-row">
            <button type="button" class="aw-chip" data-aw-dev-p-seed-gates="1">⇄ 按上方快捷档带入初值</button>
            <button type="button" class="aw-chip" data-aw-dev-p-clear-gates="1">↺ 清空显式门控</button>
          </div>
        </div>
        <div class="aw-dev-range-grid" data-aw-dev-p-gate-grid="1">${rowsHtml}</div>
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
        ? `⚡ 已启用 ${enabledCount} 槽精确门控（未勾选槽位视为「不限 0..∞」）`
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
  }

  function bindPhenologyRuleBoxEvents(formDiv, previewDiv, pf) {
    if (!formDiv || typeof formDiv.querySelector !== 'function') return;
    const UI = getUI();
    const r = ensurePhenologyRuleUi(pf);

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
        seedPhenoRuleSlotsFromQuickChips(pf, true);
        syncPhenoRuleBoxDom(formDiv, pf, null);
        renderPreview(previewDiv, pf, true);
      };
    }

    const clearBtn = formDiv.querySelector('[data-aw-dev-p-clear-gates="1"]');
    if (clearBtn) {
      clearBtn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        seedPhenoRuleSlotsFromQuickChips(pf, false);
        r.weight = '';
        syncPhenoRuleBoxDom(formDiv, pf, null);
        renderPreview(previewDiv, pf, true);
      };
    }

    PHENO_STUDIO_SLOTS.forEach(([slotId]) => {
      const g = r.slots[slotId];
      const flagEl = formDiv.querySelector(`[data-aw-dev-p-gate-flag="${slotId}"]`);
      if (flagEl) {
        flagEl.onchange = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          g.enabled = Boolean(flagEl.checked);
          syncPhenoRuleBoxDom(formDiv, pf, flagEl);
          renderPreview(previewDiv, pf, true);
        };
      }

      const handleMinChange = (ctrl, rawVal) => {
        const v = studioClampNum(rawVal, 0, PHENO_SLOT_MAX - 1, 0);
        g.enabled = true;
        g.min = v;
        if (g.max <= g.min) g.max = Math.min(PHENO_SLOT_MAX, g.min + 1);
        syncPhenoRuleBoxDom(formDiv, pf, ctrl);
        renderPreview(previewDiv, pf, true);
      };

      const handleMaxChange = (ctrl, rawVal) => {
        const v = studioClampNum(rawVal, 1, PHENO_SLOT_MAX, PHENO_SLOT_MAX);
        g.enabled = true;
        g.max = v;
        if (g.min >= g.max) g.min = Math.max(0, g.max - 1);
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
        r.weight = String(wInp.value != null ? wInp.value : '').trim();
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
    const slots = UI.devPhenoSimSlots;
    const payload = buildPayload(pf, true);
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('phenology', payload) : { title: payload.comment, content: '' };

    let live = null;
    if (opts.api?.authoring?.evaluateDraftLive) {
      try { live = opts.api.authoring.evaluateDraftLive('phenology', payload, { slots }); } catch (e) { live = null; }
    }

    const reqSlots = new Set(((live && live.requirements) || []).map(r => r.slot));
    const gaugeDims = PHENO_STUDIO_SLOTS.map(([id, label]) => {
      const rawV = studioClampNum(slots[id], 0, PHENO_SLOT_MAX, 0);
      return {
        id,
        label,
        value: Math.min(100, rawV),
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
      const maxStr = (req.max === Infinity || req.max >= PHENO_SLOT_MAX) ? `${PHENO_SLOT_MAX}+` : String(req.max);
      return `<span class="aw-lore-chip" style="color:${req.met ? '#2f6f4e' : '#b45309'}">${req.met ? '✓' : '✕'} ${esc(slotName)} ${req.value} ∈ [${req.min}..${maxStr})</span>`;
    }).join('');

    const topHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:12px">现象五槽实时激活沙盘</b>
        <span class="aw-dev-active-badge ${isActive ? 'is-active' : ''}" data-aw-dev-pheno-active="${isActive ? '1' : '0'}">${isActive ? '✓ 当前槽位下已亮起激活' : '○ 当前槽位未达触发门槛'}</span>
      </div>
      ${gaugesHtml}
    `;

    const bottomHtml = `
      ${live ? `<div class="aw-lore-sec" style="border-style:solid;padding:7px 9px;font-size:11px;margin-bottom:8px">
        <div class="aw-chip-row" style="margin-bottom:5px">${reqsHtml}</div>
        <div class="aw-note-muted">基础权重：<b>${esc(String(live.baseWeight ?? ''))}</b> ｜ 产出标签：<b>${esc((live.worldTags || []).join(', '))}</b> ｜ 环境契合：<b>${live.siteMatches ? '✓ 满足' : '✕ 未满'}</b></div>
        <div style="margin-top:4px;white-space:pre-wrap"><b>提示词预览：</b>${esc(live.cue || '')}</div>
      </div>` : ''}
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || '')}</div></div>
      ${renderStudioExportedJsonBlock(UI)}
    `;

    const topZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-top="1"]') : null;
    const bottomZone = onlyDynamic && previewEl.querySelector ? previewEl.querySelector('[data-aw-dev-pheno-bottom="1"]') : null;
    if (topZone && bottomZone) {
      topZone.innerHTML = topHtml;
      bottomZone.innerHTML = bottomHtml;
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
        <div class="aw-sec-label" style="margin-bottom:2px">模拟调节五槽蓄压值（0..155 拖动滑块实时验算）</div>
        ${simSlidersHtml}
      </div>
      <div data-aw-dev-pheno-bottom="1">${bottomHtml}</div>
    `;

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
  }

  function mountPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const opts = getOpts();
    const pf = ensureDraft();
    if (!pf.note && pf.quote) pf.note = pf.quote;
    if (!pf.targetBook && books.length) pf.targetBook = books[0];

    formDiv.innerHTML = `${renderStudioWorldbookSection(pf, books)}${renderSchemaFormHtml(PHENOLOGY_UPPER_SCHEMA, pf)}${renderPhenologyRuleBoxHtml(pf, UI)}${renderSchemaFormHtml(PHENOLOGY_LOWER_SCHEMA, pf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">💾 保存现象到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, pf);
    syncBooksAsync(pf);

    bindStudioWorldbookEvents(formDiv, pf, rebuildStudio);
    bindPhenologyRuleBoxEvents(formDiv, previewDiv, pf);
    bindSchemaFormEvents(formDiv, PHENOLOGY_SCHEMA, pf, (_vals, changedKey, meta) => {
      pf.quote = pf.note || '';
      if (changedKey === 'season') {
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
        Promise.resolve(opts.api.authoring.saveEntry('phenology', payload)).then(res => {
          if (!res || !res.ok) { setActiveStatus(formDiv, 'phenology', (res && res.error) || '写入失败'); return; }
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

module.exports = {
  createPhenologyStudioPlugin
};
