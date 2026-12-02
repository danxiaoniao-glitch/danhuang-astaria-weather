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

function createPhenologyStudioPlugin(deps) {
  const { getUI, getOpts, syncSavedEntryToCodex, setActiveStatus } = deps;

  function createDefaultPhenologyForm(baseBook) {
    return {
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
      statusMsg: ''
    };
  }

  function ensureDraft() {
    const UI = getUI();
    if (!UI.devPhenologyForm) UI.devPhenologyForm = createDefaultPhenologyForm(UI.devForm);
    if (!UI.devPhenoSimSlots) {
      UI.devPhenoSimSlots = { heat: 52, cold: 30, drought: 25, mana: 55, imbalance: 20 };
    }
    return UI.devPhenologyForm;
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
    return {
      bookMode: pf.bookMode,
      targetBook: pf.targetBook,
      newBookName: pf.newBookName,
      bindGlobal: pf.bindGlobal,
      name: cleanName,
      comment: `[DLC][现象][${cleanName || '未命名现象'}]`,
      fields
    };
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
    return pf;
  }

  const PHENOLOGY_SCHEMA = [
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
    { key: 'severity', type: 'chip-select', label: '维度 5 · 现象烈度（五档）', options: PHENO_STUDIO_SEVERITIES, chipAttr: 'data-aw-dev-p-severity' },
    { key: 'note', type: 'textarea', label: '旅人手记（第一视角见闻，不进正文提示词、仅作图鉴展示）', placeholder: '第一视角旅途见闻（仅在图鉴展示，不进正文提示词）…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="note"' },
    { key: 'scene', type: 'textarea', label: '景象描写', placeholder: '田野、市集或草木呈现的现象风貌…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="scene"' },
    { key: 'hook', type: 'textarea', label: '叙事钩子', placeholder: '旅人或当地居民的反应与行动…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="hook"' }
  ];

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
      const rawV = studioClampNum(slots[id], 0, 120, 0);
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
      const maxStr = req.max === Infinity ? '120+' : String(req.max);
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
      const v = studioClampNum(slots[id], 0, 120, 0);
      return `<div class="aw-dev-sim-row">
        <span>${esc(label)}</span>
        <input type="range" class="aw-slider" min="0" max="120" value="${v}" data-aw-dev-sim-slot="${id}">
        <b class="aw-dev-sim-val" data-aw-dev-sim-val="${id}">${v}</b>
      </div>`;
    }).join('');

    previewEl.innerHTML = `
      <div data-aw-dev-pheno-top="1">${topHtml}</div>
      <div class="aw-dev-sim-box">
        <div class="aw-sec-label" style="margin-bottom:2px">模拟调节五槽蓄压值（拖动滑块实时验算）</div>
        ${simSlidersHtml}
      </div>
      <div data-aw-dev-pheno-bottom="1">${bottomHtml}</div>
    `;

    previewEl.querySelectorAll('[data-aw-dev-sim-slot]').forEach(inp => {
      inp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = inp.getAttribute('data-aw-dev-sim-slot');
        if (k) {
          const nextV = studioClampNum(inp.value, 0, 120, 0);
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

    formDiv.innerHTML = `${renderStudioWorldbookSection(pf, books)}${renderSchemaFormHtml(PHENOLOGY_SCHEMA, pf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">💾 保存现象到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, pf);
    syncBooksAsync(pf);

    bindStudioWorldbookEvents(formDiv, pf, rebuildStudio);
    bindSchemaFormEvents(formDiv, PHENOLOGY_SCHEMA, pf, (_vals, changedKey, meta) => {
      pf.quote = pf.note || '';
      if (changedKey === 'season') {
        pf.seasonCustomText = '';
        const scInp = formDiv.querySelector('[data-aw-dev-p-inp="seasonCustomText"]');
        if (scInp) scInp.value = '';
      }
      if (meta && meta.structural) rebuildStudio();
      else renderPreview(previewDiv, pf);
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
