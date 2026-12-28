'use strict';

const COMMISSION_QUOTE_PAIRS = [
  ['《', '》'], ['〈', '〉'], ['「', '」'], ['『', '』'], ['【', '】'],
  ['[', ']'], ['“', '”'], ['‘', '’'], ['"', '"'], ["'", "'"], ['༺', '༻']
];
const COMMISSION_TRAILING_QTY_RE = /\s*[×xX✕✖*]\s*\d+(?:\s*(?:份|株|朵|棵|片|枚|颗|块|团|瓶|罐|支|根|丛|束|滴|克|两|斤|个|件|本|册|卷|部|捆|包|袋|盒|箱|只|头|匹|条|尾))?\s*$/u;
const COMMISSION_TRAILING_PAREN_QTY_RE = /\s*(?:（(\d+[^）]{0,12})）|\((\d+[^)]{0,12})\))\s*$/u;

function commissionLedgerNormalizeMatName(raw) {
  let s = String(raw ?? '').normalize('NFKC').trim();
  if (!s) return '';
  s = s.replace(/^(?:【?(?:需求材料|所需材料|材料|素材|物品名称|物品|名称)】?\s*[:：]\s*)/u, '').trim();
  for (let pass = 0; pass < 3; pass++) {
    const before = s;
    for (const [open, close] of COMMISSION_QUOTE_PAIRS) {
      if (s.length >= 2 && s.startsWith(open) && s.endsWith(close)) {
        const inner = s.slice(open.length, s.length - close.length);
        if (open === close || !inner.includes(close)) { s = inner.trim(); break; }
      }
    }
    s = s.replace(COMMISSION_TRAILING_QTY_RE, '').replace(COMMISSION_TRAILING_PAREN_QTY_RE, '').trim();
    if (s === before) break;
  }
  s = s.replace(/[\u3000\s]+/g, ' ').trim();
  if (!s || /^(?:无|空|暂无|空无|未知|none|null|undefined|\$__META_EXTENSIBLE__\$)$/iu.test(s)) return '';
  return s;
}

const COMMISSION_LEDGER_KEY = 'astaria_commission_ledger';
const COMMISSION_ENABLED_KEY = '__astaria_commission_enabled__';
const COMMISSION_DEFAULT_MAX = 3;
const COMMISSION_MIN_MAX = 1;
const COMMISSION_MAX_CAP = 6;

const COMMISSION_CORE_TRADES = Object.freeze(['forging', 'alchemy', 'cooking', 'tailoring']);
const COMMISSION_GRADE_VALUES = Object.freeze(['D', 'C', 'B', 'A', 'S']);

const COMMISSION_TRADE_LABELS = Object.freeze({
  forging: '锻造',
  alchemy: '炼金',
  cooking: '烹饪',
  tailoring: '裁缝',
  occult: '神秘学'
});

const COMMISSION_REFRESH_FAIL_NOTES = Object.freeze({
  unclosed_tag: '上轮委托标签未闭合，待下轮重试',
  parse_error: '上轮委托数据解析失败，待下轮重试',
  story_not_started: '尚未进入玩家正式回合，待下轮刷新',
  missing_offer: '上轮正文未返回委托回执，待下轮重试'
});

const COMMISSION_TRADES_CACHE = new Map();
function normalizeCommissionTrades(raw) {
  const tokens = Array.isArray(raw)
    ? raw
    : (typeof raw === 'string' && raw.trim() ? raw.split(/[\s,，、|;/]+/) : []);
  const hit = new Set();
  for (const item of tokens) {
    const token = String(item ?? '').trim().toLowerCase();
    if (!token) continue;
    if (token === 'all' || token === '全部' || token === '随机') {
      for (const t of COMMISSION_CORE_TRADES) hit.add(t);
      break;
    }
    if (COMMISSION_CORE_TRADES.includes(token)) hit.add(token);
    else if (/锻造|铸造|铁匠/.test(token)) hit.add('forging');
    else if (/炼金|制药|魔药/.test(token)) hit.add('alchemy');
    else if (/烹饪|料理|烘焙/.test(token)) hit.add('cooking');
    else if (/裁缝|织造|纺织/.test(token)) hit.add('tailoring');
  }
  const ordered = hit.size
    ? COMMISSION_CORE_TRADES.filter(t => hit.has(t))
    : [...COMMISSION_CORE_TRADES];
  const cacheKey = ordered.join(',');
  let cached = COMMISSION_TRADES_CACHE.get(cacheKey);
  if (!cached) {
    cached = Object.freeze(ordered);
    COMMISSION_TRADES_CACHE.set(cacheKey, cached);
  }
  return cached;
}

function normalizeCommissionGrade(raw) {
  const token = String(raw ?? '').normalize('NFKC').trim().toUpperCase();
  if (!token) return '';
  const m = /\b([DCBAS])\b|^([DCBAS])(?:级|等|阶)?$/u.exec(token);
  const letter = (m?.[1] || m?.[2] || '').toUpperCase();
  return COMMISSION_GRADE_VALUES.includes(letter) ? letter : '';
}

const COMMISSION_THINK_STRIP_RE = /<(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp)\b[^>]*>[\s\S]*?<\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp)\s*>|&lt;(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp)\b[^&]*&gt;[\s\S]*?&lt;\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp)\s*&gt;/gi;
const COMMISSION_OFFER_OPEN_RE = /<commission_offer\b|&lt;commission_offer\b/i;
const COMMISSION_OFFER_TAG_RE = /<commission_offer\b[^>]*>([\s\S]*?)<\/commission_offer\s*>|&lt;commission_offer\b[^&]*&gt;([\s\S]*?)&lt;\/commission_offer\s*&gt;/gi;

function commissionLedgerIsRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function commissionLedgerClampMax(value, fallback = COMMISSION_DEFAULT_MAX) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(COMMISSION_MIN_MAX, Math.min(COMMISSION_MAX_CAP, Math.round(num)));
}

