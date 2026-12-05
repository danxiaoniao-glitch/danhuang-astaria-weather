// Domain-independent pool policy, weighted selection and floor history.
const BLACKLIST_WEIGHT = 0.04;
const POOL_BOOST_WEIGHT = 4;

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function rand01(seedStr) {
  let t = hashStr(seedStr) + 0x6D2B79F5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function getCandidateWeight(id, boosted, downweighted) {
  if (downweighted?.has(id)) return BLACKLIST_WEIGHT;
  if (boosted?.has(id)) return POOL_BOOST_WEIGHT;
  return 1;
}

function resolvePoolPolicy(options) {
  const { muted, downweighted, unlocked, pinned, isExempt, mode } = options;
  const mutedSet = new Set(muted);
  const blacklistSet = new Set(downweighted);
  if (mode === 'normal') return { mutedSet, blacklistSet };
  for (const id of unlocked) {
    if (isExempt?.(id) || pinned.has(id)) continue;
    if (mode === 'mute') mutedSet.add(id);
    else if (!mutedSet.has(id)) blacklistSet.add(id);
  }
  return { mutedSet, blacklistSet };
}

function pickPoolRow(rows, roll, total) {
  if (!(total > 0)) return null;
  let target = roll * total;
  let last = null;
  for (const row of rows) {
    if (!(row.weight > 0)) continue;
    last = row;
    target -= row.weight;
    if (target < 0) return row;
  }
  return last;
}

function pickWeighted(candidates, rVal, chasedSet, blacklistSet) {
  if (!candidates.length) return null;
  const hasChased = Boolean(chasedSet?.size);
  const hasBlocked = Boolean(blacklistSet?.size && candidates.some(candidate => blacklistSet.has(candidate.name)));
  if (!hasChased && !hasBlocked) {
    const index = Math.min(candidates.length - 1, Math.floor(rVal * candidates.length));
    return candidates[index];
  }
  const rows = candidates.map(entry => ({ entry, weight: getCandidateWeight(entry.name, chasedSet, blacklistSet) }));
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  return pickPoolRow(rows, rVal, total)?.entry || null;
}

function evaluateCandidatePolicy(entry, policy = {}, channelExpectation) {
  if (!entry || entry.disabled === true || entry.disable === true) return { eligible: false, reason: 'disabled', weight: 0 };
  if (entry.admission?.poolEligible === false) return { eligible: false, reason: 'pool_ineligible', weight: 0 };
  if (channelExpectation && entry.admission?.channel && entry.admission.channel !== channelExpectation) {
    return { eligible: false, reason: 'channel_mismatch', weight: 0 };
  }
  const id = entry.id ?? entry.codexId ?? entry.name;
  if (policy.mutedIds?.includes?.(id) || policy.mutedSet?.has?.(id)) return { eligible: false, reason: 'muted', weight: 0 };
  const mode = policy.modes?.[id];
  const weight = mode === 'down' || mode === 'downweight' ? BLACKLIST_WEIGHT
    : mode === 'up' || mode === 'upweight' ? POOL_BOOST_WEIGHT : 1;
  return { eligible: true, reason: 'eligible', weight };
}

function drawSingleWithBlank(rows, roll, blankWeight = 0, audit = {}) {
  const candidates = Array.isArray(rows) ? rows.filter(row => row && Number(row.weight) > 0) : [];
  const total = candidates.reduce((sum, row) => sum + Number(row.weight), 0) + Math.max(0, Number(blankWeight) || 0);
  const selected = total > 0 ? pickPoolRow([...candidates, { entry: null, id: '__empty__', weight: blankWeight }], roll, total) : null;
  return { row: selected?.entry ? selected : null, total, blank: !selected?.entry, ...audit };
}

function drawWithoutReplacement(rows, count, rollForDraw, audit = {}) {
  let remaining = Array.isArray(rows) ? rows.filter(row => row && Number(row.weight) > 0).map(row => ({ ...row })) : [];
  const draws = [];
  for (let index = 0; index < Math.max(0, Number(count) || 0) && remaining.length; index++) {
    const total = remaining.reduce((sum, row) => sum + Number(row.weight), 0);
    const roll = typeof rollForDraw === 'function' ? rollForDraw(index, remaining, total) : Number(rollForDraw) || 0;
    const row = pickPoolRow(remaining, roll, total);
    if (!row) break;
    draws.push(row);
    remaining = remaining.filter(candidate => candidate !== row);
  }
  return { draws, remaining, ...audit };
}

function buildPoolDrawAudit({ domain, channel, roll = null, candidates = [], picked = [], outcome = 'blocked', reason = '' } = {}) {
  const pickedIds = new Set((Array.isArray(picked) ? picked : [picked]).filter(Boolean).map(String));
  return { domain, channel, roll, outcome, reason, picked: [...pickedIds],
    candidates: (Array.isArray(candidates) ? candidates : []).map(row => ({
      id: String(row.id ?? row.entry?.id ?? row.entry?.codexId ?? row.entry?.name ?? ''),
      name: row.name ?? row.entry?.name ?? '', weight: Number(row.weight) || 0,
      probability: Number.isFinite(row.probability) ? row.probability : undefined,
      picked: pickedIds.has(String(row.id ?? row.entry?.id ?? row.entry?.codexId ?? row.entry?.name ?? '')),
      reason: row.reason || (pickedIds.has(String(row.id ?? row.entry?.id ?? row.entry?.codexId ?? row.entry?.name ?? '')) ? '命中候选权重区间' : '权重竞争落选')
    })) };
}

function scanPriorWindow(history, msgId, maxSpan = 3) {
  if (!Array.isArray(history) || msgId == null || !Number.isFinite(Number(msgId))) return [];
  const limit = Math.max(0, Number.isFinite(Number(maxSpan)) ? Number(maxSpan) : 3);
  return history
    .filter(item => item && item.msgId != null && Number.isFinite(Number(item.msgId)) && Number(item.msgId) < Number(msgId))
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))
    .slice(0, limit);
}

function recentPoolIds(history, msgId, field, limit = 3) {
  const recent = scanPriorWindow(history, msgId, limit);
  return new Set(recent.flatMap(item => Array.isArray(item[field]) ? item[field].filter(Boolean).map(String) : []));
}

module.exports = {
  hashStr, rand01, BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, pickWeighted,
  evaluateCandidatePolicy, drawSingleWithBlank, drawWithoutReplacement, buildPoolDrawAudit,
  scanPriorWindow, recentPoolIds
};
