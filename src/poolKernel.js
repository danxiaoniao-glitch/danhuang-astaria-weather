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
  const hasBlocked = Boolean(blacklistSet?.size && candidates.some(c => blacklistSet.has(c.name)));
  if (!hasChased && !hasBlocked) {
    const idx = Math.min(candidates.length - 1, Math.floor(rVal * candidates.length));
    return candidates[idx];
  }
  let total = 0;
  const rows = candidates.map(entry => {
    const weight = getCandidateWeight(entry.name, chasedSet, blacklistSet);
    total += weight;
    return { entry, weight };
  });
  return pickPoolRow(rows, rVal, total).entry;
}

function recentPoolIds(history, msgId, field, limit = 3) {
  if (!Array.isArray(history) || msgId == null || !Number.isFinite(Number(msgId))) return new Set();
  const recent = history
    .filter(item => item && item.msgId != null && Number.isFinite(Number(item.msgId)) && Number(item.msgId) < Number(msgId))
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))
    .slice(0, limit);
  return new Set(recent.flatMap(item => Array.isArray(item[field]) ? item[field].filter(Boolean).map(String) : []));
}

module.exports = {
  hashStr, rand01, BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, pickWeighted, recentPoolIds
};
