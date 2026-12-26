const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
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

const BOOK_SHELF_TAG_RE = /<world_book_shelf\b[^>]*>([\s\S]*?)<\/world_book_shelf\s*>|&lt;world_book_shelf\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_shelf\s*&gt;/gi;
const BOOK_SHELF_STANDALONE_RE = /^(?:<world_book_shelf\b[\s\S]*<\/world_book_shelf\s*>|&lt;world_book_shelf\b[\s\S]*&lt;\/world_book_shelf\s*&gt;)$/i;

function bookShelfCardParseTags(rawText) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const cleanedSource = rawText.replace(BOOK_TAG_STRIP_HIDDEN_RE, ' ');
  const out = [];
  for (const m of cleanedSource.matchAll(BOOK_SHELF_TAG_RE)) {
    const rawBody = m[1] ?? m[2] ?? '';
    const body = bookTagCleanText(rawBody);
    if (!body) continue;
    const titleMatches = [...body.matchAll(/《([^《》\r\n]{1,60})》/g)].map(x => String(x[1] || '').trim()).filter(Boolean);
    const lines = body.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    let sceneName = '';
    let mentionedTitles = [];
    if (titleMatches.length) {
      mentionedTitles = [...new Set(titleMatches)];
      const head = body.split(/[｜|：:\r\n]/)[0].replace(/《[^《》]+》/g, '').trim();
      sceneName = head || '当前书架';
    } else if (lines.length === 1) {
      sceneName = lines[0];
    } else {
      sceneName = lines[0] || '当前书架';
      mentionedTitles = [...new Set(lines.slice(1).map(s => s.replace(/^[-•·*\d.、\s]+/, '').trim()).filter(Boolean))];
    }
    const residues = [...new Set([body, rawBody.trim(), sceneName, ...lines].filter(Boolean))];
    const anchors = bookTagExtractAnchors(cleanedSource, m.index ?? 0, m[0].length);
    out.push({ sceneName, mentionedTitles, residues, rawBody: body, ...anchors });
  }
  return out;
}

function bookShelfCardResolveItems(tagData, floorShelf) {
  if (!tagData || !floorShelf || !Array.isArray(floorShelf.items) || !floorShelf.items.length) return [];
  const validItems = floorShelf.items.filter(item => item && item.name && item.infoTier !== '失传');
  if (!validItems.length) return [];
  if (Array.isArray(tagData.mentionedTitles) && tagData.mentionedTitles.length > 0) {
    const wanted = new Set(tagData.mentionedTitles.map(s => String(s || '').trim()).filter(Boolean));
    return validItems.filter(item => wanted.has(String(item.name).trim()));
  }
  return validItems;
}

function bookShelfCardActionPhrase(item, mode) {
  const title = `《${String(item?.name || '').trim()}》`;
  if (mode === 'pickup') return `我俯身拾起${title}，仔细翻阅封面与扉页。`;
  if (mode === 'latest') return `我向店员询问${title}是否已到最新一期。`;
  return `我走上前仔细翻看${title}，准备购入。`;
}

function bookShelfCardFindTextarea(doc, host) {
  const docs = [doc, host?.document, host?.top?.document].filter(Boolean);
  for (const d of docs) {
    if (typeof d.querySelector !== 'function') continue;
    const el = d.querySelector('#send_textarea');
    if (el && typeof el.value === 'string') return el;
  }
  return null;
}

