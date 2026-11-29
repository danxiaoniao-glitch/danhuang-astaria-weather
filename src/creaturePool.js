const { rand01 } = require('./engine');
const { evaluateCreature } = require('./creatures');
const { BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, recentPoolIds } = require('./poolKernel');

const CREATURE_ROLL_CHANCE = 0.34;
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
        : entry.disabled ? '原世界书已停用'
          : isMuted ? '已暂退随机池' : '';
    const policyMultiplier = getCandidateWeight(codexId, boosted, blacklistSet);
    const historyMultiplier = isRecent ? CREATURE_RECENT_WEIGHT : 1;
    const poolMultiplier = poolBlock ? 0 : policyMultiplier * historyMultiplier;
    const weight = assessment.weight * poolMultiplier;
    total += weight;
    return { ...assessment, entry, weight, poolBlock, poolMode, basePoolMode, poolMultiplier, policyMultiplier, historyMultiplier };
  });
  const allDownweighted = total > 0 && rows.every(row => !row.weight || row.poolMode === 'down');
  const chance = allDownweighted ? BLACKLIST_WEIGHT : CREATURE_ROLL_CHANCE;
  for (const row of rows) {
    row.gate = total > 0 ? chance : 0;
    row.totalWeight = total;
    row.probability = total > 0 ? chance * row.weight / total : 0;
  }
  const rollKey = `creature:${snapshot?.seed}:${snapshot?.time?.totalSlots}:${snapshot?.location?.regionId}:${snapshot?.location?.subRegionId}:${msgId}`;
  const selected = total > 0 && rand01(`${rollKey}:gate`) < chance
    ? pickPoolRow(rows, rand01(`${rollKey}:pick`), total)?.entry || null
    : null;
  return { rows, selected };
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
