const { getBookIssueStatus, bookCatalogContentMode, bookCatalogHasReadingGain, selectBookBinding } = require('./bookCatalog');
const { readVisibleDossierText } = require('./dossierParser');

const BOOK_POOL_READ_TAG_RE = /<world_book_read\b[^>]*>([\s\S]*?)<\/world_book_read\s*>|&lt;world_book_read\b[^&]*&gt;([\s\S]*?)&lt;\/world_book_read\s*&gt;/gi;
const BOOK_POOL_ESCAPED_HIDDEN_RE = /&lt;(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\b[^&]*&gt;[\s\S]*?&lt;\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|world_book_shop|book_shop_prompt|world_books|script|style)\s*&gt;/gi;
const BOOK_JOURNAL_KEY = 'astaria_domain_book_journal_v1';
const bookPoolLostTomeRestriction = '限令：本书已失传，仅限书名、传闻或残迹提及（书店/报摊不可售卖，严禁虚构直接买到整本或原文全文复述）；玩家提起书名不代表在场 NPC 知道此书，除非公开定义中明确世人皆闻其名或剧情已有铺垫，否则旁人/NPC 默认不识此书，严禁借玩家提及顺口科普或全知接话。';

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

function bookPoolFormatReadingGainLine(entry, alreadyRead = false, scalar = v => String(v ?? '')) {
  if (!bookCatalogHasReadingGain(entry)) return '';
  const gain = scalar(String(entry.readingGain || '').replace(/\s+/g, ' ').trim());
  if (!gain) return '';
  if (alreadyRead) {
    return `已读领悟留存：${gain}（角色此前已读过此书，仅作既有认知与交涉底色，勿重复描写初次读完的顿悟或重复结算收益，严禁越权直写宿主 stat_data 变量）`;
  }
  return `首次阅读收获：${gain}（仅在角色实际翻阅内文后自然融入叙事认知、谈资或心境，严禁未读先知，严禁越权直写宿主 stat_data 未授权属性或物品变量）`;
}

function bookPoolInventoryMatchedEntries(books, inventoryItems) {
  const rows = Array.isArray(books) ? books : [];
  const inventory = Array.isArray(inventoryItems) ? inventoryItems : [];
  if (!rows.length || !inventory.length) return [];
  const invRawSet = new Set();
  const invNormSet = new Set();
  for (const item of inventory) {
    const raw = String(item || '').trim();
    if (!raw) continue;
    invRawSet.add(raw);
    const norm = bookPoolNormalizeTitleKey(raw);
    if (norm) invNormSet.add(norm);
  }
  if (!invRawSet.size && !invNormSet.size) return [];
  const out = [];
  for (const entry of rows) {
    if (!entry || entry.disabled || entry.enabled === false) continue;
    const names = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(Boolean);
    if (names.some(n => invRawSet.has(n) || invNormSet.has(bookPoolNormalizeTitleKey(n)))) {
      out.push(entry);
    }
  }
  return out;
}