function bookShelfCardToggleDraftPhrase(doc, host, phrase, add) {
  const textarea = bookShelfCardFindTextarea(doc, host);
  if (!textarea || !phrase) return;
  const cur = String(textarea.value || '');
  let next = cur;
  if (add) {
    if (!cur.includes(phrase)) {
      next = cur.trim() ? `${cur.trimEnd()}\n${phrase}` : phrase;
    }
  } else if (cur.includes(phrase)) {
    next = cur
      .replace(new RegExp(`(?:\\r?\\n)?${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), '')
      .trim();
  }
  if (next !== cur) {
    textarea.value = next;
    try {
      const win = textarea.ownerDocument?.defaultView || host;
      const Ev = win?.Event || (typeof Event === 'function' ? Event : null);
      if (Ev && typeof textarea.dispatchEvent === 'function') {
        textarea.dispatchEvent(new Ev('input', { bubbles: true }));
      }
    } catch (e) { /* ignore synthetic event error */ }
  }
}

function bookShelfCardRetractDraftForIntent(doc, host, intent) {
  if (!intent || !intent.name) return;
  const modes = intent.mode ? [intent.mode, 'buy', 'latest', 'pickup'] : ['buy', 'latest', 'pickup'];
  for (const m of new Set(modes)) {
    bookShelfCardToggleDraftPhrase(doc, host, bookShelfCardActionPhrase({ name: intent.name }, m), false);
  }
}

function bookShelfCardItemActionMode(item, shelfMode) {
  if (shelfMode === 'wild' || !item?.purchasable) return 'pickup';
  if (item?.isPeriodical) return 'latest';
  return 'buy';
}

// Only the floor projection authorizes covers. Today's unlocked flag controls actions, not artwork.
function bookShelfCardCoverHtml(item) {
  const raw = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
  let src = '';
  if (/^https?:\/\/[^/]/i.test(raw) && !/[\s\x00-\x1f\x7f<>"\\]/u.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.hostname && !url.username && !url.password) src = url.href;
    } catch { /* Malformed links use the same neutral imprint as absent covers. */ }
  }
  const icon = item.isPeriodical ? 'periodical_issue' : (item.contentMode === 'improvisable' ? 'stk_scroll' : 'book_tome');
  const img = src ? `<img class="aw-book-cover-img" alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async" src="${esc(src)}">` : '';
  return `<span class="aw-book-cover" aria-hidden="true">${renderUiIcon(icon, 18)}${img}</span>`;
}

function bookShelfCardBindCovers(node) {
  node.querySelectorAll?.('img.aw-book-cover-img').forEach(img => {
    const box = img.parentElement;
    img.onload = () => box.setAttribute('data-aw-cover-state', 'ready');
    img.onerror = () => {
      box.setAttribute('data-aw-cover-state', 'error');
      img.removeAttribute('src');
    };
    if (img.complete) {
      if (img.naturalWidth) img.onload();
      else img.onerror();
    }
  });
}

function bookShelfCardBuildHtml(tagData, floorShelf, items, activeIntent) {
  if (!Array.isArray(items) || !items.length) return '';
  const isWild = floorShelf?.mode === 'wild';
  const sceneTitle = tagData?.sceneName || floorShelf?.siteName || (isWild ? '野外书卷' : '当前书架');
  const headerIcon = renderUiIcon(isWild ? 'stk_scroll' : 'book_tome', 14);
  const modeBadge = isWild ? `野外偶遇 · ${items.length} 册` : `在架书目 · ${items.length} 册`;

  const rowsHtml = items.map(item => {
    const actionMode = bookShelfCardItemActionMode(item, floorShelf?.mode);
    const isQueued = Boolean(
      activeIntent && activeIntent.active !== false
      && (activeIntent.entryId === item.id || activeIntent.id === item.id || activeIntent.codexId === item.codexId || activeIntent.name === item.name)
      && activeIntent.mode === actionMode
    );
    const actionIcon = renderUiIcon(
      actionMode === 'pickup' ? 'stk_scroll' : (actionMode === 'latest' ? 'periodical_issue' : 'book_bag'),
      12
    );
    const actionLabel = isQueued
      ? (actionMode === 'pickup' ? '已排入拾取 · 取消' : (actionMode === 'latest' ? '已排入追刊 · 取消' : '已排入购书 · 取消'))
      : (actionMode === 'pickup' ? '拾取翻阅' : (actionMode === 'latest' ? '询问新刊' : '购入'));

    let issueBadgeHtml = '';
    if (item.isPeriodical) {
      if (item.isPublishedToday) {
        issueBadgeHtml = '<span class="aw-bs-card-badge aw-bs-card-badge--fresh">今日新刊</span>';
      } else if (item.isPublishPendingToday) {
        const clk = item.publishReleaseClock ? `${item.publishReleaseClock}出刊` : '今日稍晚出刊';
        issueBadgeHtml = `<span class="aw-bs-card-badge aw-bs-card-badge--pending">${esc(clk)}</span>`;
      } else if (item.publishSchedule) {
        issueBadgeHtml = `<span class="aw-bs-card-badge">${esc(item.publishSchedule)}</span>`;
      }
    }

    const bindingText = `${item.bindingName || '常规装帧'}（${item.bindingQuality || '普通'}）`;
    const codexLabel = item.unlocked ? '查阅图鉴 ▸' : '收录图鉴';

    return `<div class="aw-bs-card-row" data-aw-bs-book-id="${esc(item.id)}">
      ${bookShelfCardCoverHtml(item)}
      <div class="aw-bs-card-row-top">
        <span class="aw-bs-card-title">《${esc(item.name)}》</span>
        <span class="aw-bs-card-binding">${esc(bindingText)}</span>
        ${issueBadgeHtml}
      </div>
      ${item.publicSummary ? `<div class="aw-bs-card-summary">${esc(item.publicSummary)}</div>` : ''}
      <div class="aw-bs-card-actions">
        <button type="button" class="aw-bs-card-btn${isQueued ? ' is-active' : ''}" data-aw-bs-card-action="1" data-aw-bs-book-id="${esc(item.id)}" data-aw-bs-book-name="${esc(item.name)}" data-aw-bs-mode="${esc(actionMode)}">${actionIcon}<span>${esc(actionLabel)}</span></button>
        <button type="button" class="aw-bs-card-btn aw-bs-card-btn--codex" data-aw-bs-card-codex="1" data-aw-bs-book-id="${esc(item.id)}" data-aw-bs-book-name="${esc(item.name)}" data-aw-bs-unlocked="${item.unlocked ? '1' : '0'}">${esc(codexLabel)}</button>
      </div>
    </div>`;
  }).join('');

  return `<div class="aw-book-shelf-card" data-aw-book-shelf="1" data-aw-ignore="1" data-aw-bs-scene="${esc(sceneTitle)}" data-aw-bs-mode="${esc(floorShelf?.mode || 'city')}">
    <div class="aw-bs-card-head">
      <span class="aw-bs-card-head-title">${headerIcon}<span>${esc(sceneTitle)}</span></span>
      <span class="aw-bs-card-head-meta">${esc(modeBadge)}</span>
    </div>
    <div class="aw-bs-card-list">${rowsHtml}</div>
  </div>`;
}

function bookShelfCardWireEvents(container, { opts, host, doc, onMutated } = {}) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  bookShelfCardBindCovers(container);
  const api = opts?.api;
  container.querySelectorAll('[data-aw-bs-card-action="1"]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const entryId = btn.getAttribute?.('data-aw-bs-book-id') || '';
      const name = btn.getAttribute?.('data-aw-bs-book-name') || '';
      const mode = btn.getAttribute?.('data-aw-bs-mode') || 'buy';
      if (!entryId || typeof api?.codex?.queueBookShopIntent !== 'function') return;
      const cur = typeof api.codex.getBookShopIntent === 'function' ? api.codex.getBookShopIntent() : null;
      const curActive = Boolean(cur && cur.active !== false && (cur.entryId || cur.id || cur.name));
      const same = Boolean(curActive && (cur.entryId === entryId || cur.id === entryId || cur.name === name) && cur.mode === mode);
      const phrase = bookShelfCardActionPhrase({ name }, mode);
      if (same) {
        api.codex.clearBookShopIntent?.();
        bookShelfCardToggleDraftPhrase(doc, host, phrase, false);
      } else {
        if (curActive && cur.name) {
          bookShelfCardToggleDraftPhrase(doc, host, bookShelfCardActionPhrase({ name: cur.name }, cur.mode), false);
        }
        api.codex.queueBookShopIntent({ entryId, mode });
        bookShelfCardToggleDraftPhrase(doc, host, phrase, true);
      }
      if (typeof onMutated === 'function') onMutated();
    };
  });
  container.querySelectorAll('[data-aw-bs-card-codex="1"]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const entryId = btn.getAttribute?.('data-aw-bs-book-id') || '';
      const name = btn.getAttribute?.('data-aw-bs-book-name') || '';
      const unlocked = btn.getAttribute?.('data-aw-bs-unlocked') === '1';
      if (!entryId) return;
      if (!unlocked && typeof api?.codex?.manualRecord === 'function') {
        api.codex.manualRecord({ domain: 'book', entryId });
        if (typeof onMutated === 'function') onMutated();
        return;
      }
      if (typeof opts?.onOpenCodex === 'function') {
        opts.onOpenCodex(name || entryId, 'book');
      } else if (typeof opts?.openCodexEntry === 'function') {
        opts.openCodexEntry('book', name || entryId);
      } else if (typeof opts?.openCodex === 'function') {
        opts.openCodex('book');
      }
    };
  });
}

