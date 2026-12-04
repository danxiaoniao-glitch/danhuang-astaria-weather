const { extractNarrativeBodyForCodex } = require('./bridge');
const { parseCreatureEntries } = require('./creatures');
const { replayCreatureJournal, creatureLitKeys } = require('./creatureJournal');
const { findBracketedLoreTerms, parseBracketPair } = require('./loreScanner');
const { CREATURE_BASE_FRAGMENT_KEYS, evaluateCreature, getCreaturePoolGateMode } = require('./creatures');
const { rand01, BLACKLIST_WEIGHT, getCandidateWeight, resolvePoolPolicy, pickPoolRow, recentPoolIds } = require('./poolKernel');

const CREATURE_POOL_GATES = {
  sanctuary: { limit: 0, label: '结界庇护' },
  city: { limit: 0.04, label: '城镇压制' },
  wild: { limit: 0.34, label: '荒野常率' }
};
const CREATURE_RECENT_WEIGHT = 0.15;
const CREATURE_POOL_MODES = new Set(['up', 'normal', 'down']);

const COOLDOWN_TURNS = 5;
function computeEcologyMultiplier(entry, blackboard) {
  const pull=entry?.rule?.companion_pull;
  if(!pull||typeof pull!=='object'||!entry.trophicRole&&!entry.sociality)return 1;
  const targets=Array.isArray(pull.targets)?pull.targets:[];
  const known=new Set(['predator','prey','scavenger','herbivore','carnivore','omnivore','pack','solitary','flock','herd']);
  const target=entry.trophicRole||entry.sociality;
  if(!known.has(target)||!targets.includes(target))return 1;
  const value=Number(pull.multiplier);
  if(!Number.isFinite(value))return 1;
  const multiplier=Math.max(0.5,Math.min(1.5,value));
  const context=blackboard?.ecology||{};
  const axis=pull.signal||'vitality';
  const score=Number(context[axis]);
  if(!Number.isFinite(score))return 1;
  const bounds=Array.isArray(pull.range)?pull.range:[0,100];
  return score>=Number(bounds[0])&&score<=Number(bounds[1])?multiplier:1;
}
function computeCompanionEnvironmentModifier(entry, blackboard) {
  const pull=entry?.rule?.companion_pull;
  if(entry?.rule?.authorityTier!=='apex_sovereign'||!pull||typeof pull!=='object')return null;
  const axis=pull.axis;
  if(!['temperature','moisture','mana','safety','intensity'].includes(axis))return null;
  const offset=Number(pull.offset);
  if(!Number.isFinite(offset))return null;
  const current=Number(blackboard?.base?.environment?.axes?.[axis]??0);
  const value=Math.max(0,Math.min(100,current+Math.max(-20,Math.min(20,offset))));
  return {axes:{[axis]:value}};
}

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

function computeCreaturePool(entries, snapshot, { enabled, msgId, turnIndex, history, unlocked, poolModes, mutedIds, unlockedMode, blackboard } = {}) {
  const normalizedBlackboard=blackboard||{};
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
    const ecologyMultiplier=computeEcologyMultiplier(entry,normalizedBlackboard);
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
    return { ...assessment, entry, weight, ecologyMultiplier, poolBlock, poolMode, basePoolMode, poolMultiplier, policyMultiplier, historyMultiplier };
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
  const selectedEntry=selected;
  const ecologyMultiplier=selectedEntry ? computeEcologyMultiplier(selectedEntry,normalizedBlackboard) : 1;
  const sceneEntry=selectedEntry || resident;
  const environmentModifier=sceneEntry?.rule?.authorityTier==='apex_sovereign' ? computeCompanionEnvironmentModifier(sceneEntry,normalizedBlackboard) : null;
  return { rows, selected, resident, scene, cooldownActive, encounterBand:selected?.encounterBand ?? 0, ecologyMultiplier, environmentModifier, ...poolSummary };
}

