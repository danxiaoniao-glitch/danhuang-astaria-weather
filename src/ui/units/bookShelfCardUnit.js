const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');

const BOOK_SHELF_TAG_RE = /<world_book_shelf\b[^>]*>([\s\S]*?)<\/world_book_shelf\s*>|&lt;world_book_shelf\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_shelf\s*&gt;/gi;
const BOOK_SHELF_STRIP_HIDDEN_RE = /<(?:thinking|thought|think|recorder_thinking|analysis|reasoning|world_book_shop|book_shop_prompt|world_books|script|style)\b[^>]*>[\s\S]*?<\/(?:thinking|thought|think|recorder_thinking|analysis|reasoning|world_book_shop|book_shop_prompt|world_books|script|style)\s*>/gi;

function bookShelfCardCleanText(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|span|strong|em|b|i)\b[^>]*>/gi, '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function bookShelfCardParseTags(rawText) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const cleanedSource = rawText.replace(BOOK_SHELF_STRIP_HIDDEN_RE, ' ');
  const out = [];
  for (const m of cleanedSource.matchAll(BOOK_SHELF_TAG_RE)) {
    const rawBody = m[1] ?? m[2] ?? '';
    const body = bookShelfCardCleanText(rawBody);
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
    out.push({ sceneName, mentionedTitles, residues, rawBody: body });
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

function bookShelfCardCleanResidualsInDom(mesText, tags, { isNodeSkipped, removeDomNode, insertCard } = {}) {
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
  }
  tailFragments.sort((a, b) => b.length - a.length);
  let inserted = false;

  const isStandaloneLineMatch = text => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;
    if (/^<world_book_shelf\b[\s\S]*<\/world_book_shelf\s*>$/i.test(trimmed)) return true;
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
    if (!node) return;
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
          if (s.nodeType === 1 && (s.getAttribute?.('data-aw-book-shelf') === '1' || s.getAttribute?.('data-aw-ignore') === '1')) return false;
          return Boolean(String(s.textContent || '').trim());
        });
        if (!hasOtherText || /^<world_book_shelf\b/i.test(trimmed) || trimmed.includes('｜') || trimmed.includes('|')) {
          if (insertCard && !inserted) {
            if (!hasOtherText && parent !== mesText && parent.parentNode) {
              parent.parentNode.insertBefore(insertCard, parent);
            } else {
              parent.insertBefore(insertCard, node);
            }
            inserted = true;
          }
          removeDomNode(node);
          tryRemoveEmptyBlock(parent);
          return;
        }
      }

      let nextVal = rawVal.replace(BOOK_SHELF_TAG_RE, '');
      const lines = nextVal.split(/\r?\n/);
      if (lines.length > 1) {
        const keptLines = lines.filter(line => !isStandaloneLineMatch(line));
        if (keptLines.length !== lines.length) {
          nextVal = keptLines.join('\n');
        }
      }
      for (const frag of tailFragments) {
        if (!frag) continue;
        const trimmedEnd = nextVal.trimEnd();
        if (trimmedEnd.endsWith(frag) && trimmedEnd.length > frag.length) {
          const prefix = trimmedEnd.slice(0, trimmedEnd.length - frag.length);
          const boundaryOk = /[\s。！？!?…」』》”’\.\n]$/.test(prefix);
          const strongFrag = frag.includes('｜') || frag.includes('|') || frag.includes('《');
          if (boundaryOk && (strongFrag || prefix.endsWith('\n') || /[。！？!?…」』》”’]$/.test(prefix))) {
            nextVal = prefix.replace(/[ \t]+$/, '');
          }
        }
      }
      if (nextVal !== rawVal) {
        if (!nextVal.trim()) {
          if (insertCard && !inserted) {
            if (parent !== mesText && parent.parentNode) {
              parent.parentNode.insertBefore(insertCard, parent);
            } else {
              parent.insertBefore(insertCard, node);
            }
            inserted = true;
          }
          removeDomNode(node);
          tryRemoveEmptyBlock(parent);
        } else {
          node.nodeValue = nextVal;
          if (insertCard && !inserted && parent.parentNode) {
            if (parent === mesText) {
              if (node.nextSibling) parent.insertBefore(insertCard, node.nextSibling);
              else parent.appendChild(insertCard);
            } else if (parent.nextSibling) {
              parent.parentNode.insertBefore(insertCard, parent.nextSibling);
            } else {
              parent.parentNode.appendChild(insertCard);
            }
            inserted = true;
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

function createBookShelfCardRenderer(deps) {
  const { TF, opts, host, readMesTextStreaming, readRawFloorMessage, isNodeSkipped, resolveFontScale } = deps;

  function renderBookShelfCardsInMesText(mesText, streamingChecked = false) {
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

    const existingCards = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('[data-aw-book-shelf="1"]'))
      : [];

    const removeDomNode = node => {
      if (!node) return;
      if (typeof node.remove === 'function') node.remove();
      else if (node.parentNode && typeof node.parentNode.removeChild === 'function') node.parentNode.removeChild(node);
    };

    const rawSource = typeof rawLookup?.text === 'string' ? rawLookup.text : '';
    const domLiteralEls = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('world_book_shelf')).filter(el => !isNodeSkipped(el, mesText))
      : [];
    const literalChunks = domLiteralEls.map(el => `<world_book_shelf>${el.textContent || ''}</world_book_shelf>`).join('\n');
    const tags = bookShelfCardParseTags(rawSource || literalChunks);

    const floorShelf = tags.length && typeof opts?.api?.codex?.getFloorBookShelf === 'function'
      ? opts.api.codex.getFloorBookShelf(floorNum)
      : null;
    const activeIntent = tags.length && typeof opts?.api?.codex?.getBookShopIntent === 'function'
      ? opts.api.codex.getBookShopIntent()
      : null;

    const resolvedCards = [];
    for (const tag of tags) {
      const items = bookShelfCardResolveItems(tag, floorShelf);
      if (items.length) resolvedCards.push({ tag, items });
    }

    const fontScale = typeof resolveFontScale === 'function' ? resolveFontScale() : 1;
    const intentSig = activeIntent && activeIntent.active !== false && (activeIntent.entryId || activeIntent.id || activeIntent.name)
      ? `${activeIntent.entryId || activeIntent.id || activeIntent.name}:${activeIntent.mode || ''}`
      : '';
    const sig = resolvedCards.length
      ? `${floorNum}|${floorShelf?.mode || ''}|${fontScale}|${intentSig}|${resolvedCards.map(c => `${c.tag.sceneName}:${c.items.map(i => `${i.id}:${i.unlocked ? 1 : 0}`).join(',')}`).join(';')}`
      : '';
    const prevSig = mesText.getAttribute?.('data-aw-book-shelf-sig') || '';

    if (!resolvedCards.length) {
      if (existingCards.length || prevSig || domLiteralEls.length || tags.length) {
        TF.mutating = true;
        try {
          existingCards.forEach(removeDomNode);
          domLiteralEls.forEach(removeDomNode);
          if (tags.length) {
            bookShelfCardCleanResidualsInDom(mesText, tags, { isNodeSkipped, removeDomNode });
          }
          mesText.removeAttribute?.('data-aw-book-shelf-sig');
        } finally {
          TF.mutating = false;
        }
      }
      return;
    }

    if (prevSig === sig && existingCards.length === resolvedCards.length && !domLiteralEls.length) {
      return;
    }

    const htmlToNode = htmlStr => {
      if (!htmlStr) return null;
      const box = TF.doc.createElement('div');
      box.innerHTML = htmlStr;
      return box.firstElementChild || box.firstChild || null;
    };

    const appendBeforeProtectedTail = cardNode => {
      if (!cardNode) return;
      const kids = Array.from(mesText.children || []);
      const tailAnchor = kids.find(ch => ch.classList?.contains?.('TH-render') || ch.classList?.contains?.('TH-collapse-code-block-button'));
      if (tailAnchor && tailAnchor.parentNode === mesText && typeof mesText.insertBefore === 'function') {
        mesText.insertBefore(cardNode, tailAnchor);
      } else {
        mesText.appendChild(cardNode);
      }
    };

    TF.mutating = true;
    try {
      const mountedNodes = [];
      for (let i = 0; i < resolvedCards.length; i++) {
        const { tag, items } = resolvedCards[i];
        const cardNode = htmlToNode(bookShelfCardBuildHtml(tag, floorShelf, items, activeIntent));
        if (!cardNode) continue;
        cardNode.style?.setProperty?.('--aw-font-scale', String(fontScale));
        const litEl = domLiteralEls[i];
        const prevCard = existingCards[i];
        if (litEl && (litEl.parentNode || litEl.parentElement)) {
          const p = litEl.parentNode || litEl.parentElement;
          p.insertBefore(cardNode, litEl);
          removeDomNode(litEl);
          if (prevCard && prevCard !== litEl) removeDomNode(prevCard);
        } else if (prevCard && (prevCard.parentNode || prevCard.parentElement)) {
          const p = prevCard.parentNode || prevCard.parentElement;
          p.insertBefore(cardNode, prevCard);
          removeDomNode(prevCard);
        } else if (!bookShelfCardCleanResidualsInDom(mesText, [tag], { isNodeSkipped, removeDomNode, insertCard: cardNode })) {
          appendBeforeProtectedTail(cardNode);
        }
        mountedNodes.push(cardNode);
      }
      for (let j = resolvedCards.length; j < existingCards.length; j++) removeDomNode(existingCards[j]);
      for (let j = resolvedCards.length; j < domLiteralEls.length; j++) removeDomNode(domLiteralEls[j]);
      const resolvedTags = new Set(resolvedCards.map(c => c.tag));
      const droppedTags = tags.filter(t => !resolvedTags.has(t));
      if (droppedTags.length) {
        bookShelfCardCleanResidualsInDom(mesText, droppedTags, { isNodeSkipped, removeDomNode });
      }

      mesText.setAttribute?.('data-aw-book-shelf-sig', sig);
      for (const node of mountedNodes) {
        bookShelfCardWireEvents(node, {
          opts,
          host,
          doc: TF.doc,
          onMutated: () => renderBookShelfCardsInMesText(mesText, true)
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
  bookShelfCardBuildHtml,
  bookShelfCardWireEvents,
  bookShelfCardActionPhrase,
  bookShelfCardToggleDraftPhrase,
  bookShelfCardRetractDraftForIntent,
  bookShelfCardCleanResidualsInDom,
  createBookShelfCardRenderer
};
