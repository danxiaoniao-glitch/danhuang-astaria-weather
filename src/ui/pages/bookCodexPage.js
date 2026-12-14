const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');

function bookFormatRichTextHtml(raw) {
  return esc(String(raw == null ? '' : raw).trim()).replace(/\r?\n/g, '<br>');
}
const {
  awLoreCachedDomainCodex,
  renderCodexDetailCard
} = require('../units/loreArticleUnit');
const {
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate
} = require('../units/directorySortUnit');

const BOOK_MACRO_CATEGORIES = Object.freeze([
  '历史地理',
  '宗教哲学',
  '文学民俗',
  '自然百工',
  '超凡武学',
  '秘闻禁书'
]);

const BOOK_INFO_TIERS = Object.freeze([
  '公开',
  '流通',
  '典藏',
  '孤本',
  '失传'
]);

const BOOK_INFO_TIER_RANK = Object.freeze({
  '公开': 1,
  '流通': 2,
  '典藏': 3,
  '孤本': 4,
  '失传': 5
});

function bookCleanList(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    const val = String(raw == null ? '' : raw).trim();
    if (!val || /^(?:无|none|null|undefined|-|—)$/i.test(val)) continue;
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function bookResolveOccultEnabled(codex, api, opts) {
  if (codex && typeof codex.occultEnabled === 'boolean') {
    return codex.occultEnabled;
  }
  const prefs = api && api.store && typeof api.store.getPrefs === 'function' ? api.store.getPrefs() : null;
  if (prefs && typeof prefs.occultSystemEnabled === 'boolean') return prefs.occultSystemEnabled;
  if (opts && typeof opts.getOccultSystemEnabled === 'function') {
    return Boolean(opts.getOccultSystemEnabled());
  }
  return false;
}

function bookEntryKey(entry, fallbackIdx = 0) {
  if (!entry || typeof entry !== 'object') return `book_${fallbackIdx}`;
  return String(entry.id || entry.codexId || entry.name || `book_${fallbackIdx}`);
}

function bookFormatId(entry, fallbackIdx = 0) {
  const raw = String((entry && entry.id) || '').trim();
  if (raw) return raw.padStart(3, '0');
  return String(fallbackIdx + 1).padStart(3, '0');
}

function bookSplitCategoryParts(entry) {
  const rawCat = String((entry && entry.category) || '').trim();
  const macroRaw = String((entry && entry.macroCategory) || '').trim();
  const subRaw = String((entry && entry.subCategory) || '').trim();
  if (macroRaw) {
    return {
      macroCategory: macroRaw,
      subCategory: subRaw || (rawCat.includes('-') ? rawCat.split('-').slice(1).join('-').trim() : '')
    };
  }
  if (rawCat.includes('-')) {
    const [m, ...rest] = rawCat.split('-');
    return {
      macroCategory: m.trim() || '未分类',
      subCategory: subRaw || rest.join('-').trim()
    };
  }
  return {
    macroCategory: rawCat || '未分类',
    subCategory: subRaw
  };
}

function bookBuildGeoScopeSectionHtml(entry) {
  const regions = bookCleanList(entry && entry.regions);
  const subRegions = bookCleanList(entry && entry.subRegions);
  const places = bookCleanList(entry && entry.places);
  const biomes = bookCleanList(entry && entry.biomes);
  const geoScope = (entry && entry.geoScope && typeof entry.geoScope === 'object') ? entry.geoScope : {};

  if (!regions.length && !subRegions.length && !places.length && !biomes.length) {
    return '';
  }

  const hasFullContinent = regions.some(r => /^全大陆/.test(r))
    || Boolean(geoScope.unrestricted)
    || regions.length >= 13;

  const summarizeList = (list, maxCount = 2) => {
    if (!list.length) return '';
    if (list.length <= maxCount) return list.join('、');
    return `${list.slice(0, maxCount).join('、')}等 ${list.length} 处`;
  };

  const summarySegments = [];
  if (hasFullContinent) {
    const highlightTerms = places.length
      ? summarizeList(places, 2)
      : (subRegions.length ? summarizeList(subRegions, 2) : '');
    summarySegments.push(highlightTerms ? `流通范围：全大陆（重点：${highlightTerms}）` : '流通范围：全大陆广域');
  } else {
    const regText = regions.length ? summarizeList(regions, 3) : '';
    const subText = subRegions.length ? summarizeList(subRegions, 2) : '';
    const placeText = places.length ? summarizeList(places, 2) : '';
    const geoLead = [regText, subText, placeText].filter(Boolean).join(' · ');
    if (geoLead) summarySegments.push(`流通范围：${geoLead}`);
  }
  if (biomes.length) {
    summarySegments.push(`地貌：${summarizeList(biomes, 3)}`);
  }

  const summaryLine = summarySegments.join(' · ') || '流通范围：详见展开项';

  const countParts = [];
  if (regions.length) countParts.push(`大区 ${regions.length}`);
  if (subRegions.length) countParts.push(`子区 ${subRegions.length}`);
  if (places.length) countParts.push(`城市/区域 ${places.length}`);
  if (biomes.length) countParts.push(`地貌 ${biomes.length}`);
  const countBadgeText = countParts.length ? `（${countParts.join(' · ')}）` : '';

  const renderChipRow = (items, kindAttr) => items
    .map(item => `<span class="aw-lore-chip" data-aw-book-geo-chip="${esc(kindAttr)}">${esc(item)}</span>`)
    .join('');

  const detailRows = [];
  if (regions.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="regions"><span class="aw-lore-k"><span class="aw-lore-chip">出现大区</span></span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${renderChipRow(regions, 'region')}</span></span></div>`
    );
  }
  if (subRegions.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="subRegions"><span class="aw-lore-k"><span class="aw-lore-chip">出现子区</span></span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${renderChipRow(subRegions, 'subRegion')}</span></span></div>`
    );
  }
  if (places.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="places"><span class="aw-lore-k"><span class="aw-lore-chip">出现城市/区域</span></span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${renderChipRow(places, 'place')}</span></span></div>`
    );
  }
  if (biomes.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="biomes"><span class="aw-lore-k"><span class="aw-lore-chip">出现地貌</span></span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${renderChipRow(biomes, 'biome')}</span></span></div>`
    );
  }

  return `<div class="aw-book-geo-wrap" data-aw-book-geo="1">
    <div class="aw-lore-sec aw-resource-compact-summary" data-aw-book-geo-summary="1">${esc(summaryLine)}</div>
    <details class="aw-lore-details aw-resource-geo-details aw-book-geo-details" data-aw-book-geo-details="1">
      <summary>展开流通地域与刊发范围${esc(countBadgeText)}</summary>
      <div class="aw-lore-table aw-book-geo-table">
        ${detailRows.join('')}
      </div>
    </details>
  </div>`;
}

