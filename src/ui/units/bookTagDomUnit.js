const BOOK_TAG_STRIP_HIDDEN_RE = /<(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|commission_offer|commission_prompt|script|style)\b[^>]*>[\s\S]*?<\/(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|commission_offer|commission_prompt|script|style)\s*>|&lt;(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|commission_offer|commission_prompt|script|style)\b[^&]*&gt;[\s\S]*?&lt;\/(?:thinking|thought|think|recorder_thinking|analysis|reasoning|tp|world_book_shop|book_shop_prompt|world_books|commission_offer|commission_prompt|script|style)\s*&gt;/gi;

function bookTagCleanText(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|span|strong|em|b|i)\b[^>]*>/gi, '')
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function bookTagStripInlineFormatting(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, '')
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/[*_~`]+/g, '');
}

function bookTagExtractAnchors(cleanedSource, matchIndex, matchLength) {
  const src = String(cleanedSource || '');
  const idx = Number.isInteger(matchIndex) && matchIndex >= 0 ? matchIndex : 0;
  const len = Number.isInteger(matchLength) && matchLength >= 0 ? matchLength : 0;
  const rawBefore = src.slice(Math.max(0, idx - 72), idx);
  const rawAfter = src.slice(idx + len, idx + len + 72);
  const hasBreakBefore = !rawBefore.trim() || /\n[ \t]*$/.test(rawBefore);
  const hasBreakAfter = !rawAfter.trim() || /^[ \t]*\n/.test(rawAfter);

  const trimmedBefore = rawBefore.replace(/[ \t\r\n]+$/, '');
  const directTailMatch = /([^\r\n<>`*_~]{2,12})$/u.exec(trimmedBefore);
  const beforeAnchor = directTailMatch ? bookTagStripInlineFormatting(directTailMatch[1]).trim() : '';
  const beforeLastLine = bookTagStripInlineFormatting(trimmedBefore).split(/\r?\n/).pop()?.trim() || '';
  const blockBeforeAnchor = beforeLastLine.slice(-12);

  const trimmedAfter = rawAfter.replace(/^[ \t\r\n]+/, '');
  const afterFirstLine = bookTagStripInlineFormatting(trimmedAfter).split(/\r?\n/)[0]?.trim() || '';
  const afterAnchor = afterFirstLine.slice(0, 10);

  return { beforeAnchor, blockBeforeAnchor, afterAnchor, hasBreakBefore, hasBreakAfter };
}

function bookTagRemoveDomNode(node) {
  if (!node) return;
  const parent = node.parentNode || node.parentElement;
  if (parent && typeof parent.removeChild === 'function') parent.removeChild(node);
  else if (typeof node.remove === 'function') node.remove();
}

function bookTagHtmlToNode(doc, htmlStr) {
  if (!doc || !htmlStr) return null;
  const box = doc.createElement('div');
  box.innerHTML = htmlStr;
  return box.firstElementChild || box.firstChild || null;
}

function bookTagAppendBeforeProtectedTail(mesText, node) {
  if (!mesText || !node) return;
  const kids = Array.from(mesText.children || []);
  const tailAnchor = kids.find(ch => ch.classList?.contains?.('TH-render') || ch.classList?.contains?.('TH-collapse-code-block-button'));
  if (tailAnchor && tailAnchor.parentNode === mesText && typeof mesText.insertBefore === 'function') {
    mesText.insertBefore(node, tailAnchor);
  } else {
    mesText.appendChild(node);
  }
}

function bookTagReadFloorContext(mesText, { readMesTextStreaming, readRawFloorMessage }, streamingChecked = false) {
  const mesWrap = typeof mesText?.closest === 'function' ? mesText.closest('.mes') : null;
  if (mesWrap?.getAttribute && (mesWrap.getAttribute('is_user') === 'true' || mesWrap.getAttribute('is_system') === 'true')) {
    return { skip: true, floorNum: 0, rawSource: '' };
  }
  if (!streamingChecked && typeof readMesTextStreaming === 'function') {
    const streaming = readMesTextStreaming(mesText);
    if (streaming?.active) return { skip: true, floorNum: 0, rawSource: '' };
  }
  const idWrap = typeof mesText?.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
  const rawMesId = idWrap?.getAttribute?.('mesid');
  const parsedFloor = rawMesId != null && String(rawMesId).trim() !== '' ? Number(rawMesId) : NaN;
  const hasFloorId = Number.isInteger(parsedFloor) && parsedFloor >= 0;
  const floorNum = hasFloorId ? parsedFloor : 0;
  const rawLookup = hasFloorId && typeof readRawFloorMessage === 'function' ? readRawFloorMessage(floorNum) : null;
  if (rawLookup?.skip) return { skip: true, floorNum, rawSource: '' };
  return {
    skip: false,
    floorNum,
    rawSource: typeof rawLookup?.text === 'string' ? rawLookup.text : ''
  };
}

