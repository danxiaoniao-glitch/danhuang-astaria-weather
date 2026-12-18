const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');

const BOOK_READ_TAG_RE = /<world_book_read\b[^>]*>([\s\S]*?)<\/world_book_read\s*>|&lt;world_book_read\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_read\s*&gt;/gi;
const BOOK_READ_STRIP_HIDDEN_RE = /<(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|script|style)\b[^>]*>[\s\S]*?<\/(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|script|style)\s*>|&lt;(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|script|style)\b[^&]*&gt;[\s\S]*?&lt;\/(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|script|style)\s*&gt;/gi;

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

function bookReadBannerCleanText(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|span|strong|em|b|i)\b[^>]*>/gi, '')
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function bookReadBannerParseTags(rawText) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const cleanedSource = rawText.replace(BOOK_READ_STRIP_HIDDEN_RE, ' ');
  const out = [];
  for (const m of cleanedSource.matchAll(BOOK_READ_TAG_RE)) {
    const rawBody = m[1] ?? m[2] ?? '';
    const body = bookReadBannerCleanText(rawBody);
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
    out.push({ titles: uniqueTitles, residues, rawBody: body });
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
  const iconHtml = renderUiIcon(isFixedCanon ? 'book_tome' : (item.isPeriodical ? 'periodical_issue' : 'stk_scroll'), 13);
  const sealText = isFixedCanon ? '典籍展卷' : '书刊收录';
  const metaText = isFixedCanon
    ? (chapCount > 0 ? `${chapCount} 节正文章节已收录图鉴` : '正文章节已收录图鉴')
    : '档案已点亮';
  const ctaText = isFixedCanon ? '翻阅真本 ▸' : '查阅图鉴 ▸';
  const mode = isFixedCanon ? 'fixed_canon' : 'improvisable';
  return `<div class="aw-book-read-banner" role="button" tabindex="0" data-aw-book-read="1" data-aw-ignore="1" data-aw-book-id="${esc(item.id || item.name)}" data-aw-book-name="${esc(item.name)}" data-aw-book-mode="${mode}" aria-label="打开书籍图鉴：《${esc(item.name)}》">
    <div class="aw-br-banner-main">
      <span class="aw-br-banner-seal">${iconHtml}<span>${esc(sealText)}</span></span>
      <span class="aw-br-banner-title">《${esc(item.name)}》</span>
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

function bookReadBannerCleanResidualsInDom(mesText, tags, { isNodeSkipped, removeDomNode, insertNodes } = {}) {
  if (!mesText || !Array.isArray(tags) || !tags.length) return false;
  const exactSet = new Set();
  const tailFragments = [];
  for (const tag of tags) {
    if (!tag) continue;
    for (const r of (tag.residues || [])) {
      const s = String(r || '').trim();
      if (s) exactSet.add(s);
    }
    const rawBody = String(tag.rawBody || '').trim();
    if (rawBody) tailFragments.push(rawBody);
    for (const t of (tag.titles || [])) {
      if (t) {
        tailFragments.push(`《${t}》`);
        tailFragments.push(t);
      }
    }
  }
  const uniqueFragments = [...new Set(tailFragments.filter(Boolean))].sort((a, b) => b.length - a.length);
  const nodesToInsert = Array.isArray(insertNodes) ? insertNodes.filter(Boolean) : (insertNodes ? [insertNodes] : []);
  let inserted = false;
  let cleanedCount = 0;
  const maxCleanCount = Math.max(1, tags.length);

  const insertAllBefore = (parent, refNode) => {
    if (!nodesToInsert.length || inserted || !parent) return;
    for (const n of nodesToInsert) {
      if (refNode) parent.insertBefore(n, refNode);
      else parent.appendChild(n);
    }
    inserted = true;
  };

  const isStandaloneLineMatch = text => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    if (/^(?:<world_book_read\b[\s\S]*<\/world_book_read\s*>|&lt;world_book_read\b[\s\S]*&lt;\/world_book_read\s*&gt;)$/i.test(trimmed)) return true;
    return exactSet.has(trimmed);
  };

  const tryRemoveEmptyBlock = el => {
    if (!el || el === mesText || el.nodeType !== 1) return;
    if (isNodeSkipped(el, mesText)) return;
    const tagName = String(el.tagName || '').toUpperCase();
    if (!['P', 'DIV', 'SPAN'].includes(tagName)) return;
    const hasRichChild = el.children && el.children.length > 0;
    if (!hasRichChild && !String(el.textContent || '').trim()) {
      removeDomNode(el);
    }
  };

  const visit = node => {
    if (!node || cleanedCount >= maxCleanCount) return;
    if (node !== mesText && node.nodeType === 1) {
      if (node.getAttribute?.('data-aw-ignore') === '1' || isNodeSkipped(node, mesText)) return;
    }
    if (node.nodeType === 3) {
      const rawVal = String(node.nodeValue || '');
      const trimmed = rawVal.trim();
      if (!trimmed) return;
      const parent = node.parentNode;
      if (!parent) return;

      if (isStandaloneLineMatch(trimmed)) {
        const siblings = parent.childNodes ? Array.from(parent.childNodes) : [];
        const hasOtherText = siblings.some(s => {
          if (s === node) return false;
          if (s.nodeType === 1 && String(s.tagName || '').toUpperCase() === 'BR') return false;
          if (s.nodeType === 1 && s.getAttribute?.('data-aw-ignore') === '1') return false;
          return Boolean(String(s.textContent || '').trim());
        });
        if (!hasOtherText || /^(?:<world_book_read\b|&lt;world_book_read\b)/i.test(trimmed)) {
          if (!hasOtherText && parent !== mesText && parent.parentNode) {
            insertAllBefore(parent.parentNode, parent);
          } else {
            insertAllBefore(parent, node);
          }
          removeDomNode(node);
          tryRemoveEmptyBlock(parent);
          cleanedCount++;
          return;
        }
      }

      let nextVal = rawVal.replace(BOOK_READ_TAG_RE, '');
      if (nextVal === rawVal) {
        const lines = nextVal.split(/\r?\n/);
        if (lines.length > 1 && isStandaloneLineMatch(lines[lines.length - 1])) {
          nextVal = lines.slice(0, -1).join('\n');
        } else {
          for (const frag of uniqueFragments) {
            const trimmedEnd = nextVal.trimEnd();
            if (trimmedEnd.endsWith(frag) && trimmedEnd.length > frag.length) {
              const prefix = trimmedEnd.slice(0, trimmedEnd.length - frag.length);
              if (/[\n。！？!?…」』”’]$/.test(prefix)) {
                nextVal = prefix.replace(/[ \t]+$/, '');
                break;
              }
            }
          }
        }
      }

      if (nextVal !== rawVal) {
        cleanedCount++;
        if (!nextVal.trim()) {
          if (parent !== mesText && parent.parentNode) {
            insertAllBefore(parent.parentNode, parent);
          } else {
            insertAllBefore(parent, node);
          }
          removeDomNode(node);
          tryRemoveEmptyBlock(parent);
        } else {
          node.nodeValue = nextVal;
          if (parent === mesText) {
            insertAllBefore(parent, node.nextSibling || null);
          } else if (parent.parentNode) {
            insertAllBefore(parent.parentNode, parent.nextSibling || null);
          }
        }
      }
      return;
    }
    const kids = node.childNodes ? Array.from(node.childNodes) : [];
    for (let i = kids.length - 1; i >= 0; i--) visit(kids[i]);
  };

  visit(mesText);
  return inserted;
}

function createBookReadBannerRenderer(deps) {
  const { TF, opts, readMesTextStreaming, readRawFloorMessage, isNodeSkipped, resolveFontScale } = deps;

  function renderBookReadBannersInMesText(mesText, streamingChecked = false) {
    if (!mesText || !TF.doc) return;
    const mesWrap = typeof mesText.closest === 'function' ? mesText.closest('.mes') : null;
    if (mesWrap?.getAttribute && (mesWrap.getAttribute('is_user') === 'true' || mesWrap.getAttribute('is_system') === 'true')) return;
    if (!streamingChecked) {
      const streaming = readMesTextStreaming(mesText);
      if (streaming.active) return;
    }
    const idWrap = typeof mesText.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
    const rawMesId = idWrap?.getAttribute?.('mesid');
    const parsedFloor = rawMesId != null && String(rawMesId).trim() !== '' ? Number(rawMesId) : NaN;
    const hasFloorId = Number.isInteger(parsedFloor) && parsedFloor >= 0;
    const floorNum = hasFloorId ? parsedFloor : 0;

    const rawLookup = hasFloorId ? readRawFloorMessage(floorNum) : null;
    if (rawLookup?.skip) return;

    const existingBanners = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('[data-aw-book-read="1"], .aw-book-read-banner'))
      : [];

    const removeDomNode = node => {
      if (!node) return;
      const parent = node.parentNode || node.parentElement;
      if (parent && typeof parent.removeChild === 'function') parent.removeChild(node);
      else if (typeof node.remove === 'function') node.remove();
    };

    const rawSource = typeof rawLookup?.text === 'string' ? rawLookup.text : '';
    const domLiteralEls = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('world_book_read')).filter(el => !isNodeSkipped(el, mesText))
      : [];
    const literalChunks = domLiteralEls.map(el => `<world_book_read>${el.textContent || ''}</world_book_read>`).join('\n');
    const tags = bookReadBannerParseTags(rawSource || literalChunks);

    const api = opts?.api;
    const floorShelf = tags.length && typeof api?.codex?.resolveFloorBookReadItems !== 'function' && typeof api?.codex?.getFloorBookShelf === 'function'
      ? api.codex.getFloorBookShelf(floorNum)
      : null;

    const resolvedGroups = [];
    const resolvedItemsFlat = [];
    const seenBookIds = new Set();
    for (const tag of tags) {
      const items = bookReadBannerResolveTagItems(tag, { api, floorNum, floorShelf })
        .filter(item => {
          const key = String(item.id || item.name);
          if (seenBookIds.has(key)) return false;
          seenBookIds.add(key);
          return true;
        });
      if (items.length) {
        resolvedGroups.push({ tag, items });
        resolvedItemsFlat.push(...items);
      }
    }

    const fontScale = typeof resolveFontScale === 'function' ? resolveFontScale() : 1;
    const rawTagSig = tags.map(t => t.rawBody).join('~');
    const sig = resolvedItemsFlat.length
      ? `${floorNum}|${fontScale}|${rawTagSig}|${resolvedItemsFlat.map(i => `${i.id}:${i.unlocked ? 1 : 0}:${i.chapterCount || 0}`).join(',')}`
      : '';
    const prevSig = mesText.getAttribute?.('data-aw-book-read-sig') || '';

    if (!resolvedItemsFlat.length) {
      if (existingBanners.length || prevSig || domLiteralEls.length || tags.length) {
        TF.mutating = true;
        try {
          existingBanners.forEach(removeDomNode);
          domLiteralEls.forEach(removeDomNode);
          if (tags.length) {
            bookReadBannerCleanResidualsInDom(mesText, tags, { isNodeSkipped, removeDomNode });
          }
          mesText.removeAttribute?.('data-aw-book-read-sig');
        } finally {
          TF.mutating = false;
        }
      }
      return;
    }

    if (prevSig === sig && existingBanners.length === resolvedItemsFlat.length && !domLiteralEls.length) {
      return;
    }

    const htmlToNode = htmlStr => {
      if (!htmlStr) return null;
      const box = TF.doc.createElement('div');
      box.innerHTML = htmlStr;
      return box.firstElementChild || box.firstChild || null;
    };

    const appendBeforeProtectedTail = bannerNode => {
      if (!bannerNode) return;
      const kids = Array.from(mesText.children || []);
      const tailAnchor = kids.find(ch => ch.classList?.contains?.('TH-render') || ch.classList?.contains?.('TH-collapse-code-block-button'));
      if (tailAnchor && tailAnchor.parentNode === mesText && typeof mesText.insertBefore === 'function') {
        mesText.insertBefore(bannerNode, tailAnchor);
      } else {
        mesText.appendChild(bannerNode);
      }
    };

    TF.mutating = true;
    try {
      const mountedNodes = [];
      let prevIdx = 0;
      for (let gIdx = 0; gIdx < resolvedGroups.length; gIdx++) {
        const { tag, items } = resolvedGroups[gIdx];
        const groupNodes = items.map(item => {
          const node = htmlToNode(bookReadBannerBuildHtml(item));
          if (node) node.style?.setProperty?.('--aw-font-scale', String(fontScale));
          return node;
        }).filter(Boolean);
        if (!groupNodes.length) continue;

        const litEl = domLiteralEls[gIdx];
        const prevAnchor = existingBanners[prevIdx];
        if (litEl && (litEl.parentNode || litEl.parentElement)) {
          const p = litEl.parentNode || litEl.parentElement;
          for (const n of groupNodes) p.insertBefore(n, litEl);
          removeDomNode(litEl);
          for (let k = 0; k < groupNodes.length && prevIdx < existingBanners.length; k++, prevIdx++) {
            if (existingBanners[prevIdx] && existingBanners[prevIdx] !== litEl) removeDomNode(existingBanners[prevIdx]);
          }
        } else if (prevAnchor && (prevAnchor.parentNode || prevAnchor.parentElement)) {
          const p = prevAnchor.parentNode || prevAnchor.parentElement;
          for (const n of groupNodes) p.insertBefore(n, prevAnchor);
          for (let k = 0; k < groupNodes.length && prevIdx < existingBanners.length; k++, prevIdx++) {
            removeDomNode(existingBanners[prevIdx]);
          }
        } else {
          if (!bookReadBannerCleanResidualsInDom(mesText, [tag], { isNodeSkipped, removeDomNode, insertNodes: groupNodes })) {
            for (const n of groupNodes) appendBeforeProtectedTail(n);
          }
        }
        mountedNodes.push(...groupNodes);
      }

      for (let j = prevIdx; j < existingBanners.length; j++) removeDomNode(existingBanners[j]);
      for (let j = resolvedGroups.length; j < domLiteralEls.length; j++) removeDomNode(domLiteralEls[j]);

      const resolvedTags = new Set(resolvedGroups.map(g => g.tag));
      const droppedTags = tags.filter(t => !resolvedTags.has(t));
      if (droppedTags.length) {
        bookReadBannerCleanResidualsInDom(mesText, droppedTags, { isNodeSkipped, removeDomNode });
      }

      mesText.setAttribute?.('data-aw-book-read-sig', sig);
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
  bookReadBannerNormalizeTitle,
  bookReadBannerParseTags,
  bookReadBannerResolveTagItems,
  bookReadBannerBuildHtml,
  bookReadBannerWireEvents,
  bookReadBannerCleanResidualsInDom,
  createBookReadBannerRenderer
};