function hasCreatureApproachIntent(text, entry) {
  const input = String(text || '').trim();
  if (/^(?:\/|[（(]\s*ooc)/i.test(input)) return false;
  const action = '靠近|接近|走近|凑近|追踪|追查|跟踪|仔细观察|上前查看|近处看看|查看|观察|互动|交涉|交战|攻击它|遇敌|遭遇(?:魔物|敌人)|揭晓';
  const positive = new RegExp(action);
  const negative = new RegExp(`(?:不是|不会|不想|不要|不去|不再|不敢|不打算|不必|不能|不宜|不|别|勿|避免|拒绝)(?:再|继续|贸然|跟它|与它|和它)?(?:${action})`);
  return input.split(/[。！？；\n，]/).some(clause => {
    if (/^(?:\/|[（(]\s*ooc)/i.test(clause.trim()) || negative.test(clause)) return false;
    if (!positive.test(clause)) return false;
    if (entry?.name && clause.includes(entry.name)) return true;
    if (/遇敌|遭遇(?:魔物|敌人)|交战|攻击它|近处看看|揭晓/.test(clause)) return true;
    return /靠近|接近|走近|凑近|追踪|追查|跟踪|观察|查看|互动|交涉/.test(clause)
      && /身影|剪影|魔物|野兽|生物|怪物|它/.test(clause);
  });
}

const CREATURE_PROMPT_RULE = '【生态认知与防超游铁律】以下为当前场景生灵的图鉴解锁态。严禁在<gametxt>与NPC台词中剧透未解锁(???)设定或照抄后台底稿。';
const CREATURE_BLUE_RULE = '[规则: 仅使用已列情报；角色/图鉴面板遇 ??? 字段原样填 ???，正文被问及须表现未知，严禁脑补]';
const CREATURE_COMPACT_LABELS = { definition: '定位', habitat: '栖息', ecology: '习性', taming: '驯养' };
const CREATURE_COMPACT_GROUPS = [['ability', '能力', '项'], ['drop', '材料', '种']];

function compactCreatureText(text) {
  return String(text ?? '').trim().replace(/\s*\r?\n\s*/g, '；');
}

function formatFragmentGroup(fragments, group, include, unit) {
  const items = fragments.filter(fragment => fragment.group === group);
  const known = items.filter(include);
  const parts = known.map(({ name, text }) => [name ? `[${name}]` : '', compactCreatureText(text)].filter(Boolean).join(' '));
  if (known.length < items.length) parts.push(`???(余${items.length - known.length}${unit})`);
  return parts.join(' | ');
}

function buildNearCreaturePrompt(entry, pair, litKeys) {
  const fragments = entry.fragments || [];
  const lit = new Set(litKeys ?? CREATURE_BASE_FRAGMENT_KEYS);
  const base = new Set(CREATURE_BASE_FRAGMENT_KEYS);
  const find = key => compactCreatureText(fragments.find(fragment => fragment.key === key)?.text) || '???';
  const visible = key => lit.has(key) ? find(key) : '???';
  const known = fragments.filter(item => item.group === 'field' && !base.has(item.key) && lit.has(item.key))
    .map(item => `${item.label}：${compactCreatureText(item.text)}`);
  const hidden = fragments.filter(item => item.group === 'field' && !lit.has(item.key)).map(item => item.label);
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const items = fragments.filter(item => item.group === group);
    if (items.some(item => lit.has(item.key))) known.push(`${label}：${formatFragmentGroup(items, group, item => lit.has(item.key), unit)}`);
    const remaining = items.filter(item => !lit.has(item.key)).length;
    if (remaining) hidden.push(`${label === '材料' ? '材料价值' : label}(余${remaining}${unit})`);
  }
  const backend = ['nature', 'definition', 'ecology'].map(find).concat(
    CREATURE_COMPACT_GROUPS.map(([group, , unit]) => formatFragmentGroup(fragments, group, () => true, unit) || '???')
  ).join('｜');
  return [
    `[生灵：${pair.open}${entry.name}${pair.close}（近距遭遇）]`,
    '【前台可见事实】（图鉴当前仅点亮以下项，正文叙事仅限在此范围内表现）：',
    `- 基础：${entry.classification || entry.category} · ${entry.lifeLevel?.text || '???'} | 体型：${visible('size')} | 栖息地：${visible('habitat')}`,
    `- 外形：${visible('appearance')}`,
    `- 已明维度：${known.join(' | ') || '无'}`,
    `- 未明遮罩：${hidden.length ? `${hidden.join('/')}均为 ???（严禁脑补或提前道破）` : '无'}`,
    `【后台建模参考】（内部隐性底稿：${backend}）：`,
    '- 死命令①：若本轮按<角色生成>首次构建<char_info>，须参考此底稿换算匹配其五维、体长、技能与倾向；但严禁在面板或<gametxt>照抄词条原话，严禁泄露未交手/未解锁的弱点攻略、生态秘密与可拆解掉落材料表！',
    '- 死命令②：若本轮不生成<char_info>，彻底忽略本段，正文对 ??? 项严格保持未知。',
    '- 死命令③：无论是否生成面板，图鉴解锁进度只认【前台可见事实】。'
  ].join('\n');
}

function buildCreatureBluePrompt(entry, litKeys) {
  const fragments = entry.fragments || [];
  const lit = new Set(litKeys);
  const full = fragments.length > 0 && fragments.filter(item => lit.has(item.key)).length * 5 >= fragments.length * 4;
  const include = item => full || lit.has(item.key);
  const fields = new Map(fragments.filter(item => item.group === 'field').map(item => [item.key, item]));
  const labelOf = item => CREATURE_COMPACT_LABELS[item.key] || item.label;
  const orderedFields = [['definition', 'nature', 'size', 'habitat'], ['appearance'], ['ecology', 'taming']];
  const lines = [
    `■ ${entry.name} | ${entry.classification || entry.category} | Tier ${entry.tier ?? '???'}${full ? ' [已摸透]' : ''}`,
    ...orderedFields.map(keys => keys.map(key => fields.get(key)).filter(item => item && include(item))
      .map(item => `${labelOf(item)}: ${compactCreatureText(item.text)}`).join(' | ')).filter(Boolean)
  ];
  for (const [group, label, unit] of CREATURE_COMPACT_GROUPS) {
    const value = formatFragmentGroup(fragments, group, include, unit);
    if (value) lines.push(`${label}: ${value}`);
  }
  const hidden = [...fields.values()].filter(item => !include(item)).map(labelOf);
  if (!hidden.length) {
    for (const [group, label] of CREATURE_COMPACT_GROUPS) {
      if (fragments.some(item => item.group === group && !include(item))) hidden.push(label);
    }
  }
  if (hidden.length) lines.push(`未知=???(${hidden.join('/')})`);
  return [
    `[生灵：${entry.name}（${full ? '全量解析≥80%' : '传闻局部认知'}）]`,
    '- 前台可用设定：',
    ...lines,
    `- 叙事许可：${full ? '已掌握生态全貌，允许在叙事、战术博弈与驯养拆解中自然调用' : '未列明项仍为 ???，不可越界'}`
  ].join('\n');
}

const CREATURE_QUERY_INTENT = /有哪些|名录|图鉴|查询|检索|打听|查一下|盘点|列表|列出/;
const CREATURE_QUERY_CATEGORY = /传说级|自然|元素|亚龙|不死|异种/g;
const CREATURE_QUERY_LEVEL = /第\s*([一二三四五六1-6])\s*层级/g;

function buildCreatureDirectory(entries, rows, text, playerTier, seed) {
  const input = String(text || '').normalize('NFKC');
  if (!CREATURE_QUERY_INTENT.test(input)) return '';
  // Looking up one named creature is not a category query merely because its name contains 亚龙 or 元素.
  const scope = (entries || []).map(entry => entry?.name?.normalize('NFKC')).filter(Boolean)
    .sort((a, b) => b.length - a.length).reduce((query, name) => query.replaceAll(name, ' '), input);
  const categories = new Set(scope.match(CREATURE_QUERY_CATEGORY));
  const levels = new Set(Array.from(scope.matchAll(CREATURE_QUERY_LEVEL), ([, level]) => '一二三四五六'.includes(level)
    ? '一二三四五六'.indexOf(level) + 1 : Number(level)));
  if (!categories.size && !levels.size) return '';
  const player = Number(playerTier);
  const cap = Math.min(6, (Number.isFinite(player) && player >= 1 ? Math.floor(player) : 2) + 1);
  const allowed = [...levels].filter(level => level <= cap).sort((a, b) => a - b);
  if (levels.size && !allowed.length) return '';
  const destined = input.includes('命定核心');
  const source = destined ? entries || [] : (rows || [])
    .filter(row => row.weight > 0 && (!row.gates || row.gates.every(gate => gate.ok))).map(row => row.entry);
  const candidates = [...new Map(source.filter(entry => entry?.name && !entry.disabled && Number.isInteger(entry.tier)
    && entry.tier >= 1 && entry.tier <= cap && (!levels.size || levels.has(entry.tier))
    && (!categories.size || categories.has(entry.category))).map(entry => [entry.name, entry])).values()];
  const compare = (a, b) => a.tier - b.tier || (a.name < b.name ? -1 : Number(a.name > b.name));
  candidates.sort(compare);
  if (!candidates.length) return '';
  const category = [...categories].join('/') || '生物';
  const tierRange = allowed.length ? allowed.join('/') : `1~${cap}`;
  if (destined) {
    const byTier = new Map();
    for (const { name, tier } of candidates) {
      if (!byTier.has(tier)) byTier.set(tier, []);
      byTier.get(tier).push(name);
    }
    const lines = [`[命定名录·${category}(Tier ${tierRange}全集) | 仅亮真名与阶位，未解锁详情禁剧透]:`,
      ...Array.from(byTier, ([tier, names]) => `T${tier}: ${names.join('、')}`)];
    // A catalogue request alone does not confer protection on any of its members.
    const coreName = '(?:『([^』]+)』|「([^」]+)」|【([^】]+)】|([^\\s，。；！？,;!?、:『』「」【】]+?))';
    const corePatterns = [
      new RegExp(`命定核心\\s*:?\\s*${coreName}(?=$|[\\s，。；！？,;!?、]|和命定核心)`, 'g'),
      new RegExp(`${coreName}\\s*(?:是|为|是否为)\\s*命定核心`, 'g')
    ];
    const explicitNames = new Set(corePatterns.flatMap(pattern => Array.from(input.matchAll(pattern),
      match => match[1] ?? match[2] ?? match[3] ?? match[4])));
    const identified = candidates.filter(({ name }) => explicitNames.has(name.normalize('NFKC')));
    if (identified.length === 1) {
      lines.push(`[核心锁定：${identified[0].name}（命定生态锚点·三道锁激活）]`,
        '- 铁律：此个体受世界线核心保护。前台仅暴露[真名/生命层级]；严禁私自覆写其生命层级与本质，未满足剧情前置条件前，严禁强行完杀、驯化或爆出核心材料。');
    }
    return lines.join('\n');
  }
  const key = JSON.stringify(['creature-directory', seed, input]);
  const limit = Math.min(candidates.length, 3 + Math.floor(rand01(`${key}:count`) * 4));
  // Partial Fisher–Yates selects unique local candidates, independently of the encounter roll.
  for (let index = 0; index < limit; index++) {
    const pick = index + Math.floor(rand01(`${key}:${index}`) * (candidates.length - index));
    [candidates[index], candidates[pick]] = [candidates[pick], candidates[index]];
  }
  const names = candidates.slice(0, limit).sort(compare).map(({ name, tier }) => `${name}(T${tier})`);
  return `[检索小抄·${category}(Tier ${tierRange}抽样) | 仅作传闻/目录提及，无蓝灯档案者禁编造生态与能力细节]:\n${names.join(' / ')}`;
}

function buildCreaturePrompt(entry, bracketPair, opts = {}) {
  const sections = [];
  const revealed = entry && (opts.phase === 'revealed' || opts.revealed === true || hasCreatureApproachIntent(opts.userText, entry));
  if (revealed) sections.push(buildNearCreaturePrompt(entry, bracketPair || { open: '『', close: '』' }, opts.litKeys));
  else if (entry) sections.push([
    '[生灵：???（远景掠影）]',
    `- 前台可见：外形(${entry.silhouette || '远处有一道轮廓模糊的身影在视野边缘缓缓移动'}) | 体型(远处难以判明) | 栖息地(仅见当前地点痕迹)`,
    '- 认知限制：真名与其余维度全未知(???)。仅可描写视觉轮廓、动静与环境痕迹，严禁点破真名、能力或触发<char_info>。'
  ].join('\n'));
  const seen = new Set(revealed ? [entry.name] : []);
  const blues = [];
  for (const mention of opts.mentions || []) {
    const known = mention?.entry;
    if (!known?.name || known.disabled || seen.has(known.name)) continue;
    seen.add(known.name);
    blues.push(buildCreatureBluePrompt(known, mention.litKeys));
  }
  if (blues.length) sections.push([CREATURE_BLUE_RULE, ...blues].join('\n'));
  if (opts.query) sections.push(opts.query);
  return sections.length ? `<creature_ecology>\n${[CREATURE_PROMPT_RULE, ...sections].join('\n')}\n</creature_ecology>` : '';
}

function evaluateCreatureTurn({ snapshot, turnCtx, history, catalog, poolPolicy, journalEvents, blackboard }) {
    const { msgId, allowCollect: collect, chat, prefs } = turnCtx;
    const state = { entries: catalog.all, enabled: poolPolicy.enabled, poolModes: poolPolicy.modes, mutedIds: poolPolicy.mutedIds };
    const events = [...journalEvents];
    let journal = replayCreatureJournal(events, state.entries);
    const meet = entry => {
      if (!Number.isSafeInteger(msgId) || msgId < 0 || journal.encountered.has(entry.codexId)) return;
      events.push({ op: 'meet', id: entry.codexId, floor: msgId });
      journal = replayCreatureJournal(events, state.entries);
    };
    const bracketSpec = prefs.weatherBracket;
    const isUser = message => message?.is_user === true || message?.role === 'user';
    const turnIndex = chat.length ? chat.filter(isUser).length : undefined;
    const latest = chat.at(-1);
    const userText = isUser(latest) ? latest.message ?? latest.mes ?? '' : '';
    const assistant = [...chat].reverse().find(m => m && !isUser(m) && m.role !== 'system');
    const raw = String(assistant?.message ?? assistant?.mes ?? '').replace(/<(char_info|creature_ecology|thinking|reasoning|recorder_thinking|details)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, ' ');
    const prose = extractNarrativeBodyForCodex(raw);
    if (state.enabled && collect && latest === assistant && /<gametxt\b[^>]*>[\s\S]*?<\/gametxt>/i.test(raw)) {
      const index = new Map(state.entries.filter(entry => !entry.disabled).map(entry => [entry.name, entry]));
      for (const { term } of findBracketedLoreTerms(prose, [...index.keys()], '『』')) meet(index.get(term));
    }
    const { rows, selected, resident, scene, cooldownActive, encounterBand, ecologyMultiplier, environmentModifier, ...poolSummary } = computeCreaturePool(state.entries, snapshot, {
      enabled: state.enabled, msgId, turnIndex, history, unlocked: journal.unlocked,
      poolModes: state.poolModes, mutedIds: state.mutedIds, unlockedMode: poolPolicy.global.unlockedMode, blackboard
    });
    const revealing = resident && !scene.revealed && hasCreatureApproachIntent(userText, resident);
    const replayReveal = resident && scene.revealedAt === Number(msgId);
    const reveal = Boolean(revealing || replayReveal);
    const distant = selected || (resident && scene.msgId === Number(msgId) && !scene.revealed ? resident : null);
    if (reveal) meet(resident);
    const lit = entry => creatureLitKeys(journal.fragmentLights[entry?.codexId]);
    const mentions = state.enabled ? state.entries.filter(entry => !entry.disabled && journal.unlocked[entry.codexId]
      && (userText.includes(entry.name) || prose.includes(entry.name))).map(entry => ({ entry, litKeys: lit(entry) })) : [];
    const asc = snapshot.ascension;
    const inferredTier = asc?.active || /第\s*[一二三四五六七八九十\d]+\s*(?:层级|阶)|^[1-9]\d?$/.test(asc?.lifeTier || '') ? asc.tierNum : 2;
    const tier = journal.playerTierOverride ?? inferredTier;
    const lookup = text => buildCreatureDirectory(state.entries, rows, text, tier, `${snapshot.seed}|${msgId}|${text}`);
    const query = state.enabled ? lookup(userText) || lookup(prose.slice(-500)) : '';
    const promptText = buildCreaturePrompt(reveal ? resident : distant, parseBracketPair(bracketSpec), {
      revealed: reveal, litKeys: lit(resident), mentions, query
    });
    const nextScene = revealing ? { ...scene, revealed: true, revealedAt: Number(msgId) } : scene;
    const view = { ...journal, rows, promptText, poolSummary, cooldownActive, playerTier: tier };
    return { view, enabled: state.enabled, promptText, unlocked: journal.unlocked, events, scene: nextScene, pickedId: selected?.codexId, revealedId: reveal ? resident.codexId : null, encounterBand, ecologyMultiplier, environmentModifier };
  }

function createCreatureDomain() {
  return { id: 'creature', label: '生物', version: 1, consumes: ['weather'], skipSamplingInPureChassis: true,
    worldbook: { parseEntries: parseCreatureEntries, includeDisabled: true },
    evaluate: evaluateCreatureTurn,
    modifierAxes: ['axis.temperature','axis.moisture','axis.mana','axis.intensity','axis.safety','ecology.multiplier'],
    applyModifiers(result) {
      return result ? { environmentPatch: result.environmentModifier, ecologyMultiplier: result.ecologyMultiplier } : null;
    },
    evaluateSilent: ({ journalEvents, journalState, poolPolicy, turnCtx }) => turnCtx.pureChassisMode
      ? { enabled: true, events: journalEvents, unlocked: journalState.unlocked, view: { ...journalState, promptText: '' } }
      : { enabled: poolPolicy.enabled, events: journalEvents, unlocked: journalState.unlocked,
        view: { ...journalState, promptText: '', rows: [] } } };
}

module.exports = { createCreatureDomain,
  CREATURE_POOL_MODES, COOLDOWN_TURNS, computeCreaturePool, computeEcologyMultiplier, computeCompanionEnvironmentModifier, buildCreaturePrompt, buildCreatureBluePrompt, buildCreatureDirectory, hasCreatureApproachIntent
};