function bookTagCollectLiteralElements(mesText, tagName, isNodeSkipped) {
  const allLiteralEls = typeof mesText?.querySelectorAll === 'function'
    ? Array.from(mesText.querySelectorAll(tagName)).filter(el => !isNodeSkipped(el, mesText))
    : [];
  const nonEmptyLiteralEls = allLiteralEls.filter(el => Boolean(bookTagCleanText(el.textContent || '')));
  const literalChunks = nonEmptyLiteralEls
    .map(el => `<${tagName}>${el.textContent || ''}</${tagName}>`)
    .join('\n');
  return { allLiteralEls, nonEmptyLiteralEls, literalChunks };
}

function bookTagMatchLiteralElement(nonEmptyLiteralEls, consumedSet, tagIdx, rawBody) {
  if (!Array.isArray(nonEmptyLiteralEls) || !nonEmptyLiteralEls.length) return null;
  const targetBody = String(rawBody || '').trim();
  const direct = Number.isInteger(tagIdx) ? nonEmptyLiteralEls[tagIdx] : null;
  if (direct && !consumedSet.has(direct)) {
    if (!targetBody || bookTagCleanText(direct.textContent || '') === targetBody) {
      consumedSet.add(direct);
      return direct;
    }
  }
  if (targetBody) {
    for (const el of nonEmptyLiteralEls) {
      if (!consumedSet.has(el) && bookTagCleanText(el.textContent || '') === targetBody) {
        consumedSet.add(el);
        return el;
      }
    }
  }
  if (direct && !consumedSet.has(direct)) {
    consumedSet.add(direct);
    return direct;
  }
  return null;
}

function bookTagCloneCleanContainer(doc, parent) {
  const tag = String(parent?.tagName || 'p').toLowerCase();
  const copy = doc.createElement(tag);
  const cls = parent?.getAttribute?.('class');
  const st = parent?.getAttribute?.('style');
  if (cls) copy.setAttribute('class', cls);
  if (st) copy.setAttribute('style', st);
  return copy;
}

function bookTagIsBrNode(n) {
  return Boolean(n && n.nodeType === 1 && String(n.tagName || '').toUpperCase() === 'BR');
}

function bookTagIsMeaningfulSibling(n) {
  if (!n || bookTagIsBrNode(n)) return false;
  if (n.nodeType === 1 && n.getAttribute?.('data-aw-ignore') === '1') return false;
  return Boolean(String(n.textContent ?? n.nodeValue ?? '').trim());
}

function bookTagFollowingSiblingText(node) {
  const parent = node?.parentNode;
  if (!parent) return '';
  const kids = Array.from(parent.childNodes || []);
  const idx = kids.indexOf(node);
  if (idx < 0) return '';
  return kids.slice(idx + 1)
    .filter(s => !(s.nodeType === 1 && s.getAttribute?.('data-aw-ignore') === '1'))
    .map(s => bookTagIsBrNode(s) ? '\n' : String(s.textContent ?? s.nodeValue ?? ''))
    .join('');
}

