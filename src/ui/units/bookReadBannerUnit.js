const { esc } = require('../host/domUtils');
const { bookShelfCardCoverHtml, bookShelfCardBindCovers } = require('./bookShelfCardUnit');
const {
  BOOK_TAG_STRIP_HIDDEN_RE,
  bookTagCleanText,
  bookTagExtractAnchors,
  bookTagRemoveDomNode,
  bookTagHtmlToNode,
  bookTagAppendBeforeProtectedTail,
  bookTagReadFloorContext,
  bookTagCollectLiteralElements,
  bookTagMatchLiteralElement,
  bookTagReplaceLiteralElement,
  bookTagCleanResidualsInDom
} = require('./bookTagDomUnit');

const BOOK_READ_TAG_RE = /<world_book_read\b[^>]*>([\s\S]*?)<\/world_book_read\s*>|&lt;world_book_read\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_read\s*&gt;/gi;
const BOOK_READ_STANDALONE_RE = /^(?:<world_book_read\b[\s\S]*<\/world_book_read\s*>|&lt;world_book_read\b[\s\S]*&lt;\/world_book_read\s*&gt;)$/i;

function bookReadBannerNormalizeTitle(raw) {
  const s = String(raw || '').normalize('NFKC').trim();
  if (!s) return '';
  return s
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s*(?:[×xX*]\s*\d+|（[^）]*）|\([^)]*\))\s*$/u, '')
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s+/g, '')
    .trim();
}

function bookReadBannerParseTags(rawText) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const cleanedSource = rawText.replace(BOOK_TAG_STRIP_HIDDEN_RE, ' ');
  const out = [];
  for (const m of cleanedSource.matchAll(BOOK_READ_TAG_RE)) {
    const rawBody = m[1] ?? m[2] ?? '';
    const body = bookTagCleanText(rawBody);
    if (!body) continue;
    const titles = [];
    for (const line of body.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      const bracketed = [...line.matchAll(/《([^《》\r\n]{1,60})》/g)].map(x => String(x[1] || '').trim()).filter(Boolean);
      if (bracketed.length) {
        titles.push(...bracketed);
      } else {
        for (const part of line.split(/[、，,;；｜|]/u)) {
          const clean = part.replace(/^[-•·*\d.、\s]+/, '').trim();
          if (clean) titles.push(clean);
        }
      }
    }
    const uniqueTitles = [...new Set(titles)];
    if (!uniqueTitles.length) continue;
    const residues = [...new Set([
      body,
      rawBody.trim(),
      ...uniqueTitles,
      ...uniqueTitles.map(t => `《${t}》`)
    ].filter(Boolean))];
    const anchors = bookTagExtractAnchors(cleanedSource, m.index ?? 0, m[0].length);
    out.push({ titles: uniqueTitles, residues, rawBody: body, ...anchors });
  }
  return out;
}

function bookReadBannerResolveTagItems(tag, { api, floorNum, floorShelf } = {}) {
  if (!tag || !Array.isArray(tag.titles) || !tag.titles.length) return [];
  if (typeof api?.codex?.resolveFloorBookReadItems === 'function') {
    const resolved = api.codex.resolveFloorBookReadItems(floorNum, tag.titles);
    return Array.isArray(resolved)
      ? resolved.filter(item => item && item.name && item.infoTier !== '失传' && item.contentMode !== 'codex_only')
      : [];
  }
  const sourceList = Array.isArray(floorShelf?.readItems)
    ? floorShelf.readItems
    : (Array.isArray(floorShelf?.items) ? floorShelf.items : []);
  if (!sourceList.length) return [];
  const byNorm = new Map();
  for (const item of sourceList) {
    if (!item || !item.name || item.infoTier === '失传' || item.contentMode === 'codex_only') continue;
    for (const key of [item.name, ...(Array.isArray(item.aliases) ? item.aliases : []), item.id, item.codexId]) {
      const norm = bookReadBannerNormalizeTitle(key);
      if (norm && !byNorm.has(norm)) byNorm.set(norm, item);
    }
  }
  const out = [];
  const seen = new Set();
  for (const rawTitle of tag.titles) {
    const norm = bookReadBannerNormalizeTitle(rawTitle);
    const hit = norm ? byNorm.get(norm) : null;
    if (hit && !seen.has(hit.id)) {
      seen.add(hit.id);
      out.push(hit);
    }
  }
  return out;
}