function bookPoolIsEntryOwned(entry, { journalState, inventoryItems } = {}) {
  if (!entry || !entry.id) return false;
  const id = String(entry.id);
  if (journalState && (
    journalState.acquired?.[id]
    || journalState.unlocked?.[id]
    || (Array.isArray(journalState.seen) && journalState.seen.includes(id))
  )) {
    return true;
  }
  return bookPoolInventoryMatchedEntries([entry], inventoryItems).length > 0;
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
  const byNorm = new Map();
  for (const entry of eligible) {
    const keys = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter(Boolean);
    for (const key of keys) {
      const norm = bookPoolNormalizeTitleKey(key);
      if (norm && !byNorm.has(norm)) byNorm.set(norm, entry);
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
  const all = Array.isArray(catalog.books) ? catalog.books : [];
  const keys = [intent.entryId, intent.id, intent.codexId, intent.name].filter(Boolean).map(String);
  for (const key of keys) {
    if (catalog.byId?.[key]) return catalog.byId[key];
    const hit = all.find(entry => entry && (entry.id === key || entry.codexId === key || entry.name === key));
    if (hit) return hit;
  }
  return null;
}

function bookPoolRenderWake(hit, { site, occultEnabled, scalar = v => String(v ?? ''), calendarState, journalState, inventoryItems } = {}) {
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
  const chapterLine = contentMode === 'fixed_canon' ? bookPoolChapterTitlesLine(entry, scalar) : '';
  const isOwned = bookPoolIsEntryOwned(entry, { journalState, inventoryItems });
  const alreadyRead = Boolean(journalState?.readApplied?.[entry.id]);
  const gainLine = isOwned ? bookPoolFormatReadingGainLine(entry, alreadyRead, scalar) : '';
  const readLightRule = (!rank.referenceOnly || isOwned)
    ? `翻阅点亮：仅当角色在场实际持有、借阅或翻开本书时，在写完翻阅/阅读本书的那段叙事后立即随文输出 <world_book_read>${name}</world_book_read>（勿拖到全文最末尾，仅口头谈及书名时禁出）。`
    : '';
  return [
    `【书籍｜${name}】${scalar(entry.category)}｜${scalar(entry.infoTier)}${issueBrief ? `｜${scalar(issueBrief)}` : ''}`,
    restriction,
    binding && `装帧：${scalar(binding.name)}（${scalar(binding.quality)}）${binding.appearance ? `｜${scalar(binding.appearance)}` : ''}`,
    `核心定义：${summary}`,
    chapterLine && `章节目录（禁现编卷章正文或伪造引句）：${chapterLine}`,
    gainLine,
    note && `性质与神秘学定性：${note}`,
    readLightRule
  ].filter(Boolean).join('\n');
}

function bookPoolRenderShopCatalog({ items = [], site, calendarState } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const isWild = site?.gateMode === 'wild';
  const lines = items.map(item => {
    const entry = item.entry || item;
    const binding = selectBookBinding(entry, site);
    const issueStatus = item.issueStatus || (entry.publishSchedule ? getBookIssueStatus(entry.publishSchedule, calendarState) : null);
    const issueBrief = entry.publishSchedule ? bookPoolIssueBrief(entry.publishSchedule, calendarState, issueStatus) : '';
    const summary = String(entry.publicSummary || '').replace(/\s+/g, ' ').trim();
    const bindingText = binding ? `${binding.name}（${binding.quality}）` : '常规装帧（普通）';
    const parts = [`《${entry.name}》`, bindingText];
    if (issueBrief) parts.push(issueBrief);
    if (summary) parts.push(summary);
    return `- ${parts.join('｜')}`;
  });
  const header = isWild
    ? `以下为当前野外区域可偶遇或翻寻的典籍书卷（${lines.length} 册，仅作遗迹翻查、前人遗物或旅途交换参考，平时赶路或战斗勿强行插入）：`
    : `以下为当前城镇/圣地书店与报摊在架可购书目（${lines.length} 册，仅作书架陈列与选购参考）：`;
  const triggerRule = '情景指令：仅当正文自然出现逛书店/书摊、翻查藏书/遗迹书卷或交换书籍时，在该段逛店/翻找藏书情节处或叙事收尾输出 <world_book_shelf>场景名</world_book_shelf>（仅限上述白名单书目，切勿虚构名单外书名；未涉及翻书/购书/换书时勿输出此标签）；若角色当场购得或拾起其中某册并翻开阅读，在写完翻阅该书的那段叙事后立即随文输出 <world_book_read>书名</world_book_read>（勿拖到全文最末尾，未实际到手翻阅时禁出）。';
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
      ? `玩家意图：下一轮在当前场景拾取并翻阅《${entry.name}》。`
      : mode === 'latest'
        ? `玩家意图：下一轮向书商/报摊询问《${entry.name}》的最新一期。`
        : `玩家意图：下一轮前往书店/书摊选购《${entry.name}》。`,
    `${mode === 'pickup' ? '书卷装帧外观' : '当地在售装帧'}：${bindingText}${binding?.appearance ? `（${binding.appearance}）` : ''}`
  ];
  if (issueBrief) lines.push(`刊期状态：${issueBrief}`);
  if (summary) lines.push(`核心定义：${summary}`);

  let blocked = false;
  let firstGainInjected = false;
  if (mode === 'pickup') {
    if (site && !local) {
      blocked = true;
      lines.push('场景限制：当前地域不在该书卷可偶遇或馆藏范围，不得虚构就地拾得此书。');
    } else if (site && site.gateMode === 'wild' && !wildBiomeOk) {
      blocked = true;
      lines.push('场景限制：当前野外地貌不在该书卷可偶遇范围，不得虚构就地拾得此书。');
    }
  } else if (periodical && !civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无报摊或书店，不得虚构当地报摊售卖；请提示待回城后再行购买。');
  } else if (!civilized) {
    blocked = true;
    lines.push('场景限制：当前位于野外（非城镇/非圣地），附近无书店，不得虚构就地书店售卖；请提示待回城后再前往选购。');
  } else if (!local) {
    blocked = true;
    lines.push('场景限制：当前地域不在该书常规流通范围，不得虚构当地报摊或书店现货常售；书商可表示暂缺或需跨区调货。');
  } else if (periodical && issueStatus?.pendingToday) {
    blocked = true;
    lines.push(`刊期提醒：今日尚早（${issueStatus.releaseClock ? `${issueStatus.releaseClock}起` : '稍晚'}才出新刊），最新一期暂未上架，可先购上期或稍后再来。`);
  }

  if (!blocked) {
    const contentMode = bookCatalogContentMode(entry);
    if (contentMode === 'fixed_canon') {
      const chapterLine = bookPoolChapterTitlesLine(entry);
      if (chapterLine) lines.push(`章节目录（仅作翻阅锚点）：${chapterLine}`);
    }
    if (bookCatalogHasReadingGain(entry)) {
      const alreadyRead = Boolean(journalState?.readApplied?.[entry.id]);
      const gainLine = bookPoolFormatReadingGainLine(entry, alreadyRead);
      if (gainLine) {
        lines.push(gainLine);
        firstGainInjected = !alreadyRead;
      }
    }
    if (contentMode === 'fixed_canon') {
      lines.push(`防幻觉与点亮指令：${mode === 'pickup' ? '自然承接角色拾取与检视封面的动作；' : ''}本书含固定正文章节，实际到手翻开时仅描写装帧触感、表层主旨与卷名印象，严禁现编具体段落情节或伪造原文引句，未深入研读前勿剧透暗线，并在写完翻阅本书的那段叙事后立即随文输出 <world_book_read>${entry.name}</world_book_read> 点亮图鉴真本（勿拖到全文最末尾）。`);
    } else if (periodical) {
      lines.push(`叙事引导：自然安排进店${mode === 'latest' ? '询问新刊与' : ''}购阅，允许结合当地城市与当日时事现编本期版面报道，勿提前剧透暗线；实际购得翻阅时在写完翻阅本刊的那段叙事后立即随文输出 <world_book_read>${entry.name}</world_book_read>（勿拖到全文最末尾）。`);
    } else {
      lines.push(`叙事引导：${mode === 'pickup' ? '自然承接角色拾取、检视封面与翻阅表层内容的动作' : '自然安排进店询价与翻看外观'}，勿提前剧透暗线；实际到手翻阅时在写完翻阅本书的那段叙事后立即随文输出 <world_book_read>${entry.name}</world_book_read>（勿拖到全文最末尾）。`);
    }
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
    journalReducer: (state, event) => {
      const base = state && typeof state === 'object' ? state : { seen: [], unlocked: {}, acquired: {}, readApplied: {} };
      if (!event || event.domain !== 'book' || !event.entryId || !Number.isSafeInteger(event.floor)) return base;
      const entryId = String(event.entryId);
      const op = String(event.op || 'acquire');
      const prevSeen = Array.isArray(base.seen) ? base.seen : [];
      const prevUnlocked = { ...(base.unlocked || {}) };
      const prevAcquired = { ...(base.acquired || {}) };
      const prevReadApplied = { ...(base.readApplied || {}) };
      if (op === 'read_gain') {
        if (!Object.hasOwn(prevReadApplied, entryId)) {
          prevReadApplied[entryId] = { floor: event.floor, ...(event.source ? { source: event.source } : {}) };
        }
        return { seen: prevSeen, unlocked: prevUnlocked, acquired: prevAcquired, readApplied: prevReadApplied };
      }
      const seen = prevSeen.includes(entryId) ? prevSeen : [...prevSeen, entryId];
      if (!Object.hasOwn(prevUnlocked, entryId)) {
        prevUnlocked[entryId] = { floor: event.floor, source: event.source || event.op || 'story', mode: event.mode || '' };
      }
      prevAcquired[entryId] = true;
      return { seen, unlocked: prevUnlocked, acquired: prevAcquired, readApplied: prevReadApplied };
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
  bookPoolInventoryMatchedEntries,
  bookPoolHasDirectTermMention,
  bookPoolParseReadTags,
  bookPoolFindEntry,
  bookPoolRenderWake,
  bookPoolRenderShopCatalog,
  bookPoolComposeShopIntentResult,
  createBookJournalPersistence,
  bookPoolResolveFloorState
};
