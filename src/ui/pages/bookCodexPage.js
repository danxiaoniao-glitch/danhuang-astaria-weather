const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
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
const {
  ensureCanonicalPageState,
  clearPagePeek,
  peekPageEntryFull,
  togglePageEntryFragmentPeek
} = require('../registry/codexPageRegistry');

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

const BOOK_RESTRICTED_INFO_TIERS = Object.freeze([
  '典藏',
  '孤本',
  '失传',
  '隐秘',
  '禁书'
]);

const BOOK_RESTRICTED_TIER_SET = new Set(BOOK_RESTRICTED_INFO_TIERS);

const BOOK_INFO_TIER_RANK = Object.freeze({
  '公开': 1,
  '流通': 2,
  '典藏': 3,
  '隐秘': 4,
  '孤本': 4,
  '禁书': 5,
  '失传': 5
});

function bookFormatRichTextHtml(raw) {
  return esc(String(raw == null ? '' : raw).trim()).replace(/\r?\n/g, '<br>');
}

function bookIsRestrictedInfoTier(rawTier) {
  const tier = String(rawTier || '').trim();
  return BOOK_RESTRICTED_TIER_SET.has(tier);
}

function bookIsPeriodicalEntry(entry) {
  const publishSchedule = String((entry && entry.publishSchedule) || '').trim();
  return Boolean(
    (entry && entry.isPeriodical)
    || (publishSchedule && !/^(?:不适用|无|none)$/i.test(publishSchedule))
  );
}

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

function bookCollectMaskableKeys(entry, options = {}) {
  if (!entry || typeof entry !== 'object') return [];
  const occultEnabled = Boolean(options.occultEnabled);
  const infoTier = String(entry.infoTier || '公开').trim() || '公开';
  const isRestricted = bookIsRestrictedInfoTier(infoTier);
  const keys = [];

  const hidSum = String(entry.hiddenSummary || '').trim();
  if (hidSum) {
    keys.push('hiddenSummary');
  }

  if (isRestricted) {
    const chapters = Array.isArray(entry.chapters)
      ? entry.chapters.filter(ch => ch && (ch.title || ch.text))
      : [];
    chapters.forEach((ch, idx) => {
      if (String(ch.text || '').trim()) {
        keys.push(`chapter_${idx}`);
      }
    });

    const readingGain = String(entry.readingGain || '').trim();
    if (readingGain && !/^(?:无|none|null|-|—)$/i.test(readingGain)) {
      keys.push('readingGain');
    }

    const rawOccultNote = String(entry.occultNote || '').trim();
    if (occultEnabled && rawOccultNote && !/^(?:无|none|null|-|—)$/i.test(rawOccultNote)) {
      keys.push('occultNote');
    }
  }

  return keys;
}

function bookNormalizePeekSet(rawFields) {
  if (rawFields instanceof Set) return rawFields;
  if (Array.isArray(rawFields)) return new Set(rawFields.map(String));
  return new Set();
}

function bookIsMaskKeyRevealed(maskKey, maskCtx) {
  if (!maskCtx) return false;
  if (maskCtx.browseAll || maskCtx.peekFull) return true;
  const peekSet = maskCtx.peekSet;
  return Boolean(peekSet && (peekSet.has('__all__') || peekSet.has(maskKey)));
}

