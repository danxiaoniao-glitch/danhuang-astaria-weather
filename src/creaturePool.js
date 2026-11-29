const { evaluateCreature, getCreaturePoolGateMode } = require('./creatures');
const { rand01, BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, recentPoolIds } = require('./poolKernel');

const CREATURE_POOL_GATES = {
  sanctuary: { limit: 0, label: '结界庇护' },
  city: { limit: 0.04, label: '城镇压制' },
  wild: { limit: 0.34, label: '荒野常率' }
};
const CREATURE_RECENT_WEIGHT = 0.15;
const CREATURE_POOL_MODES = new Set(['up', 'normal', 'down']);

const COOLDOWN_TURNS = 5;

function creatureSceneKey(snapshot) {
  const view = snapshot?.environment || snapshot;
  const { location, time } = view || {};
  const seed = snapshot?.seed ?? view?.seed;
  if (!location?.regionId || !time?.periodId) return null;
  const day = time.totalDays ?? [time.year, time.month, time.day].join('-');
  return JSON.stringify([seed, location.regionId, location.subRegionId || '', day, time.periodId]);
}

function creatureResidence(history, msgId, turn, sceneKey) {
  const floors = (Array.isArray(history) ? history : []).filter(floor => floor?.msgId != null && Number(floor.msgId) <= Number(msgId));
  const latest = floors.reduce((last, floor) => !last || Number(floor.msgId) > Number(last.msgId) ? floor : last, null);
  if (!sceneKey || !latest) return null;
  const scene = latest.creatureScene;
  if (scene) return scene.key === sceneKey ? scene : null;
  // Histories from the previous release did not persist a scene record.
  const legacy = floors.filter(floor => floor.creaturePicked?.length && creatureSceneKey(floor.snapshot) === sceneKey)
    .sort((a, b) => Number(b.msgId) - Number(a.msgId))[0];
  if (!legacy || creatureSceneKey(latest.snapshot) !== sceneKey) return null;
  return { key: sceneKey, turn: turn - (Number(msgId) - Number(legacy.msgId)), msgId: Number(legacy.msgId), id: legacy.creaturePicked[0] };
}

function computeCreaturePool(entries, snapshot, { enabled, msgId, turnIndex, history, unlocked, poolModes, mutedIds, unlockedMode } = {}) {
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
  const key = creatureSceneKey(snapshot);
  const turn = Number.isFinite(turnIndex) ? turnIndex : Number(msgId) || 0;
  const residence = creatureResidence(history, msgId, turn, key);
  const cycle = Math.floor(turn / COOLDOWN_TURNS);
  const locked = residence?.turn != null && turn >= residence.turn && (residence.id
    ? turn - residence.turn <= COOLDOWN_TURNS
    : Math.floor(residence.turn / COOLDOWN_TURNS) === cycle);
  const cooldownActive = Boolean(enabled && locked && residence.id);
  const resident = cooldownActive ? candidates.find(row => row.entry.codexId === residence.id)?.entry || null : null;
  const rollKey = `creature:${key}:${cycle}`;
  const canRoll = chance > 0 && key && !locked;
  const selected = canRoll && rand01(`${rollKey}:gate`) < chance
    ? pickPoolRow(rows, rand01(`${rollKey}:pick`), total)?.entry || null : null;
  const scene = key && (locked ? residence : canRoll ? { key, turn, msgId: Number(msgId), id: selected?.codexId || null } : { key });
  return { rows, selected, resident, scene, cooldownActive, ...poolSummary };
}

function hasCreatureApproachIntent(text) {
  const input = String(text || '').trim();
  if (/^(?:\/|[（(]\s*ooc)/i.test(input)) return false;
  return input.split(/[。！？；\n，]/).some(clause => {
    if (/^(?:\/|[（(]\s*ooc)|不(?:想|要|去|再|会|敢|打算|必)?(?:靠近|接近|观察|追踪|追查)|别(?:靠近|接近|观察|追踪|追查)/i.test(clause.trim())) return false;
    return /靠近|接近|走近|凑近|追踪|追查|跟踪|仔细观察|上前查看|近处看看|观察/.test(clause);
  });
}

function buildCreaturePrompt(entry, bracketPair, opts = {}) {
  if (!entry) return '';
  const revealed = opts.phase === 'revealed' || opts.revealed === true || hasCreatureApproachIntent(opts.userText);
  const appearance = entry.silhouette || '远处有一道轮廓模糊的身影在视野边缘缓缓移动';
  const hook = revealed
    ? `[靠近揭晓] 远景中的同一生物是${bracketPair.open}${entry.name}${bracketPair.close}。分类：${entry.category}，生命层级：${entry.tier || '未标注'}。外貌：${appearance}。`
    : `[远景微候 · 勿强行展开] ${appearance}。仅在需要环境点缀时一笔带过；除非主角主动靠近观察或追查，否则勿主动发起交互，勿提前编造全名。`;
  return `<creature_ecology>\n${hook}\n</creature_ecology>`;
}

module.exports = { CREATURE_POOL_MODES, COOLDOWN_TURNS, computeCreaturePool, buildCreaturePrompt, hasCreatureApproachIntent };