function commissionLedgerCleanText(value, maxLen = 240) {
  const text = String(value ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][\w-]*\b[^>]*>/gi, '')
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/[\r\n\t\u3000]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return maxLen > 0 && text.length > maxLen ? `${text.slice(0, maxLen - 1).trim()}…` : text;
}

function normalizeCommissionTrade(raw, { occultEnabled = false, fallbackText = '' } = {}) {
  const token = String(raw ?? '').trim().toLowerCase();
  if (/occult|神秘|秘仪|仪式|咒术|占卜|通灵/u.test(token)) return occultEnabled ? 'occult' : 'alchemy';
  if (/forg|smith|锻造|铸造|铁匠|冶炼|武器|甲胄|兵甲|百工|机关|木工/u.test(token)) return 'forging';
  if (/alchem|potion|炼金|魔药|制药|药剂|草药|调香|浸膏/u.test(token)) return 'alchemy';
  if (/cook|food|brew|烹饪|料理|厨艺|烘焙|酿造|饮食|餐食|茶饮/u.test(token)) return 'cooking';
  if (/tailor|cloth|weave|leather|裁缝|织造|纺织|制衣|缝纫|皮革|染坊|服饰/u.test(token)) return 'tailoring';
  const probe = String(fallbackText ?? '');
  if (occultEnabled && /神秘学|秘仪|仪式|灵性|符咒/u.test(probe)) return 'occult';
  if (/锻造|铸剑|铁匠|矿|炉|修甲|刃|钢|铁/u.test(probe)) return 'forging';
  if (/烹饪|烘焙|料理|炖|烤|汤|酒|麦|茶|甜点|餐/u.test(probe)) return 'cooking';
  if (/裁缝|布|绸|袍|衣|斗篷|皮甲|针线|印染|织/u.test(probe)) return 'tailoring';
  return 'alchemy';
}

function commissionLedgerParseMaterials(rawMaterials) {
  const specHints = new Map();
  const chunks = Array.isArray(rawMaterials)
    ? rawMaterials.flatMap(item => {
        if (commissionLedgerIsRecord(item)) {
          const nm = String(item.name ?? item.material ?? item.item ?? '').trim();
          const qty = String(item.qty ?? item.quantity ?? item.count ?? '').trim();
          const hint = commissionLedgerCleanText(item.originHint ?? item.origin ?? item.产地 ?? item.渠道 ?? '', 140);
          if (nm && hint) {
            const norm = (commissionLedgerNormalizeMatName(nm) || nm).toLowerCase();
            if (norm) specHints.set(norm, hint);
          }
          return nm ? [qty ? `${nm}×${qty.replace(/^[×xX*]/, '')}` : nm] : [];
        }
        return String(item ?? '').split(/[、,，/／;；+＋\n]+/);
      })
    : String(rawMaterials ?? '').split(/[、,，/／;；+＋\n]+/);
  const materials = [];
  const materialSpecs = [];
  const seen = new Set();
  for (const part of chunks) {
    const raw = commissionLedgerCleanText(part, 64)
      .replace(/^[-*•·\d.)\]]+\s*/, '')
      .trim();
    if (!raw || /^(?:无|暂无|不限|任意|自备)$/u.test(raw)) continue;
    const qtyMatch = /[×xX✕✖*]\s*(\d+(?:\s*(?:份|株|朵|棵|片|枚|颗|块|团|瓶|罐|支|根|丛|束|滴|克|两|斤|个|件|捆|包|袋|盒|箱))?)\s*$/u.exec(raw)
      || /(?:（|\()(\d+\s*(?:份|株|朵|棵|片|枚|颗|块|团|瓶|罐|支|根|丛|束|滴|克|两|斤|个|件|捆|包|袋|盒|箱)?)(?:）|\))\s*$/u.exec(raw);
    const qty = qtyMatch ? qtyMatch[1].trim() : '';
    const canonical = commissionLedgerNormalizeMatName(raw);
    if (!canonical) continue;
    const normKey = canonical.toLowerCase();
    if (seen.has(normKey)) continue;
    seen.add(normKey);
    materials.push(canonical);
    const originHint = specHints.get(normKey) || '';
    materialSpecs.push({
      name: canonical,
      ...(qty ? { qty } : {}),
      ...(originHint ? { originHint } : {})
    });
  }
  return { materials, materialSpecs };
}

function commissionLedgerNormalizeHistoryRow(row) {
  if (!commissionLedgerIsRecord(row) || !Number.isSafeInteger(Number(row.floor))) return null;
  const prevStatus = ['available', 'accepted', 'abandoned', 'superseded'].includes(row.prevStatus)
    ? row.prevStatus
    : 'available';
  return {
    floor: Number(row.floor),
    prevStatus,
    prevAcceptedAtFloor: Number.isSafeInteger(Number(row.prevAcceptedAtFloor)) ? Number(row.prevAcceptedAtFloor) : null,
    prevAbandonedAtFloor: Number.isSafeInteger(Number(row.prevAbandonedAtFloor)) ? Number(row.prevAbandonedAtFloor) : null,
    prevSupersededAtFloor: Number.isSafeInteger(Number(row.prevSupersededAtFloor)) ? Number(row.prevSupersededAtFloor) : null
  };
}

function commissionLedgerNormalizeFailure(raw) {
  if (!commissionLedgerIsRecord(raw) || !Number.isSafeInteger(Number(raw.floor))) return null;
  const code = String(raw.code || 'missing_offer').trim() || 'missing_offer';
  const note = commissionLedgerCleanText(raw.note || COMMISSION_REFRESH_FAIL_NOTES[code] || COMMISSION_REFRESH_FAIL_NOTES.missing_offer, 160);
  return {
    floor: Number(raw.floor),
    code,
    note,
    regionKey: String(raw.regionKey ?? '').trim(),
    dayKey: String(raw.dayKey ?? '').trim(),
    streak: Math.max(1, Math.min(99, Number.isSafeInteger(Number(raw.streak)) ? Number(raw.streak) : 1))
  };
}