function bookRenderMaskableBlockHtml(maskKey, rawText, maskCtx, cfg = {}) {
  const browseAll = Boolean(maskCtx && maskCtx.browseAll);
  const isPeeked = !browseAll && bookIsMaskKeyRevealed(maskKey, maskCtx);
  const state = browseAll ? 'browse' : (isPeeked ? 'peeked' : 'masked');
  const bodyCls = cfg.bodyClass ? ` ${cfg.bodyClass}` : '';
  const ariaLabel = String(cfg.ariaLabel || maskKey);
  const maskedHint = String(cfg.maskedHint || '暗线未揭开 · 点击临时偷看');

  if (state === 'masked') {
    return `<button type="button" class="aw-book-mask-block aw-book-mask-block--masked${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="masked" aria-pressed="false" aria-expanded="false" aria-label="${esc(ariaLabel)}：点击临时偷看" title="仅在当前窗口临时翻开偷看，不写入存档；再次点击或切换词条自动盖回"><span class="aw-book-mask-thread" aria-hidden="true"></span><span class="aw-book-mask-hint">${esc(maskedHint)}</span></button>`;
  }

  if (state === 'peeked') {
    return `<button type="button" class="aw-book-mask-block aw-book-mask-block--peeked${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="peeked" aria-pressed="true" aria-expanded="true" aria-label="${esc(ariaLabel)}：点击盖回遮罩" title="临时偷看中 · 点击原地盖回遮罩"><span class="aw-lore-txt aw-book-mask-revealed">${bookFormatRichTextHtml(rawText)}</span><span class="aw-book-mask-rehide-note">临时偷看 · 点击盖回</span></button>`;
  }

  return `<div class="aw-book-mask-block aw-book-mask-block--browse${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="browse"><div class="aw-lore-txt aw-book-mask-revealed">${bookFormatRichTextHtml(rawText)}</div></div>`;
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

  const detailRows = [];
  if (regions.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="regions"><span class="aw-lore-k">出现大区</span><span class="aw-lore-v">${esc(regions.join('、'))}</span></div>`
    );
  }
  if (subRegions.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="subRegions"><span class="aw-lore-k">出现子区</span><span class="aw-lore-v">${esc(subRegions.join('、'))}</span></div>`
    );
  }
  if (places.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="places"><span class="aw-lore-k">出现城市/区域</span><span class="aw-lore-v">${esc(places.join('、'))}</span></div>`
    );
  }
  if (biomes.length) {
    detailRows.push(
      `<div class="aw-lore-tr" data-aw-book-geo-row="biomes"><span class="aw-lore-k">出现地貌</span><span class="aw-lore-v">${esc(biomes.join('、'))}</span></div>`
    );
  }

  return `<div class="aw-book-geo-wrap" data-aw-book-geo="1">
    <div class="aw-resource-compact-summary aw-book-geo-compact" data-aw-book-geo-summary="1">${esc(summaryLine)}</div>
    <details class="aw-lore-details aw-resource-geo-details aw-book-geo-details" data-aw-book-geo-details="1">
      <summary class="aw-resource-geo-summary aw-book-geo-summary"><span class="aw-resource-geo-summary-title">展开流通地域与刊发范围${esc(countBadgeText)}</span></summary>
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
          <span class="aw-book-binding-name-text">${esc(pair.name)}</span>
          ${pair.quality ? `<span class="aw-book-quality-mark" data-aw-book-quality="${esc(pair.quality)}">${esc(pair.quality)}</span>` : ''}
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
        ${singlePair.name ? `<span class="aw-book-binding-name-text">${esc(singlePair.name)}</span>` : ''}
        ${singlePair.quality ? `<span class="aw-book-quality-mark" data-aw-book-quality="${esc(singlePair.quality)}">${esc(singlePair.quality)}</span>` : ''}
      </div>` : ''}
      ${singleDesc ? `<div class="aw-lore-txt aw-book-binding-desc">${bookFormatRichTextHtml(singleDesc)}</div>` : ''}
    </div>
  </div>`;
}