function bookBuildBindingsSectionHtml(entry) {
  const bindings = Array.isArray(entry && entry.bindings)
    ? entry.bindings.filter(b => b && (b.name || b.quality))
    : [];
  const appearanceMap = (entry && entry.bindingAppearances && typeof entry.bindingAppearances === 'object')
    ? entry.bindingAppearances
    : {};
  const rawAppearance = String((entry && entry.appearance) || '').trim();
  const mapKeys = Object.keys(appearanceMap).filter(k => String(appearanceMap[k] || '').trim());

  if (!bindings.length && !mapKeys.length && !rawAppearance) {
    return '';
  }

  const pairs = [];
  const usedMapKeys = new Set();

  for (const b of bindings) {
    const bName = String(b.name || '').trim() || '常规装帧';
    const bQuality = String(b.quality || '').trim() || '普通';
    let desc = '';
    if (Object.prototype.hasOwnProperty.call(appearanceMap, bName)) {
      desc = String(appearanceMap[bName] || '').trim();
      usedMapKeys.add(bName);
    }
    pairs.push({ name: bName, quality: bQuality, desc });
  }

  for (const extraKey of mapKeys) {
    if (usedMapKeys.has(extraKey)) continue;
    pairs.push({
      name: extraKey,
      quality: '',
      desc: String(appearanceMap[extraKey] || '').trim()
    });
  }

  const isMultiVersion = pairs.length > 1 || mapKeys.length > 1;

  if (isMultiVersion) {
    const itemsHtml = pairs.map((pair, idx) => {
      const descText = pair.desc || (idx === 0 ? rawAppearance : '');
      return `<div class="aw-book-binding-card aw-book-binding-pair" data-aw-book-binding="${esc(pair.name)}" data-aw-book-binding-pair="${esc(pair.name)}" data-aw-book-binding-quality="${esc(pair.quality || '')}">
        <div class="aw-book-binding-head">
          <span class="aw-lore-chip aw-book-binding-name">${esc(pair.name)}</span>
          ${pair.quality ? `<span class="aw-tag-pill aw-book-quality-pill" data-aw-book-quality="${esc(pair.quality)}">${esc(pair.quality)}</span>` : ''}
        </div>
        ${descText ? `<div class="aw-lore-txt aw-book-binding-desc">${bookFormatRichTextHtml(descText)}</div>` : ''}
      </div>`;
    }).join('');

    return `<div class="aw-lore-sec aw-book-bindings-sec" data-aw-book-sec="bindings" data-aw-book-bindings="multi">
      <div class="aw-lore-h">装帧版本与外观特征 <span class="aw-note-muted" style="font-weight:400;font-size:calc(11px * var(--aw-font-scale, 1))">（共 ${pairs.length} 档版本）</span></div>
      <div class="aw-book-bindings-list aw-book-binding-list">
        ${itemsHtml}
      </div>
    </div>`;
  }

  const singlePair = pairs[0] || { name: '', quality: '', desc: rawAppearance };
  const singleDesc = singlePair.desc || rawAppearance;

  return `<div class="aw-lore-sec aw-book-bindings-sec" data-aw-book-sec="bindings" data-aw-book-bindings="single">
    <div class="aw-lore-h">装帧与外观特征</div>
    <div class="aw-book-binding-card aw-book-binding-single" data-aw-book-binding="${esc(singlePair.name || '常规装帧')}" data-aw-book-binding-quality="${esc(singlePair.quality || '')}">
      ${(singlePair.name || singlePair.quality) ? `<div class="aw-book-binding-head">
        ${singlePair.name ? `<span class="aw-lore-chip aw-book-binding-name">${esc(singlePair.name)}</span>` : ''}
        ${singlePair.quality ? `<span class="aw-tag-pill aw-book-quality-pill" data-aw-book-quality="${esc(singlePair.quality)}">${esc(singlePair.quality)}</span>` : ''}
      </div>` : ''}
      ${singleDesc ? `<div class="aw-lore-txt aw-book-binding-desc">${bookFormatRichTextHtml(singleDesc)}</div>` : ''}
    </div>
  </div>`;
}