function commissionLedgerNormalizeItem(raw, index = 0, options = {}) {
  if (!commissionLedgerIsRecord(raw)) return null;
  const floor = Number.isSafeInteger(Number(raw.floor)) ? Number(raw.floor) : (Number.isSafeInteger(options.floor) ? options.floor : 0);
  const title = commissionLedgerCleanText(raw.title ?? raw.name ?? raw.标题 ?? raw.委托 ?? raw.委托名 ?? '', 72);
  const reason = commissionLedgerCleanText(raw.reason ?? raw.委托缘由 ?? raw.缘由 ?? raw.动机 ?? '', 260);
  const rawSummary = commissionLedgerCleanText(raw.summary ?? raw.desc ?? raw.description ?? raw.content ?? raw.说明 ?? raw.描述 ?? raw.内容 ?? raw.需求说明 ?? '', 260);
  const target = commissionLedgerCleanText(raw.target ?? raw.目标成品 ?? raw.成品 ?? raw.交付目标 ?? '', 96);
  const publisher = commissionLedgerCleanText(raw.publisher ?? raw.client ?? raw.requester ?? raw.委托人 ?? raw.发布人 ?? raw.雇主 ?? '行会匿名委托', 48) || '行会匿名委托';
  const reward = commissionLedgerCleanText(raw.reward ?? raw.pay ?? raw.bounty ?? raw.报酬 ?? raw.酬劳 ?? raw.奖励 ?? '', 96);
  const pickup = commissionLedgerCleanText(raw.pickup ?? raw.delivery ?? raw.领取方式 ?? raw.交付方式 ?? raw.交付点 ?? '', 120);
  const originHint = commissionLedgerCleanText(raw.originHint ?? raw.产地提示 ?? raw.获取渠道 ?? raw.产地渠道 ?? '', 220);
  const grade = normalizeCommissionGrade(raw.grade ?? raw.rank ?? raw.level ?? raw.等级 ?? raw.评级 ?? '');
  const rawMats = raw.materials ?? raw.materialSpecs ?? raw.items ?? raw.材料 ?? raw.需求材料 ?? raw.需求 ?? raw.素材 ?? [];
  const parsedMats = commissionLedgerParseMaterials(rawMats);
  const specs = Array.isArray(raw.materialSpecs) && raw.materialSpecs.length && parsedMats.materials.length
    ? raw.materialSpecs.map(spec => {
        const nm = commissionLedgerNormalizeMatName(spec?.name || '') || commissionLedgerCleanText(spec?.name || '', 48);
        const hint = commissionLedgerCleanText(spec?.originHint || '', 160);
        return {
          name: nm,
          ...(spec?.qty ? { qty: commissionLedgerCleanText(spec.qty, 20) } : {}),
          ...(hint ? { originHint: hint } : {})
        };
      }).filter(spec => spec.name)
    : parsedMats.materialSpecs;
  const materials = parsedMats.materials.length
    ? parsedMats.materials
    : specs.map(spec => spec.name).filter(Boolean);
  const summaryText = rawSummary || reason || (target ? `制作并交付：${target}。` : '');
  if (!title && !summaryText && !materials.length) return null;
  const occultEnabled = options.occultEnabled !== false ? Boolean(options.occultEnabled ?? true) : false;
  const trade = normalizeCommissionTrade(
    raw.trade ?? raw.category ?? raw.type ?? raw.类型 ?? raw.工种 ?? raw.品类 ?? '',
    { occultEnabled, fallbackText: `${title} ${reason} ${summaryText}` }
  );
  const rawOccultTrait = commissionLedgerCleanText(raw.occultTrait ?? raw.神秘学要求 ?? raw.神秘学定性 ?? raw.神秘学特性 ?? '', 160);
  const occultFlag = occultEnabled && Boolean(
    raw.occult === true
    || String(raw.occult ?? '').trim().toLowerCase() === 'true'
    || trade === 'occult'
    || rawOccultTrait
  );
  const occultTrait = occultFlag ? rawOccultTrait : '';
  const status = ['available', 'accepted', 'abandoned', 'superseded'].includes(raw.status) ? raw.status : 'available';
  const id = commissionLedgerCleanText(raw.id || `comm_f${floor}_${index + 1}`, 64) || `comm_f${floor}_${index + 1}`;
  const acceptedAtFloor = Number.isSafeInteger(Number(raw.acceptedAtFloor)) ? Number(raw.acceptedAtFloor) : null;
  const abandonedAtFloor = Number.isSafeInteger(Number(raw.abandonedAtFloor)) ? Number(raw.abandonedAtFloor) : null;
  const supersededAtFloor = Number.isSafeInteger(Number(raw.supersededAtFloor)) ? Number(raw.supersededAtFloor) : null;
  const statusHistory = Array.isArray(raw.statusHistory)
    ? raw.statusHistory.map(commissionLedgerNormalizeHistoryRow).filter(Boolean)
    : [];
  const effectiveSummary = summaryText || (materials.length ? `需筹备并处理：${materials.join('、')}。` : '按委托人要求完成制作与交付。');
  return {
    id,
    floor,
    regionKey: String(raw.regionKey ?? options.regionKey ?? '').trim(),
    regionLabel: commissionLedgerCleanText(raw.regionLabel ?? options.regionLabel ?? '', 48),
    dayKey: String(raw.dayKey ?? options.dayKey ?? '').trim(),
    grade,
    trade,
    tradeLabel: COMMISSION_TRADE_LABELS[trade] || '炼金',
    occult: occultFlag,
    occultTrait,
    title: title || target || (materials[0] ? `${materials[0]}筹备委托` : `${COMMISSION_TRADE_LABELS[trade] || '工坊'}委托`),
    publisher,
    target,
    reason: reason || effectiveSummary,
    materials,
    materialSpecs: specs,
    summary: effectiveSummary,
    reward,
    pickup,
    originHint,
    status,
    acceptedAtFloor,
    abandonedAtFloor,
    supersededAtFloor,
    statusHistory
  };
}

