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

const PHENO_STUDIO_SEASONS = ['初春', '盛夏', '金秋', '寒冬', '全年'];
const PHENO_STUDIO_VALENCES = [
  ['好', '好（祥瑞/宜人）'],
  ['中', '中（时序风物）'],
  ['坏', '坏（灾兆/严酷）']
];
const PHENO_STUDIO_SLOTS = [
  ['heat', '炽暖'],
  ['cold', '严寒'],
  ['drought', '旱燥'],
  ['mana', '魔力'],
  ['imbalance', '生态失衡']
];
const PHENO_STUDIO_STAGES = [
  ['低', '低 [45..64 初显]'],
  ['中', '中 [65..87 盈盛]'],
  ['高', '高 [>=88 宣泄]']
];
const PHENO_STUDIO_SEVERITIES = ['极轻度', '轻度', '中度', '剧烈', '极度剧烈'];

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
      season: '初春',
      valence: '中',
      slotLabel: '魔力',
      stage: '低',
      severity: '中度',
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
    const regionText = (pf.allRegions || !pf.regionIds || !pf.regionIds.length)
      ? '全大陆广域'
      : pf.regionIds.map(id => (REGIONS.find(r => r.id === id) || {}).shortName).filter(Boolean).join('、') || '全大陆广域';
    const fields = {
      '现象性质': pf.valence || '中',
      '显现时机': `${pf.slotLabel || '魔力'}-${pf.stage || '低'}`,
      '现象烈度': pf.severity || '中度',
      '常见地带': regionText,
      '时令': pf.season || '全年',
      '景象': String(pf.scene || '').trim() || (forEval ? '微光浮尘在风口缓缓盘旋，草叶凝出细碎露珠。' : ''),
      '旅途钩子': String(pf.hook || '').trim()
    };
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
    pf.name = entry.name || '';
    const parsed = parseStudioYamlFields(entry.body || entry.content || '');
    const fd = Object.assign({}, parsed.fields, entry.fields || {});
    const valenceMap = { good: '好', neutral: '中', bad: '坏' };
    const severityMap = { trace: '极轻度', light: '轻度', moderate: '中度', severe: '剧烈', extreme: '极度剧烈' };
    const stageMap = { low: '低', mid: '中', high: '高' };
    if (fd['现象性质']) pf.valence = fd['现象性质'];
    else if (entry.rule && valenceMap[entry.rule.valence]) pf.valence = valenceMap[entry.rule.valence];
    else if (entry.category && ['好', '中', '坏'].includes(entry.category)) pf.valence = entry.category;

    if (fd['现象烈度']) pf.severity = fd['现象烈度'];
    else if (entry.rule && severityMap[entry.rule.severity]) pf.severity = severityMap[entry.rule.severity];

    if (fd['时令']) {
      pf.season = PHENO_STUDIO_SEASONS.find(s => fd['时令'].includes(s)) || pf.season;
    } else if (entry.rule && Array.isArray(entry.rule.seasons) && entry.rule.seasons.length === 1) {
      const sMap = ['初春', '盛夏', '金秋', '寒冬'];
      if (sMap[entry.rule.seasons[0]]) pf.season = sMap[entry.rule.seasons[0]];
    }

    if (fd['显现时机']) {
      const slotFound = PHENO_STUDIO_SLOTS.find(([, lbl]) => fd['显现时机'].includes(lbl) || (lbl === '生态失衡' && fd['显现时机'].includes('失衡')));
      if (slotFound) pf.slotLabel = slotFound[1];
      if (fd['显现时机'].includes('高')) pf.stage = '高';
      else if (fd['显现时机'].includes('中')) pf.stage = '中';
      else pf.stage = '低';
    } else if (entry.rule && Array.isArray(entry.rule.slotGates) && entry.rule.slotGates[0]) {
      const gate = entry.rule.slotGates[0];
      const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === gate.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
      if (stageMap[gate.stage]) pf.stage = stageMap[gate.stage];
    } else if (Array.isArray(entry.requirements) && entry.requirements[0]) {
      const req = entry.requirements[0];
      const slotFound = PHENO_STUDIO_SLOTS.find(([sid]) => sid === req.slot);
      if (slotFound) pf.slotLabel = slotFound[1];
      const minVal = Number(req.min || 0);
      pf.stage = minVal >= 88 ? '高' : (minVal >= 65 ? '中' : '低');
    }

    if (fd['景象']) pf.scene = fd['景象'];
    else if (entry.summary) pf.scene = entry.summary;
    if (fd['旅途钩子']) pf.hook = fd['旅途钩子'];
    const regIds = (entry.rule && Array.isArray(entry.rule.regions)) ? entry.rule.regions : [];
    if (!regIds.length) {
      pf.allRegions = true;
      pf.regionIds = [];
    } else {
      pf.allRegions = false;
      pf.regionIds = regIds.slice();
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
      label: '维度 1 · 地域范围（多选）',
      options: REGIONS.map(r => [r.id, r.shortName])
    },
    { key: 'season', type: 'chip-select', label: '维度 2 · 季节时令', options: PHENO_STUDIO_SEASONS, chipAttr: 'data-aw-dev-p-season' },
    { key: 'valence', type: 'chip-select', label: '维度 3 · 现象性质分类', options: PHENO_STUDIO_VALENCES, chipAttr: 'data-aw-dev-p-valence' },
    { key: 'slotLabel', type: 'chip-select', label: '维度 4 · 显现时机（五槽 × 低/中/高）', options: PHENO_STUDIO_SLOTS.map(([, lbl]) => [lbl, lbl]), chipAttr: 'data-aw-dev-p-slot' },
    { key: 'stage', type: 'chip-select', bareChips: true, options: PHENO_STUDIO_STAGES, chipAttr: 'data-aw-dev-p-stage' },
    { key: 'severity', type: 'chip-select', label: '维度 5 · 现象烈度（五档）', options: PHENO_STUDIO_SEVERITIES, chipAttr: 'data-aw-dev-p-severity' },
    { key: 'scene', type: 'textarea', label: '景象描写', placeholder: '田野、市集或草木呈现的现象风貌…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="scene"' },
    { key: 'hook', type: 'textarea', label: '旅途钩子', placeholder: '旅人或当地居民的反应与行动…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-ta', extraAttrs: 'data-aw-dev-p-ta="hook"' }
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
        color: rawV >= 88 ? '#b91c1c' : (rawV >= 65 ? '#d97706' : (rawV >= 45 ? '#2f6f4e' : '#64748b')),
        trend: rawV >= 88 ? '宣泄' : (rawV >= 65 ? '盈盛' : (rawV >= 45 ? '初显' : '静默'))
      };
    });

    const gaugesHtml = renderNDimViewHtml({
      renderer: 'vertical-gauges',
      theme: UI.codexTheme || 'journal',
      panelAttrs: 'data-aw-dev-live-radar="phenology"',
      title: '◎ 现象五槽蓄压推演（45 初显 · 65 盈盛 · 88 宣泄红线）',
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
        <div style="margin-top:4px"><b>提示词预览：</b>${esc(live.cue || '')}</div>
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
    if (!pf.targetBook && books.length) pf.targetBook = books[0];

    formDiv.innerHTML = `${renderStudioWorldbookSection(pf, books)}${renderSchemaFormHtml(PHENOLOGY_SCHEMA, pf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-p-save="1">💾 保存现象到所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-p-reset="1">清空表单</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(pf.statusMsg || '')}</span>
    </div>`;

    renderPreview(previewDiv, pf);
    syncBooksAsync(pf);

    bindStudioWorldbookEvents(formDiv, pf, rebuildStudio);
    bindSchemaFormEvents(formDiv, PHENOLOGY_SCHEMA, pf, (_vals, _key, meta) => {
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
