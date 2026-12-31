const { getBookIssueStatus, bookCatalogFallbackId, bookCatalogContentMode, bookCatalogHasReadingGain, selectBookBinding } = require('./bookCatalog');
const { entryLegacyKeys } = require('./entryIdentity');
const { estimateTextTokens } = require('./bridge');
const { readVisibleDossierText, matchAcquiredLoreEntries } = require('./dossierParser');

const BOOK_POOL_READ_TAG_RE = /<world_book_read\b[^>]*>([\s\S]*?)<\/world_book_read\s*>|&lt;world_book_read\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_read\s*&gt;/gi;
const BOOK_POOL_ESCAPED_HIDDEN_RE = /&lt;(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\b[^&]*&gt;[\s\S]*?&lt;\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\s*&gt;/gi;
const BOOK_JOURNAL_KEY = 'astaria_domain_book_journal_v1';
const bookPoolLostTomeRestriction = '限令：本书已失传，仅可提及书名/传闻/残迹（不可售、勿复述原文）；默认旁人不知此书，勿借玩家提及顺口科普。';
const bookPoolReadablePrefix = '【可翻阅】';

function bookPoolReadRule(name, scope = '') {
  return `翻阅点亮：${scope}实际翻阅后在对应段落后立即输出 <world_book_read>${name}</world_book_read>（勿拖末尾，仅提及不出）。`;
}

function bookPoolWrapPassive(lines) {
  const readRule = lines.some(line => line.startsWith(bookPoolReadablePrefix))
    ? bookPoolReadRule('书名', `仅限标有${bookPoolReadablePrefix}的书，`)
    : '';
  const scope = lines.some(line => line.includes('\n已持有｜章节正文'))
    ? '仅标明已持有者可按持有处理；其余仅供参考，未辨明只写外观。'
    : '仅谈资/参考，未辨明只写外观，非已获取。';
  return ['<world_books>', scope, ...lines, readRule, '</world_books>'].filter(Boolean).join('\n');
}

function bookPoolIsLostTome(entry) {
  return Boolean(entry && (entry.infoTier === '失传' || entry.directMentionOnly === true || entry.admission?.directMentionOnly === true));
}

function bookPoolIsPeriodical(entry) {
  const schedule = String(entry?.publishSchedule ?? '').trim();
  return Boolean(
    entry?.isPeriodical
    || entry?.category === '文学民俗-期刊杂志'
    || (schedule && !/^(?:不适用|无|none|-|—)$/i.test(schedule))
  );
}

function bookPoolNormalizeTitleKey(raw) {
  const s = String(raw || '').normalize('NFKC').trim();
  if (!s) return '';
  return s
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s*(?:[×xX*]\s*\d+|（[^）]*）|\([^)]*\))\s*$/u, '')
    .replace(/^[《〈「『【\[("'“‘]+|[》〉」』】\]"'”’]+$/gu, '')
    .replace(/\s+/g, '')
    .trim();
}

function bookPoolIsEntryReadEligibleType(entry) {
  const mode = bookCatalogContentMode(entry);
  return mode === 'fixed_canon' || mode === 'improvisable';
}

function bookPoolIssueBrief(schedule, calendarState, issueStatus) {
  const clean = String(schedule ?? '').trim();
  if (!clean || /^(?:不适用|无|none|-|—)$/i.test(clean)) return '';
  const status = issueStatus || getBookIssueStatus(clean, calendarState);
  const parts = [`更新日：${clean}`];
  if (status?.isPublishedToday) {
    parts.push('今日已出最新一期');
  } else if (status?.pendingToday) {
    parts.push(status.releaseClock ? `今日${status.releaseClock}更新（当前暂未更新）` : '今日暂未更新');
  }
  return parts.join('｜');
}

function bookPoolChapterTitlesLine(entry, scalar = v => String(v ?? '')) {
  if (bookCatalogContentMode(entry) !== 'fixed_canon') return '';
  const titles = (Array.isArray(entry?.chapters) ? entry.chapters : [])
    .map(ch => scalar(String(ch?.title || '').trim()))
    .filter(Boolean);
  return titles.join('｜');
}

// The independent shop slot is not charged to VGL. Bound only its new chapter payload.
const BOOK_POOL_SHOP_CHAPTER_TOKENS = 1200;
function bookPoolChapterProse(entry, fits, scalar = v => v, userText = '') {
  if (bookCatalogContentMode(entry) !== 'fixed_canon') return '';
  const rows = [];
  for (const ch of entry.chapters) {
    const title = scalar(String(ch?.title || '').trim());
    const text = String(ch?.text || '').trimEnd();
    // Validate without flattening the original paragraphs; allow Markdown quote markers, not host tags/macros.
    if (!title || !text || /<|\{\{|&(?:lt|#0*60|#x0*3c);/i.test(title + text)
        || !scalar(text.replace(/^[ \t]*>+\s?/gm, ''))) continue;
    rows.push(`${title}：${text}`);
  }
  if (!rows.length) return '';
  const format = (text, partial) => `章节正文（${partial ? '节选；' : ''}实读时以所给原文为准，勿篡改、续编或伪造引句）：\n${text}`;
  const full = format(rows.join('\n'), rows.length !== entry.chapters.length);
  if (fits(full)) return full;

  // A named chapter should not become unreachable just because the entire volume cannot fit.
  const requested = rows.findIndex(row => userText.includes(row.slice(0, row.indexOf('：'))));
  if (requested > 0) rows.splice(0, requested);
  // Prefer complete chapters. Only split a chapter when even the first one cannot fit.
  let excerpt = '';
  for (const row of rows) {
    const next = excerpt ? `${excerpt}\n${row}` : row;
    if (!fits(format(next, true))) break;
    excerpt = next;
  }
  if (excerpt) return format(excerpt, true);
  const glyphs = Array.from(rows[0]);
  let low = 0, high = glyphs.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(format(glyphs.slice(0, mid).join('') + '…', true))) low = mid;
    else high = mid - 1;
  }
  return low > glyphs.indexOf('：') + 1 ? format(glyphs.slice(0, low).join('').trimEnd() + '…', true) : '';
}

function bookPoolFormatReadingGainLine(entry, alreadyRead = false, scalar = v => String(v ?? '')) {
  if (!bookCatalogHasReadingGain(entry)) return '';
  const gain = scalar(String(entry.readingGain || '').replace(/\s+/g, ' ').trim());
  if (!gain) return '';
  if (alreadyRead) {
    return `已读领悟留存：${gain}（未实际翻阅勿用；只作既有认知，勿复演首读或重复结算；严禁越权直写宿主 stat_data 变量）`;
  }
  return `首次阅读收获：${gain}（未实际翻阅勿用；严禁越权直写宿主 stat_data 变量）`;
}

function bookPoolReadApplied(entry, journalState) {
  const applied = journalState?.readApplied;
  return Boolean(applied && entryLegacyKeys(entry).some(id => Object.hasOwn(applied, id) && applied[id]));
}

function bookPoolOwnership(entry, journalState, inventoryItems, inventoryBookIds) {
  // Production inventory has already been disambiguated across the full catalog, not just this hit.
  const inventory = Array.isArray(inventoryBookIds) ? inventoryBookIds.includes(entry.id)
    : matchAcquiredLoreEntries(inventoryItems, [entry], { domain: 'book' }).length > 0;
  const keys = entryLegacyKeys(entry);
  const acquired = inventory || keys.some(id => Object.hasOwn(journalState?.acquired || {}, id) && journalState.acquired[id]);
  // Legacy discovery flags retain their existing gain/read semantics but cannot alone authorize prose.
  const owned = acquired || keys.some(id => (Object.hasOwn(journalState?.unlocked || {}, id) && journalState.unlocked[id])
    || (Array.isArray(journalState?.seen) && journalState.seen.includes(id)));
  return { acquired, owned };
}

function bookPoolHasDirectTermMention(rawText, entry) {
  if (typeof rawText !== 'string' || !rawText || !entry) return false;
  const visible = readVisibleDossierText(rawText.replace(BOOK_POOL_ESCAPED_HIDDEN_RE, ' '), false);
  if (!visible) return false;
  const compactVisible = visible.normalize('NFKC').replace(/\s+/g, '');
  const terms = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(Boolean);
  for (const term of terms) {
    const norm = bookPoolNormalizeTitleKey(term);
    if (norm && compactVisible.includes(norm)) return true;
  }
  return false;
}

function bookPoolParseReadTags(rawText, catalog) {
  if (typeof rawText !== 'string' || !rawText) return [];
  const rows = Array.isArray(catalog)
    ? catalog
    : (Array.isArray(catalog?.books) ? catalog.books : (Array.isArray(catalog?.all) ? catalog.all : []));
  const eligible = rows.filter(bookPoolIsEntryReadEligibleType);
  if (!eligible.length) return [];
  const byNorm = new Map(eligible.map(entry => [bookPoolNormalizeTitleKey(entry.name), entry]));
  const names = new Set(byNorm.keys());
  for (const entry of eligible) {
    for (const alias of entry.aliases || []) {
      const norm = bookPoolNormalizeTitleKey(alias);
      if (!norm || names.has(norm)) continue;
      byNorm.set(norm, byNorm.has(norm) && byNorm.get(norm) !== entry ? null : entry);
    }
  }
  if (!byNorm.size) return [];
  const preCleaned = rawText.replace(BOOK_POOL_ESCAPED_HIDDEN_RE, ' ');
  const visible = readVisibleDossierText(preCleaned, false, { preserveDisclosureTags: true });
  if (!visible) return [];
  const matched = [];
  const seenIds = new Set();
  const pushHit = candidate => {
    const norm = bookPoolNormalizeTitleKey(candidate);
    if (!norm) return false;
    const entry = byNorm.get(norm);
    if (!entry) return false;
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      matched.push(entry);
    }
    return true;
  };
  for (const m of visible.matchAll(BOOK_POOL_READ_TAG_RE)) {
    const rawBody = String(m[1] ?? m[2] ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, '')
      .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .trim();
    if (!rawBody) continue;
    for (const line of rawBody.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      if (pushHit(line)) continue;
      const bracketed = [...line.matchAll(/《([^《》\r\n]{1,60})》/g)].map(x => x[1]);
      if (bracketed.length) {
        for (const t of bracketed) pushHit(t);
        continue;
      }
      for (const token of line.split(/[、，,;；｜|]/u)) pushHit(token);
    }
  }
  return matched;
}

function bookPoolFindEntry(catalog, intent) {
  if (!catalog || !intent) return null;
  const all = Array.isArray(catalog) ? catalog : catalog.books || catalog.all || [];
  const keys = [intent.stableId, intent.entryId, intent.id, intent.codexId, intent.name].filter(Boolean).map(String);
  for (const key of keys) {
    if (Object.hasOwn(catalog.byId || {}, key)) return catalog.byId[key];
    const hit = all.find(entry => entry && (entry.stableId === key || entry.id === key || entry.codexId === key))
      || all.find(entry => entry?.name === key);
    if (hit) return hit;
    // A previously unnumbered book may have received its first code at the same time as a rename.
    const autoId = /^book_auto_[0-9a-f]{8}$/.test(key);
    const legacy = all.filter(entry => entry && (entryLegacyKeys(entry).includes(key)
      || (autoId && [entry.name, ...(entry.aliases || [])].some(name => bookCatalogFallbackId(name, entry.sourceWorld) === key))));
    if (legacy.length === 1) return legacy[0];
  }
  return null;
}

function bookPoolRenderWake(hit, {
  site, occultEnabled, scalar = v => String(v ?? ''), calendarState, journalState,
  inventoryItems, inventoryBookIds, fitsPassive, userText
} = {}) {
  const { entry, rank } = hit;
  const name = scalar(entry.name);
  const rawPublic = String(entry.publicSummary ?? '').split('；')[0].trim();
  const summary = scalar(rawPublic);
  if (!name || !summary) return '';
  const rawOccult = String(entry.occultNote ?? '').trim();
  const note = occultEnabled && rawOccult && !/^(?:无|暂无|无固定|不限|未知|N\/A)$/i.test(rawOccult) ? scalar(rawOccult) : '';
  if (rank?.lostTome || bookPoolIsLostTome(entry)) {
    return [
      `【书籍｜${name}】${scalar(entry.category)}｜失传`,
      bookPoolLostTomeRestriction,
      `核心定义：${summary}`,
      note && `性质与神秘学定性：${note}`
    ].filter(Boolean).join('\n');
  }
  const binding = selectBookBinding(entry, site);
  const rawSchedule = scalar(entry.publishSchedule);
  const schedule = rawSchedule && !/^(?:不适用|无|none|-|—)$/i.test(rawSchedule) ? rawSchedule : '';
  const issueStatus = rank.issueStatus || (schedule ? getBookIssueStatus(schedule, calendarState) : null);
  const effectiveStatus = issueStatus ? { ...issueStatus, isPublishedToday: Boolean(rank.today || issueStatus.isPublishedToday) } : null;
  const issueBrief = schedule ? bookPoolIssueBrief(schedule, calendarState, effectiveStatus) : '';
  const restriction = rank.referenceOnly
    ? (rank.periodical
      ? '限令：当前不在该刊流通地或处于野外，不得虚构当地报摊售卖。'
      : '限令：当前不在该书流通或可偶遇范围，不得虚构当地售卖或实物偶遇。')
    : '';
  const contentMode = bookCatalogContentMode(entry);
  const { acquired, owned } = bookPoolOwnership(entry, journalState, inventoryItems, inventoryBookIds);
  const alreadyRead = bookPoolReadApplied(entry, journalState);
  const gainLine = owned ? bookPoolFormatReadingGainLine(entry, alreadyRead, scalar) : '';
  const readable = !rank.referenceOnly || owned;
  const render = (chapters, compact = false) => [
    `${readable ? bookPoolReadablePrefix : ''}【书籍｜${name}】${scalar(entry.category)}｜${scalar(entry.infoTier)}${issueBrief ? `｜${scalar(issueBrief)}` : ''}`,
    restriction,
    !compact && binding && `装帧：${scalar(binding.name)}（${scalar(binding.quality)}）${binding.appearance ? `｜${scalar(binding.appearance)}` : ''}`,
    !compact && `核心定义：${summary}`,
    chapters,
    gainLine,
    note && `性质与神秘学定性：${note}`
  ].filter(Boolean).join('\n');
  if (acquired && contentMode === 'fixed_canon') {
    // Prefer the original metadata, then trade binding/summary for actual text before excerpting.
    const fits = block => !fitsPassive || fitsPassive(render(`已持有｜${block}`, true));
    const prose = bookPoolChapterProse(entry, fits, scalar, userText);
    if (prose) {
      const full = render(`已持有｜${prose}`);
      return !fitsPassive || fitsPassive(full) ? full : render(`已持有｜${prose}`, true);
    }
  }
  const titles = bookPoolChapterTitlesLine(entry, scalar);
  return render(titles && `章节目录（禁现编卷章正文或伪造引句）：${titles}`);
}

function bookPoolRenderShopCatalog({ items = [], site, calendarState } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const isWild = site?.gateMode === 'wild';
  const lines = items.map(item => {
    const entry = item.entry || item;
    const binding = selectBookBinding(entry, site);
    const issueStatus = item.issueStatus || (entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null);
    const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
    const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
    const parts = [`《${entry.name}》`, bindingText];
    if (issueBrief) parts.push(issueBrief);
    return `- ${parts.join('｜')}`;
  });
  const header = isWild ? '野外可寻书卷（遗迹/遗物/交换，勿强插）：' : '城镇/圣地在架书目：';
  const triggerRule = '仅逛书店/书摊、翻查藏书/遗卷或交换书籍时，在对应段落或叙事收尾输出 <world_book_shelf>场景名</world_book_shelf>；只限清单书名，未涉及不出。';
  return `<world_book_shop>\n${header}\n${lines.join('\n')}\n${triggerRule}\n</world_book_shop>`;
}

function bookPoolComposeShopIntentResult({
  entry,
  mode,
  periodical,
  site,
  calendarState,
  journalState,
  local = true,
  civilized = true,
  wildBiomeOk = true
} = {}) {
  const binding = selectBookBinding(entry, site);
  const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
  const issueStatus = entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null;
  const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
  const summary = String(entry.publicSummary || '').replace(/\s+/g, ' ').trim();

  const lines = [
    mode === 'pickup'
      ? `玩家意图：就地拾取翻阅《${entry.name}》。`
      : mode === 'latest'
        ? `玩家意图：询问《${entry.name}》最新一期。`
        : `玩家意图：到书店/书摊选购《${entry.name}》。`,
    `装帧：${bindingText}${binding?.appearance ? `｜${binding.appearance}` : ''}`
  ];
  if (issueBrief) lines.push(`刊期状态：${issueBrief}`);
  if (summary) lines.push(`核心定义：${summary}`);

  let blocked = false;
  let firstGainInjected = false;
  if (mode === 'pickup') {
    if (site && !local) {
      blocked = true;
      lines.push('场景限制：地域不符，勿虚构就地拾得。');
    } else if (site && site.gateMode === 'wild' && !wildBiomeOk) {
      blocked = true;
      lines.push('场景限制：地貌不符，勿虚构就地拾得。');
    }
  } else if (periodical && !civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外，无书店/报摊；勿编当地售卖，回城再购。');
  } else if (!civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外，无书店；勿编当地售卖，回城再购。');
  } else if (!local) {
    blocked = true;
    lines.push('场景限制：异地勿编现货常售，可答缺货或跨区调货。');
  } else if (periodical && issueStatus?.pendingToday) {
    blocked = true;
    lines.push('刊期提醒：新刊未上架，可先购上期或稍后再来。');
  }

  if (!blocked) {
    const contentMode = bookCatalogContentMode(entry);
    const prose = (mode === 'buy' || mode === 'pickup')
      && bookPoolChapterProse(entry, block => estimateTextTokens(block) <= BOOK_POOL_SHOP_CHAPTER_TOKENS);
    if (prose) lines.push(prose);
    else if (contentMode === 'fixed_canon') {
      const chapterLine = bookPoolChapterTitlesLine(entry);
      if (chapterLine) lines.push(`章节目录（仅作翻阅锚点）：${chapterLine}`);
    }
    if (bookCatalogHasReadingGain(entry)) {
      const alreadyRead = bookPoolReadApplied(entry, journalState);
      const gainLine = bookPoolFormatReadingGainLine(entry, alreadyRead);
      if (gainLine) {
        lines.push(gainLine);
        firstGainInjected = !alreadyRead;
      }
    }
    const action = mode === 'pickup' ? '承接拾取、检视'
      : mode === 'latest' ? '询新刊、购阅' : periodical ? '进店购阅' : '进店询价、翻看';
    const boundary = prose ? '仅在实际购入或翻阅后引用所给内容' : contentMode === 'fixed_canon'
      ? '仅写装帧、表层主旨与卷名，禁编卷章情节或伪造引句'
      : periodical ? '可结合当地当日时事现编本期报道' : '仅写外观与表层内容';
    lines.push(`叙事引导：${action}；${boundary}，勿提前剧透暗线。`, bookPoolReadRule(entry.name));
  }

  return {
    text: `<book_shop_prompt>\n${lines.join('\n')}\n</book_shop_prompt>`,
    blocked,
    fulfillable: !blocked,
    firstGainInjected,
    entry,
    mode
  };
}

function createBookJournalPersistence() {
  return {
    storageMode: 'namespaced',
    journalKey: BOOK_JOURNAL_KEY,
    initialState: () => ({ seen: [], unlocked: {}, acquired: {}, readApplied: {} }),
    // Only the wire format needs the short compatibility ID. Do not duplicate events or lose missing DLCs.
    serializeEvents: (events, catalog) => events.map(event => {
      if (!event || (event.domain && event.domain !== 'book')) return event;
      const entry = bookPoolFindEntry(catalog, event);
      if (!entry?.stableId || !entry.id || (event.stableId === entry.stableId && event.entryId === entry.id)) return event;
      return { ...event, stableId: entry.stableId, entryId: entry.id };
    }),
    journalReducer: (state, event, catalog) => {
      const base = state && typeof state === 'object' ? state : { seen: [], unlocked: {}, acquired: {}, readApplied: {} };
      if (!event || event.domain !== 'book' || !(event.stableId || event.entryId) || !Number.isSafeInteger(event.floor)) return base;
      // A single event and a single seen item. Both lookup keys point at the same floor fact.
      const entry = bookPoolFindEntry(catalog, event);
      const stableId = String(entry?.stableId || event.stableId || event.entryId);
      const entryId = String(entry?.id || event.entryId || stableId);
      const op = String(event.op || 'acquire');
      const prevSeen = Array.isArray(base.seen) ? base.seen : [];
      const remember = (map, fact) => {
        const record = Object.hasOwn(map, stableId) ? map[stableId] : Object.hasOwn(map, entryId) ? map[entryId] : fact;
        return { ...map, [stableId]: record, [entryId]: record };
      };
      if (op === 'read_gain') {
        const readApplied = remember(base.readApplied || {}, { floor: event.floor, ...(event.source ? { source: event.source } : {}) });
        return { ...base, readApplied };
      }
      const seen = prevSeen.includes(entryId) ? prevSeen : [...prevSeen, entryId];
      const unlocked = remember(base.unlocked || {}, { floor: event.floor, source: event.source || event.op || 'story', mode: event.mode || '' });
      return { ...base, seen, unlocked, acquired: remember(base.acquired || {}, true) };
    }
  };
}

function bookPoolFindHandedNextShop(histRows, currentMsgId) {
  for (let i = histRows.length - 1; i >= 0; i--) {
    const row = histRows[i];
    if (!row || !(Number(row.msgId) < currentMsgId)) continue;
    const ns = row.domains?.book?.nextShop;
    if (ns && Array.isArray(ns.shelfIds) && ns.targetFloor === currentMsgId) return ns;
  }
  for (let i = histRows.length - 1; i >= 0; i--) {
    const row = histRows[i];
    if (!row || Number(row.msgId) !== currentMsgId - 1) continue;
    const ns = row.domains?.book?.nextShop;
    if (ns && Array.isArray(ns.shelfIds)) return ns;
  }
  return null;
}

function bookPoolResolveFloorState({
  existingSameFloor,
  isCompletedAssistant,
  histRows,
  currentMsgId,
  intentConsuming,
  shop,
  nextShelfIds,
  nextShopRecord,
  mode,
  siteName,
  evalCurShop
}) {
  if (existingSameFloor) {
    const floorFrozenReadEligibleIds = Array.isArray(existingSameFloor.domains.book.readEligibleIds)
      ? existingSameFloor.domains.book.readEligibleIds.slice()
      : null;
    return {
      floorFrozenReadEligibleIds,
      effectiveActiveIntent: shop.activeIntent,
      handedWokenIds: [],
      handedFirstGainIds: [],
      handedConditionalFirstGainIds: [],
      curShopFirstGainIds: [],
      hasHandedNextShop: false,
      floorRecord: {
        shelfIds: existingSameFloor.domains.book.shelfIds.slice(),
        ...(floorFrozenReadEligibleIds ? { readEligibleIds: floorFrozenReadEligibleIds } : {}),
        mode: String(existingSameFloor.domains.book.mode || mode),
        siteName: String(existingSameFloor.domains.book.siteName || siteName),
        nextShop: nextShopRecord
      }
    };
  }
  if (!isCompletedAssistant) {
    return {
      floorFrozenReadEligibleIds: null,
      effectiveActiveIntent: shop.activeIntent,
      handedWokenIds: [],
      handedFirstGainIds: [],
      handedConditionalFirstGainIds: [],
      curShopFirstGainIds: [],
      hasHandedNextShop: false,
      floorRecord: { shelfIds: nextShelfIds, mode, siteName, nextShop: nextShopRecord }
    };
  }
  const handed = bookPoolFindHandedNextShop(histRows, currentMsgId);
  if (handed) {
    let effectiveActiveIntent = shop.activeIntent;
    const mergedIds = handed.shelfIds.slice();
    if (intentConsuming && shop.activeIntent) {
      const wasFulfillable = handed.fulfillableIntentId !== undefined
        ? handed.fulfillableIntentId === shop.activeIntent.entryId
        : Boolean(shop.intentFulfillable);
      effectiveActiveIntent = { ...shop.activeIntent, fulfillable: wasFulfillable };
      if (wasFulfillable && !mergedIds.includes(shop.activeIntent.entryId)) {
        mergedIds.push(shop.activeIntent.entryId);
      }
    }
    return {
      floorFrozenReadEligibleIds: null,
      effectiveActiveIntent,
      handedWokenIds: Array.isArray(handed.wokenIds) ? handed.wokenIds.slice() : [],
      handedFirstGainIds: Array.isArray(handed.firstGainIds) ? handed.firstGainIds.slice() : [],
      handedConditionalFirstGainIds: Array.isArray(handed.conditionalFirstGainIds) ? handed.conditionalFirstGainIds.slice() : [],
      curShopFirstGainIds: [],
      hasHandedNextShop: true,
      floorRecord: {
        shelfIds: mergedIds,
        mode: String(handed.mode || mode),
        siteName: String(handed.siteName || siteName),
        nextShop: nextShopRecord
      }
    };
  }
  const curShop = evalCurShop();
  const curShopFirstGainIds = (curShop.firstGainInjected && curShop.activeIntent?.entryId)
    ? [curShop.activeIntent.entryId]
    : [];
  const effectiveActiveIntent = (intentConsuming && curShop.activeIntent) ? curShop.activeIntent : shop.activeIntent;
  const curShelfIds = [...new Set([
    ...(Array.isArray(curShop.shopPickedIds) ? curShop.shopPickedIds : []),
    ...(curShop.intentFulfillable && curShop.activeIntent?.entryId ? [curShop.activeIntent.entryId] : [])
  ])];
  return {
    floorFrozenReadEligibleIds: null,
    effectiveActiveIntent,
    handedWokenIds: [],
    handedFirstGainIds: [],
    handedConditionalFirstGainIds: [],
    curShopFirstGainIds,
    hasHandedNextShop: false,
    floorRecord: { shelfIds: curShelfIds, mode, siteName, nextShop: nextShopRecord }
  };
}

module.exports = {
  bookPoolIsLostTome,
  bookPoolIsPeriodical,
  bookPoolNormalizeTitleKey,
  bookPoolIsEntryReadEligibleType,
  bookPoolHasDirectTermMention,
  bookPoolParseReadTags,
  bookPoolFindEntry,
  bookPoolReadApplied,
  bookPoolRenderWake,
  bookPoolWrapPassive,
  bookPoolRenderShopCatalog,
  bookPoolComposeShopIntentResult,
  createBookJournalPersistence,
  bookPoolResolveFloorState
};