function bookTagReplaceLiteralElement(doc, litEl, mesText, nodesToInsert, isNodeSkipped) {
  const parent = litEl?.parentNode || litEl?.parentElement;
  if (!parent) return false;
  const list = Array.isArray(nodesToInsert) ? nodesToInsert.filter(Boolean) : [];
  const pTag = String(parent.tagName || '').toUpperCase();
  if (parent !== mesText && parent.parentNode && ['P', 'DIV', 'SPAN'].includes(pTag) && !isNodeSkipped(parent, mesText)) {
    const kids = Array.from(parent.childNodes || parent.children || []);
    const idx = kids.indexOf(litEl);
    if (idx >= 0) {
      const hasBefore = kids.slice(0, idx).some(bookTagIsMeaningfulSibling);
      const hasAfter = kids.slice(idx + 1).some(bookTagIsMeaningfulSibling);
      const containerParent = parent.parentNode;
      if (!hasBefore && !hasAfter) {
        for (const n of list) containerParent.insertBefore(n, parent);
        bookTagRemoveDomNode(litEl);
        bookTagRemoveDomNode(parent);
        return true;
      }
      if (hasBefore && !hasAfter) {
        for (let k = idx - 1; k >= 0 && bookTagIsBrNode(kids[k]); k--) bookTagRemoveDomNode(kids[k]);
        bookTagRemoveDomNode(litEl);
        const ref = parent.nextSibling || null;
        for (const n of list) {
          if (ref) containerParent.insertBefore(n, ref);
          else containerParent.appendChild(n);
        }
        return true;
      }
      if (!hasBefore && hasAfter) {
        for (let k = idx + 1; k < kids.length && bookTagIsBrNode(kids[k]); k++) bookTagRemoveDomNode(kids[k]);
        bookTagRemoveDomNode(litEl);
        for (const n of list) containerParent.insertBefore(n, parent);
        return true;
      }
      if (list.length && doc) {
        for (let k = idx - 1; k >= 0 && bookTagIsBrNode(kids[k]); k--) bookTagRemoveDomNode(kids[k]);
        let moveStart = idx + 1;
        while (moveStart < kids.length && bookTagIsBrNode(kids[moveStart])) {
          bookTagRemoveDomNode(kids[moveStart]);
          moveStart++;
        }
        const afterBlock = bookTagCloneCleanContainer(doc, parent);
        for (let k = moveStart; k < kids.length; k++) afterBlock.appendChild(kids[k]);
        bookTagRemoveDomNode(litEl);
        const ref = parent.nextSibling || null;
        for (const n of list) {
          if (ref) containerParent.insertBefore(n, ref);
          else containerParent.appendChild(n);
        }
        if (ref) containerParent.insertBefore(afterBlock, ref);
        else containerParent.appendChild(afterBlock);
        return true;
      }
    }
  }
  for (const n of list) parent.insertBefore(n, litEl);
  bookTagRemoveDomNode(litEl);
  return true;
}

function bookTagBuildResidualSpec(tags, allowTitleFragments) {
  const exactSet = new Set();
  const tailFragments = [];
  const anchors = [];
  for (const tag of tags) {
    if (!tag) continue;
    for (const r of (tag.residues || [])) {
      const s = String(r || '').trim();
      if (s) exactSet.add(s);
    }
    const rawBody = String(tag.rawBody || '').trim();
    if (rawBody) tailFragments.push(rawBody);
    if (allowTitleFragments) {
      for (const t of (tag.titles || [])) {
        if (t) {
          tailFragments.push(`《${t}》`);
          tailFragments.push(t);
        }
      }
    }
    if (tag.beforeAnchor || tag.blockBeforeAnchor || tag.afterAnchor) {
      anchors.push({
        beforeAnchor: String(tag.beforeAnchor || ''),
        blockBeforeAnchor: String(tag.blockBeforeAnchor || ''),
        afterAnchor: String(tag.afterAnchor || ''),
        hasBreakAfter: tag.hasBreakAfter !== false
      });
    }
  }
  return {
    exactSet,
    uniqueFragments: [...new Set(tailFragments.filter(Boolean))].sort((a, b) => b.length - a.length),
    anchors
  };
}