function bookBuildCoreDefinitionSectionHtml(entry) {
  const coreDef = String((entry && entry.coreDefinition) || '').trim();
  const pubSum = String((entry && entry.publicSummary) || '').trim();
  const hidSum = String((entry && entry.hiddenSummary) || '').trim();

  if (!coreDef && !pubSum && !hidSum) return '';

  const hasDualLayers = Boolean(hidSum && pubSum && hidSum !== pubSum);

  if (hasDualLayers) {
    return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="dual">
      <div class="aw-lore-h">核心定义</div>
      <div class="aw-book-def-layers aw-book-core-layers" data-aw-book-core-layers="dual">
        <div class="aw-book-def-layer aw-book-core-layer" data-aw-book-def="public" data-aw-book-core-layer="public">
          <span class="aw-lore-chip aw-book-layer-chip">表层记述</span>
          <div class="aw-lore-txt">${bookFormatRichTextHtml(pubSum)}</div>
        </div>
        <div class="aw-book-def-layer aw-book-def-hidden aw-book-core-layer" data-aw-book-def="hidden" data-aw-book-core-layer="hidden">
          <span class="aw-lore-chip aw-book-layer-chip aw-book-layer-chip--hidden">暗层真意</span>
          <div class="aw-lore-txt">${bookFormatRichTextHtml(hidSum)}</div>
        </div>
      </div>
    </div>`;
  }

  return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="single">
    <div class="aw-lore-h">核心定义</div>
    <div class="aw-lore-txt" data-aw-book-def="public">${bookFormatRichTextHtml(coreDef || pubSum || hidSum)}</div>
  </div>`;
}

function bookBuildChaptersSectionHtml(entry) {
  const chapters = Array.isArray(entry && entry.chapters)
    ? entry.chapters.filter(ch => ch && (ch.title || ch.text))
    : [];
  if (!chapters.length) return '';

  const itemsHtml = chapters.map((ch, idx) => {
    const title = String(ch.title || '').trim() || `第 ${idx + 1} 节`;
    const text = String(ch.text || '').trim();
    return `<div class="aw-creature-child aw-book-chapter-item" data-aw-book-chapter="${idx}">
      <span class="aw-lore-chip aw-creature-child-name">${esc(title)}</span>
      ${text ? `<div class="aw-lore-txt">${bookFormatRichTextHtml(text)}</div>` : ''}
    </div>`;
  }).join('');

  return `<div class="aw-lore-sec aw-book-chapters-sec" data-aw-book-sec="chapters">
    <div class="aw-lore-h">正文章节 <span class="aw-note-muted" style="font-weight:400;font-size:calc(11px * var(--aw-font-scale, 1))">（共 ${chapters.length} 节）</span></div>
    <div class="aw-creature-items aw-book-chapters-list">
      ${itemsHtml}
    </div>
  </div>`;
}

function renderBookDossierParts(entry, options = {}) {
  const occultEnabled = Boolean(options.occultEnabled);
  const formattedId = bookFormatId(entry);
  const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
  const infoTier = String((entry && entry.infoTier) || '公开').trim() || '公开';
  const refreshMode = String((entry && entry.refreshMode) || '按需唤醒').trim() || '按需唤醒';
  const publishSchedule = String((entry && entry.publishSchedule) || '').trim();
  const isPeriodical = Boolean((entry && entry.isPeriodical) || (publishSchedule && !/^(?:不适用|无|none)$/i.test(publishSchedule)));
  const isPublishedToday = Boolean(entry && entry.isPublishedToday);

  const emblemHtml = `<div class="aw-cd-emblem-frame aw-book-emblem-frame" data-aw-book-emblem="1" aria-hidden="true">
    <div class="aw-cd-emblem-ring aw-book-emblem-glyph aw-book-emblem-ring">${renderUiIcon('book_tome', { size: 22, className: 'aw-cd-emblem-svg' })}</div>
    <div class="aw-book-emblem-meta">
      <span class="aw-book-emblem-title aw-cd-emblem-label">${esc(macroCategory)}${subCategory ? ` · ${esc(subCategory)}` : ''}</span>
      <span class="aw-book-emblem-sub">典藏编号 #${esc(formattedId)} · 分级：${esc(infoTier)}${isPeriodical && publishSchedule ? ` · 刊期：${esc(publishSchedule)}` : ''}</span>
    </div>
  </div>`;

  const headerPills = [
    `<span class="aw-tag-pill aw-book-cat-pill" data-aw-book-pill="category">${esc(macroCategory)}${subCategory ? ` · ${esc(subCategory)}` : ''}</span>`,
    `<span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span>`,
    `<span class="aw-tag-pill" data-aw-book-pill="refreshMode">${esc(refreshMode)}</span>`
  ];
  if (isPeriodical && publishSchedule) {
    headerPills.push(`<span class="aw-tag-pill aw-book-schedule-pill" data-aw-book-pill="publishSchedule">更新日：${esc(publishSchedule)}</span>`);
  }
  if (isPublishedToday) {
    headerPills.push('<span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>');
  }

  const aliases = bookCleanList(entry && entry.aliases);
  const relatedTerms = bookCleanList(entry && entry.relatedTerms);
  const metaRows = [
    `<div class="aw-lore-tr"><span class="aw-lore-k">典藏编号</span><span class="aw-lore-v">#${esc(formattedId)}</span></div>`,
    `<div class="aw-lore-tr"><span class="aw-lore-k">书籍分类</span><span class="aw-lore-v">${esc(macroCategory)}${subCategory ? ` · ${esc(subCategory)}` : ''}</span></div>`,
    `<div class="aw-lore-tr"><span class="aw-lore-k">信息分级</span><span class="aw-lore-v"><span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span></span></div>`
  ];
  if (aliases.length) {
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="aliases"><span class="aw-lore-k">外号 / 俗称</span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${aliases.map(a => `<span class="aw-lore-chip">${esc(a)}</span>`).join('')}</span></span></div>`
    );
  }
  if (relatedTerms.length) {
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="relatedTerms"><span class="aw-lore-k">关联词条</span><span class="aw-lore-v"><span class="aw-chip-row aw-book-chip-wrap">${relatedTerms.map(t => `<span class="aw-lore-chip">${esc(t)}</span>`).join('')}</span></span></div>`
    );
  }
  if (isPeriodical && publishSchedule) {
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="publishSchedule"><span class="aw-lore-k">期刊更新日</span><span class="aw-lore-v">${esc(publishSchedule)}${isPublishedToday ? ' <span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>' : ''}</span></div>`
    );
  }
  if (entry && entry.rarityWeight != null && Number.isFinite(Number(entry.rarityWeight))) {
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="rarityWeight"><span class="aw-lore-k">唤醒权重</span><span class="aw-lore-v">${esc(String(entry.rarityWeight))}</span></div>`
    );
  }

  const geoSectionHtml = bookBuildGeoScopeSectionHtml(entry);
  const metaHtml = `<div class="aw-lore-meta aw-book-meta-box" data-aw-book-sec="meta">
    <div class="aw-lore-table aw-book-meta-table">
      ${metaRows.join('')}
    </div>
    ${geoSectionHtml}
  </div>`;

  const backstory = String((entry && entry.backstory) || '').trim();
  const quoteHtml = backstory
    ? `<div class="aw-lore-quote aw-book-backstory" data-aw-book-sec="backstory"><b>背后的故事：</b>${bookFormatRichTextHtml(backstory)}</div>`
    : '';

  const coreDefHtml = bookBuildCoreDefinitionSectionHtml(entry);
  const bindingsHtml = bookBuildBindingsSectionHtml(entry);
  const chaptersHtml = bookBuildChaptersSectionHtml(entry);

  const readingGain = String((entry && entry.readingGain) || '').trim();
  const readingGainHtml = (readingGain && !/^(?:无|none|null|-|—)$/i.test(readingGain))
    ? `<div class="aw-lore-sec aw-book-reading-gain" data-aw-book-sec="readingGain" data-aw-book-gain="1">
        <div class="aw-lore-h">阅读收获</div>
        <div class="aw-lore-txt">${bookFormatRichTextHtml(readingGain)}</div>
      </div>`
    : '';

  const rawOccultNote = String((entry && entry.occultNote) || '').trim();
  const hasValidOccultNote = Boolean(rawOccultNote && !/^(?:无|none|null|-|—)$/i.test(rawOccultNote));
  const occultHtml = (occultEnabled && hasValidOccultNote)
    ? `<div class="aw-lore-sec aw-book-occult-sec" data-aw-book-sec="occultNote" data-aw-book-occult="1">
        <div class="aw-lore-h">性质与神秘学定性</div>
        <div class="aw-lore-txt">${bookFormatRichTextHtml(rawOccultNote)}</div>
      </div>`
    : '';

  const dossierHtml = `<article class="aw-cd-article aw-book-article" data-aw-book-article="${esc(formattedId)}">
    ${quoteHtml}
    ${metaHtml}
    <div class="aw-book-dossier">
      ${coreDefHtml}
      ${bindingsHtml}
      ${chaptersHtml}
      ${readingGainHtml}
      ${occultHtml}
    </div>
  </article>`;

  return {
    formattedId,
    infoTier,
    emblemHtml,
    tagPillsHtml: headerPills.join(''),
    dossierHtml
  };
}

