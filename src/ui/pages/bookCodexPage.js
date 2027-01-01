const { esc, uiResolveOccultSystemEnabled } = require('../host/domUtils');
const {
  filterEntriesByActivePack,
  renderCodexBrandBreadcrumbHtml
} = require('../units/codexPackSwitcherUnit');
const { renderCodexTriggerGuideHtml } = require('../units/codexTriggerGuideUnit');
const { renderCodexIllustrationHtml } = require('../host/overlayManager');
const { renderUiIcon } = require('../../icons');
const { bookShopSyncToast } = require('../units/bookShopToastUnit');
const { codexGeoCleanList, codexGeoRenderFoldedBlock } = require('../units/codexGeoSummaryUnit');
const {
  awLoreCachedDomainCodex,
  renderCodexDetailCard
} = require('../units/loreArticleUnit');
const {
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate,
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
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

const BOOK_UNKNOWN_TITLE = '??? · 未知典籍';

function bookFormatRichTextHtml(raw) {
  return esc(String(raw == null ? '' : raw).trim()).replace(/\r?\n/g, '<br>');
}

function bookIsRestrictedInfoTier(rawTier) {
  const tier = String(rawTier || '').trim();
  return BOOK_RESTRICTED_TIER_SET.has(tier);
}

function bookIsEntryRevealed(entry, codex) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.unlocked === true || entry.revealed === true || entry.isRevealed === true) return true;
  const unlockedMap = (codex && codex.unlocked && typeof codex.unlocked === 'object') ? codex.unlocked : null;
  if (!unlockedMap) return false;
  const keys = [entry.entryId, entry.id, entry.codexId, entry.w3Id, entry.name].filter(Boolean).map(String);
  return keys.some(k => Boolean(unlockedMap[k]));
}

function bookIsPeriodicalEntry(entry) {
  const publishSchedule = String((entry && entry.publishSchedule) || '').trim();
  return Boolean(
    (entry && entry.isPeriodical)
    || (publishSchedule && !/^(?:不适用|无|none)$/i.test(publishSchedule))
  );
}

function bookIsPublishedTodayHere(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.isPublishedTodayHere === 'boolean') return entry.isPublishedTodayHere;
  return Boolean(entry.isPublishedToday);
}

function bookIsPurchasable(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.isPurchasable === 'boolean') return entry.isPurchasable;
  if (bookIsPeriodicalEntry(entry)) return true;
  const tier = String(entry.infoTier || '公开').trim() || '公开';
  return tier === '公开' || tier === '流通';
}

function bookCleanList(arr) {
  return codexGeoCleanList(arr);
}