function bookTagApplySpanCut({
  node,
  cutStart,
  cutEnd,
  keepLineBreakWhenEmpty = false,
  mesText,
  doc,
  nodesToInsert,
  isNodeSkipped,
  insertAllAt
}) {
  const rawVal = String(node.nodeValue || '');
  const beforePart = rawVal.slice(0, cutStart);
  const afterPart = rawVal.slice(cutEnd);
  const parent = node.parentNode;
  if (!parent) return;
  const pTag = String(parent.tagName || '').toUpperCase();
  const isSubBlock = parent !== mesText && Boolean(parent.parentNode) && ['P', 'DIV', 'SPAN'].includes(pTag) && !isNodeSkipped(parent, mesText);
  const kids = Array.from(parent.childNodes || parent.children || []);
  const idx = kids.indexOf(node);
  const hasBefore = Boolean(beforePart.trim()) || (idx > 0 && kids.slice(0, idx).some(bookTagIsMeaningfulSibling));
  const hasAfter = Boolean(afterPart.trim()) || (idx >= 0 && kids.slice(idx + 1).some(bookTagIsMeaningfulSibling));

  if (!hasBefore && !hasAfter) {
    if (isSubBlock) insertAllAt(parent.parentNode, parent);
    else insertAllAt(parent, node);
    bookTagRemoveDomNode(node);
    if (isSubBlock) {
      const hasRichChild = Array.from(parent.children || []).some(ch => !bookTagIsBrNode(ch));
      if (!hasRichChild && !String(parent.textContent || '').trim()) bookTagRemoveDomNode(parent);
    }
    return;
  }
  if (hasBefore && !hasAfter) {
    if (beforePart.trim()) node.nodeValue = beforePart.replace(/[ \t\r\n]+$/, '');
    else {
      for (let k = idx - 1; k >= 0 && bookTagIsBrNode(kids[k]); k--) bookTagRemoveDomNode(kids[k]);
      bookTagRemoveDomNode(node);
    }
    if (isSubBlock) insertAllAt(parent.parentNode, parent.nextSibling || null);
    else insertAllAt(parent, node.parentNode === parent ? (node.nextSibling || null) : null);
    return;
  }
  if (!hasBefore && hasAfter) {
    if (afterPart.trim()) node.nodeValue = afterPart.replace(/^[ \t\r\n]+/, '');
    else {
      for (let k = idx + 1; k < kids.length && bookTagIsBrNode(kids[k]); k++) bookTagRemoveDomNode(kids[k]);
      bookTagRemoveDomNode(node);
    }
    if (isSubBlock) insertAllAt(parent.parentNode, parent);
    else insertAllAt(parent, node.parentNode === parent ? node : parent.firstChild || null);
    return;
  }
  if (nodesToInsert.length && doc && isSubBlock) {
    if (beforePart.trim()) node.nodeValue = beforePart.replace(/[ \t\r\n]+$/, '');
    else {
      for (let k = idx - 1; k >= 0 && bookTagIsBrNode(kids[k]); k--) bookTagRemoveDomNode(kids[k]);
      bookTagRemoveDomNode(node);
    }
    let moveStart = idx + 1;
    if (!afterPart.trim()) {
      while (moveStart < kids.length && bookTagIsBrNode(kids[moveStart])) {
        bookTagRemoveDomNode(kids[moveStart]);
        moveStart++;
      }
    }
    const afterBlock = bookTagCloneCleanContainer(doc, parent);
    const cleanAfter = afterPart.replace(/^[ \t\r\n]+/, '');
    if (cleanAfter) afterBlock.appendChild(doc.createTextNode(cleanAfter));
    for (let k = moveStart; k < kids.length; k++) afterBlock.appendChild(kids[k]);
    const ref = parent.nextSibling || null;
    insertAllAt(parent.parentNode, ref);
    if (ref) parent.parentNode.insertBefore(afterBlock, ref);
    else parent.parentNode.appendChild(afterBlock);
    return;
  }
  node.nodeValue = keepLineBreakWhenEmpty
    ? `${beforePart.replace(/[ \t\r\n]+$/, '')}\n${afterPart.replace(/^[ \t\r\n]+/, '')}`
    : `${beforePart}${afterPart}`;
}

