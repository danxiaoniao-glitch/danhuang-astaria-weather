const {
  findPublicTermRows
} = require('./textFloatTermIndexUnit');
const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
const { stripCommissionOfferDomResiduals } = require('./bookTagDomUnit');

// 每次核对一楼时重新分配，签名命中的旧节点也占额度；不消费任何后端配额。
function textFloatCardBudget(prefs) {
  // 旧宿主未提供展示偏好时沿用共存行为；新版 store 总会投影 true / 2。
  if (prefs?.disclosureCardsMax === undefined && prefs?.disclosureCardsEnabled === undefined) return count => count;
  const max = Number(prefs?.disclosureCardsMax);
  let remaining = prefs?.disclosureCardsEnabled === false ? 0
    : Number.isFinite(max) ? Math.max(1, Math.min(6, Math.round(max))) : 2;
  return count => {
    const take = Math.min(remaining, count);
    remaining -= take;
    return take;
  };
}

function createTextFloatDisclosureRenderer(deps) {
  // 原生正文可能含未授权的书名和标签，差分指纹仅保留在内存。
  const signatures = new WeakMap();
  const {
    TF,
    opts,
    readMesTextStreaming,
    readRawFloorMessage,
    isNearInspectionPending,
    toggleAppearCardFlip,
    activateAppearNearInspect,
    activateBooksInfoJump,
    distillBrief,
    isNodeSkipped
  } = deps;

  function renderDisclosureCardsInMesText(mesText, matcher, streamingChecked = false, reserve = count => count) {
    if (!mesText || !TF.doc || typeof mesText.innerHTML !== 'string') return;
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
    stripCommissionOfferDomResiduals(mesText, { isNodeSkipped });

    const isInjectedEl = node => Boolean(node && node.nodeType === 1 && (
      node.getAttribute?.('data-aw-disclosure-injected') === '1'
      || node.classList?.contains?.('aw-world-appear-card')
      || node.classList?.contains?.('aw-books-info-banner')
    ));
    const isProtectedNode = node => {
      if (!node) return true;
      if (isInjectedEl(node)) return true;
      if (node.nodeType === 1 && (node.classList?.contains?.('aw-book-shelf-card') || node.getAttribute?.('data-aw-book-shelf') === '1' || node.classList?.contains?.('aw-book-read-banner') || node.getAttribute?.('data-aw-book-read') === '1')) return true;
      if (node.nodeType === 1 && isNodeSkipped(node, mesText)) return true;
      if (node.nodeType === 3 && isNodeSkipped(node.parentNode || node.parentElement, mesText)) return true;
      return false;
    };
    const walkPlainTextNodes = root => {
      const out = [];
      const visit = node => {
        if (!node) return;
        if (node !== root && isProtectedNode(node)) return;
        if (node.nodeType === 3) {
          out.push(node);
          return;
        }
        const kids = node.childNodes ? Array.from(node.childNodes) : [];
        for (const k of kids) visit(k);
      };
      visit(root);
      return out;
    };
    const removeDomNode = node => {
      if (!node) return;
      const parent = node.parentNode || node.parentElement;
      if (parent && typeof parent.removeChild === 'function') parent.removeChild(node);
      else if (typeof node.remove === 'function') node.remove();
    };

    const LITERAL_TAG_TEST_RE = /<(?:world_appear|books_info)\b/i;
    const ESC_TAG_TEST_RE = /&lt;(?:world_appear|books_info)&gt;/i;
    const domLiteralEls = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('world_appear, books_info')).filter(el => !isNodeSkipped(el.parentNode || el.parentElement, mesText))
      : [];
    const initialPlainNodes = walkPlainTextNodes(mesText);
    const domLiteralTextNodes = initialPlainNodes.filter(tn => {
      const v = String(tn.nodeValue || '');
      return LITERAL_TAG_TEST_RE.test(v) || ESC_TAG_TEST_RE.test(v);
    });
    const domHasLiteralTags = domLiteralEls.length > 0 || domLiteralTextNodes.length > 0;

    const rawSource = typeof rawLookup?.text === 'string'
      ? rawLookup.text.replace(/<(?:think|thinking)\b[^>]*>[\s\S]*?<\/(?:think|thinking)>/gi, '')
      : null;
    const rawHasTags = rawSource != null
      && (LITERAL_TAG_TEST_RE.test(rawSource) || ESC_TAG_TEST_RE.test(rawSource));
    const existingInjected = typeof mesText.querySelectorAll === 'function'
      ? Array.from(mesText.querySelectorAll('[data-aw-disclosure-injected="1"], .aw-world-appear-card, .aw-books-info-banner'))
        .filter(node => !isNodeSkipped(node.parentNode || node.parentElement, mesText))
      : [];

    if (!rawHasTags && !domHasLiteralTags && !existingInjected.length) return;

    const index = matcher?.index || TF.publicIndex || { byName: new Map(), rows: [] };
    const hasCatalog = Array.isArray(index.rows) && index.rows.length > 0;
    const DOMAIN_PREFIX_RE = /^(?:魔物|怪物|生物|植物|材料|天象|现象|奇花异草|生灵|生态)$/i;
    const stripHtmlBits = val => String(val ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:p|div|li)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();
    const resolveRow = rawName => {
      const key = String(rawName ?? '').normalize('NFKC').trim();
      if (!key) return null;
      const direct = findPublicTermRows(index, key)[0];
      if (direct) return direct;
      for (const row of (index.rows || [])) {
        if (!row?.entry) continue;
        if (String(row.entry.name || '').normalize('NFKC').trim() === key) return row;
        if (Array.isArray(row.entry.aliases) && row.entry.aliases.some(a => String(a || '').normalize('NFKC').trim() === key)) return row;
      }
      return null;
    };
    const normalizeAppearTarget = rawLine => {
      const trimmed = String(rawLine ?? '').trim();
      if (!trimmed) return null;
      if (resolveRow(trimmed) || !trimmed.includes('|')) {
        return { name: trimmed, residues: [trimmed] };
      }
      const parts = trimmed.split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length >= 5 && /^解锁\s*[:：]/.test(parts[4])) {
        return { name: parts[1], residues: [trimmed, parts[1]] };
      }
      if (parts.length >= 2 && (resolveRow(parts[1]) || DOMAIN_PREFIX_RE.test(parts[0]))) {
        return { name: parts[1], residues: [trimmed, parts[1]] };
      }
      return { name: trimmed, residues: [trimmed] };
    };
    const parseBooksItems = rawBody => {
      const cleaned = stripHtmlBits(rawBody);
      const lines = cleaned.split(/\r?\n|;/).map(s => s.trim()).filter(Boolean);
      const items = [];
      for (const line of lines) {
        if (!line.includes('|')) continue;
        const parts = line.split('|').map(s => s.trim()).filter(Boolean);
        if (parts.length < 2) continue;
        let targetName = parts[0];
        let sections = parts.slice(1);
        const firstHit = resolveRow(parts[0]);
        if (parts.length >= 3 && (!firstHit || DOMAIN_PREFIX_RE.test(parts[0]))) {
          const secondHit = resolveRow(parts[1]);
          if (secondHit || (!firstHit && DOMAIN_PREFIX_RE.test(parts[0]))) {
            targetName = parts[1];
            sections = parts.slice(2);
          }
        }
        if (!targetName || !sections.length) continue;
        const residues = [line, `${targetName}|${sections.join('|')}`];
        items.push({ name: targetName, sections, residues: Array.from(new Set(residues)) });
      }
      return items;
    };
    const TAG_SCAN_RE = /&lt;world_appear&gt;([\s\S]*?)&lt;\/world_appear&gt;|<world_appear>([\s\S]*?)<\/world_appear>|&lt;books_info&gt;([\s\S]*?)(?:&lt;\/books_info&gt;|(?=&lt;(?:world_appear|books_info)\b)|$)|<books_info>([\s\S]*?)(?:<\/books_info>|(?=<(?:world_appear|books_info)\b)|$)/gi;
    const parseFromSource = src => {
      const text = String(src ?? '');
      const appears = [];
      const books = [];
      const stripAllTags = s => String(s ?? '')
        .replace(/&lt;\/?(?:world_appear|books_info)&gt;/gi, '')
        .replace(/<\/?(?:world_appear|books_info)>/gi, '')
        .replace(/<[^>]+>/g, '');
      for (const m of text.matchAll(TAG_SCAN_RE)) {
        if (m[1] !== undefined || m[2] !== undefined) {
          const body = stripHtmlBits(m[1] ?? m[2] ?? '');
          const lines = body.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          const idx = m.index ?? 0;
          const endIdx = idx + m[0].length;
          const lineStart = text.lastIndexOf('\n', idx - 1) + 1;
          const nextNl = text.indexOf('\n', endIdx);
          const lineEnd = nextNl === -1 ? text.length : nextNl;
          const beforeLine = stripAllTags(text.slice(lineStart, idx)).trim();
          const afterLine = stripAllTags(text.slice(endIdx, lineEnd)).trim();
          const standalone = !beforeLine && !afterLine;
          const beforePlain = stripAllTags(text.slice(Math.max(0, idx - 36), idx)).replace(/\s+/g, ' ').trim().slice(-16);
          for (const ln of lines) {
            const norm = normalizeAppearTarget(ln);
            if (norm) appears.push({ ...norm, standalone, beforeAnchor: beforePlain, ordinal: appears.length + books.length });
          }
        } else {
          const body = m[3] ?? m[4] ?? '';
          for (const item of parseBooksItems(body)) books.push({ ...item, ordinal: appears.length + books.length });
        }
      }
      return { appears, books };
    };
    const parseFromDomLiterals = () => {
      const chunks = [];
      for (const el of domLiteralEls) {
        const tag = String(el.tagName || el.nodeName || '').toLowerCase();
        const body = el.textContent || '';
        chunks.push(`<${tag}>${body}</${tag}>`);
      }
      for (const tn of domLiteralTextNodes) {
        chunks.push(String(tn.nodeValue || ''));
      }
      return parseFromSource(chunks.join('\n'));
    };
    const parseFromExistingInjected = nodes => {
      const appears = [];
      const books = [];
      for (const n of nodes) {
        const appName = n.getAttribute?.('data-aw-world-appear');
        if (appName) {
          appears.push({ name: appName, residues: [appName], standalone: true, beforeAnchor: '' });
          continue;
        }
        const bkName = n.getAttribute?.('data-aw-books-info');
        if (bkName) {
          const secRaw = n.getAttribute?.('data-aw-books-sections') || '';
          const sections = secRaw.split('、').map(s => s.trim()).filter(Boolean);
          if (sections.length) books.push({ name: bkName, sections, residues: [`${bkName}|${sections.join('|')}`] });
        }
      }
      return { appears, books };
    };

    const parsed = rawHasTags
      ? parseFromSource(rawSource)
      : (domHasLiteralTags
        ? parseFromDomLiterals()
        : (rawSource == null && existingInjected.length ? parseFromExistingInjected(existingInjected) : { appears: [], books: [] }));
    const count = parsed.appears.length + parsed.books.length;
    const visible = reserve(count);
    const wantCards = count > 0;

    const stateFingerprint = [
      ...parsed.appears.map(a => {
        const r = resolveRow(a.name);
        return `A:${a.name}:${r ? 1 : 0}:${r?.unlocked ? 1 : 0}:${r?.imageUnmasked ? 1 : 0}`;
      }),
      ...parsed.books.map(b => {
        const r = resolveRow(b.name);
        return `B:${b.name}:${b.sections.join(',')}:${r ? 1 : 0}`;
      })
    ].join('|');
    const desiredSig = wantCards
      ? `${floorNum}|${visible}|${hasCatalog ? 1 : 0}|${rawHasTags ? 'raw:' + rawSource : 'dom'}|${stateFingerprint}`
      : '';
    const prevSig = signatures.get(mesText) || '';

    if (!wantCards) {
      if (existingInjected.length || prevSig) {
        TF.mutating = true;
        try {
          existingInjected.forEach(removeDomNode);
          signatures.delete(mesText);
          mesText.removeAttribute?.('data-aw-disclosure-sig');
          mesText._awLoreSig = '';
        } finally {
          TF.mutating = false;
        }
      }
      return;
    }

    if (prevSig === desiredSig && existingInjected.length === visible && !domHasLiteralTags) return;

    const snapForHook = opts.api?.store?.getSnapshot?.() || null;
    const localSiteForHook = snapForHook?.currentSubRegion || snapForHook?.currentRegion || null;
    const hookWeatherLabel = String(localSiteForHook?.base?.label || localSiteForHook?.base?.name || '');
    const hookEventNames = [
      localSiteForHook?.special?.name,
      snapForHook?.localSurprise?.name,
      snapForHook?.phenology?.picked?.name,
      ...(Array.isArray(snapForHook?.globalPhenomena) ? snapForHook.globalPhenomena.map(g => g?.name) : [])
    ].filter(Boolean);

    const readRemoteAppearance = (ref, context) => {
      const fn = opts.api?.codex?.getRemoteAppearance || opts.api?.domains?.getRemoteAppearance;
      return typeof fn === 'function' ? fn(ref, context) : null;
    };
    const resolveAppearHookProse = (entry, row) => {
      const remoteRef = row?.ref || { domain: row?.backendDomain || row?.domain, entryId: row?.entry?.id || row?.entry?.codexId || row?.entry?.name };
      const remote = remoteRef ? readRemoteAppearance(remoteRef, { weatherLabel: hookWeatherLabel, localEventNames: hookEventNames }) : null;
      if (typeof remote?.text === 'string' && remote.text.trim()) return remote.text.trim();
      const fallbackFields = [entry?.fields?.['外观特征'], entry?.fields?.['外形'], entry?.fields?.['景象'], entry?.hook, entry?.silhouette];
      for (const value of fallbackFields) {
        if (typeof value === 'string' && value.trim()) return value.trim();
      }
      const brief = row ? distillBrief(entry) : '';
      if (typeof brief === 'string' && brief.trim() && !brief.includes('[object Object]')) return brief.trim();
      return '远方隐约浮现未知的生态踪迹。';
    };

    let literalSlots = visible;
    const buildAppearCardHtml = rawName => {
      if (domHasLiteralTags && literalSlots-- <= 0) return '';
      const norm = normalizeAppearTarget(rawName) || { name: String(rawName ?? '').trim() };
      const cleanName = norm.name;
      if (!cleanName) return '';
      const row = resolveRow(cleanName);
      const entry = row?.entry || { name: cleanName, domain: 'monster' };
      const domain = row?.domain || entry.domain || (entry.subkind === 'plant' ? 'plant' : 'monster');
      const isPlant = domain === 'plant' || domain === 'flora' || entry.subkind === 'plant';
      const unlocked = Boolean(row?.unlocked);
      const imageUnmasked = row ? Boolean(row.imageUnmasked) : false;
      const rawImg = String(entry.imageUrl || entry.illustrationUrl || entry.image || '').trim();
      const hookText = resolveAppearHookProse(entry, row);
      const categoryText = String(entry.category || (isPlant ? '奇花异草' : '未知生灵')).trim();
      const displayName = unlocked ? (entry.name || cleanName) : `??? · ${categoryText}`;
      const nearPending = isNearInspectionPending(entry.name || cleanName, floorNum);
      const nearPrompt = unlocked
        ? (isPlant ? `上前靠近查看「${entry.name || cleanName}」` : `循迹靠近查看「${entry.name || cleanName}」`)
        : (isPlant ? `上前靠近查看远处那株${categoryText}` : `循迹靠近查看远处那道${categoryText}的身影`);
      const btnLabel = isPlant ? '上前细看' : '循迹近观';
      const footHint = isPlant ? '上前细看将在下一轮揭示植株细节' : '循声靠近将在下一轮揭示近距面貌';
      const hasImage = Boolean(rawImg);
      const stageHtml = hasImage
        ? `<div class="aw-appear-stage">
             <div class="aw-appear-flipper" data-aw-appear-flip="1" role="button" tabindex="0" aria-label="点击翻面切换远景立绘与目击纪要">
               <div class="aw-appear-face aw-appear-face--front" data-aw-appear-front="1" aria-hidden="false" title="点击卡片翻面查看远景目击描述">
                 <div class="aw-appear-art-well">
                   <img class="aw-appear-art-img" src="${esc(rawImg)}" alt="" aria-hidden="true" loading="lazy">
                   <div class="aw-appear-mystery-seal" aria-hidden="true"><span>未知生态轮廓</span></div>
                 </div>
                 <div class="aw-appear-flip-cue">
                   <span>${imageUnmasked ? '已辨明真容' : '远景未知剪影'}</span>
                   <span>点击翻面阅读掠影</span>
                 </div>
               </div>
               <div class="aw-appear-face aw-appear-face--back" data-aw-appear-back="1" aria-hidden="true" title="点击翻回立绘面">
                 <div>
                   <div class="aw-appear-back-kicker">远景目击纪要</div>
                   <div class="aw-appear-hook-prose">${esc(hookText)}</div>
                 </div>
                 <div class="aw-appear-flip-cue">
                   <span>生态掠影记录</span>
                   <span>点击翻回立绘面</span>
                 </div>
               </div>
             </div>
           </div>`
        : `<div class="aw-appear-prose-plaque">
             <div class="aw-appear-back-kicker">远景目击纪要</div>
             <div class="aw-appear-hook-prose">${esc(hookText)}</div>
           </div>`;
      return `<div class="aw-world-appear-card" data-aw-disclosure-injected="1" data-aw-world-appear="${esc(entry.name || cleanName)}" data-aw-appear-unresolved="${row ? '0' : '1'}" data-aw-appear-domain="${esc(domain)}" data-aw-appear-floor="${floorNum}" data-aw-has-image="${hasImage ? '1' : '0'}" data-aw-image-unmasked="${imageUnmasked ? '1' : '0'}" data-aw-flipped="0">
        <div class="aw-appear-head">
          <div class="aw-appear-title-stack">
            <span class="aw-appear-eyebrow">${renderUiIcon('peek_eye', 12)} 生态远景掠影</span>
            <span class="aw-appear-title">${esc(displayName)}</span>
          </div>
          <span class="aw-appear-cat-pill">${esc(categoryText)}</span>
        </div>
        <div class="aw-appear-body">${stageHtml}</div>
        <div class="aw-appear-foot">
          <span class="aw-appear-foot-hint">${esc(footHint)}</span>
          <button type="button" class="aw-appear-inspect-btn" data-aw-near-inspect="${esc(entry.name || cleanName)}" data-aw-inspect-floor="${floorNum}" data-aw-near-label="${esc(btnLabel)}" data-aw-near-pending="${nearPending ? '1' : '0'}" data-aw-near-prompt="${esc(nearPrompt)}" aria-pressed="${nearPending ? 'true' : 'false'}">${esc(nearPending ? '已记入下轮近观 · 点击撤销' : btnLabel)}</button>
        </div>
      </div>`;
    };
    const buildSingleBooksBannerHtml = it => {
      if (domHasLiteralTags && literalSlots-- <= 0) return '';
      const row = resolveRow(it.name);
      const canonical = row?.entry?.name || it.name;
      const secLabel = it.sections.join('、');
      const chipsHtml = it.sections.map(sec => `<span class="aw-books-sec-chip">${esc(sec)}</span>`).join('');
      return `<div class="aw-books-info-banner" data-aw-disclosure-injected="1" data-aw-books-info="${esc(canonical)}" data-aw-books-domain="${esc(row?.domain || 'monster')}" data-aw-books-sections="${esc(secLabel)}" role="button" tabindex="0" title="点击在完整图鉴中查阅已解锁内容">
        <div class="aw-books-info-main">
          <span class="aw-books-seal">${renderUiIcon('book_tome', 12)} 图鉴点亮</span>
          <span class="aw-books-name">${esc(canonical)}</span>
          ${chipsHtml}
        </div>
        <span class="aw-books-jump">查阅图鉴</span>
      </div>`;
    };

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
    const removeAdjacentBr = node => {
      if (!node || !node.parentNode) return;
      const isBr = n => Boolean(n && n.nodeType === 1 && String(n.nodeName || '').toUpperCase() === 'BR');
      const isWs = n => Boolean(n && n.nodeType === 3 && !String(n.nodeValue || '').trim());
      let prev = node.previousSibling;
      while (prev && isWs(prev)) {
        const ws = prev;
        prev = prev.previousSibling;
        removeDomNode(ws);
      }
      if (isBr(prev)) removeDomNode(prev);
      let next = node.nextSibling;
      while (next && isWs(next)) {
        const ws = next;
        next = next.nextSibling;
        removeDomNode(ws);
      }
      if (isBr(next)) removeDomNode(next);
    };
    const replaceStandaloneLineInDom = (candidates, cardNode) => {
      const candSet = new Set(candidates.map(s => String(s || '').trim()).filter(Boolean));
      if (!candSet.size) return false;
      for (const tn of walkPlainTextNodes(mesText)) {
        const rawVal = String(tn.nodeValue || '');
        if (!rawVal.trim()) continue;
        const lines = rawVal.split(/\r?\n/);
        const hitIdx = lines.findIndex(ln => candSet.has(ln.trim()));
        if (hitIdx === -1) continue;
        const parent = tn.parentNode;
        if (!parent) continue;
        const singleLineHit = lines.length === 1;
        if (singleLineHit) {
          const checkSide = dir => {
            let cur = dir < 0 ? tn.previousSibling : tn.nextSibling;
            while (cur) {
              if (cur.nodeType === 1 && String(cur.nodeName || '').toUpperCase() === 'BR') return true;
              if (isInjectedEl(cur)) return true;
              if (String(cur.textContent ?? cur.nodeValue ?? '').trim()) return false;
              cur = dir < 0 ? cur.previousSibling : cur.nextSibling;
            }
            return true;
          };
          if (!checkSide(-1) || !checkSide(1)) continue;
          if (cardNode) parent.insertBefore(cardNode, tn);
          removeDomNode(tn);
          removeAdjacentBr(cardNode);
          return true;
        }
        const beforeTxt = lines.slice(0, hitIdx).join('\n');
        const afterTxt = lines.slice(hitIdx + 1).join('\n');
        if (beforeTxt.trim()) parent.insertBefore(TF.doc.createTextNode(beforeTxt), tn);
        if (cardNode) parent.insertBefore(cardNode, tn);
        if (afterTxt.trim()) parent.insertBefore(TF.doc.createTextNode(afterTxt), tn);
        removeDomNode(tn);
        removeAdjacentBr(cardNode);
        return true;
      }
      return false;
    };
    const insertAfterProseAnchor = (appearItem, cardNode) => {
      if (!cardNode) return false;
      const needleFull = appearItem.beforeAnchor ? `${appearItem.beforeAnchor}${appearItem.name}` : appearItem.name;
      const blocks = typeof mesText.querySelectorAll === 'function'
        ? Array.from(mesText.querySelectorAll('p, li, blockquote')).filter(el => !isInjectedEl(el) && !isNodeSkipped(el, mesText))
        : [];
      const hitBlock = blocks.find(b => needleFull && (b.textContent || '').replace(/\s+/g, ' ').includes(needleFull))
        || blocks.find(b => (b.textContent || '').includes(appearItem.name));
      if (hitBlock && hitBlock.parentNode) {
        hitBlock.parentNode.insertBefore(cardNode, hitBlock.nextSibling);
        return true;
      }
      for (const tn of walkPlainTextNodes(mesText)) {
        const val = String(tn.nodeValue || '');
        if (!val.includes(appearItem.name)) continue;
        const parent = tn.parentNode;
        if (!parent) continue;
        let cursor = tn.nextSibling;
        while (cursor && !(cursor.nodeType === 1 && String(cursor.nodeName || '').toUpperCase() === 'BR') && !isInjectedEl(cursor)) {
          cursor = cursor.nextSibling;
        }
        parent.insertBefore(cardNode, cursor || null);
        return true;
      }
      return false;
    };
    const replaceLiteralDomNodesLocally = () => {
      let replacedAny = false;
      for (const el of domLiteralEls) {
        const parent = el.parentNode || el.parentElement;
        if (!parent) continue;
        const tag = String(el.tagName || el.nodeName || '').toLowerCase();
        const body = stripHtmlBits(el.textContent || '');
        const newNodes = [];
        if (tag === 'world_appear') {
          for (const ln of body.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
            const norm = normalizeAppearTarget(ln);
            const node = norm ? htmlToNode(buildAppearCardHtml(norm.name)) : null;
            if (node) newNodes.push(node);
          }
        } else if (tag === 'books_info') {
          for (const it of parseBooksItems(body)) {
            const node = htmlToNode(buildSingleBooksBannerHtml(it));
            if (node) newNodes.push(node);
          }
        }
        for (const n of newNodes) parent.insertBefore(n, el);
        removeDomNode(el);
        for (const n of newNodes) removeAdjacentBr(n);
        replacedAny = true;
      }
      for (const tn of walkPlainTextNodes(mesText)) {
        const val = String(tn.nodeValue || '');
        if (!LITERAL_TAG_TEST_RE.test(val) && !ESC_TAG_TEST_RE.test(val)) continue;
        const parent = tn.parentNode || tn.parentElement;
        if (!parent) continue;
        let lastIdx = 0;
        let hit = false;
        const insertedCards = [];
        for (const m of val.matchAll(TAG_SCAN_RE)) {
          hit = true;
          const start = m.index ?? 0;
          if (start > lastIdx) {
            const pre = val.slice(lastIdx, start);
            if (pre) parent.insertBefore(TF.doc.createTextNode(pre), tn);
          }
          if (m[1] !== undefined || m[2] !== undefined) {
            const body = stripHtmlBits(m[1] ?? m[2] ?? '');
            for (const ln of body.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
              const norm = normalizeAppearTarget(ln);
              const node = norm ? htmlToNode(buildAppearCardHtml(norm.name)) : null;
              if (node) {
                parent.insertBefore(node, tn);
                insertedCards.push(node);
              }
            }
          } else {
            for (const it of parseBooksItems(m[3] ?? m[4] ?? '')) {
              const node = htmlToNode(buildSingleBooksBannerHtml(it));
              if (node) {
                parent.insertBefore(node, tn);
                insertedCards.push(node);
              }
            }
          }
          lastIdx = start + m[0].length;
        }
        if (!hit) continue;
        if (lastIdx < val.length) {
          const tail = val.slice(lastIdx);
          if (tail) parent.insertBefore(TF.doc.createTextNode(tail), tn);
        }
        removeDomNode(tn);
        for (const n of insertedCards) removeAdjacentBr(n);
        replacedAny = true;
      }
      return replacedAny;
    };
    const cleanupPureWrapperParagraphs = () => {
      if (typeof mesText.querySelectorAll !== 'function') return;
      for (const p of Array.from(mesText.querySelectorAll('p'))) {
        if (isNodeSkipped(p, mesText)) continue;
        const kids = Array.from(p.childNodes || []);
        const hasProse = kids.some(k => {
          if (isInjectedEl(k)) return false;
          if (isProtectedNode(k)) return true;
          if (k.nodeType === 1 && String(k.nodeName || '').toUpperCase() === 'BR') return false;
          return Boolean(String(k.textContent ?? k.nodeValue ?? '').trim());
        });
        if (hasProse) continue;
        const injectedKids = kids.filter(isInjectedEl);
        if (!injectedKids.length) continue;
        const parent = p.parentNode;
        if (!parent) continue;
        for (const card of injectedKids) parent.insertBefore(card, p);
        removeDomNode(p);
      }
    };
    const placeAppearLocally = (app, cardNode) => {
      const row = resolveRow(app.name);
      const cands = Array.from(new Set([...(app.residues || []), app.name, row?.entry?.name].filter(Boolean)));
      let placed = false;
      if (app.standalone) placed = replaceStandaloneLineInDom(cands, cardNode);
      if (!placed && !app.standalone) placed = insertAfterProseAnchor(app, cardNode);
      if (!placed) placed = replaceStandaloneLineInDom(cands, cardNode) || insertAfterProseAnchor(app, cardNode);
      if (!placed) appendBeforeProtectedTail(cardNode);
    };
    const placeBookLocally = (bk, bannerNode) => {
      const placed = replaceStandaloneLineInDom(bk.residues, bannerNode);
      if (!placed) appendBeforeProtectedTail(bannerNode);
    };

    TF.mutating = true;
    try {
      const handledLiteral = domHasLiteralTags ? replaceLiteralDomNodesLocally() : false;

      if (handledLiteral) {
        existingInjected.forEach(removeDomNode);
      } else {
        // 仍清理被净化器剥壳的独立行；超限项不创建节点、不请求图片。
        const trimOverflow = (items, offset) => {
          const keep = items.findIndex((item, i) => (item.ordinal ?? offset + i) >= visible);
          if (keep < 0) return;
          for (const item of items.splice(keep)) replaceStandaloneLineInDom(item.residues, null);
        };
        trimOverflow(parsed.books, parsed.appears.length);
        trimOverflow(parsed.appears, 0);
        const oldAppears = existingInjected.filter(n => n.classList?.contains?.('aw-world-appear-card') || n.getAttribute?.('data-aw-world-appear'));
        const oldBooks = existingInjected.filter(n => n.classList?.contains?.('aw-books-info-banner') || n.getAttribute?.('data-aw-books-info'));

        for (let i = 0; i < parsed.appears.length; i++) {
          const app = parsed.appears[i];
          const cardNode = htmlToNode(buildAppearCardHtml(app.name));
          if (!cardNode) continue;
          const prevCard = oldAppears[i];
          if (prevCard && (prevCard.parentNode || prevCard.parentElement)) {
            if (prevCard.getAttribute?.('data-aw-world-appear') === cardNode.getAttribute?.('data-aw-world-appear') && prevCard.classList?.contains?.('is-flipped')) {
              cardNode.classList.add('is-flipped');
              cardNode.setAttribute?.('data-aw-flipped', '1');
              const front = cardNode.querySelector?.('[data-aw-appear-front]');
              const back = cardNode.querySelector?.('[data-aw-appear-back]');
              if (front) front.setAttribute?.('aria-hidden', 'true');
              if (back) back.setAttribute?.('aria-hidden', 'false');
            }
            const p = prevCard.parentNode || prevCard.parentElement;
            p.insertBefore(cardNode, prevCard);
            removeDomNode(prevCard);
          } else {
            placeAppearLocally(app, cardNode);
          }
        }
        for (let j = parsed.appears.length; j < oldAppears.length; j++) {
          removeDomNode(oldAppears[j]);
        }

        for (let i = 0; i < parsed.books.length; i++) {
          const bk = parsed.books[i];
          const bannerNode = htmlToNode(buildSingleBooksBannerHtml(bk));
          if (!bannerNode) continue;
          const prevBanner = oldBooks[i];
          if (prevBanner && (prevBanner.parentNode || prevBanner.parentElement)) {
            const p = prevBanner.parentNode || prevBanner.parentElement;
            p.insertBefore(bannerNode, prevBanner);
            removeDomNode(prevBanner);
          } else {
            placeBookLocally(bk, bannerNode);
          }
        }
        for (let j = parsed.books.length; j < oldBooks.length; j++) {
          removeDomNode(oldBooks[j]);
        }
      }
      cleanupPureWrapperParagraphs();

      signatures.set(mesText, desiredSig);
      mesText.setAttribute?.('data-aw-disclosure-sig', '1');
      mesText._awLoreSig = '';

      if (typeof mesText.querySelectorAll === 'function') {
        const syncAppearCardAspect = artImg => {
          const nw = artImg.naturalWidth || 0, nh = artImg.naturalHeight || 0;
          const card = typeof artImg.closest === 'function' ? artImg.closest('.aw-world-appear-card') : null;
          if (nw > 0 && nh > 0 && card) {
            const ratio = nw / nh;
            const idealCardW = ratio >= 1.18 ? 620 : Math.max(340, Math.min(620, Math.round(480 * ratio + 52)));
            card.style.setProperty('--aw-appear-card-w', `${idealCardW}px`);
          }
        };
        mesText.querySelectorAll('[data-aw-appear-flip="1"]').forEach(flipEl => {
          if (isNodeSkipped(flipEl.closest?.('.aw-world-appear-card')?.parentNode, mesText)) return;
          flipEl.onclick = ev => {
            if (ev && ev._awDisclosureHandled) return;
            if (ev) ev._awDisclosureHandled = true;
            if (ev && ev.stopPropagation) ev.stopPropagation();
            toggleAppearCardFlip(flipEl);
          };
          const artImg = flipEl.querySelector('.aw-appear-art-img');
          if (artImg) {
            artImg.onload = () => syncAppearCardAspect(artImg);
            if (artImg.complete && artImg.naturalWidth > 0) syncAppearCardAspect(artImg);
            artImg.onerror = () => {
              const card = typeof flipEl.closest === 'function' ? flipEl.closest('.aw-world-appear-card') : null;
              if (card && !card.classList.contains('is-flipped')) toggleAppearCardFlip(flipEl);
            };
          }
        });
        mesText.querySelectorAll('[data-aw-near-inspect]').forEach(btn => {
          if (isNodeSkipped(btn.closest?.('.aw-world-appear-card')?.parentNode, mesText)) return;
          btn.onclick = ev => {
            if (ev && ev._awDisclosureHandled) return;
            if (ev) ev._awDisclosureHandled = true;
            if (ev && ev.stopPropagation) ev.stopPropagation();
            activateAppearNearInspect(btn);
          };
        });
        mesText.querySelectorAll('[data-aw-books-info]').forEach(banner => {
          if (!isNodeSkipped(banner.parentNode, mesText)) banner.onclick = null;
        });
      }
    } finally {
      TF.mutating = false;
    }
  }

  return renderDisclosureCardsInMesText;
}

// 未解盲的委托素材：原图只在离屏解码，画布只保留黑色轮廓，无原图链接和灯箱入口。
function textFloatBindMaterialSilhouette(pop, url, onErrorState) {
  const canvas = pop.querySelector('canvas.aw-pop-img--silhouette');
  if (!canvas || !url) return;
  const wrap = canvas.parentElement;
  const image = canvas.ownerDocument.createElement('img');
  image.onload = () => {
    if (!pop.contains(canvas)) return;
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    onErrorState(pop, wrap, canvas, false);
  };
  image.onerror = () => onErrorState(pop, wrap, canvas, true);
  const retry = wrap.querySelector('[data-aw-img-retry]');
  if (retry) retry.onclick = () => { image.src = url; };
  image.src = url;
}

module.exports = {
  textFloatBindMaterialSilhouette,
  textFloatCardBudget,
  createTextFloatDisclosureRenderer
};