function createBookShelfCardRenderer(deps) {
  const { TF, opts, host, readMesTextStreaming, readRawFloorMessage, isNodeSkipped, resolveFontScale } = deps;

  const renderKeys = new WeakMap();

  function renderBookShelfCardsInMesText(mesText, streamingChecked = false, reserve = count => count) {
    if (!mesText || !TF.doc) return;
    const floorCtx = bookTagReadFloorContext(mesText, { readMesTextStreaming, readRawFloorMessage }, streamingChecked);
    if (floorCtx.skip) return;
    const { floorNum, rawSource } = floorCtx;

    const existingCards = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('[data-aw-book-shelf="1"]')).filter(el => !isNodeSkipped(el.parentNode, mesText))
      : [];
    const { allLiteralEls, nonEmptyLiteralEls, literalChunks } = bookTagCollectLiteralElements(mesText, 'world_book_shelf', isNodeSkipped);
    const tags = bookShelfCardParseTags(rawSource || literalChunks);

    const floorShelf = tags.length && typeof opts?.api?.codex?.getFloorBookShelf === 'function'
      ? opts.api.codex.getFloorBookShelf(floorNum)
      : null;
    const activeIntent = tags.length && typeof opts?.api?.codex?.getBookShopIntent === 'function'
      ? opts.api.codex.getBookShopIntent()
      : null;

    const resolvedCards = [];
    for (let tagIdx = 0; tagIdx < tags.length; tagIdx++) {
      const tag = tags[tagIdx];
      const items = bookShelfCardResolveItems(tag, floorShelf);
      if (items.length && reserve(1)) resolvedCards.push({ tag, items, tagIdx });
    }

    const fontScale = typeof resolveFontScale === 'function' ? resolveFontScale() : 1;
    const intentSig = activeIntent && activeIntent.active !== false && (activeIntent.entryId || activeIntent.id || activeIntent.name)
      ? `${activeIntent.entryId || activeIntent.id || activeIntent.name}:${activeIntent.mode || ''}`
      : '';
    const sig = resolvedCards.length
      ? `${floorNum}|${floorShelf?.mode || ''}|${fontScale}|${intentSig}|${resolvedCards.map(c => `${c.tag.sceneName}:${c.items.map(i => `${i.id}:${i.unlocked ? 1 : 0}`).join(',')}`).join(';')}`
      : '';
    const prevSig = mesText.getAttribute?.('data-aw-book-shelf-sig') || '';

    const cleanResiduals = (targetTags, insertNodes = []) => bookTagCleanResidualsInDom(mesText, targetTags, {
      doc: TF.doc,
      tagRegex: BOOK_SHELF_TAG_RE,
      standaloneTagRe: BOOK_SHELF_STANDALONE_RE,
      isNodeSkipped,
      insertNodes,
      allowTitleFragments: false
    });

    if (!resolvedCards.length) {
      if (existingCards.length || prevSig || allLiteralEls.length || tags.length) {
        TF.mutating = true;
        try {
          existingCards.forEach(bookTagRemoveDomNode);
          allLiteralEls.forEach(bookTagRemoveDomNode);
          if (tags.length) cleanResiduals(tags);
          renderKeys.delete(mesText);
          mesText.removeAttribute?.('data-aw-book-shelf-sig');
        } finally {
          TF.mutating = false;
        }
      }
      return;
    }

    // Cover changes (including revocation) and discarded tag bodies never enter DOM signatures.
    const renderKey = JSON.stringify([sig, tags.map(t => t.rawBody), resolvedCards.map(c => c.items.map(i => i.imageUrl || ''))]);
    if (prevSig && renderKeys.get(mesText) === renderKey && existingCards.length === resolvedCards.length && !allLiteralEls.length) {
      for (const node of existingCards) deps.syncBookTheme?.(node);
      return;
    }

    TF.mutating = true;
    try {
      const mountedNodes = [];
      const consumedLiteralEls = new Set();

      for (let i = 0; i < resolvedCards.length; i++) {
        const { tag, items, tagIdx } = resolvedCards[i];
        const cardNode = bookTagHtmlToNode(TF.doc, bookShelfCardBuildHtml(tag, floorShelf, items, activeIntent));
        if (!cardNode) continue;
        cardNode.style?.setProperty?.('--aw-font-scale', String(fontScale));
        deps.syncBookTheme?.(cardNode);
        const litEl = bookTagMatchLiteralElement(nonEmptyLiteralEls, consumedLiteralEls, tagIdx, tag.rawBody);
        const prevCard = existingCards[i];
        if (litEl && (litEl.parentNode || litEl.parentElement)) {
          bookTagReplaceLiteralElement(TF.doc, litEl, mesText, [cardNode], isNodeSkipped);
          if (prevCard && prevCard !== litEl) bookTagRemoveDomNode(prevCard);
        } else if (prevCard && (prevCard.parentNode || prevCard.parentElement)) {
          const p = prevCard.parentNode || prevCard.parentElement;
          p.insertBefore(cardNode, prevCard);
          bookTagRemoveDomNode(prevCard);
        } else if (!cleanResiduals([tag], [cardNode])) {
          bookTagAppendBeforeProtectedTail(mesText, cardNode);
        }
        mountedNodes.push(cardNode);
      }

      for (let j = resolvedCards.length; j < existingCards.length; j++) bookTagRemoveDomNode(existingCards[j]);
      for (const el of allLiteralEls) {
        if (!consumedLiteralEls.has(el)) bookTagRemoveDomNode(el);
      }

      const resolvedTags = new Set(resolvedCards.map(c => c.tag));
      const droppedTags = tags.filter(t => !resolvedTags.has(t));
      if (droppedTags.length) cleanResiduals(droppedTags);

      renderKeys.set(mesText, renderKey);
      mesText.setAttribute?.('data-aw-book-shelf-sig', '1');
      for (const node of mountedNodes) {
        bookShelfCardWireEvents(node, {
          opts,
          host,
          doc: TF.doc,
          onMutated: () => typeof deps.refreshCards === 'function'
            ? deps.refreshCards(mesText)
            : renderBookShelfCardsInMesText(mesText, true)
        });
      }
    } finally {
      TF.mutating = false;
    }
  }

  return renderBookShelfCardsInMesText;
}

module.exports = {
  bookShelfCardParseTags,
  bookShelfCardResolveItems,
  bookShelfCardCoverHtml,
  bookShelfCardBindCovers,
  bookShelfCardBuildHtml,
  bookShelfCardWireEvents,
  bookShelfCardActionPhrase,
  bookShelfCardRetractDraftForIntent,
  createBookShelfCardRenderer
};