function bookTagFindAnchorOrTailCut(node, rawVal, { anchors, uniqueFragments, allowTitleFragments }) {
  if (!uniqueFragments.length) return null;
  const restSibText = bookTagFollowingSiblingText(node);
  if (anchors.length) {
    for (const anc of anchors) {
      if (!anc.beforeAnchor && !anc.afterAnchor) continue;
      for (const frag of uniqueFragments) {
        let searchFrom = 0;
        while (searchFrom <= rawVal.length - frag.length) {
          const pos = rawVal.indexOf(frag, searchFrom);
          if (pos < 0) break;
          searchFrom = pos + 1;
          const beforeText = rawVal.slice(0, pos).replace(/[ \t]+$/, '');
          const afterCombined = (rawVal.slice(pos + frag.length) + restSibText).replace(/^[ \t]+/, '');
          const beforeOk = anc.beforeAnchor
            ? (beforeText.endsWith(anc.beforeAnchor) || (anc.blockBeforeAnchor && beforeText.endsWith(anc.blockBeforeAnchor)))
            : beforeText.length === 0;
          const afterStripped = afterCombined.replace(/^[\r\n]+/, '');
          const afterOk = (!anc.hasBreakAfter && anc.afterAnchor)
            ? afterCombined.startsWith(anc.afterAnchor)
            : (!afterStripped.length || (anc.afterAnchor && afterStripped.startsWith(anc.afterAnchor)));
          if (beforeOk && afterOk && (anc.beforeAnchor || anc.afterAnchor)) {
            return { start: pos, end: pos + frag.length };
          }
        }
      }
    }
    return null;
  }
  if (restSibText.trim()) return null;
  const trimmedEnd = rawVal.trimEnd();
  for (const frag of uniqueFragments) {
    if (trimmedEnd.endsWith(frag) && trimmedEnd.length > frag.length) {
      const prefix = trimmedEnd.slice(0, trimmedEnd.length - frag.length);
      const strongFrag = !allowTitleFragments && (frag.includes('｜') || frag.includes('|') || frag.includes('《'));
      const boundaryOk = allowTitleFragments
        ? /[\n。！？!?…」』”’]$/.test(prefix)
        : (/[\s。！？!?…」』》”’.\n]$/.test(prefix) && (strongFrag || /[\n。！？!?…」』》”’]$/.test(prefix)));
      if (boundaryOk) return { start: prefix.replace(/[ \t]+$/, '').length, end: rawVal.length };
    }
  }
  return null;
}

function bookTagCleanResidualsInDom(mesText, tags, {
  doc,
  tagRegex,
  standaloneTagRe,
  isNodeSkipped,
  insertNodes = [],
  allowTitleFragments = false
} = {}) {
  if (!mesText || !Array.isArray(tags) || !tags.length) return false;
  const nodesToInsert = Array.isArray(insertNodes) ? insertNodes.filter(Boolean) : (insertNodes ? [insertNodes] : []);
  const { exactSet, uniqueFragments, anchors } = bookTagBuildResidualSpec(tags, allowTitleFragments);
  let inserted = false;
  let cleanedCount = 0;
  const maxCleanCount = Math.max(1, tags.length);

  const insertAllAt = (parent, refNode) => {
    if (!nodesToInsert.length || inserted || !parent) return;
    for (const n of nodesToInsert) {
      if (refNode) parent.insertBefore(n, refNode);
      else parent.appendChild(n);
    }
    inserted = true;
  };
  const isStandaloneLineMatch = text => {
    const trimmed = String(text || '').trim();
    return Boolean(trimmed && ((standaloneTagRe && standaloneTagRe.test(trimmed)) || exactSet.has(trimmed)));
  };
  const cut = (node, cutStart, cutEnd, keepLineBreakWhenEmpty = false) => bookTagApplySpanCut({
    node, cutStart, cutEnd, keepLineBreakWhenEmpty, mesText, doc, nodesToInsert, isNodeSkipped, insertAllAt
  });

  const textNodes = [];
  const collect = node => {
    if (!node) return;
    if (node !== mesText && node.nodeType === 1 && (node.getAttribute?.('data-aw-ignore') === '1' || isNodeSkipped(node, mesText))) return;
    if (node.nodeType === 3) {
      if (String(node.nodeValue || '').trim()) textNodes.push(node);
      return;
    }
    for (const ch of Array.from(node.childNodes || [])) collect(ch);
  };
  collect(mesText);

  for (const node of textNodes) {
    if (cleanedCount >= maxCleanCount) break;
    if (!node.parentNode) continue;
    const rawVal = String(node.nodeValue || '');
    if (isStandaloneLineMatch(rawVal)) {
      const kids = Array.from(node.parentNode.childNodes || []);
      const idx = kids.indexOf(node);
      let prevIdx = idx - 1;
      while (prevIdx >= 0 && !bookTagIsBrNode(kids[prevIdx]) && !bookTagIsMeaningfulSibling(kids[prevIdx])) prevIdx--;
      let nextIdx = idx + 1;
      while (nextIdx < kids.length && !bookTagIsBrNode(kids[nextIdx]) && !bookTagIsMeaningfulSibling(kids[nextIdx])) nextIdx++;
      if ((prevIdx < 0 || bookTagIsBrNode(kids[prevIdx])) && (nextIdx >= kids.length || bookTagIsBrNode(kids[nextIdx]))) {
        if (!nodesToInsert.length && prevIdx >= 0 && nextIdx < kids.length && bookTagIsBrNode(kids[prevIdx]) && bookTagIsBrNode(kids[nextIdx])) {
          bookTagRemoveDomNode(kids[nextIdx]);
          bookTagRemoveDomNode(node);
        } else {
          cut(node, 0, rawVal.length, false);
        }
        cleanedCount++;
        continue;
      }
    }
    if (tagRegex) {
      tagRegex.lastIndex = 0;
      const m = tagRegex.exec(rawVal);
      if (m) {
        cut(node, m.index, m.index + m[0].length, false);
        cleanedCount++;
        continue;
      }
    }
    if (rawVal.includes('\n')) {
      const lineRe = /[^\r\n]+/g;
      let lm;
      while ((lm = lineRe.exec(rawVal)) !== null) {
        if (isStandaloneLineMatch(lm[0])) break;
      }
      if (lm) {
        let sIdx = lm.index;
        let eIdx = lm.index + lm[0].length;
        const keepBr = sIdx > 0 && eIdx < rawVal.length && /[\r\n]/.test(rawVal[sIdx - 1]) && /[\r\n]/.test(rawVal[eIdx]);
        while (sIdx > 0 && (rawVal[sIdx - 1] === '\r' || rawVal[sIdx - 1] === '\n')) sIdx--;
        while (eIdx < rawVal.length && (rawVal[eIdx] === '\r' || rawVal[eIdx] === '\n')) eIdx++;
        cut(node, sIdx, eIdx, keepBr);
        cleanedCount++;
        continue;
      }
    }
    const anchorOrTail = bookTagFindAnchorOrTailCut(node, rawVal, { anchors, uniqueFragments, allowTitleFragments });
    if (anchorOrTail) {
      cut(node, anchorOrTail.start, anchorOrTail.end, false);
      cleanedCount++;
    }
  }

  if (!inserted && nodesToInsert.length && anchors.length) {
    const blocks = Array.from(mesText.children || []).filter(ch =>
      ch && ch.nodeType === 1 && ch.getAttribute?.('data-aw-ignore') !== '1' && !isNodeSkipped(ch, mesText)
    );
    for (const anc of anchors) {
      const needle = anc.blockBeforeAnchor || anc.beforeAnchor;
      const hitBlock = needle ? blocks.find(b => String(b.textContent || '').trim().endsWith(needle)) : null;
      if (hitBlock) {
        insertAllAt(mesText, hitBlock.nextSibling || null);
        break;
      }
    }
  }
  return inserted;
}