function bookResolveOccultEnabled(codex, api, opts) {
  return uiResolveOccultSystemEnabled(codex, api, opts);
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

function bookHasGeoData(entry) {
  if (!entry || typeof entry !== 'object') return false;
  return Boolean(
    bookCleanList(entry.regions).length
    || bookCleanList(entry.subRegions).length
    || bookCleanList(entry.places).length
    || bookCleanList(entry.biomes).length
  );
}

function bookCollectBindingPairs(entry) {
  const bindings = Array.isArray(entry && entry.bindings)
    ? entry.bindings.filter(b => b && (b.name || b.quality))
    : [];
  const appearanceMap = (entry && entry.bindingAppearances && typeof entry.bindingAppearances === 'object')
    ? entry.bindingAppearances
    : {};
  const rawAppearance = String((entry && entry.appearance) || '').trim();
  const mapKeys = Object.keys(appearanceMap).filter(k => String(appearanceMap[k] || '').trim());

  if (!bindings.length && !mapKeys.length && !rawAppearance) {
    return { pairs: [], mapKeys: [], rawAppearance: '' };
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

  return { pairs, mapKeys, rawAppearance };
}

function bookCollectMaskableKeys(entry, options = {}) {
  if (!entry || typeof entry !== 'object') return [];
  const occultEnabled = Boolean(options.occultEnabled);
  const isRevealed = Boolean(options.revealed);
  const keys = [];

  if (!isRevealed) {
    keys.push('title');
    const bindingInfo = bookCollectBindingPairs(entry);
    if (bindingInfo.pairs.length || bindingInfo.mapKeys.length || bindingInfo.rawAppearance) {
      keys.push('bindings');
    }
    if (String(entry.backstory || '').trim()) keys.push('backstory');
    if (bookCleanList(entry.relatedTerms).length) keys.push('relatedTerms');
    if (bookHasGeoData(entry)) keys.push('geoScope');
    const pubOrCore = String(entry.publicSummary || '').trim()
      || (!String(entry.hiddenSummary || '').trim() ? String(entry.coreDefinition || '').trim() : '');
    if (pubOrCore) keys.push('coreDefinition');
  }

  const hidSum = String(entry.hiddenSummary || '').trim();
  if (hidSum) {
    keys.push('hiddenSummary');
  }

  if (!isRevealed) {
    const chapters = Array.isArray(entry.chapters)
      ? entry.chapters.filter(ch => ch && (ch.title || ch.text))
      : [];
    chapters.forEach((_ch, idx) => {
      keys.push(`chapter_${idx}`);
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
  if (maskCtx.browseAll) return true;
  if (maskKey !== 'hiddenSummary' && maskCtx.revealed) return true;
  const peekSet = maskCtx.peekSet;
  return Boolean(peekSet && (peekSet.has('__all__') || peekSet.has(maskKey)));
}

function bookRenderMaskableBlockHtml(maskKey, revealedHtmlOrText, maskCtx, cfg = {}) {
  const browseAll = Boolean(maskCtx && maskCtx.browseAll);
  const revealedBase = maskKey !== 'hiddenSummary' && Boolean(maskCtx && maskCtx.revealed);
  const isPeeked = !browseAll && !revealedBase && bookIsMaskKeyRevealed(maskKey, maskCtx);
  const state = (browseAll || revealedBase) ? 'browse' : (isPeeked ? 'peeked' : 'masked');
  const bodyCls = cfg.bodyClass ? ` ${cfg.bodyClass}` : '';
  const ariaLabel = String(cfg.ariaLabel || maskKey);
  const innerHtml = cfg.isHtml ? String(revealedHtmlOrText || '') : bookFormatRichTextHtml(revealedHtmlOrText);

  if (state === 'masked') {
    const plainLen = Array.from(String(revealedHtmlOrText || '').replace(/<[^>]+>/g, '').replace(/\s/g, '')).length;
    const width = Number.isFinite(cfg.maskWidth)
      ? cfg.maskWidth
      : Math.max(10, Math.min(28, 6 + Math.ceil(plainLen / 4) * 2));
    const lines = Number.isFinite(cfg.maskLines)
      ? cfg.maskLines
      : Math.max(1, Math.min(3, Math.ceil(Math.max(1, plainLen) / 42)));
    const maskBar = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
    return `<button type="button" class="aw-creature-fragment aw-book-mask-block aw-book-mask-block--masked${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="masked" aria-pressed="false" aria-expanded="false" aria-label="${esc(ariaLabel)}：临时偷看" title="点击临时翻开，切走或关窗自动盖回">${maskBar}</button>`;
  }

  if (state === 'peeked') {
    const innerCls = cfg.isHtml ? 'aw-book-mask-revealed aw-book-mask-revealed--rich' : 'aw-lore-txt aw-book-mask-revealed';
    return `<button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-book-mask-block aw-book-mask-block--peeked${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="peeked" aria-pressed="true" aria-expanded="true" aria-label="${esc(ariaLabel)}：点击盖回遮罩" title="点击盖回遮罩"><span class="${innerCls}">${innerHtml}</span><span class="aw-peek-rehide-note aw-book-mask-rehide-note">临时偷看 · 点击盖回</span></button>`;
  }

  const browseCls = cfg.isHtml ? 'aw-book-mask-revealed aw-book-mask-revealed--rich' : 'aw-lore-txt aw-book-mask-revealed';
  return `<div class="aw-book-mask-block aw-book-mask-block--browse${bodyCls}" data-aw-book-mask="${esc(maskKey)}" data-aw-book-mask-state="browse"><div class="${browseCls}">${innerHtml}</div></div>`;
}

function bookBuildGeoScopeContentHtml(entry) {
  const geoScope = (entry && entry.geoScope && typeof entry.geoScope === 'object') ? entry.geoScope : {};
  return codexGeoRenderFoldedBlock({
    regions: entry && entry.regions,
    subRegions: entry && entry.subRegions,
    places: entry && entry.places,
    biomes: entry && entry.biomes,
    unrestricted: Boolean(geoScope.unrestricted),
    summaryPrefix: '流通范围',
    summaryTitle: '展开流通地域与刊发范围',
    wrapClass: 'aw-book-geo-wrap',
    wrapAttrs: 'data-aw-book-geo="1"',
    compactClass: 'aw-resource-compact-summary aw-book-geo-compact',
    compactAttrs: 'data-aw-book-geo-summary="1"',
    detailsClass: 'aw-lore-details aw-resource-geo-details aw-book-geo-details',
    detailsAttrs: 'data-aw-book-geo-details="1"',
    summaryClass: 'aw-resource-geo-summary aw-book-geo-summary',
    tableClass: 'aw-lore-table aw-book-geo-table',
    rowAttrPrefix: 'data-aw-book-geo-row'
  });
}

function bookBuildGeoScopeSectionHtml(entry, maskCtx) {
  if (!bookHasGeoData(entry)) return '';
  if (maskCtx && !maskCtx.revealed && !maskCtx.browseAll) {
    const isPeeked = bookIsMaskKeyRevealed('geoScope', maskCtx);
    const regions = bookCleanList(entry && entry.regions);
    const subRegions = bookCleanList(entry && entry.subRegions);
    const places = bookCleanList(entry && entry.places);
    const biomes = bookCleanList(entry && entry.biomes);
    const lines = [
      regions.length ? `出现大区：${regions.join('、')}` : '',
      subRegions.length ? `出现子区：${subRegions.join('、')}` : '',
      places.length ? `出现城市/区域：${places.join('、')}` : '',
      biomes.length ? `出现地貌：${biomes.join('、')}` : ''
    ].filter(Boolean).join('\n');
    const bodyHtml = bookRenderMaskableBlockHtml('geoScope', isPeeked ? lines : '', maskCtx, {
      ariaLabel: '流通地域'
    });
    return `<div class="aw-book-geo-wrap aw-book-geo-titled" data-aw-book-geo="1"><span class="aw-book-geo-heading" data-aw-book-geo-heading="1">流通地域</span><div class="aw-book-geo-body">${bodyHtml}</div></div>`;
  }
  return `<div class="aw-book-geo-wrap aw-book-geo-titled" data-aw-book-geo="1"><span class="aw-book-geo-heading" data-aw-book-geo-heading="1">流通地域</span><div class="aw-book-geo-body">${bookBuildGeoScopeContentHtml(entry)}</div></div>`;
}

function bookBuildBindingsSectionHtml(entry, maskCtx) {
  const { pairs, mapKeys, rawAppearance } = bookCollectBindingPairs(entry);
  if (!pairs.length && !mapKeys.length && !rawAppearance) {
    return '';
  }

  const openBindings = !maskCtx || Boolean(maskCtx.revealed || maskCtx.browseAll);
  const isMultiVersion = pairs.length > 1 || mapKeys.length > 1;
  const normalizedPairs = pairs.length
    ? pairs
    : [{ name: '', quality: '', desc: rawAppearance }];

  const itemsHtml = normalizedPairs.map((pair, idx) => {
    const descText = pair.desc || (idx === 0 ? rawAppearance : '');
    const headHtml = (pair.name || pair.quality)
      ? `<div class="aw-book-binding-head">${pair.name ? `<span class="aw-book-binding-name-text">${esc(pair.name)}</span>` : ''}${pair.quality ? `<span class="aw-book-quality-mark" data-aw-book-quality="${esc(pair.quality)}">${esc(pair.quality)}</span>` : ''}</div>`
      : '';
    const descHtml = descText
      ? `<div class="aw-lore-txt aw-book-binding-desc">${bookFormatRichTextHtml(descText)}</div>`
      : '';
    const cardCls = isMultiVersion ? 'aw-book-binding-card aw-book-binding-pair' : 'aw-book-binding-card aw-book-binding-single';
    const bName = pair.name || '常规装帧';
    return `<div class="${cardCls}" data-aw-book-binding="${esc(bName)}" data-aw-book-binding-pair="${esc(bName)}" data-aw-book-binding-quality="${esc(pair.quality || '')}">${headHtml}${descHtml}</div>`;
  }).join('');

  const listHtml = `<div class="aw-book-bindings-list aw-book-binding-list">${itemsHtml}</div>`;
  const headingText = isMultiVersion
    ? `装帧版本与外观特征 <span class="aw-note-muted" style="font-weight:400;font-size:calc(11px * var(--aw-font-scale, 1))">（共 ${normalizedPairs.length} 档版本）</span>`
    : '装帧与外观特征';
  const modeAttr = isMultiVersion ? 'multi' : 'single';

  if (openBindings) {
    return `<div class="aw-lore-sec aw-book-bindings-sec" data-aw-book-sec="bindings" data-aw-book-bindings="${modeAttr}"><div class="aw-lore-h">${headingText}</div>${listHtml}</div>`;
  }

  return `<div class="aw-lore-sec aw-book-bindings-sec" data-aw-book-sec="bindings" data-aw-book-bindings="${modeAttr}"><div class="aw-lore-h">${headingText}</div>${bookRenderMaskableBlockHtml('bindings', listHtml, maskCtx, {
    ariaLabel: isMultiVersion ? '装帧版本与外观特征' : '装帧与外观特征',
    isHtml: true,
    maskLines: Math.max(1, Math.min(3, normalizedPairs.length))
  })}</div>`;
}

function bookBuildCoreDefinitionSectionHtml(entry, maskCtx) {
  const coreDef = String((entry && entry.coreDefinition) || '').trim();
  const pubSum = String((entry && entry.publicSummary) || '').trim();
  const hidSum = String((entry && entry.hiddenSummary) || '').trim();

  if (!coreDef && !pubSum && !hidSum) return '';

  const hasDualLayers = Boolean(hidSum && pubSum && hidSum !== pubSum);
  const publicOpen = Boolean(maskCtx && (maskCtx.revealed || maskCtx.browseAll));

  if (hasDualLayers) {
    const publicBodyHtml = publicOpen
      ? `<div class="aw-lore-txt aw-book-layer-body">${bookFormatRichTextHtml(pubSum)}</div>`
      : bookRenderMaskableBlockHtml('coreDefinition', pubSum, maskCtx, {
        ariaLabel: '核心定性',
        bodyClass: 'aw-book-layer-body'
      });
    const hiddenMaskHtml = bookRenderMaskableBlockHtml('hiddenSummary', hidSum, maskCtx, {
      ariaLabel: '暗层真意',
      bodyClass: 'aw-book-layer-body'
    });
    return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="dual">
      <div class="aw-lore-h">核心定义</div>
      <div class="aw-book-def-layers aw-book-core-layers" data-aw-book-core-layers="dual">
        <div class="aw-book-def-layer aw-book-core-layer" data-aw-book-def="public" data-aw-book-core-layer="public">
          <div class="aw-book-layer-label">表层记述</div>
          ${publicBodyHtml}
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

  const singleText = pubSum || coreDef;
  const singleBodyHtml = publicOpen
    ? `<div class="aw-lore-txt" data-aw-book-def="public">${bookFormatRichTextHtml(singleText)}</div>`
    : bookRenderMaskableBlockHtml('coreDefinition', singleText, maskCtx, {
      ariaLabel: '核心定性',
    });

  return `<div class="aw-lore-sec aw-book-core-def" data-aw-book-sec="coreDefinition" data-aw-book-core-mode="single">
    <div class="aw-lore-h">核心定义</div>
    ${singleBodyHtml}
  </div>`;
}

function bookStripLeadingDuplicateTitle(title, text) {
  const cleanTitle = String(title || '').trim();
  const rawText = String(text || '').trim();
  if (!cleanTitle || !rawText) return rawText;
  const escaped = cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dupPrefixRe = new RegExp(`^(?:[《「『【\\[]?${escaped}[》」』】\\]]?)(?:[\\s]*[：:·—\\-|]\\s*|\\s*\\r?\\n+\\s*)`);
  if (dupPrefixRe.test(rawText)) {
    return rawText.replace(dupPrefixRe, '').trim();
  }
  if (rawText === cleanTitle) return '';
  return rawText;
}

function bookBuildChaptersSectionHtml(entry, maskCtx) {
  const chapters = Array.isArray(entry && entry.chapters)
    ? entry.chapters.filter(ch => ch && (ch.title || ch.text))
    : [];
  if (!chapters.length) return '';

  const openChapters = Boolean(maskCtx && (maskCtx.revealed || maskCtx.browseAll));
  const itemsHtml = chapters.map((ch, idx) => {
    const title = String(ch.title || '').trim() || `第 ${idx + 1} 节`;
    const rawText = String(ch.text || '').trim();
    const cleanBody = bookStripLeadingDuplicateTitle(title, rawText);
    const maskKey = `chapter_${idx}`;
    if (openChapters) {
      return `<div class="aw-book-chapter-item" data-aw-book-chapter="${idx}"><div class="aw-book-chapter-title">${esc(title)}</div>${cleanBody ? `<div class="aw-lore-txt aw-book-chapter-body">${bookFormatRichTextHtml(cleanBody)}</div>` : ''}</div>`;
    }

    const chapterPeeked = bookIsMaskKeyRevealed(maskKey, maskCtx);
    const revealedInner = cleanBody
      ? `<div class="aw-lore-txt">${bookFormatRichTextHtml(cleanBody)}</div>`
      : '<span class="aw-note-muted">（本节仅含标题）</span>';
    const bodyHtml = bookRenderMaskableBlockHtml(maskKey, revealedInner, maskCtx, {
      ariaLabel: `第 ${idx + 1} 节章节内容`,
      bodyClass: 'aw-book-chapter-body',
      isHtml: true
    });
    return `<div class="aw-book-chapter-item" data-aw-book-chapter="${idx}"><div class="aw-book-chapter-title">${chapterPeeked ? esc(title) : `第 ${idx + 1} 节 · ???`}</div>${bodyHtml}</div>`;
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
  const revealed = Boolean(options.revealed);
  const browseAll = Boolean(options.browseAll);
  const peekSet = bookNormalizePeekSet(options.peekFields);
  const formattedId = bookFormatId(entry);
  const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
  const infoTier = String((entry && entry.infoTier) || '公开').trim() || '公开';
  const isRestricted = bookIsRestrictedInfoTier(infoTier);
  const publishSchedule = String((entry && entry.publishSchedule) || '').trim();
  const isPeriodical = bookIsPeriodicalEntry(entry);
  const isPublishedToday = bookIsPublishedTodayHere(entry);
  const purchasable = bookIsPurchasable(entry);
  const canUseBookShop = Boolean(options.canUseBookShop);
  const activeBookShopIntent = (options.activeBookShopIntent && options.activeBookShopIntent.active)
    ? options.activeBookShopIntent
    : null;

  const maskCtx = {
    revealed,
    isRestricted,
    browseAll,
    peekSet
  };

  const maskableKeys = bookCollectMaskableKeys(entry, { occultEnabled, revealed });
  const titleOpen = revealed || browseAll;
  const titlePeeked = !titleOpen && bookIsMaskKeyRevealed('title', maskCtx);
  const realTitle = String((entry && entry.name) || '未命名书籍');
  const aliases = bookCleanList(entry && entry.aliases);
  const aliasPreview = aliases.length ? aliases[0] : '';

  let titleHtml = '';
  if (titleOpen) {
    titleHtml = `<div class="aw-card-title" data-aw-book-title="1">${esc(realTitle)}</div>`;
  } else if (titlePeeked) {
    titleHtml = `<div class="aw-card-title aw-book-title-wrap"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn aw-book-title-mask aw-book-title-mask--peeked" data-aw-book-title="1" data-aw-book-mask="title" data-aw-book-mask-state="peeked" aria-pressed="true" title="点击盖回遮罩"><span>${esc(realTitle)}${aliasPreview ? ` <span class="aw-book-alias-inline">「${esc(aliasPreview)}」</span>` : ''}</span><span class="aw-peek-rehide-note aw-peek-rehide-note--inline">临时偷看 · 点击盖回</span></button></div>`;
  } else {
    titleHtml = `<div class="aw-card-title aw-book-title-wrap"><button type="button" class="aw-creature-fragment aw-creature-title-mask aw-book-title-mask aw-book-title-mask--masked" data-aw-book-title="1" data-aw-book-mask="title" data-aw-book-mask-state="masked" aria-pressed="false" aria-label="未揭示书名：临时偷看" title="点击临时翻开书名"><span class="aw-creature-mask" aria-hidden="true"></span></button><span class="aw-note-muted aw-book-title-unknown">${BOOK_UNKNOWN_TITLE}</span></div>`;
  }

  // Optional illustration (silhouette when unrevealed & not browseAll) or monochrome ornamental scroll crest
  const imageUrl = String((entry && (entry.imageUrl || (Array.isArray(entry.imageUrls) && entry.imageUrls[0]))) || '').trim();
  const peekImage = Boolean(options.peekImage);
  const emblemHtml = `<div class="aw-cd-emblem-frame aw-book-emblem-frame" data-aw-book-emblem="1" aria-hidden="true">
    <span class="aw-book-emblem-rule"></span>
    <div class="aw-cd-emblem-ring aw-book-emblem-glyph aw-book-emblem-ring">${renderUiIcon('book_tome', 26, 'aw-cd-emblem-svg')}</div>
    <span class="aw-book-emblem-rule"></span>
  </div>`;
  const illustrationHtml = imageUrl
    ? renderCodexIllustrationHtml({
      imageUrl, images: entry.images,
      title: realTitle,
      maskedTitle: BOOK_UNKNOWN_TITLE,
      concealed: !revealed && !browseAll,
      isPeekedImage: peekImage,
      nameRevealed: titleOpen || titlePeeked,
      containMode: true,
      wrapAttrs: 'data-aw-book-img-wrap="1"',
      imgAttrs: 'data-aw-book-img="1"'
    })
    : emblemHtml;
  const illustrationSpec = imageUrl
    ? {
      title: realTitle,
      maskedTitle: BOOK_UNKNOWN_TITLE,
      subtitle: `${macroCategory} · ${infoTier}`,
      concealed: !revealed && !browseAll,
      nameRevealed: titleOpen || titlePeeked
    }
    : null;

  // Strictly <= 4 non-spoiler capsules
  const catPillText = (revealed || browseAll) && subCategory
    ? `${macroCategory} · ${subCategory}`
    : macroCategory;
  const headerPills = [
    `<span class="aw-tag-pill aw-book-cat-pill" data-aw-book-pill="category">${esc(catPillText)}</span>`,
    `<span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span>`
  ];
  if (isPeriodical && publishSchedule) {
    headerPills.push(`<span class="aw-tag-pill aw-book-schedule-pill" data-aw-book-pill="publishSchedule" data-aw-book-schedule="1">更新日：${esc(publishSchedule)}</span>`);
  }
  if (isPublishedToday) {
    headerPills.push('<span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>');
  }

  // Bindings & physical cover appearance: per-version masked when unrevealed
  const bindingsHtml = bookBuildBindingsSectionHtml(entry, maskCtx);

  // Backstory: masked until revealed / peeked / browseAll
  const backstory = String((entry && entry.backstory) || '').trim();
  let quoteHtml = '';
  if (backstory) {
    if (revealed || browseAll) {
      quoteHtml = `<div class="aw-lore-quote aw-book-backstory" data-aw-book-sec="backstory"><b>背后的故事：</b>${bookFormatRichTextHtml(backstory)}</div>`;
    } else {
      quoteHtml = `<div class="aw-lore-sec aw-book-backstory-sec" data-aw-book-sec="backstory">
        <div class="aw-lore-h">背后的故事</div>
        ${bookRenderMaskableBlockHtml('backstory', backstory, maskCtx, {
          ariaLabel: '背后的故事',
        })}
      </div>`;
    }
  }

  // Related terms & geo scope: masked when unrevealed; omit meta table completely when no relatedTerms
  const relatedTerms = bookCleanList(entry && entry.relatedTerms);
  const metaRows = [];
  if (relatedTerms.length) {
    const relValHtml = (revealed || browseAll)
      ? `<span class="aw-lore-v">${esc(relatedTerms.join(' · '))}</span>`
      : `<span class="aw-lore-v">${bookRenderMaskableBlockHtml('relatedTerms', relatedTerms.join(' · '), maskCtx, {
        ariaLabel: '关联词条',
      })}</span>`;
    metaRows.push(
      `<div class="aw-lore-tr" data-aw-book-meta="relatedTerms"><span class="aw-lore-k">关联词条</span>${relValHtml}</div>`
    );
  }

  const geoSectionHtml = bookBuildGeoScopeSectionHtml(entry, maskCtx);
  const metaTableHtml = metaRows.length
    ? `<div class="aw-lore-table aw-book-meta-table">${metaRows.join('')}</div>`
    : '';
  const metaHtml = (metaTableHtml || geoSectionHtml)
    ? `<div class="aw-lore-meta aw-book-meta-box" data-aw-book-sec="meta">${metaTableHtml}${geoSectionHtml}</div>`
    : '';

  const coreDefHtml = bookBuildCoreDefinitionSectionHtml(entry, maskCtx);
  const chaptersHtml = bookBuildChaptersSectionHtml(entry, maskCtx);

  const readingGain = String((entry && entry.readingGain) || '').trim();
  let readingGainHtml = '';
  if (readingGain && !/^(?:无|none|null|-|—)$/i.test(readingGain)) {
    const gainBodyHtml = (revealed || browseAll)
      ? `<div class="aw-lore-txt">${bookFormatRichTextHtml(readingGain)}</div>`
      : bookRenderMaskableBlockHtml('readingGain', readingGain, maskCtx, {
        ariaLabel: '阅读收获',
      });
    readingGainHtml = `<div class="aw-lore-sec aw-book-reading-gain" data-aw-book-sec="readingGain" data-aw-book-gain="1">
        <div class="aw-lore-h">阅读收获</div>
        ${gainBodyHtml}
      </div>`;
  }

  const rawOccultNote = String((entry && entry.occultNote) || '').trim();
  const hasValidOccultNote = Boolean(rawOccultNote && !/^(?:无|none|null|-|—)$/i.test(rawOccultNote));
  let occultHtml = '';
  if (occultEnabled && hasValidOccultNote) {
    const occultBodyHtml = (revealed || browseAll)
      ? `<div class="aw-lore-txt">${bookFormatRichTextHtml(rawOccultNote)}</div>`
      : bookRenderMaskableBlockHtml('occultNote', rawOccultNote, maskCtx, {
        ariaLabel: '性质与神秘学定性',
      });
    occultHtml = `<div class="aw-lore-sec aw-book-occult-sec" data-aw-book-sec="occultNote" data-aw-book-occult="1">
        <div class="aw-lore-h">性质与神秘学定性</div>
        ${occultBodyHtml}
      </div>`;
  }

  const dossierHtml = `<article class="aw-cd-article aw-book-article" data-aw-book-article="${esc(formattedId)}">
    <div class="aw-book-dossier">
      ${bindingsHtml}
      ${quoteHtml}
      ${metaHtml}
      ${coreDefHtml}
      ${chaptersHtml}
      ${readingGainHtml}
      ${occultHtml}
    </div>
  </article>`;

  const canPeekEntry = !browseAll && maskableKeys.length > 0;
  const allEntryPeeked = canPeekEntry
    && maskableKeys.every(key => bookIsMaskKeyRevealed(key, maskCtx))
    && (!imageUrl || peekImage || revealed);
  const actionButtons = [];
  if (canPeekEntry) {
    actionButtons.push(`<button type="button" class="aw-chip aw-book-peek-entry-btn${allEntryPeeked ? ' aw-chip--on' : ''}" data-aw-book-peek-entry="1" data-aw-peek-state="${allEntryPeeked ? 'peeked' : 'masked'}" aria-pressed="${allEntryPeeked ? 'true' : 'false'}" title="${allEntryPeeked ? '盖回本条目全部临时遮罩' : '一次性临时翻开本条目全部遮罩（切走或关窗自动盖回）'}">${allEntryPeeked ? '盖回遮罩' : '偷看本条目'}</button>`);
  }
  const entryVisibleForShop = Boolean(titleOpen || titlePeeked);
  if (canUseBookShop && purchasable && entryVisibleForShop) {
    const entryIds = new Set([entry.id, entry.codexId].filter(Boolean).map(String));
    const sameIntent = Boolean(activeBookShopIntent && entryIds.has(String(activeBookShopIntent.entryId || '')));
    const buyActive = sameIntent && activeBookShopIntent.mode !== 'latest';
    const latestActive = sameIntent && activeBookShopIntent.mode === 'latest';
    actionButtons.push(`<button type="button" class="aw-chip aw-book-shop-btn${buyActive ? ' aw-chip--on' : ''}" data-aw-book-shop-action="buy" aria-pressed="${buyActive ? 'true' : 'false'}" title="${buyActive ? '点击取消本次购书安排' : '安排下轮到书店或报摊购入此书'}">${renderUiIcon('book_bag', 13)}<span>${buyActive ? '已安排买这本' : '买这本'}</span></button>`);
    if (isPeriodical) {
      actionButtons.push(`<button type="button" class="aw-chip aw-book-shop-btn${latestActive ? ' aw-chip--on' : ''}" data-aw-book-shop-action="latest" aria-pressed="${latestActive ? 'true' : 'false'}" title="${latestActive ? '点击取消本次追刊安排' : '安排下轮询问并购入该刊最新一期'}">${renderUiIcon('periodical_issue', 13)}<span>${latestActive ? '已安排问新刊' : '问最新一期'}</span></button>`);
    }
  }
  const entryPeekBtnHtml = actionButtons.length
    ? `<span class="aw-book-mask-actions">${actionButtons.join('')}</span>`
    : '';

  return {
    formattedId,
    infoTier,
    isRestricted,
    revealed,
    maskableKeys,
    hasImage: Boolean(imageUrl),
    allEntryPeeked,
    titleText: titleOpen || titlePeeked ? realTitle : BOOK_UNKNOWN_TITLE,
    titleHtml,
    emblemHtml,
    illustrationHtml,
    illustrationSpec,
    tagPillsHtml: headerPills.join(''),
    maskActionsHtml: entryPeekBtnHtml,
    dossierHtml
  };
}

function renderBookDetailHtml(entry, options = {}) {
  if (!entry || typeof entry !== 'object') {
    return '<div class="aw-note-muted">未找到该书籍词条。</div>';
  }
  const parts = renderBookDossierParts(entry, options);
  return renderCodexDetailCard({
    titleHtml: parts.titleHtml,
    tagPillsHtml: parts.tagPillsHtml,
    maskActionsHtml: parts.maskActionsHtml,
    illustrationHtml: parts.illustrationHtml,
    dossierHtml: parts.dossierHtml,
    hookSpec: { mode: 'hidden' },
    rootClass: 'aw-book-detail-card',
    rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}" data-aw-book-restricted="${parts.isRestricted ? '1' : '0'}" data-aw-book-revealed="${parts.revealed ? '1' : '0'}"`
  });
}

function createBookCodexPage(_ctx) {
  const baseCtx = _ctx || {};
  return {
    id: 'book',
    label: '书籍',
    title: '书籍图鉴',
    order: 45,
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return typeof opts.api?.pool?.isDomainEnabled === 'function' ? opts.api.pool.isDomainEnabled('book') !== false : true;
    },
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
      const targetUI = (openCtx && openCtx.UI) || baseCtx.UI;
      if (targetUI) {
        targetUI.codexHereOnly = false;
        targetUI.phenologyOnlyHere = false;
      }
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
      const rawEntries = rawBooks.filter(entry => entry && entry.enabled !== false && !entry.disabled);
      const packFiltered = filterEntriesByActivePack(rawEntries, 'book', pageCtx);
      const entries = packFiltered.entries;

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
      const hereOnly = Boolean(UI && UI.codexHereOnly);
      const regionInfo = codexResolveCurrentRegionInfo(UI, api, opts);

      const searchMatchByKey = new Map();
      const filtered = entries.filter((entry, idx) => {
        if (hereOnly && (!regionInfo.hasRegion || !matchesCurrentRegion(entry, regionInfo.regionId, { api }))) return false;
        const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
        const entryTier = String(entry.infoTier || '公开').trim() || '公开';
        if (selectedCategory === 'periodical') {
          if (!bookIsPeriodicalEntry(entry)) return false;
        } else if (selectedCategory === 'today') {
          if (!bookIsPublishedTodayHere(entry)) return false;
        } else if (selectedCategory !== 'all' && macroCategory !== selectedCategory) {
          return false;
        }
        if (selectedInfoTier !== 'all' && entryTier !== selectedInfoTier) return false;

        if (!searchQ) return true;

        const key = bookEntryKey(entry, idx);
        const revealed = bookIsEntryRevealed(entry, codex);
        const isPeekTarget = Boolean(pageState.peek && String(pageState.peek.entryId || '') === key);
        const peekFields = isPeekTarget && pageState.peek.fields instanceof Set ? pageState.peek.fields : new Set();

        const bindingTexts = Array.isArray(entry.bindings)
          ? entry.bindings.map(b => b && `${b.name || ''} ${b.quality || ''}`).filter(Boolean)
          : [];
        const bindingDescTexts = (entry.bindingAppearances && typeof entry.bindingAppearances === 'object')
          ? Object.values(entry.bindingAppearances).filter(Boolean)
          : [];

        if (!revealed && !browseAll) {
          // Strict anti-spoiler search: only non-spoiler metadata & currently peeked fields (bindings are masked!)
          const titleVisible = peekFields.has('__all__') || peekFields.has('title');
          const bindingsVisible = peekFields.has('__all__') || peekFields.has('bindings');
          const peekedPrimary = titleVisible ? [entry.name] : [];
          const peekedAliases = titleVisible ? (Array.isArray(entry.aliases) ? entry.aliases : []) : [];
          const evalRes = codexSearchEvaluate(searchQ, {
            primaryNames: [entry.id, ...peekedPrimary],
            aliases: peekedAliases,
            titles: [macroCategory],
            geo: [],
            extra: [
              entryTier,
              entry.publishSchedule,
              ...(bindingsVisible ? [...bindingTexts, ...bindingDescTexts, entry.appearance] : [])
            ]
          });
          if (!evalRes.matched) return false;
          searchMatchByKey.set(key, evalRes);
          return true;
        }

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
            .map(ch => String(ch.text || '').trim())
            .filter(Boolean)
          : [];
        const pubSum = String(entry.publicSummary || '').trim()
          || (!String(entry.hiddenSummary || '').trim() ? String(entry.coreDefinition || '').trim() : '');
        const hidSum = (browseAll || peekFields.has('hiddenSummary'))
          ? String(entry.hiddenSummary || '').trim()
          : '';
        const gainText = String(entry.readingGain || '').trim();
        const occultText = occultEnabled ? String(entry.occultNote || '').trim() : '';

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
            ...bindingDescTexts,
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
      const periodicalTodayCount = entries.filter(e => bookIsPublishedTodayHere(e)).length;
      const revealedCount = entries.filter(e => bookIsEntryRevealed(e, codex)).length;
      const activeBookShopIntent = typeof api?.codex?.getBookShopIntent === 'function'
        ? api.codex.getBookShopIntent()
        : null;
      const canUseBookShop = Boolean(domainEnabled && typeof api?.codex?.queueBookShopIntent === 'function');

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
        hereOnly,
        regionInfo,
        macroOptions,
        tierOptions,
        searchQ,
        selectedCategory,
        selectedInfoTier,
        periodicalTodayCount,
        revealedCount,
        activeBookShopIntent,
        canUseBookShop,
        showMergeToggle: packFiltered.showMergeToggle,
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
        headKey: `book|${d.revealedCount}|${d.entries.length}|${d.periodicalTodayCount}|${d.domainEnabled}|${Boolean(pageState && pageState.browseAll)}|${d.hereOnly}|${d.regionInfo && d.regionInfo.regionId}|${d.UI && d.UI.activePackId || 'world'}|${Boolean(d.UI && d.UI.codexMergePacks)}`,
        titleHtml: `<div class="aw-card-title">${renderCodexBrandBreadcrumbHtml(liveCtx || baseCtx)} <span class="aw-note-muted">书籍图鉴</span> <span class="aw-tag-pill">已收录 ${d.revealedCount}/${d.entries.length}</span>${d.periodicalTodayCount > 0 ? ` <span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today-count="1">今日新刊 ${d.periodicalTodayCount}</span>` : ''}${d.domainEnabled ? '' : ' <span class="aw-tag-pill">唤醒已关闭</span>'}</div>`,
        closeAriaLabel: '关闭书籍图鉴',
        browseToggle: {
          pressed: Boolean(pageState && pageState.browseAll),
          dataAttribute: 'data-aw-book-browse="1"',
          title: '临时全览全部书名与全文内容（纯前端内存态，关闭或切页立即复位，绝不写入存档）',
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
        hereToggle: {
          pressed: Boolean(d.hereOnly),
          onToggle: () => {
            if (pageState) clearPagePeek(pageState);
            const c = liveCtx || (d.UI && d.UI.codexModal && d.UI.codexModal._awShell && d.UI.codexModal._awShell._ctx) || null;
            const targetUI = (c && c.UI) || d.UI;
            if (targetUI) {
              const nextHere = !Boolean(targetUI.codexHereOnly);
              targetUI.codexHereOnly = nextHere;
              targetUI.phenologyOnlyHere = nextHere;
            }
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
        searchPlaceholder: d.browseAll ? '搜书名、外号、分类、关联词、章节、装帧或地域…' : '搜编号、大类或分级…',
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
            label: '',
            ariaLabel: '分类',
            hideLabel: true,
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
            label: '',
            ariaLabel: '分级',
            hideLabel: true,
            attrName: 'data-aw-book-filter',
            value: d.selectedInfoTier,
            options: [
              ['all', '全部分级'],
              ...d.tierOptions.map(tier => [tier, tier])
            ]
          },
          {
            type: 'sort',
            domainId: 'book',
            value: d.sortMode,
            hideLabel: true,
            ariaLabel: '排序'
          }
        ]
      }),
      directory: (d, pageState) => {
        const summaryBannerHtml = d.hereOnly
          ? (d.regionInfo && d.regionInfo.hasRegion
            ? `<div class="aw-creature-pool-summary" data-aw-codex-pool-summary="1" data-aw-book-pool-summary="1">当前地区（${esc(d.regionInfo.regionName)}）流通与可发现书目：共 ${d.filtered.length}/${d.entries.length} 册</div>`
            : `<div class="aw-creature-pool-summary" data-aw-codex-pool-summary="1" data-aw-book-pool-summary="1">当前地区筛选：暂未获取到当前所在地（0/${d.entries.length} 册）</div>`)
          : `<div class="aw-creature-pool-summary" data-aw-codex-pool-summary="1" data-aw-book-pool-summary="1">典籍与刊物目录 · 当前显示：${d.filtered.length}/${d.entries.length} 册${d.periodicalTodayCount > 0 ? ` · 今日新刊：${d.periodicalTodayCount}` : ''}</div>`;
        if (!d.filtered.length) {
          const emptyText = d.entries.length === 0
            ? '当前世界书尚未载入《书籍与刊物》条目。'
            : (d.hereOnly && d.regionInfo && !d.regionInfo.hasRegion
              ? '暂未获取到当前所在地，待首楼同步地点后即可按当前大区筛选。'
              : (d.hereOnly ? '当前所在大区与筛选条件下没有匹配的书籍。' : '当前筛选或搜索条件下没有匹配的书籍。'));
          const resetActionHtml = d.hereOnly && d.entries.length > 0
            ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-dir-reset="here-only" data-aw-cx="reset-here-only">查看全部地区</button></div>'
            : '';
          return {
            mode: 'grouped-tree',
            listClass: 'aw-book-list',
            pickAttrName: 'data-aw-book-pick',
            headerSlotHtml: summaryBannerHtml,
            emptyText,
            resetActionHtml,
            groups: []
          };
        }

        const bucketMap = new Map();
        for (const macro of BOOK_MACRO_CATEGORIES) {
          bucketMap.set(macro, []);
        }
        const peekEntryId = pageState && pageState.peek ? String(pageState.peek.entryId || '') : '';
        const peekFields = pageState && pageState.peek && pageState.peek.fields instanceof Set ? pageState.peek.fields : null;

        d.filtered.forEach((entry, idx) => {
          const { macroCategory, subCategory } = bookSplitCategoryParts(entry);
          const key = bookEntryKey(entry, idx);
          const formattedId = bookFormatId(entry, idx);
          const infoTier = String(entry.infoTier || '公开').trim() || '公开';
          const revealed = bookIsEntryRevealed(entry, d.codex);
          const showPublic = revealed || d.browseAll;
          const titleTempPeeked = !showPublic && Boolean(peekEntryId && peekEntryId === key && peekFields && (peekFields.has('__all__') || peekFields.has('title')));
          const showTitleInDir = showPublic || titleTempPeeked;
          const aliases = bookCleanList(entry.aliases);
          const aliasPreview = aliases.length ? aliases[0] : '';
          const searchHit = d.searchMatchByKey.get(key) || { tier: 0, rank: 0 };

          const badges = [];
          if (bookIsPublishedTodayHere(entry)) {
            badges.push('<span class="aw-tag-pill aw-book-today-pill" data-aw-book-fresh="1" data-aw-book-today="1">今日新刊</span>');
          }
          if (showPublic && subCategory) {
            badges.push(`<span class="aw-tag-pill aw-book-subcat-tag" data-aw-book-subcat="${esc(subCategory)}">${esc(subCategory)}</span>`);
          }
          badges.push(`<span class="aw-tag-pill aw-book-tier-pill" data-aw-book-tier="${esc(infoTier)}" data-aw-book-info-tier="${esc(infoTier)}">${esc(infoTier)}</span>`);
          if (!revealed) {
            badges.push('<span class="aw-tag-pill aw-book-unread-pill" data-aw-book-unread="1">未揭示</span>');
          }

          const item = {
            id: key,
            pickAttrName: 'data-aw-book-pick',
            pickAttrValue: key,
            groupId: macroCategory,
            iconHtml: `<span class="aw-dir-idx aw-book-dir-idx">#${esc(formattedId)}</span>`,
            title: showTitleInDir ? (entry.name || '未命名书籍') : BOOK_UNKNOWN_TITLE,
            subtitle: (showTitleInDir && aliasPreview) ? `「${aliasPreview}」` : '',
            badgeHtml: `<span class="aw-dir-badges">${badges.join('')}</span>`,
            extraAttrs: `data-aw-book-item="${esc(key)}" data-aw-book-id="${esc(formattedId)}" data-aw-book-macro="${esc(macroCategory)}" data-aw-book-tier="${esc(infoTier)}" data-aw-book-revealed="${revealed ? '1' : '0'}"${titleTempPeeked ? ' data-aw-book-dir-peeked="1"' : ''}`,
            sortMeta: {
              pinTop: bookIsPublishedTodayHere(entry),
              codexOnly: String(entry.refreshMode || '').includes('仅图鉴'),
              inHerePool: !String(entry.refreshMode || '').includes('仅图鉴'),
              probFrac: Math.max(0, Math.min(1, Number(entry.rarityWeight || 50) / 100)),
              isRevealed: showPublic,
              isCollected: revealed,
              publicTitle: showPublic ? String(entry.name || key) : `#${formattedId}`,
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
          headerSlotHtml: summaryBannerHtml,
          groups
        };
      },
      article: (d, pageState) => {
        if (!d.selectedEntry) {
          const emptyMsg = d.hereOnly && d.regionInfo && !d.regionInfo.hasRegion
            ? '暂未获取到当前所在地，关闭「当前地区」筛选即可浏览全部典籍与期刊。'
            : (d.hereOnly && d.regionInfo
              ? `当前所在大区（${esc(d.regionInfo.regionName)}）与筛选条件下暂无匹配的典籍或期刊。`
              : '请在左侧目录选择一册典籍或期刊查看详情。');
          const resetBtn = d.hereOnly ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-cx="reset-here-only">查看全部地区</button></div>' : '';
          return {
            emptyHtml: `<div class="aw-note-muted">${emptyMsg}${resetBtn}</div>`
          };
        }
        const st = ensureCanonicalPageState(pageState);
        const browseAll = Boolean(st.browseAll);
        const revealed = bookIsEntryRevealed(d.selectedEntry, d.codex);
        const isPeekTarget = Boolean(st.peek && String(st.peek.entryId || '') === String(d.curKey || ''));
        const peekFields = isPeekTarget && st.peek.fields instanceof Set ? st.peek.fields : new Set();
        const peekImage = isPeekTarget && Boolean(st.peek && st.peek.image);

        const parts = renderBookDossierParts(d.selectedEntry, {
          occultEnabled: d.occultEnabled,
          revealed,
          browseAll,
          peekFields,
          peekImage,
          canUseBookShop: d.canUseBookShop,
          activeBookShopIntent: d.activeBookShopIntent
        });
        return {
          entry: d.selectedEntry,
          entryId: d.curKey,
          title: parts.titleText,
          titleHtml: parts.titleHtml,
          tagPillsHtml: parts.tagPillsHtml,
          maskActionsHtml: parts.maskActionsHtml,
          cueBtnHtml: '',
          peekBannerHtml: '',
          illustrationHtml: parts.illustrationHtml,
          illustrationSpec: parts.illustrationSpec,
          dossierHtml: `${renderCodexTriggerGuideHtml({ domain: 'book', entry: d.selectedEntry })}${parts.dossierHtml || ''}`,
          fragmentSelector: '[data-aw-book-mask]',
          onFragment: btn => {
            const key = btn && btn.getAttribute ? btn.getAttribute('data-aw-book-mask') : '';
            if (!key) return;
            togglePageEntryFragmentPeek(st, d.curKey, key, parts.maskableKeys);
          },
          bindActions: (reader, _spec, _st, liveCtx, reqRender) => {
            const peekBtn = reader && reader.querySelector ? reader.querySelector('[data-aw-book-peek-entry]') : null;
            if (peekBtn) {
              peekBtn.onclick = ev => {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                if (parts.allEntryPeeked) {
                  clearPagePeek(st);
                } else {
                  peekPageEntryFull(st, d.curKey, parts.maskableKeys, parts.hasImage && !revealed);
                }
                if (typeof reqRender === 'function') reqRender(true);
              };
            }
            const shopBtns = reader && reader.querySelectorAll ? Array.from(reader.querySelectorAll('[data-aw-book-shop-action]')) : [];
            const targetEntry = d.selectedEntry;
            const targetId = targetEntry ? String(targetEntry.id || targetEntry.codexId || '') : '';
            for (const btn of shopBtns) {
              btn.onclick = ev => {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                if (!targetEntry || !targetId || typeof d.api?.codex?.queueBookShopIntent !== 'function') return;
                const mode = btn.getAttribute('data-aw-book-shop-action') === 'latest' ? 'latest' : 'buy';
                const current = typeof d.api?.codex?.getBookShopIntent === 'function'
                  ? d.api.codex.getBookShopIntent()
                  : null;
                const isSame = Boolean(
                  current && current.active
                  && String(current.entryId || '') === targetId
                  && (current.mode === 'latest' ? 'latest' : 'buy') === mode
                );
                if (isSame) {
                  d.api.codex.clearBookShopIntent?.();
                } else {
                  d.api.codex.queueBookShopIntent({ entryId: targetId, mode });
                }
                const toastCtx = liveCtx || baseCtx || { UI: d.UI, opts: d.opts };
                if (typeof toastCtx.syncBookShopToast === 'function') {
                  toastCtx.syncBookShopToast({ forceShow: !isSame });
                } else {
                  bookShopSyncToast(toastCtx, { forceShow: !isSame });
                }
                if (typeof reqRender === 'function') reqRender(true);
              };
            }
          },
          rootClass: 'aw-book-detail-card',
          rootAttrs: `data-aw-book-detail="${esc(parts.formattedId)}" data-aw-book-info-tier="${esc(parts.infoTier)}" data-aw-book-restricted="${parts.isRestricted ? '1' : '0'}" data-aw-book-revealed="${revealed ? '1' : '0'}"`
        };
      }
    }
  };
}

module.exports = {
  bookIsRestrictedInfoTier,
  createBookCodexPage
};