function bookReadBannerBuildHtml(item) {
  if (!item || !item.name) return '';
  const chapCount = Number(item.chapterCount) || 0;
  const isFixedCanon = item.contentMode === 'fixed_canon'
    || (!item.isPeriodical && chapCount > 0 && item.contentMode !== 'improvisable');
  const sealText = isFixedCanon ? '典籍展卷' : '书刊收录';
  const metaText = isFixedCanon
    ? (chapCount > 0 ? `${chapCount} 节正文章节已收录图鉴` : '正文章节已收录图鉴')
    : '档案已点亮';
  const ctaText = isFixedCanon ? '翻阅真本 ▸' : '查阅图鉴 ▸';
  const mode = isFixedCanon ? 'fixed_canon' : 'improvisable';
  return `<div class="aw-book-read-banner" role="button" tabindex="0" data-aw-book-read="1" data-aw-ignore="1" data-aw-book-id="${esc(item.id || item.name)}" data-aw-book-name="${esc(item.name)}" data-aw-book-mode="${mode}" aria-label="打开书籍图鉴：《${esc(item.name)}》">
    ${bookShelfCardCoverHtml(item)}
    <div class="aw-br-banner-main">
      <span class="aw-br-banner-title">《${esc(item.name)}》</span>
      <span class="aw-br-banner-seal">${esc(sealText)}</span>
      <span class="aw-br-banner-meta">${esc(metaText)}</span>
    </div>
    <span class="aw-br-banner-cta">${esc(ctaText)}</span>
  </div>`;
}

function bookReadBannerActivateOpen(bannerNode, opts) {
  if (!bannerNode) return;
  const entryId = bannerNode.getAttribute?.('data-aw-book-id') || '';
  const name = bannerNode.getAttribute?.('data-aw-book-name') || '';
  const target = entryId || name;
  if (!target) return;
  if (typeof opts?.onOpenCodex === 'function') {
    opts.onOpenCodex(target, 'book');
  } else if (typeof opts?.openCodexEntry === 'function') {
    opts.openCodexEntry('book', target);
  } else if (typeof opts?.openCodex === 'function') {
    opts.openCodex('book');
  }
}

function bookReadBannerWireEvents(bannerNode, { opts } = {}) {
  if (!bannerNode) return;
  bookShelfCardBindCovers(bannerNode);
  bannerNode.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    bookReadBannerActivateOpen(bannerNode, opts);
  };
  bannerNode.onkeydown = ev => {
    if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      bookReadBannerActivateOpen(bannerNode, opts);
    }
  };
}