function bookBuildCoreDefinitionSectionHtml(entry, maskCtx) {
  const coreDef = String((entry && entry.coreDefinition) || '').trim();
  const pubSum = String((entry && entry.publicSummary) || '').trim();
  const hidSum = String((entry && entry.hiddenSummary) || '').trim();

  if (!coreDef && !pubSum && !hidSum) return '';

  const hasDualLayers = Boolean(hidSum && pubSum && hidSum !== pubSum);

  if (hasDualLayers) {
    const hiddenMaskHtml = bookRenderMaskableBlockHtml('hiddenSummary', hidSum, maskCtx, {
      ariaLabel: '暗层真意',
      maskedHint: '暗层真意 · 点击临时偷看',
      bodyClass: 'aw-book-layer-body'
    });
    return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="dual">
      <div class="aw-lore-h">核心定义</div>
      <div class="aw-book-def-layers aw-book-core-layers" data-aw-book-core-layers="dual">
        <div class="aw-book-def-layer aw-book-core-layer" data-aw-book-def="public" data-aw-book-core-layer="public">
          <div class="aw-book-layer-label">表层记述</div>
          <div class="aw-lore-txt aw-book-layer-body">${bookFormatRichTextHtml(pubSum)}</div>
        </div>
        <div class="aw-book-def-layer aw-book-def-hidden aw-book-core-layer" data-aw-book-def="hidden" data-aw-book-core-layer="hidden">
          <div class="aw-book-layer-label aw-book-layer-label--hidden">暗层真意</div>
          ${hiddenMaskHtml}
        </div>
      </div>
    </div>`;
  }

  if (hidSum && !pubSum) {
    const hiddenOnlyHtml = bookRenderMaskableBlockHtml('hiddenSummary', hidSum, maskCtx, {
      ariaLabel: '暗层真意',
      maskedHint: '暗层真意 · 点击临时偷看',
      bodyClass: 'aw-book-layer-body'
    });
    return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="hidden-only">
      <div class="aw-lore-h">核心定义</div>
      <div class="aw-book-def-layer aw-book-def-hidden aw-book-core-layer" data-aw-book-def="hidden" data-aw-book-core-layer="hidden">
        <div class="aw-book-layer-label aw-book-layer-label--hidden">暗层真意</div>
        ${hiddenOnlyHtml}
      </div>
    </div>`;
  }

  return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="single">
    <div class="aw-lore-h">核心定义</div>
    <div class="aw-lore-txt" data-aw-book-def="public">${bookFormatRichTextHtml(pubSum || coreDef)}</div>
  </div>`;
}

function bookBuildChaptersSectionHtml(entry, maskCtx) {
  const chapters = Array.isArray(entry && entry.chapters)
    ? entry.chapters.filter(ch => ch && (ch.title || ch.text))
    : [];
  if (!chapters.length) return '';

  const isRestricted = Boolean(maskCtx && maskCtx.isRestricted);
  const itemsHtml = chapters.map((ch, idx) => {
    const title = String(ch.title || '').trim() || `第 ${idx + 1} 节`;
    const text = String(ch.text || '').trim();
    let bodyHtml = '';
    if (text) {
      if (isRestricted) {
        bodyHtml = bookRenderMaskableBlockHtml(`chapter_${idx}`, text, maskCtx, {
          ariaLabel: `${title} 章节正文`,
          maskedHint: '秘藏章节正文 · 点击临时翻阅',
          bodyClass: 'aw-book-chapter-body'
        });
      } else {
        bodyHtml = `<div class="aw-lore-txt aw-book-chapter-body">${bookFormatRichTextHtml(text)}</div>`;
      }
    }
    return `<div class="aw-book-chapter-item" data-aw-book-chapter="${idx}">
      <div class="aw-book-chapter-title">${esc(title)}</div>
      ${bodyHtml}
    </div>`;
  }).join('');

  return `<div class="aw-lore-sec aw-book-chapters-sec" data-aw-book-sec="chapters">
    <div class="aw-lore-h">正文章节 <span class="aw-note-muted" style="font-weight:400;font-size:calc(11px * var(--aw-font-scale, 1))">（共 ${chapters.length} 节）</span></div>
    <div class="aw-book-chapters-list">
      ${itemsHtml}
    </div>
  </div>`;
}

function renderBookDossierParts(entry, options = {}) {
  const occultEnabled = Boolean(options.occultEnabled);
  const browseAll = Boolean(options.browseAll);
  const peekSet = bookNormalizePeekSet(options.peekFields);
  const peekFull = Boolean(options.peekFull || peekSet.has('__all__'));
  const formattedId = bookFormatId(entry);
  const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
  const infoTier = String((entry && entry.infoTier) || '公开').trim() || '公开';
  const isRestricted = bookIsRestrictedInfoTier(infoTier);
  const publishSchedule = String((entry && entry.publishSchedule) || '').trim();
  const isPeriodical = bookIsPeriodicalEntry(entry);
  const isPublishedToday = Boolean(entry && entry.isPublishedToday);

  const maskCtx = {
    isRestricted,
    browseAll,
    peekFull,
    peekSet
  };

  const maskableKeys = bookCollectMaskableKeys(entry, { occultEnabled });
  const allMaskPeeked = maskableKeys.length > 0 && (browseAll || peekFull || maskableKeys.every(k => peekSet.has(k)));
  const anyMaskPeeked = maskableKeys.length > 0 && !browseAll && (peekFull || maskableKeys.some(k => peekSet.has(k)));

  let maskActionsHtml = '';
  if (maskableKeys.length > 0 && !browseAll) {
    const btns = [];
    if (!allMaskPeeked) {
      btns.push('<button type="button" class="aw-chip aw-book-peek-all-btn" data-aw-codex-peek-entry="1" data-aw-book-peek-all="1" title="仅在当前窗口临时翻开本册全部暗线与遮罩段落，切书或关窗自动盖回">偷看全部暗线</button>');
    }
    if (anyMaskPeeked) {
      btns.push('<button type="button" class="aw-chip aw-chip--on aw-book-rehide-btn" data-aw-codex-rehide-entry="1" data-aw-book-rehide-all="1" title="立即盖回本册所有已翻开的遮罩段落">盖回遮罩</button>');
    }
    if (btns.length) {
      maskActionsHtml = `<div class="aw-codex-mask-actions aw-book-mask-actions" data-aw-codex-mask-actions="1">${btns.join('')}</div>`;
    }
  }

  // Zero-duplication pure ornamental scroll crest (no repeated id / category / infoTier / schedule text)
  const emblemHtml = `<div class="aw-cd-emblem-frame aw-book-emblem-frame" data-aw-book-emblem="1" aria-hidden="true">
    <span class="aw-book-emblem-rule"></span>
    <div class="aw-cd-emblem-ring aw-book-emblem-glyph aw-book-emblem-ring">${renderUiIcon('book_tome', 18, 'aw-cd-emblem-svg')}</div>
    <span class="aw-book-emblem-rule"></span>
  </div>`;

  const headerPills = [
    `<span class="aw-tag-pill aw-book-cat-pill" data-aw-book-pill="category">${esc(macroCategory)}${subCategory ? ` · ${esc(subCategory)}` : ''}</span>`,
    `<span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span>`
  ];
  if (isPeriodical && publishSchedule) {
    headerPills.push(`<span class="aw-tag-pill aw-book-schedule-pill" data-aw-book-pill="publishSchedule" data-aw-book-schedule="1">更新日：${esc(publishSchedule)}</span>`);
  }
  if (isPublishedToday) {
    headerPills.push('<span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>');
  }

  // Slimmed metadata table: strictly keep ONLY fields not already displayed in left directory or right header pills (i.e. relatedTerms)
  const relatedTerms = bookCleanList(entry && entry.relatedTerms);
  const metaRows = [];
  if (relatedTerms.length) {
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="relatedTerms"><span class="aw-lore-k">关联词条</span><span class="aw-lore-v">${esc(relatedTerms.join(' · '))}</span></div>`
    );
  }

  const geoSectionHtml = bookBuildGeoScopeSectionHtml(entry);
  const metaTableHtml = metaRows.length
    ? `<div class="aw-lore-table aw-book-meta-table">${metaRows.join('')}</div>`
    : '';
  const metaHtml = (metaTableHtml || geoSectionHtml)
    ? `<div class="aw-lore-meta aw-book-meta-box" data-aw-book-sec="meta">${metaTableHtml}${geoSectionHtml}</div>`
    : '';

  const backstory = String((entry && entry.backstory) || '').trim();
  const quoteHtml = backstory
    ? `<div class="aw-lore-quote aw-book-backstory" data-aw-book-sec="backstory"><b>背后的故事：</b>${bookFormatRichTextHtml(backstory)}</div>`
    : '';

  const coreDefHtml = bookBuildCoreDefinitionSectionHtml(entry, maskCtx);
  const bindingsHtml = bookBuildBindingsSectionHtml(entry);
  const chaptersHtml = bookBuildChaptersSectionHtml(entry, maskCtx);

  const readingGain = String((entry && entry.readingGain) || '').trim();
  let readingGainHtml = '';
  if (readingGain && !/^(?:无|none|null|-|—)$/i.test(readingGain)) {
    const gainBodyHtml = isRestricted
      ? bookRenderMaskableBlockHtml('readingGain', readingGain, maskCtx, {
        ariaLabel: '阅读收获',
        maskedHint: '阅读收获已遮罩 · 点击临时偷看'
      })
      : `<div class="aw-lore-txt">${bookFormatRichTextHtml(readingGain)}</div>`;
    readingGainHtml = `<div class="aw-lore-sec aw-book-reading-gain" data-aw-book-sec="readingGain" data-aw-book-gain="1">
        <div class="aw-lore-h">阅读收获</div>
        ${gainBodyHtml}
      </div>`;
  }

  const rawOccultNote = String((entry && entry.occultNote) || '').trim();
  const hasValidOccultNote = Boolean(rawOccultNote && !/^(?:无|none|null|-|—)$/i.test(rawOccultNote));
  let occultHtml = '';
  if (occultEnabled && hasValidOccultNote) {
    const occultBodyHtml = isRestricted
      ? bookRenderMaskableBlockHtml('occultNote', rawOccultNote, maskCtx, {
        ariaLabel: '性质与神秘学定性',
        maskedHint: '神秘学定性已遮罩 · 点击临时偷看'
      })
      : `<div class="aw-lore-txt">${bookFormatRichTextHtml(rawOccultNote)}</div>`;
    occultHtml = `<div class="aw-lore-sec aw-book-occult-sec" data-aw-book-sec="occultNote" data-aw-book-occult="1">
        <div class="aw-lore-h">性质与神秘学定性</div>
        ${occultBodyHtml}
      </div>`;
  }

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
    isRestricted,
    maskableKeys,
    allMaskPeeked,
    anyMaskPeeked,
    emblemHtml,
    tagPillsHtml: headerPills.join(''),
    maskActionsHtml,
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
    titleHtml: `<div class="aw-card-title" data-aw-book-title="1">${esc(titleText)}</div>`,
    tagPillsHtml: parts.tagPillsHtml,
    maskActionsHtml: parts.maskActionsHtml,
    illustrationHtml: parts.emblemHtml,
    dossierHtml: parts.dossierHtml,
    hookSpec: { mode: 'hidden' },
    rootClass: 'aw-book-detail-card',
    rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}" data-aw-book-restricted="${parts.isRestricted ? '1' : '0'}"`
  });
}