function createEmptyCommissionLedger(maxCount = COMMISSION_DEFAULT_MAX) {
  return {
    version: 1,
    maxCount: commissionLedgerClampMax(maxCount),
    lastRefreshFloor: -1,
    lastRegionKey: '',
    lastDayKey: '',
    lastRefreshStatus: 'idle',
    lastRefreshNote: '',
    lastRefreshFailure: null,
    pendingRefresh: null,
    lastConsumedRefresh: null,
    refreshHistory: [],
    items: []
  };
}

function normalizeCommissionLedger(raw, options = {}) {
  if (!commissionLedgerIsRecord(raw)) {
    return createEmptyCommissionLedger(options.maxCount ?? COMMISSION_DEFAULT_MAX);
  }
  const maxCount = commissionLedgerClampMax(raw.maxCount ?? options.maxCount ?? COMMISSION_DEFAULT_MAX);
  const lastRefreshFloor = Number.isSafeInteger(Number(raw.lastRefreshFloor)) ? Number(raw.lastRefreshFloor) : -1;
  const lastRegionKey = String(raw.lastRegionKey ?? '').trim();
  const lastDayKey = String(raw.lastDayKey ?? '').trim();
  const lastRefreshFailure = commissionLedgerNormalizeFailure(raw.lastRefreshFailure);
  const lastRefreshStatus = lastRefreshFailure
    ? 'failed'
    : (raw.lastRefreshStatus === 'ok' || lastRefreshFloor >= 0 ? 'ok' : 'idle');
  const lastRefreshNote = lastRefreshFailure ? lastRefreshFailure.note : '';
  let pendingRefresh = null;
  if (commissionLedgerIsRecord(raw.pendingRefresh) && raw.pendingRefresh.active === true) {
    pendingRefresh = {
      active: true,
      requestedAtFloor: Number.isSafeInteger(Number(raw.pendingRefresh.requestedAtFloor))
        ? Number(raw.pendingRefresh.requestedAtFloor) : -1,
      reason: String(raw.pendingRefresh.reason || 'manual').trim() || 'manual'
    };
  }
  let lastConsumedRefresh = null;
  if (commissionLedgerIsRecord(raw.lastConsumedRefresh)
      && Number.isSafeInteger(Number(raw.lastConsumedRefresh.consumedAtFloor))) {
    lastConsumedRefresh = {
      requestedAtFloor: Number.isSafeInteger(Number(raw.lastConsumedRefresh.requestedAtFloor))
        ? Number(raw.lastConsumedRefresh.requestedAtFloor) : -1,
      consumedAtFloor: Number(raw.lastConsumedRefresh.consumedAtFloor),
      reason: String(raw.lastConsumedRefresh.reason || 'manual').trim() || 'manual'
    };
  }
  const refreshHistory = Array.isArray(raw.refreshHistory)
    ? raw.refreshHistory
        .filter(row => commissionLedgerIsRecord(row) && Number.isSafeInteger(Number(row.floor)))
        .map(row => ({
          floor: Number(row.floor),
          prevRefreshFloor: Number.isSafeInteger(Number(row.prevRefreshFloor)) ? Number(row.prevRefreshFloor) : -1,
          prevRegionKey: String(row.prevRegionKey ?? '').trim(),
          prevDayKey: String(row.prevDayKey ?? '').trim(),
          prevRefreshFailure: commissionLedgerNormalizeFailure(row.prevRefreshFailure)
        }))
        .slice(-24)
    : [];
  const seenIds = new Set();
  const items = [];
  if (Array.isArray(raw.items)) {
    for (let i = 0; i < raw.items.length; i++) {
      const normalized = commissionLedgerNormalizeItem(raw.items[i], i, { occultEnabled: options.occultEnabled ?? true });
      if (!normalized || seenIds.has(normalized.id)) continue;
      seenIds.add(normalized.id);
      items.push(normalized);
    }
  }
  return {
    version: 1,
    maxCount,
    lastRefreshFloor,
    lastRegionKey,
    lastDayKey,
    lastRefreshStatus,
    lastRefreshNote,
    lastRefreshFailure,
    pendingRefresh,
    lastConsumedRefresh,
    refreshHistory,
    items
  };
}

function commissionLedgerAssignKvField(record, k, v) {
  if (/^(?:类型|品类|工种|分类|trade|type)$/iu.test(k)) record.trade = v;
  else if (/^(?:等级|评级|阶级|grade|rank|level)$/iu.test(k)) record.grade = v;
  else if (/^(?:标题|委托|委托名|名称|title|name)$/iu.test(k)) record.title = v;
  else if (/^(?:委托人|发布人|雇主|客户|publisher|client)$/iu.test(k)) record.publisher = v;
  else if (/^(?:目标|成品|目标成品|交付目标|target)$/iu.test(k)) record.target = v;
  else if (/^(?:缘由|委托缘由|动机|reason)$/iu.test(k)) record.reason = v;
  else if (/^(?:材料|需求材料|需求|素材|所需材料|materials?)$/iu.test(k)) record.materials = v;
  else if (/^(?:报酬|酬劳|奖励|赏金|reward)$/iu.test(k)) record.reward = v;
  else if (/^(?:领取方式|交付方式|交付点|领取|pickup|delivery)$/iu.test(k)) record.pickup = v;
  else if (/^(?:神秘学|神秘学定制|occult)$/iu.test(k)) record.occult = /^(?:true|1|是|有|开启)$/iu.test(v);
  else if (/^(?:神秘学要求|神秘学定性|神秘学特性|occultTrait)$/iu.test(k)) { record.occultTrait = v; if (v) record.occult = true; }
  else if (/^(?:产地提示|获取渠道|产地渠道|originHint)$/iu.test(k)) record.originHint = v;
  else if (/^(?:说明|描述|内容|摘要|要求|summary|desc)$/iu.test(k)) record.summary = v;
}