function createBookReadBannerRenderer(deps) {
  const { TF, opts, readMesTextStreaming, readRawFloorMessage, isNodeSkipped, resolveFontScale } = deps;

  const renderKeys = new WeakMap();

  function renderBookReadBannersInMesText(mesText, streamingChecked = false, reserve = count => count) {
    if (!mesText || !TF.doc) return;
    const floorCtx = bookTagReadFloorContext(mesText, { readMesTextStreaming, readRawFloorMessage }, streamingChecked);
    if (floorCtx.skip) return;
    const { floorNum, rawSource } = floorCtx;

    const existingBanners = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('[data-aw-book-read="1"], .aw-book-read-banner')).filter(el => !isNodeSkipped(el.parentNode, mesText))
      : [];
    const { allLiteralEls, nonEmptyLiteralEls, literalChunks } = bookTagCollectLiteralElements(mesText, 'world_book_read', isNodeSkipped);
    const tags = bookReadBannerParseTags(rawSource || literalChunks);

    const api = opts?.api;
    const floorShelf = tags.length && typeof api?.codex?.resolveFloorBookReadItems !== 'function' && typeof api?.codex?.getFloorBookShelf === 'function'
      ? api.codex.getFloorBookShelf(floorNum)
      : null;

    const resolvedGroups = [];
    const resolvedItemsFlat = [];
    const seenBookIds = new Set();
    for (let tagIdx = 0; tagIdx < tags.length; tagIdx++) {
      const tag = tags[tagIdx];
      const items = bookReadBannerResolveTagItems(tag, { api, floorNum, floorShelf })
        .filter(item => {
          const key = String(item.id || item.name);
          if (seenBookIds.has(key)) return false;
          seenBookIds.add(key);
          return true;
        })
        .filter(() => reserve(1));
      if (items.length) {
        resolvedGroups.push({ tag, items, tagIdx });
        resolvedItemsFlat.push(...items);
      }
    }

    const fontScale = typeof resolveFontScale === 'function' ? resolveFontScale() : 1;
    const sig = resolvedItemsFlat.length
      ? `${floorNum}|${fontScale}|${resolvedItemsFlat.map(i => `${i.id}:${i.unlocked ? 1 : 0}:${i.chapterCount || 0}`).join(',')}`
      : '';
    const prevSig = mesText.getAttribute?.('data-aw-book-read-sig') || '';

    const cleanResiduals = (targetTags, insertNodes = []) => bookTagCleanResidualsInDom(mesText, targetTags, {
      doc: TF.doc,
      tagRegex: BOOK_READ_TAG_RE,
      standaloneTagRe: BOOK_READ_STANDALONE_RE,
      isNodeSkipped,
      insertNodes,
      allowTitleFragments: true
    });

    if (!resolvedItemsFlat.length) {
      if (existingBanners.length || prevSig || allLiteralEls.length || tags.length) {
        TF.mutating = true;
        try {
          existingBanners.forEach(bookTagRemoveDomNode);
          allLiteralEls.forEach(bookTagRemoveDomNode);
          if (tags.length) cleanResiduals(tags);
          renderKeys.delete(mesText);
          mesText.removeAttribute?.('data-aw-book-read-sig');
        } finally {
          TF.mutating = false;
        }
      }
      return;
    }

    const renderKey = JSON.stringify([sig, tags.map(t => t.rawBody), resolvedItemsFlat.map(i => i.imageUrl || '')]);
    if (prevSig && renderKeys.get(mesText) === renderKey && existingBanners.length === resolvedItemsFlat.length && !allLiteralEls.length) {
      for (const node of existingBanners) deps.syncBookTheme?.(node);
      return;
    }

    TF.mutating = true;
    try {
      const mountedNodes = [];
      const consumedLiteralEls = new Set();
      let prevIdx = 0;

      for (const { tag, items, tagIdx } of resolvedGroups) {
        const groupNodes = items.map(item => {
          const node = bookTagHtmlToNode(TF.doc, bookReadBannerBuildHtml(item));
          if (node) {
            node.style?.setProperty?.('--aw-font-scale', String(fontScale));
            deps.syncBookTheme?.(node);
          }
          return node;
        }).filter(Boolean);
        if (!groupNodes.length) continue;

        const litEl = bookTagMatchLiteralElement(nonEmptyLiteralEls, consumedLiteralEls, tagIdx, tag.rawBody);
        const prevAnchor = existingBanners[prevIdx];
        if (litEl && (litEl.parentNode || litEl.parentElement)) {
          bookTagReplaceLiteralElement(TF.doc, litEl, mesText, groupNodes, isNodeSkipped);
          for (let k = 0; k < groupNodes.length && prevIdx < existingBanners.length; k++, prevIdx++) {
            if (existingBanners[prevIdx] && existingBanners[prevIdx] !== litEl) bookTagRemoveDomNode(existingBanners[prevIdx]);
          }
        } else if (prevAnchor && (prevAnchor.parentNode || prevAnchor.parentElement)) {
          const p = prevAnchor.parentNode || prevAnchor.parentElement;
          for (const n of groupNodes) p.insertBefore(n, prevAnchor);
          for (let k = 0; k < groupNodes.length && prevIdx < existingBanners.length; k++, prevIdx++) {
            bookTagRemoveDomNode(existingBanners[prevIdx]);
          }
        } else if (!cleanResiduals([tag], groupNodes)) {
          for (const n of groupNodes) bookTagAppendBeforeProtectedTail(mesText, n);
        }
        mountedNodes.push(...groupNodes);
      }

      for (let j = prevIdx; j < existingBanners.length; j++) bookTagRemoveDomNode(existingBanners[j]);
      for (const el of allLiteralEls) {
        if (!consumedLiteralEls.has(el)) bookTagRemoveDomNode(el);
      }

      const resolvedTags = new Set(resolvedGroups.map(g => g.tag));
      const droppedTags = tags.filter(t => !resolvedTags.has(t));
      if (droppedTags.length) cleanResiduals(droppedTags);

      renderKeys.set(mesText, renderKey);
      mesText.setAttribute?.('data-aw-book-read-sig', '1');
      for (const node of mountedNodes) {
        bookReadBannerWireEvents(node, { opts });
      }
    } finally {
      TF.mutating = false;
    }
  }

  return renderBookReadBannersInMesText;
}

module.exports = {
  createBookReadBannerRenderer
};