// 在流式保护之后调用。只裁剪协议文本，不替换宿主段落、卡片或 iframe。
function stripCommissionOfferDomResiduals(mesText, { isNodeSkipped } = {}) {
  if (!mesText) return false;
  let changed = false;
  let inside = false;
  const marker = /(?:<|&lt;)(\/?)commission_(?:offer|prompt)\b[^>]*?(?:>|&gt;)/gi;
  function visit(node) {
    if (node.nodeType === 3) {
      const text = node.nodeValue || '';
      if (!inside && !/commission_/i.test(text)) return;
      let keep = '', start = 0;
      for (const match of text.matchAll(marker)) {
        if (!inside) keep += text.slice(start, match.index);
        inside = !match[1];
        start = match.index + match[0].length;
      }
      if (!inside) keep += text.slice(start);
      if (keep === text) return;
      if (keep) node.nodeValue = keep;
      else bookTagRemoveDomNode(node);
      changed = true;
      return;
    }
    if (node.nodeType !== 1 || isNodeSkipped?.(node, mesText)) return;
    if (/^commission_(offer|prompt)$/i.test(node.tagName)) {
      if (!node.querySelector?.('iframe, .TH-render, .TH-collapse-code-block-button, pre, code')) {
        bookTagRemoveDomNode(node);
        changed = true;
      }
      return;
    }
    const children = Array.from(node.childNodes || []);
    for (const child of children) visit(child);
    if (children.length && !node.childNodes.length && /^(P|DIV|SPAN|LI)$/i.test(node.tagName)) bookTagRemoveDomNode(node);
  }
  for (const child of Array.from(mesText.childNodes || [])) visit(child);
  return changed;
}

module.exports = {
  stripCommissionOfferDomResiduals,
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
};