function createBookCodexPage(_ctx) {
  return {
    id: 'book',
    label: '书籍',
    title: '书籍图鉴',
    order: 45,
    isVisible: () => true,
    initialState: () => ensureCanonicalPageState({
      search: '',
      selectedId: '',
      filterValues: { category: 'all', infoTier: 'all' },
      collapsedGroups: [],
      browseAll: false,
      _ephemeralBrowseAll: true
    }),
    onOpenTerm: (termName, pageState, openCtx) => {
      const target = String(termName || '').trim();
      if (!target || !pageState) return;
      ensureCanonicalPageState(pageState);
      clearPagePeek(pageState);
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
      pageState.filterValues = { category: 'all', infoTier: 'all' };
    },
    resolveContext(pageCtx, pageState = {}) {
      const { UI, opts } = pageCtx;
      const api = (opts && opts.api) || null;
      ensureCanonicalPageState(pageState, UI, 'book');
      pageState._ephemeralBrowseAll = true;
      if (!pageState.filterValues || typeof pageState.filterValues !== 'object') {
        pageState.filterValues = { category: 'all', infoTier: 'all' };
      }
      if (!pageState.filterValues.category) pageState.filterValues.category = 'all';
      if (!pageState.filterValues.infoTier) pageState.filterValues.infoTier = 'all';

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
      const browseAll = Boolean(pageState.browseAll);

      const macroCategorySet = new Set(BOOK_MACRO_CATEGORIES);
      const infoTierSet = new Set(BOOK_INFO_TIERS);
      entries.forEach(entry => {
        const { macroCategory } = bookSplitCategoryParts(entry);
        if (macroCategory) macroCategorySet.add(macroCategory);
        const tier = String(entry.infoTier || '').trim();
        if (tier) infoTierSet.add(tier);
      });
      const macroOptions = Array.from(macroCategorySet);
      const tierOptions = Array.from(infoTierSet);

      const searchQ = String(pageState.search || '').trim();
      const selectedCategory = String(pageState.filterValues.category || 'all');
      const selectedInfoTier = String(pageState.filterValues.infoTier || 'all');

      const searchMatchByKey = new Map();
      const filtered = entries.filter((entry, idx) => {
        const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
        const entryTier = String(entry.infoTier || '公开').trim() || '公开';
        if (selectedCategory === 'periodical') {
          if (!bookIsPeriodicalEntry(entry)) return false;
        } else if (selectedCategory === 'today') {
          if (!entry.isPublishedToday) return false;
        } else if (selectedCategory !== 'all' && macroCategory !== selectedCategory) {
          return false;
        }
        if (selectedInfoTier !== 'all' && entryTier !== selectedInfoTier) return false;

        if (!searchQ) return true;

        const key = bookEntryKey(entry, idx);
        const isRestricted = bookIsRestrictedInfoTier(entryTier);
        const isPeekTarget = Boolean(pageState.peek && String(pageState.peek.entryId || '') === key);
        const peekFields = isPeekTarget && pageState.peek.fields instanceof Set ? pageState.peek.fields : new Set();
        const peekFull = Boolean(isPeekTarget && (pageState.peek.full || peekFields.has('__all__')));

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
        const visibleChapterTexts = Array.isArray(entry.chapters)
          ? entry.chapters
            .filter(ch => ch && (ch.title || ch.text))
            .map((ch, cIdx) => {
              const txt = String(ch.text || '').trim();
              if (!txt) return '';
              if (!isRestricted || browseAll || peekFull || peekFields.has(`chapter_${cIdx}`)) return txt;
              return '';
            })
            .filter(Boolean)
          : [];
        const bindingTexts = Array.isArray(entry.bindings)
          ? entry.bindings.map(b => b && `${b.name || ''} ${b.quality || ''}`).filter(Boolean)
          : [];
        const pubSum = String(entry.publicSummary || '').trim()
          || (!String(entry.hiddenSummary || '').trim() ? String(entry.coreDefinition || '').trim() : '');
        const hidSum = (browseAll || peekFull || peekFields.has('hiddenSummary'))
          ? String(entry.hiddenSummary || '').trim()
          : '';
        const gainText = (!isRestricted || browseAll || peekFull || peekFields.has('readingGain'))
          ? String(entry.readingGain || '').trim()
          : '';
        const occultText = (occultEnabled && (!isRestricted || browseAll || peekFull || peekFields.has('occultNote')))
          ? String(entry.occultNote || '').trim()
          : '';

        const evalRes = codexSearchEvaluate(searchQ, {
          primaryNames: [entry.name, entry.id, entry.codexId],
          aliases: [
            ...(Array.isArray(entry.aliases) ? entry.aliases : []),
            ...(Array.isArray(entry.relatedTerms) ? entry.relatedTerms : [])
          ],
          titles: [macroCategory, subCategory, entry.category, ...chapterTitles],
          geo: geoTokens,
          extra: [
            entryTier,
            entry.publishSchedule,
            entry.backstory,
            pubSum,
            hidSum,
            gainText,
            occultText,
            entry.appearance,
            ...bindingTexts,
            ...visibleChapterTexts
          ]
        });
        if (!evalRes.matched) return false;
        searchMatchByKey.set(key, evalRes);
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

      if (pageState.peek && pageState.peek.entryId && String(pageState.peek.entryId) !== String(curKey)) {
        clearPagePeek(pageState);
      }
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
        browseAll,
        macroOptions,
        tierOptions,
        searchQ,
        selectedCategory,
        selectedInfoTier,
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
      if (pageState && pageState.peek && pageState.peek.entryId && String(pageState.peek.entryId) !== String(key)) {
        clearPagePeek(pageState);
      }
      derived.curKey = key;
      derived.selectedEntry = hit;
      if (pageState) pageState.selectedId = key;
    },
    units: {
      header: (d, pageState, liveCtx) => ({
        headKey: `book|${d.entries.length}|${d.periodicalTodayCount}|${d.domainEnabled}|${Boolean(pageState && pageState.browseAll)}`,
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">书籍图鉴</span> <span class="aw-tag-pill">典藏 ${d.entries.length} 册</span>${d.periodicalTodayCount > 0 ? ` <span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today-count="1">今日新刊 ${d.periodicalTodayCount}</span>` : ''}${d.domainEnabled ? '' : ' <span class="aw-tag-pill">唤醒已关闭</span>'}</div>`,
        closeAriaLabel: '关闭书籍图鉴',
        browseToggle: {
          pressed: Boolean(pageState && pageState.browseAll),
          dataAttribute: 'data-aw-book-browse="1"',
          title: '临时全览全部书籍暗层真意与高保密章节（纯前端内存态，关闭或切页立即复位，绝不写入存档）',
          onToggle: () => {
            if (!pageState) return;
            clearPagePeek(pageState);
            pageState.browseAll = !pageState.browseAll;
            const c = liveCtx || (d.UI && d.UI.codexModal && d.UI.codexModal._awShell && d.UI.codexModal._awShell._ctx) || null;
            if (c && typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
            else if (c && typeof c.requestRender === 'function') c.requestRender(true);
            else if (typeof d.opts?.onRender === 'function') d.opts.onRender(true);
          }
        },
        onClose: (_derived, st, _liveCtx, closeModal) => {
          if (st) {
            clearPagePeek(st);
            st.browseAll = false;
          }
          closeModal();
        }
      }),
      filters: d => ({
        filterKey: `book|${d.selectedCategory}|${d.selectedInfoTier}|${d.macroOptions.join(',')}|${d.tierOptions.join(',')}`,
        searchPlaceholder: '搜书名、外号、分类、关联词、章节或地域…',
        searchValue: d.searchQ,
        selectAttr: 'data-aw-book-filter',
        onSelectChange: (key, value, st) => {
          if (!st.filterValues) st.filterValues = {};
          st.filterValues[key] = value || 'all';
          clearPagePeek(st);
        },
        onSortChange: (nextMode, st, liveCtx, reqRender) => {
          setCodexDomainSortMode(liveCtx.UI, 'book', nextMode, st);
          if (typeof liveCtx.savePrefs === 'function') liveCtx.savePrefs();
          reqRender(true);
        },
        controls: [
          {
            type: 'select',
            key: 'category',
            label: '分类',
            attrName: 'data-aw-book-filter',
            value: d.selectedCategory,
            options: [
              ['all', '全部大类'],
              ...d.macroOptions.map(cat => [cat, cat]),
              ['periodical', '仅看期刊杂志'],
              ['today', '仅看今日新刊']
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
              ...d.tierOptions.map(tier => [tier, tier])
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
      article: (d, pageState) => {
        if (!d.selectedEntry) {
          return {
            emptyHtml: '<div class="aw-note-muted">请在左侧目录选择一册典籍或期刊查看详情。</div>'
          };
        }
        const st = ensureCanonicalPageState(pageState);
        const browseAll = Boolean(st.browseAll);
        const isPeekTarget = Boolean(st.peek && String(st.peek.entryId || '') === String(d.curKey || ''));
        const peekFields = isPeekTarget && st.peek.fields instanceof Set ? st.peek.fields : new Set();
        const peekFull = Boolean(isPeekTarget && (st.peek.full || peekFields.has('__all__')));

        const parts = renderBookDossierParts(d.selectedEntry, {
          occultEnabled: d.occultEnabled,
          browseAll,
          peekFields,
          peekFull
        });
        const titleText = d.selectedEntry.name || '未命名书籍';
        return {
          entry: d.selectedEntry,
          entryId: d.curKey,
          title: titleText,
          titleHtml: `<div class="aw-card-title" data-aw-book-title="1">${esc(titleText)}</div>`,
          tagPillsHtml: parts.tagPillsHtml,
          maskActionsHtml: parts.maskActionsHtml,
          cueBtnHtml: '',
          peekBannerHtml: '',
          illustrationHtml: parts.emblemHtml,
          dossierHtml: parts.dossierHtml,
          fragmentSelector: '[data-aw-book-mask]',
          onPeek: () => {
            peekPageEntryFull(st, d.curKey, parts.maskableKeys, false);
          },
          onRehide: () => {
            clearPagePeek(st);
          },
          onFragment: btn => {
            const key = btn && btn.getAttribute ? btn.getAttribute('data-aw-book-mask') : '';
            if (!key) return;
            togglePageEntryFragmentPeek(st, d.curKey, key, parts.maskableKeys);
          },
          rootClass: 'aw-book-detail-card',
          rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}" data-aw-book-restricted="${parts.isRestricted ? '1' : '0'}"`
        };
      }
    }
  };
}

module.exports = {
  BOOK_MACRO_CATEGORIES,
  BOOK_INFO_TIERS,
  BOOK_RESTRICTED_INFO_TIERS,
  bookIsRestrictedInfoTier,
  bookCollectMaskableKeys,
  renderBookDossierParts,
  renderBookDetailHtml,
  createBookCodexPage
};