function renderBookDetailHtml(entry, options = {}) {
  if (!entry || typeof entry !== 'object') {
    return '<div class="aw-note-muted">未找到该书籍词条。</div>';
  }
  const parts = renderBookDossierParts(entry, options);
  const titleText = entry.name || '未命名书籍';
  return renderCodexDetailCard({
    titleHtml: `<div class="aw-card-title">${esc(titleText)}</div>`,
    tagPillsHtml: parts.tagPillsHtml,
    illustrationHtml: parts.emblemHtml,
    dossierHtml: parts.dossierHtml,
    hookSpec: { mode: 'hidden' },
    rootClass: 'aw-book-detail-card',
    rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}"`
  });
}

function createBookCodexPage(_ctx) {
  return {
    id: 'book',
    label: '书籍',
    title: '书籍图鉴',
    order: 45,
    isVisible: () => true,
    initialState: () => ({
      search: '',
      selectedId: '',
      filterValues: { category: 'all', infoTier: 'all', periodical: 'all' },
      collapsedGroups: []
    }),
    onOpenTerm: (termName, pageState, openCtx) => {
      const target = String(termName || '').trim();
      if (!target || !pageState) return;
      const api = (openCtx && openCtx.opts && openCtx.opts.api) || null;
      const codex = awLoreCachedDomainCodex(api, 'book', null) || api?.codex?.getDomainCodex?.('book') || {};
      const catalog = api?.domains?.getCatalog?.('book') || null;
      const books = Array.isArray(codex.books) && codex.books.length
        ? codex.books
        : (Array.isArray(catalog?.books) ? catalog.books : []);
      const hit = books.find(b => b && (
        b.name === target
        || b.id === target
        || b.codexId === target
        || (Array.isArray(b.aliases) && b.aliases.includes(target))
      ));
      pageState.selectedId = hit ? bookEntryKey(hit) : target;
      pageState.search = '';
      pageState.filterValues = { category: 'all', infoTier: 'all', periodical: 'all' };
    },
    resolveContext(pageCtx, pageState = {}) {
      const { UI, opts } = pageCtx;
      const api = (opts && opts.api) || null;
      if (!pageState.filterValues || typeof pageState.filterValues !== 'object') {
        pageState.filterValues = { category: 'all', infoTier: 'all', periodical: 'all' };
      }

      const catalog = api?.domains?.getCatalog?.('book') || null;
      const codex = awLoreCachedDomainCodex(api, 'book', null) || api?.codex?.getDomainCodex?.('book') || {};
      const rawBooks = Array.isArray(codex.books) && codex.books.length
        ? codex.books
        : (Array.isArray(catalog?.enabled) && catalog.enabled.length
          ? catalog.enabled
          : (Array.isArray(catalog?.books) ? catalog.books : []));
      const entries = rawBooks.filter(entry => entry && entry.enabled !== false && !entry.disabled);

      const occultEnabled = bookResolveOccultEnabled(codex, api, opts);
      const domainEnabled = api?.pool?.isDomainEnabled ? api.pool.isDomainEnabled('book') !== false : true;
      const sortMode = resolveCodexDomainSortMode(UI, 'book', pageState);

      const searchQ = String(pageState.search || '').trim();
      const selectedCategory = String(pageState.filterValues.category || 'all');
      const selectedInfoTier = String(pageState.filterValues.infoTier || 'all');
      const selectedPeriodical = String(pageState.filterValues.periodical || 'all');

      const searchMatchByKey = new Map();
      const filtered = entries.filter((entry, idx) => {
        const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
        if (selectedCategory !== 'all' && macroCategory !== selectedCategory) return false;
        if (selectedInfoTier !== 'all' && String(entry.infoTier || '公开') !== selectedInfoTier) return false;
        if (selectedPeriodical === 'periodical' && !entry.isPeriodical) return false;
        if (selectedPeriodical === 'today' && !entry.isPublishedToday) return false;

        if (!searchQ) return true;

        const geoTokens = codexSearchBuildGeoTokens(
          entry,
          {
            authoredGeo: entry.geoScope?.authoredGeo || null,
            biomeIds: Array.isArray(entry.biomes) ? entry.biomes : []
          },
          api,
          {
            extraGeoTexts: [
              ...(Array.isArray(entry.regions) ? entry.regions : []),
              ...(Array.isArray(entry.subRegions) ? entry.subRegions : []),
              ...(Array.isArray(entry.places) ? entry.places : []),
              ...(Array.isArray(entry.biomes) ? entry.biomes : [])
            ]
          }
        );

        const chapterTitles = Array.isArray(entry.chapters)
          ? entry.chapters.map(ch => ch && ch.title).filter(Boolean)
          : [];
        const chapterTexts = Array.isArray(entry.chapters)
          ? entry.chapters.map(ch => ch && ch.text).filter(Boolean)
          : [];
        const bindingTexts = Array.isArray(entry.bindings)
          ? entry.bindings.map(b => b && `${b.name || ''} ${b.quality || ''}`).filter(Boolean)
          : [];

        const evalRes = codexSearchEvaluate(searchQ, {
          primaryNames: [entry.name, entry.id, entry.codexId],
          aliases: [
            ...(Array.isArray(entry.aliases) ? entry.aliases : []),
            ...(Array.isArray(entry.relatedTerms) ? entry.relatedTerms : [])
          ],
          titles: [macroCategory, subCategory, entry.category, ...chapterTitles],
          geo: geoTokens,
          extra: [
            entry.infoTier,
            entry.refreshMode,
            entry.publishSchedule,
            entry.backstory,
            entry.coreDefinition,
            entry.publicSummary,
            entry.hiddenSummary,
            entry.readingGain,
            ...bindingTexts,
            ...chapterTexts
          ]
        });
        if (!evalRes.matched) return false;
        searchMatchByKey.set(bookEntryKey(entry, idx), evalRes);
        return true;
      });

      const curKey = (() => {
        const cand = String(pageState.selectedId || '').trim();
        if (cand) {
          const hit = filtered.find((entry, idx) => (
            bookEntryKey(entry, idx) === cand
            || entry.id === cand
            || entry.name === cand
            || entry.codexId === cand
          ));
          if (hit) return bookEntryKey(hit);
        }
        return filtered[0] ? bookEntryKey(filtered[0], 0) : '';
      })();

      pageState.selectedId = curKey;
      const selectedEntry = filtered.find((entry, idx) => bookEntryKey(entry, idx) === curKey) || filtered[0] || null;
      const periodicalTodayCount = entries.filter(e => e && e.isPublishedToday).length;

      return {
        UI,
        opts,
        api,
        codex,
        entries,
        filtered,
        selectedEntry,
        curKey,
        occultEnabled,
        domainEnabled,
        sortMode,
        searchQ,
        selectedCategory,
        selectedInfoTier,
        selectedPeriodical,
        periodicalTodayCount,
        searchMatchByKey
      };
    },
    applySelection(derived, pageState, _ctx, nextId) {
      if (!derived || !Array.isArray(derived.filtered)) return;
      const target = String(nextId || '').trim();
      const hit = derived.filtered.find((entry, idx) => (
        bookEntryKey(entry, idx) === target
        || entry.id === target
        || entry.name === target
        || entry.codexId === target
      )) || derived.filtered[0] || null;
      const key = hit ? bookEntryKey(hit) : '';
      derived.curKey = key;
      derived.selectedEntry = hit;
      if (pageState) pageState.selectedId = key;
    },
    units: {
      header: d => ({
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">书籍图鉴</span> <span class="aw-tag-pill">典藏 ${d.entries.length} 册</span>${d.periodicalTodayCount > 0 ? ` <span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today-count="1">今日新刊 ${d.periodicalTodayCount}</span>` : ''}${d.domainEnabled ? '' : ' <span class="aw-tag-pill">唤醒已关闭</span>'}</div>`,
        closeAriaLabel: '关闭书籍图鉴'
      }),
      filters: d => ({
        searchPlaceholder: '搜书名、外号、分类、关联词、章节或地域…',
        searchValue: d.searchQ,
        chipAttr: 'data-aw-book-periodical',
        selectAttr: 'data-aw-book-filter',
        onChipClick: (id, st) => {
          if (!st.filterValues) st.filterValues = {};
          st.filterValues.periodical = id || 'all';
        },
        onSelectChange: (key, value, st) => {
          if (!st.filterValues) st.filterValues = {};
          st.filterValues[key] = value || 'all';
        },
        onSortChange: (nextMode, st, liveCtx, reqRender) => {
          setCodexDomainSortMode(liveCtx.UI, 'book', nextMode, st);
          if (typeof liveCtx.savePrefs === 'function') liveCtx.savePrefs();
          reqRender(true);
        },
        controls: [
          {
            type: 'chips',
            items: [
              ['all', '全部典籍'],
              ['periodical', '期刊杂志'],
              ['today', '今日新刊']
            ].map(([id, label]) => ({
              id,
              label,
              active: d.selectedPeriodical === id,
              attrName: 'data-aw-book-periodical',
              attrValue: id
            }))
          },
          {
            type: 'select',
            key: 'category',
            label: '分类',
            attrName: 'data-aw-book-filter',
            value: d.selectedCategory,
            options: [
              ['all', '全部大类'],
              ...BOOK_MACRO_CATEGORIES.map(cat => [cat, cat])
            ]
          },
          {
            type: 'select',
            key: 'infoTier',
            label: '分级',
            attrName: 'data-aw-book-filter',
            value: d.selectedInfoTier,
            options: [
              ['all', '全部分级'],
              ...BOOK_INFO_TIERS.map(tier => [tier, tier])
            ]
          }
        ]
      }),
      directory: d => {
        if (!d.filtered.length) {
          return {
            mode: 'grouped-tree',
            listClass: 'aw-book-list',
            pickAttrName: 'data-aw-book-pick',
            emptyText: d.entries.length === 0
              ? '当前世界书尚未载入《书籍与刊物》条目。'
              : '当前筛选或搜索条件下没有匹配的书籍。',
            groups: []
          };
        }

        const bucketMap = new Map();
        for (const macro of BOOK_MACRO_CATEGORIES) {
          bucketMap.set(macro, []);
        }

        d.filtered.forEach((entry, idx) => {
          const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
          const key = bookEntryKey(entry, idx);
          const formattedId = bookFormatId(entry, idx);
          const infoTier = String(entry.infoTier || '公开').trim() || '公开';
          const aliases = bookCleanList(entry.aliases);
          const aliasPreview = aliases.length ? aliases[0] : '';
          const searchHit = d.searchMatchByKey.get(key) || { tier: 0, rank: 0 };

          const badges = [];
          if (entry.isPublishedToday) {
            badges.push('<span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>');
          }
          if (subCategory) {
            badges.push(`<span class="aw-tag-pill aw-book-subcat-tag" data-aw-book-subcat="${esc(subCategory)}">${esc(subCategory)}</span>`);
          }
          badges.push(`<span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span>`);

          const item = {
            id: key,
            pickAttrName: 'data-aw-book-pick',
            pickAttrValue: key,
            groupId: macroCategory,
            iconHtml: `<span class="aw-dir-idx aw-book-dir-idx">#${esc(formattedId)}</span>`,
            title: entry.name || '未命名书籍',
            subtitle: aliasPreview ? `「${aliasPreview}」` : '',
            badgeHtml: `<span class="aw-dir-badges">${badges.join('')}</span>`,
            extraAttrs: `data-aw-book-item="${esc(key)}" data-aw-book-id="${esc(formattedId)}" data-aw-book-macro="${esc(macroCategory)}" data-aw-book-tier="${esc(infoTier)}"`,
            sortMeta: {
              pinTop: Boolean(entry.isPublishedToday),
              codexOnly: String(entry.refreshMode || '').includes('仅图鉴'),
              inHerePool: !String(entry.refreshMode || '').includes('仅图鉴'),
              probFrac: Math.max(0, Math.min(1, Number(entry.rarityWeight || 50) / 100)),
              isRevealed: true,
              isCollected: true,
              publicTitle: String(entry.name || key),
              macroCategory,
              subkindRank: BOOK_INFO_TIER_RANK[infoTier] || 1,
              searchTier: searchHit.tier,
              searchRank: searchHit.rank,
              catalogIndex: Number.isFinite(Number(entry.id)) ? Number(entry.id) : idx
            }
          };

          if (!bucketMap.has(macroCategory)) {
            bucketMap.set(macroCategory, []);
          }
          bucketMap.get(macroCategory).push(item);
        });

        const groups = [];
        for (const [macro, items] of bucketMap.entries()) {
          if (!items.length) continue;
          groups.push({
            id: macro,
            label: macro,
            count: items.length,
            items
          });
        }

        return {
          mode: 'grouped-tree',
          listClass: 'aw-book-list',
          pickAttrName: 'data-aw-book-pick',
          groups
        };
      },
      article: d => {
        if (!d.selectedEntry) {
          return {
            emptyHtml: '<div class="aw-note-muted">请在左侧目录选择一册典籍或期刊查看详情。</div>'
          };
        }
        const parts = renderBookDossierParts(d.selectedEntry, {
          occultEnabled: d.occultEnabled
        });
        return {
          entry: d.selectedEntry,
          entryId: d.curKey,
          title: d.selectedEntry.name || '未命名书籍',
          tagPillsHtml: parts.tagPillsHtml,
          illustrationHtml: parts.emblemHtml,
          dossierHtml: parts.dossierHtml,
          rootClass: 'aw-book-detail-card',
          rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}"`
        };
      }
    }
  };
}

module.exports = {
  BOOK_MACRO_CATEGORIES,
  BOOK_INFO_TIERS,
  renderBookDossierParts,
  renderBookDetailHtml,
  createBookCodexPage
};