function commissionLedgerParsePipeLine(line) {
  const cleaned = String(line || '').replace(/^\s*[-*•·\d.)\]]+\s*/, '').trim();
  if (!cleaned || !cleaned.includes('|') && !cleaned.includes('｜')) return null;
  const parts = cleaned.split(/\s*[|｜]\s*/).map(s => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const record = {};
  const first = parts[0];
  const bracketTrade = /^(?:[\[【(（]\s*([^\]】)）]{1,10})\s*[\]】)）])\s*(.*)$/u.exec(first);
  if (bracketTrade) {
    const tag = bracketTrade[1].trim();
    const g = normalizeCommissionGrade(tag);
    if (g && tag.length <= 2) record.grade = g;
    else record.trade = tag;
    if (bracketTrade[2].trim()) record.title = bracketTrade[2].trim();
  }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === 0 && bracketTrade) continue;
    const kv = /^([^:：]{1,10})\s*[:：]\s*(.+)$/u.exec(part);
    if (kv) {
      commissionLedgerAssignKvField(record, kv[1].trim(), kv[2].trim());
    } else if (!record.title) {
      record.title = part;
    } else if (!record.summary) {
      record.summary = part;
    }
  }
  return (record.title || record.materials || record.summary || record.reason) ? record : null;
}

