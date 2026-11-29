const { rand01 } = require('./engine');
const { evaluateCreature, getCreaturePoolGateMode } = require('./creatures');
const { BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, recentPoolIds } = require('./poolKernel');

const CREATURE_POOL_GATES = {
  sanctuary: { limit: 0, label: '结界庇护' },
  city: { limit: 0.04, label: '城镇压制' },
  wild: { limit: 0.34, label: '荒野常率' }
};
const CREATURE_RECENT_WEIGHT = 0.15;
const CREATURE_POOL_MODES = new Set(['up', 'normal', 'down']);

function computeCreaturePool(entries, snapshot, { enabled, msgId, history, unlocked, poolModes, mutedIds, unlockedMode } = {}) {
  const modes = Object.entries(poolModes || {});
  const boosted = new Set(modes.filter(([, mode]) => mode === 'up').map(([id]) => id));
  const explicit = new Set(modes.filter(([, mode]) => CREATURE_POOL_MODES.has(mode)).map(([id]) => id));
  const { mutedSet, blacklistSet } = resolvePoolPolicy({
    mode: unlockedMode,
    muted: mutedIds,
    downweighted: modes.filter(([, mode]) => mode === 'down').map(([id]) => id),
    unlocked: Object.keys(unlocked || {}),
    pinned: explicit
  });
  const recent = recentPoolIds(history, msgId, 'creaturePicked');
  const poolGateMode = getCreaturePoolGateMode(snapshot || {});
  const { limit, label } = CREATURE_POOL_GATES[poolGateMode];
  let total = 0;
  const rows = entries.map(entry => {
    const assessment = evaluateCreature(entry, snapshot || {});
    const { codexId } = entry;
    const isMuted = mutedSet.has(codexId);
    const isRecent = recent.has(codexId);
    const basePoolMode = blacklistSet.has(codexId) ? 'down' : boosted.has(codexId) ? 'up' : 'normal';
    const poolMode = isMuted ? 'mute' : basePoolMode;
    const poolBlock = !enabled ? '生物 Demo 已关闭'
      : !snapshot ? '环境待演算'
        : poolGateMode === 'sanctuary' ? '结界庇护总率 0%'
          : entry.disabled ? '原世界书已停用'
            : isMuted ? '已暂退随机池' : '';
    const policyMultiplier = getCandidateWeight(codexId, boosted, blacklistSet);
    const historyMultiplier = isRecent ? CREATURE_RECENT_WEIGHT : 1;
    const poolMultiplier = poolBlock ? 0 : policyMultiplier * historyMultiplier;
    const weight = assessment.weight * poolMultiplier;
    total += weight;
    return { ...assessment, entry, weight, poolBlock, poolMode, basePoolMode, poolMultiplier, policyMultiplier, historyMultiplier };
  });
  const candidates = rows.filter(row => row.weight > 0);
  const passCount = candidates.length;
  const allDownweighted = passCount > 0 && candidates.every(row => row.poolMode === 'down');
  const chance = !passCount ? 0 : allDownweighted ? Math.min(limit, BLACKLIST_WEIGHT) : limit;
  const poolSummary = { poolGateMode, poolGatePct: Math.round(chance * 100), poolGateLabel: poolGateMode === 'wild' && allDownweighted ? '全池降权' : label, passCount };
  for (const row of rows) {
    Object.assign(row, poolSummary, { totalWeight: total });
    row.poolShare = total > 0 ? row.weight / total : 0;
    row.probability = chance * row.poolShare;
  }
  const rollKey = `creature:${snapshot?.seed}:${snapshot?.time?.totalSlots}:${snapshot?.location?.regionId}:${snapshot?.location?.subRegionId}:${msgId}`;
  const selected = total > 0 && rand01(`${rollKey}:gate`) < chance
    ? pickPoolRow(rows, rand01(`${rollKey}:pick`), total)?.entry || null
    : null;
  return { rows, selected, ...poolSummary };
}

function buildCreaturePrompt(entry, bracketPair) {
  if (!entry) return '';
  return [
    '<creature_ecology>',
    `[生态候选] 当前地貌与天象下可自然引入${bracketPair.open}${entry.name}${bracketPair.close}。按场景决定是否出现与如何互动。`,
    `分类:${entry.category} | 生命层级:${entry.tier || '未标注'}`,
    entry.summary,
    '</creature_ecology>'
  ].filter(Boolean).join('\n');
}

module.exports = { CREATURE_POOL_MODES, computeCreaturePool, buildCreaturePrompt };