function commissionLedgerParseKvBlocks(bodyText) {
  const lines = String(bodyText || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|ul|ol)\b[^>]*>/gi, '\n')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const pipeRows = lines.map(commissionLedgerParsePipeLine).filter(Boolean);
  if (pipeRows.length) return pipeRows;
  const blocks = [];
  let current = null;
  for (const rawLine of lines) {
    if (/^```/.test(rawLine) || /^---+$/.test(rawLine)) continue;
    const isBullet = /^[-*•·]\s+|^\d+[.)、]\s+/.test(rawLine);
    const line = rawLine.replace(/^[-*•·]\s+|^\d+[.)、]\s+/, '').trim();
    const kv = /^([^:：]{1,12})\s*[:：]\s*(.*)$/u.exec(line);
    if (!kv) {
      if (current && current.summary) current.summary += ` ${line}`;
      continue;
    }
    const key = kv[1].trim();
    const val = kv[2].trim();
    const isTitleKey = /^(?:标题|委托|委托名|名称|title|name)$/iu.test(key);
    if ((isBullet && current && (current.title || current.materials || current.summary || current.reason))
        || (isTitleKey && current && current.title)) {
      blocks.push(current);
      current = {};
    }
    current ||= {};
    commissionLedgerAssignKvField(current, key, val);
  }
  if (current && (current.title || current.materials || current.summary || current.reason)) blocks.push(current);
  return blocks;
}

function inspectCommissionOfferText(rawText) {
  const source = String(rawText ?? '');
  if (!source || !/commission_offer/i.test(source)) {
    return { hasOpenTag: false, hasClosedTag: false };
  }
  const cleaned = source.replace(COMMISSION_THINK_STRIP_RE, ' ');
  const hasOpenTag = COMMISSION_OFFER_OPEN_RE.test(cleaned);
  if (!hasOpenTag) return { hasOpenTag: false, hasClosedTag: false };
  COMMISSION_OFFER_TAG_RE.lastIndex = 0;
  const hasClosedTag = COMMISSION_OFFER_TAG_RE.test(cleaned);
  COMMISSION_OFFER_TAG_RE.lastIndex = 0;
  return { hasOpenTag, hasClosedTag };
}

function parseCommissionOffersFromText(rawText, options = {}) {
  const source = String(rawText ?? '');
  if (!source || !/commission_offer/i.test(source)) return [];
  const cleaned = source.replace(COMMISSION_THINK_STRIP_RE, ' ');
  const floor = Number.isSafeInteger(options.floor) ? options.floor : 0;
  const maxCount = commissionLedgerClampMax(options.maxCount ?? COMMISSION_MAX_CAP);
  const rawRecords = [];
  COMMISSION_OFFER_TAG_RE.lastIndex = 0;
  let match;
  while ((match = COMMISSION_OFFER_TAG_RE.exec(cleaned)) !== null) {
    const inner = String(match[1] ?? match[2] ?? '')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .trim();
    if (!inner) continue;
    const jsonFence = inner.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    let parsedJson = null;
    if (jsonFence.startsWith('[') || jsonFence.startsWith('{')) {
      try { parsedJson = JSON.parse(jsonFence); } catch { parsedJson = null; }
    }
    if (Array.isArray(parsedJson)) {
      rawRecords.push(...parsedJson);
    } else if (commissionLedgerIsRecord(parsedJson)) {
      const arr = parsedJson.offers || parsedJson.commissions || parsedJson.items || parsedJson.list;
      if (Array.isArray(arr)) rawRecords.push(...arr);
      else rawRecords.push(parsedJson);
    } else {
      rawRecords.push(...commissionLedgerParseKvBlocks(inner));
    }
  }
  const results = [];
  const seenTitles = new Set();
  for (let i = 0; i < rawRecords.length && results.length < maxCount; i++) {
    const item = commissionLedgerNormalizeItem(
      { ...rawRecords[i], id: rawRecords[i]?.id || `comm_f${floor}_${results.length + 1}`, floor, status: 'available' },
      results.length,
      options
    );
    if (!item) continue;
    const dedupKey = `${item.trade}|${item.title}|${item.publisher}`.toLowerCase();
    if (seenTitles.has(dedupKey)) continue;
    seenTitles.add(dedupKey);
    results.push(item);
  }
  return results;
}

function ingestCommissionOffers(rawLedger, offers, options = {}) {
  const floor = Number.isSafeInteger(options.floor) ? options.floor : 0;
  const ledger = normalizeCommissionLedger(rawLedger, options);
  if (!Array.isArray(offers) || !offers.length) return { changed: false, ledger };
  if (ledger.lastRefreshFloor === floor && ledger.items.some(it => it.floor === floor)) {
    return { changed: false, ledger };
  }
  const maxCount = commissionLedgerClampMax(options.maxCount ?? ledger.maxCount);
  const regionKey = String(options.regionKey ?? ledger.lastRegionKey ?? '').trim();
  const regionLabel = String(options.regionLabel ?? '').trim();
  const dayKey = String(options.dayKey ?? ledger.lastDayKey ?? '').trim();

  const updatedExisting = ledger.items
    .filter(item => item.floor !== floor)
    .map(item => {
      if (item.status !== 'available') return item;
      return {
        ...item,
        status: 'superseded',
        supersededAtFloor: floor,
        statusHistory: [
          ...item.statusHistory,
          {
            floor,
            prevStatus: item.status,
            prevAcceptedAtFloor: item.acceptedAtFloor,
            prevAbandonedAtFloor: item.abandonedAtFloor,
            prevSupersededAtFloor: item.supersededAtFloor
          }
        ]
      };
    });

  const acceptedCount = updatedExisting.filter(item => item.status === 'accepted').length;
  const availableSlots = Math.max(1, maxCount - Math.min(acceptedCount, maxCount - 1));
  const incoming = offers.slice(0, Math.min(maxCount, Math.max(availableSlots, offers.length))).slice(0, maxCount).map((offer, idx) =>
    commissionLedgerNormalizeItem(
      { ...offer, id: `comm_f${floor}_${idx + 1}`, floor, regionKey, regionLabel, dayKey, status: 'available' },
      idx,
      { ...options, floor, regionKey, regionLabel, dayKey }
    )
  ).filter(Boolean);

  if (!incoming.length) return { changed: false, ledger };

  const consumedRefresh = ledger.pendingRefresh?.active
    ? {
        requestedAtFloor: ledger.pendingRefresh.requestedAtFloor,
        consumedAtFloor: floor,
        reason: ledger.pendingRefresh.reason || 'manual'
      }
    : ledger.lastConsumedRefresh;

  const nextLedger = normalizeCommissionLedger({
    ...ledger,
    maxCount,
    lastRefreshFloor: floor,
    lastRegionKey: regionKey || ledger.lastRegionKey,
    lastDayKey: dayKey || ledger.lastDayKey,
    lastRefreshStatus: 'ok',
    lastRefreshNote: '',
    lastRefreshFailure: null,
    pendingRefresh: null,
    lastConsumedRefresh: consumedRefresh,
    refreshHistory: [
      ...ledger.refreshHistory,
      {
        floor,
        prevRefreshFloor: ledger.lastRefreshFloor,
        prevRegionKey: ledger.lastRegionKey,
        prevDayKey: ledger.lastDayKey,
        prevRefreshFailure: ledger.lastRefreshFailure
      }
    ].slice(-24),
    items: [...updatedExisting, ...incoming]
  }, options);

  return { changed: true, ledger: nextLedger };
}

function recordCommissionRefreshFailure(rawLedger, {
  floor = 0,
  code = 'missing_offer',
  note = '',
  regionKey = '',
  dayKey = '',
  maxCount
} = {}) {
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  const ledger = normalizeCommissionLedger(rawLedger, { maxCount });
  if (ledger.lastRefreshFloor === safeFloor && ledger.items.some(it => it.floor === safeFloor)) {
    return { changed: false, ledger };
  }
  const safeCode = COMMISSION_REFRESH_FAIL_NOTES[code] ? code : 'missing_offer';
  const resolvedRegion = String(regionKey || ledger.lastRegionKey || '').trim();
  const resolvedDay = String(dayKey || ledger.lastDayKey || '').trim();
  const prev = ledger.lastRefreshFailure;
  if (prev && prev.floor === safeFloor && prev.code === safeCode) {
    return { changed: false, ledger };
  }
  const sameContext = Boolean(prev && prev.floor < safeFloor && prev.code !== 'story_not_started'
    && prev.regionKey === resolvedRegion && prev.dayKey === resolvedDay);
  const streak = safeCode === 'story_not_started' ? 1 : (sameContext ? prev.streak + 1 : 1);
  const failure = {
    floor: safeFloor,
    code: safeCode,
    note: commissionLedgerCleanText(note || COMMISSION_REFRESH_FAIL_NOTES[safeCode], 160),
    regionKey: resolvedRegion,
    dayKey: resolvedDay,
    streak
  };
  return {
    changed: true,
    ledger: normalizeCommissionLedger({
      ...ledger,
      ...(maxCount != null ? { maxCount } : {}),
      lastRefreshStatus: 'failed',
      lastRefreshNote: failure.note,
      lastRefreshFailure: failure
    }, { maxCount })
  };
}

function clearCommissionTransientState(rawLedger, options = {}) {
  const ledger = normalizeCommissionLedger(rawLedger, options);
  if (!ledger.pendingRefresh && !ledger.lastRefreshFailure) {
    return { changed: false, ledger };
  }
  return {
    changed: true,
    ledger: normalizeCommissionLedger({
      ...ledger,
      pendingRefresh: null,
      lastRefreshFailure: null,
      lastRefreshStatus: ledger.lastRefreshFloor >= 0 ? 'ok' : 'idle',
      lastRefreshNote: ''
    }, options)
  };
}

function mutateCommissionItemStatus(rawLedger, commissionId, nextStatus, floor = 0) {
  const id = String(commissionId || '').trim();
  if (!id || !['accepted', 'abandoned'].includes(nextStatus)) {
    return { ok: false, reason: 'invalid_mutation', ledger: normalizeCommissionLedger(rawLedger), item: null };
  }
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  const ledger = normalizeCommissionLedger(rawLedger);
  const index = ledger.items.findIndex(item => item.id === id);
  if (index < 0) return { ok: false, reason: 'not_found', ledger, item: null };
  const target = ledger.items[index];
  if (target.status === nextStatus) return { ok: true, changed: false, ledger, item: target };
  if (nextStatus === 'accepted' && target.status !== 'available') {
    return { ok: false, reason: 'not_available', ledger, item: target };
  }
  if (nextStatus === 'abandoned' && target.status !== 'accepted' && target.status !== 'available') {
    return { ok: false, reason: 'already_closed', ledger, item: target };
  }
  if (nextStatus === 'accepted') {
    const acceptedCount = ledger.items.filter(item => item.status === 'accepted').length;
    if (acceptedCount >= COMMISSION_MAX_CAP) {
      return { ok: false, reason: 'accepted_cap_reached', ledger, item: target };
    }
  }
  const historyRow = {
    floor: safeFloor,
    prevStatus: target.status,
    prevAcceptedAtFloor: target.acceptedAtFloor,
    prevAbandonedAtFloor: target.abandonedAtFloor,
    prevSupersededAtFloor: target.supersededAtFloor
  };
  const updated = {
    ...target,
    status: nextStatus,
    acceptedAtFloor: nextStatus === 'accepted' ? safeFloor : target.acceptedAtFloor,
    abandonedAtFloor: nextStatus === 'abandoned' ? safeFloor : target.abandonedAtFloor,
    statusHistory: [...target.statusHistory, historyRow]
  };
  const items = ledger.items.slice();
  items[index] = updated;
  return {
    ok: true,
    changed: true,
    ledger: { ...ledger, items },
    item: updated
  };
}

function setCommissionPendingRefresh(rawLedger, active, floor = 0, reason = 'manual') {
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  const ledger = normalizeCommissionLedger(rawLedger);
  if (!active) {
    if (!ledger.pendingRefresh && !ledger.lastRefreshFailure) return { changed: false, ledger };
    return {
      changed: true,
      ledger: normalizeCommissionLedger({
        ...ledger,
        pendingRefresh: null,
        lastRefreshFailure: null,
        lastRefreshStatus: ledger.lastRefreshFloor >= 0 ? 'ok' : 'idle',
        lastRefreshNote: ''
      })
    };
  }
  if (ledger.pendingRefresh?.active && ledger.pendingRefresh.requestedAtFloor === safeFloor && !ledger.lastRefreshFailure) {
    return { changed: false, ledger };
  }
  return {
    changed: true,
    ledger: normalizeCommissionLedger({
      ...ledger,
      lastRefreshFailure: null,
      lastRefreshStatus: ledger.lastRefreshFloor >= 0 ? 'ok' : 'idle',
      lastRefreshNote: '',
      pendingRefresh: {
        active: true,
        requestedAtFloor: safeFloor,
        reason: String(reason || 'manual').trim() || 'manual'
      }
    })
  };
}

function commissionLedgerHasStaleFloor(raw, cutoff) {
  if (!commissionLedgerIsRecord(raw)) return false;
  const safeCutoff = Number.isSafeInteger(Number(cutoff)) ? Number(cutoff) : -1;
  if (Number.isSafeInteger(Number(raw.lastRefreshFloor)) && Number(raw.lastRefreshFloor) > safeCutoff) return true;
  if (commissionLedgerIsRecord(raw.lastRefreshFailure)
      && Number.isSafeInteger(Number(raw.lastRefreshFailure.floor))
      && Number(raw.lastRefreshFailure.floor) > safeCutoff) return true;
  if (commissionLedgerIsRecord(raw.pendingRefresh) && raw.pendingRefresh.active === true
      && Number.isSafeInteger(Number(raw.pendingRefresh.requestedAtFloor))
      && Number(raw.pendingRefresh.requestedAtFloor) > safeCutoff) return true;
  if (commissionLedgerIsRecord(raw.lastConsumedRefresh)
      && Number.isSafeInteger(Number(raw.lastConsumedRefresh.consumedAtFloor))
      && Number(raw.lastConsumedRefresh.consumedAtFloor) > safeCutoff) return true;
  if (Array.isArray(raw.refreshHistory) && raw.refreshHistory.some(row => Number(row?.floor) > safeCutoff)) return true;
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      if (!commissionLedgerIsRecord(item)) continue;
      if (Number.isSafeInteger(Number(item.floor)) && Number(item.floor) > safeCutoff) return true;
      if (Number.isSafeInteger(Number(item.acceptedAtFloor)) && Number(item.acceptedAtFloor) > safeCutoff) return true;
      if (Number.isSafeInteger(Number(item.abandonedAtFloor)) && Number(item.abandonedAtFloor) > safeCutoff) return true;
      if (Number.isSafeInteger(Number(item.supersededAtFloor)) && Number(item.supersededAtFloor) > safeCutoff) return true;
      if (Array.isArray(item.statusHistory) && item.statusHistory.some(h => Number(h?.floor) > safeCutoff)) return true;
    }
  }
  return false;
}

function vaultRollbackCommissionLedger(raw, cutoff) {
  if (!commissionLedgerIsRecord(raw)) return undefined;
  const safeCutoff = Number.isSafeInteger(Number(cutoff)) ? Number(cutoff) : -1;
  if (!commissionLedgerHasStaleFloor(raw, safeCutoff)) return undefined;
  const ledger = normalizeCommissionLedger(raw);

  const nextItems = [];
  for (const item of ledger.items) {
    if (item.floor > safeCutoff) continue;
    let status = item.status;
    let acceptedAtFloor = item.acceptedAtFloor;
    let abandonedAtFloor = item.abandonedAtFloor;
    let supersededAtFloor = item.supersededAtFloor;
    const keptHistory = [];
    const revertedHistory = [];
    for (const row of item.statusHistory) {
      if (row.floor > safeCutoff) revertedHistory.push(row);
      else keptHistory.push(row);
    }
    if (revertedHistory.length) {
      const earliestReverted = revertedHistory[0];
      status = earliestReverted.prevStatus;
      acceptedAtFloor = earliestReverted.prevAcceptedAtFloor;
      abandonedAtFloor = earliestReverted.prevAbandonedAtFloor;
      supersededAtFloor = earliestReverted.prevSupersededAtFloor;
    } else {
      if (acceptedAtFloor != null && acceptedAtFloor > safeCutoff) {
        acceptedAtFloor = null;
        if (status === 'accepted') status = 'available';
      }
      if (abandonedAtFloor != null && abandonedAtFloor > safeCutoff) {
        abandonedAtFloor = null;
        if (status === 'abandoned') status = acceptedAtFloor != null ? 'accepted' : 'available';
      }
      if (supersededAtFloor != null && supersededAtFloor > safeCutoff) {
        supersededAtFloor = null;
        if (status === 'superseded') status = 'available';
      }
    }
    nextItems.push({
      ...item,
      status,
      acceptedAtFloor,
      abandonedAtFloor,
      supersededAtFloor,
      statusHistory: keptHistory
    });
  }

  let lastRefreshFloor = ledger.lastRefreshFloor;
  let lastRegionKey = ledger.lastRegionKey;
  let lastDayKey = ledger.lastDayKey;
  let lastRefreshFailure = ledger.lastRefreshFailure && ledger.lastRefreshFailure.floor <= safeCutoff
    ? ledger.lastRefreshFailure
    : null;
  const keptRefreshHistory = [];
  const revertedRefreshHistory = [];
  for (const row of ledger.refreshHistory) {
    if (row.floor > safeCutoff) revertedRefreshHistory.push(row);
    else keptRefreshHistory.push(row);
  }
  if (revertedRefreshHistory.length) {
    const earliest = revertedRefreshHistory[0];
    lastRefreshFloor = earliest.prevRefreshFloor;
    lastRegionKey = earliest.prevRegionKey;
    lastDayKey = earliest.prevDayKey;
    if (!lastRefreshFailure && earliest.prevRefreshFailure && earliest.prevRefreshFailure.floor <= safeCutoff) {
      lastRefreshFailure = earliest.prevRefreshFailure;
    }
  } else if (lastRefreshFloor > safeCutoff) {
    const latestSurviving = nextItems.reduce((acc, it) => (!acc || it.floor > acc.floor ? it : acc), null);
    lastRefreshFloor = latestSurviving ? latestSurviving.floor : -1;
    lastRegionKey = latestSurviving ? latestSurviving.regionKey : '';
    lastDayKey = latestSurviving ? latestSurviving.dayKey : '';
  }

  let pendingRefresh = ledger.pendingRefresh;
  let lastConsumedRefresh = ledger.lastConsumedRefresh;
  if (pendingRefresh && pendingRefresh.requestedAtFloor > safeCutoff) {
    pendingRefresh = null;
  }
  if (lastConsumedRefresh && lastConsumedRefresh.consumedAtFloor > safeCutoff) {
    if (!pendingRefresh && lastConsumedRefresh.requestedAtFloor <= safeCutoff) {
      pendingRefresh = {
        active: true,
        requestedAtFloor: lastConsumedRefresh.requestedAtFloor,
        reason: lastConsumedRefresh.reason || 'manual'
      };
    }
    lastConsumedRefresh = null;
  }

  return normalizeCommissionLedger({
    ...ledger,
    lastRefreshFloor,
    lastRegionKey,
    lastDayKey,
    lastRefreshFailure,
    pendingRefresh,
    lastConsumedRefresh,
    refreshHistory: keptRefreshHistory,
    items: nextItems
  });
}

function getActiveCommissionMaterialSet(rawLedger, { maxFloor } = {}) {
  const ledger = normalizeCommissionLedger(rawLedger);
  const cutoff = Number.isSafeInteger(Number(maxFloor)) ? Number(maxFloor) : Infinity;
  const names = new Set();
  for (const item of ledger.items) {
    if (item.floor > cutoff) continue;
    if (item.status !== 'available' && item.status !== 'accepted') continue;
    for (const mat of item.materials) {
      const clean = commissionLedgerNormalizeMatName(mat) || String(mat || '').trim();
      if (clean) names.add(clean);
    }
  }
  return names;
}

function getAcceptedCommissionMaterialSet(rawLedger, { maxFloor } = {}) {
  const ledger = normalizeCommissionLedger(rawLedger);
  const cutoff = Number.isSafeInteger(Number(maxFloor)) ? Number(maxFloor) : Infinity;
  const names = new Set();
  for (const item of ledger.items) {
    if (item.floor > cutoff) continue;
    if (item.status !== 'accepted') continue;
    if (item.acceptedAtFloor != null && item.acceptedAtFloor > cutoff) continue;
    for (const mat of item.materials) {
      const clean = commissionLedgerNormalizeMatName(mat) || String(mat || '').trim();
      if (clean) names.add(clean);
    }
  }
  return names;
}

module.exports = {
  COMMISSION_LEDGER_KEY,
  COMMISSION_ENABLED_KEY,
  COMMISSION_DEFAULT_MAX,
  COMMISSION_MIN_MAX,
  COMMISSION_MAX_CAP,
  COMMISSION_CORE_TRADES,
  COMMISSION_TRADE_LABELS,
  commissionLedgerClampMax,
  commissionLedgerNormalizeMatName,
  normalizeCommissionTrades,
  normalizeCommissionGrade,
  normalizeCommissionTrade,
  createEmptyCommissionLedger,
  normalizeCommissionLedger,
  inspectCommissionOfferText,
  parseCommissionOffersFromText,
  ingestCommissionOffers,
  recordCommissionRefreshFailure,
  clearCommissionTransientState,
  mutateCommissionItemStatus,
  setCommissionPendingRefresh,
  commissionLedgerHasStaleFloor,
  vaultRollbackCommissionLedger,
  getActiveCommissionMaterialSet,
  getAcceptedCommissionMaterialSet
};
