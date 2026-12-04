const { getLoreAuthorSource } = require('./loreScanner');

const W3_CUE_VAR = 'astaria_next_turn_cues_v1';
const W3_MATERIALS_HEADER = '[风物与设定参考 · 按需唤醒]';
const W3_OCCULT_ANCHOR = '[超凡材料体系准则] 神秘学材料须遵循灵性活性保存、相性共鸣与调配禁忌；未经处理的生材不可直接吞服，高阶超凡特性受环境魔力潮汐与容器材质制约。';
const W3_PASSIVE_BOUNDARY = '引用边界: 以上词条因对话/环境提及而唤醒以保证设定一致；若非主角身处对应产地且具备获取条件，仅作谈资、见闻或既有库存描写，严禁违背时令地貌凭空刷新在脚下。';
const W3_STORY_DIRECTIVE = '[玩家指定本轮引入线索] 请在本轮叙事中顺畅自然地让上述词条（或其直接线索/实物/见闻）切入当前场景，贴合上下文逻辑，不生硬报菜名。';
const W3_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', plant: '植物', material: '材料' });
const W3_GENERIC_NAMES = new Set(('世界脚本托管中 天气 气象 天象 灾厄 现象 物候 生物 魔物 魔兽 魔宠 植物 材料 掉落素材 素材 晴朗 晴天 少云 多云 阴天 雾天 雨天 雪天 小雨 中雨 大雨 风暴 雷暴 暴雨 暴雪 暴风雨 暴风雪 沙尘暴 大风 强风 降水 冻雨 雨雪 冰雹 山地 森林 沙漠 海岸 海洋 天空 月光 露水 蜂蜜 矿石 草药 药草 魔晶 冰晶 宝石 石头 麦穗 面包 谷物 野兽 [必现] 必现 环境伴生风物 天象格式').split(' '));
// Secondary keyword lists intentionally mix proper names and triggers like 炼金、工坊、港湾.
// Admit only reviewed exact aliases (optionally supplied by a trusted catalog owner).
const W3_REVIEWED_ALIASES = Object.freeze({
  '丰收祝圣金麦': ['祝圣金麦'], '腐败诅咒黑麦': ['诅咒黑麦'], '倒转日月辉石': ['日曜石', '月辉石'],
  '日曜辉石': ['日之石'], '月曜辉石': ['月之石'], '白霜之灾': ['白霜之潮'], '深水河鳄': ['河鳄']
});
const W3_OCCULT_LABEL = /神秘学|超凡特性|灵性(?:反应|活性|提纯)|调配禁忌|仪式(?:用途|效果)|星曜|相性共鸣|魔药(?:用途|配方)/;
const W3_OCCULT_CLAUSE = /神秘学|七曜|星曜|超凡|灵性|魔力|魔法|魔晶|魔导|魔药|仪式|占星|相性|诅咒|祈愿|神明|禁忌|赐福|附魔|炼金|法术|施法|属性塑能/;
const W3_RULE_CLAUSE = /(?:^|[\s\[【（(；;])(?:影响|三维(?:约束|偏好)?|五槽|关联趋势|硬?门控|安全度|跨槽(?:改写|余波)|稀有权重|(?:出现|触发)条件|天色前提|参数|数值区间|规则节|作者注|隐藏(?:弱点|能力|掉落)|系统指令)\s*[:：]|\b(?:weather|phenology|creature|plant|material|custom)-rules\b|\[\s*[-+]?\d+(?:\.\d+)?\s*[,，]\s*[-+]?\d+(?:\.\d+)?\s*\]|[↑↓]\s*\d|\[必现\]/i;
const W3_SECRET_CLAUSE = /弱点|隐(?:藏|蔽).{0,8}(?:能力|材料|掉落)|(?:掉落物|掉落材料|材料价值|作者注|编辑注)\s*[:：]/;
const W3_FOOTNOTE = /^(?:无|暂无|无固定|不限|未知|N\/A)$/i;
const W3_OCCULT_INTENT = /神秘学|(?:调[配制]|炼制|熬制|配制|提纯|研究|制作|处理|分析|实验).{0,9}(?:魔药|灵性|超凡材料|魔力材料|炼金|试剂)|(?:魔药|灵性|超凡材料|魔力材料|炼金|仪式|占星).{0,9}(?:调[配制]|炼制|熬制|配制|提纯|处理|准备|研究|制作|分析|实验|举行)|举行仪式|仪式准备|魔药调配|灵性提纯/;
const W3_HIDDEN_TAG = /^(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|system|prompt|injection|hidden|details|summary|updatevariable|jsonpatch|tool(?:_call|_result)?|weather_current|weather_lore|world_materials|creature_ecology|memo_page_shown|char_info|stat_data|variable(?:s|_update)?|worldbook|internal)$/i;

function w3Glyphs(value) { return Array.from(value); }
function w3Cap(value, max) {
  const chars = w3Glyphs(value);
  return chars.length <= max ? value : chars.slice(0, Math.max(0, max - 1)).join('').trimEnd() + (max ? '…' : '');
}
function w3Word(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ') : '';
}
function w3Array(value) { return Array.isArray(value) ? value : []; }
function w3Freeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) w3Freeze(child);
  return Object.freeze(value);
}
function w3Cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function w3IsFloor(floor) { return Number.isSafeInteger(floor) && floor >= 0; }

function w3EntryRef(entry, domain, subkind) {
  if (!entry || typeof entry !== 'object') return null;
  const d = domain ?? entry.domain;
  const k = subkind ?? entry.subkind ?? entry.subdomain ?? (d === 'creature' ? 'monster' : undefined);
  const id = entry.entryId ?? (d === 'creature' && k === 'monster' ? entry.codexId : undefined) ?? entry.id ?? entry.codexId ?? entry.w3Id ?? entry.name;
  if (!['weather', 'phenology', 'creature', 'material'].includes(d) || (d === 'creature' && !['monster', 'plant'].includes(k)) || typeof id !== 'string' || !id.trim()) return null;
  return { domain: d, ...(d === 'creature' ? { subkind: k } : {}), entryId: id };
}
function w3RefKey(ref) {
  const r = w3EntryRef(ref);
  return r ? `${r.domain}${r.subkind ? `:${r.subkind}` : ''}:${r.entryId}` : '';
}
function w3EntryUsable(entry, occultEnabled = true) {
  return !!entry && !entry.disabled && entry.enabled !== false && (!entry.role || entry.role === 'entry')
    && !entry.event && (occultEnabled || !w3OccultExclusive(entry));
}
function w3OccultExclusive(entry) { return entry?.occultExclusive === true || entry?.w3?.occultExclusive === true; }

function w3NarrativeOnly(value, preferGameText = true) {
  if (typeof value !== 'string') return '';
  // Do not extract a gametxt nested inside a hidden block. Unknown wrapper tags are ignored;
  // recognized hidden tags are balanced before choosing the visible body or limiting the tail.
  const tokens = /<!--[\s\S]*?(?:-->|$)|<%[\s\S]*?(?:%>|$)|```[\s\S]*?(?:```|$)|<\/?([\w-]+)\b[^>]*(?:>|$)/g;
  const stack = [];
  let pos = 0, visible = '';
  for (const token of value.matchAll(tokens)) {
    if (!stack.length) visible += value.slice(pos, token.index);
    pos = token.index + token[0].length;
    const tag = token[1]?.toLowerCase();
    if (tag && W3_HIDDEN_TAG.test(tag.replace(/-/g, '_'))) {
      if (token[0].startsWith('</')) {
        if (stack[stack.length - 1] === tag) stack.pop();
      } else if (!token[0].endsWith('/>')) stack.push(tag);
      if (!stack.length) visible += ' ';
    } else if (!stack.length) visible += tag === 'gametxt' ? token[0] : ' ';
  }
  if (!stack.length) visible += value.slice(pos);
  const bodies = preferGameText ? [...visible.matchAll(/<gametxt\b[^>]*>([\s\S]*?)<\/gametxt>/gi)] : [];
  return (bodies.length ? bodies.map(m => m[1]).join('\n') : visible.replace(/<\/?gametxt\b[^>]*>/gi, ' ')).trim();
}
function w3NarrativeWindow({ userText, previousAssistantText, messages, beforeFloor } = {}) {
  if (Array.isArray(messages)) {
    let lastUser, lastAssistant;
    for (const row of messages) {
      const floor = row?.message_id ?? row?.msgId ?? row?.id;
      if (!row || row.is_system || row.hidden || row.is_hidden || row.pending || row.streaming || row.complete === false
        || (w3IsFloor(beforeFloor) && (!w3IsFloor(floor) || floor >= beforeFloor))) continue;
      const role = row.role ?? (row.is_user === true ? 'user' : row.is_user === false ? 'assistant' : '');
      if (role === 'user' && (!lastUser || !w3IsFloor(lastUser.floor) || !w3IsFloor(floor) || floor >= lastUser.floor)) lastUser = { row, floor };
      if (role === 'assistant' && (!lastAssistant || !w3IsFloor(lastAssistant.floor) || !w3IsFloor(floor) || floor >= lastAssistant.floor)) lastAssistant = { row, floor };
    }
    const text = row => row?.message ?? row?.mes ?? row?.text ?? row?.content;
    userText ??= text(lastUser?.row);
    previousAssistantText ??= text(lastAssistant?.row);
  }
  return { userText: w3NarrativeOnly(userText, false), previousAssistantText: w3Glyphs(w3NarrativeOnly(previousAssistantText)).slice(-240).join('') };
}

function w3ApprovedAliases(entry, approvedAliases) {
  const raw = getLoreAuthorSource(entry) || {};
  const requested = new Set([
    ...w3Array(entry.w3?.aliases), ...w3Array(entry.keysecondary), ...w3Array(entry.strategy?.keys_secondary?.keys),
    ...w3Array(raw.key), ...w3Array(raw.keysecondary), ...w3Array(raw.strategy?.keys_secondary?.keys)
  ].map(w3Word));
  const review = typeof approvedAliases === 'function' ? approvedAliases(entry) : W3_REVIEWED_ALIASES[entry.name];
  return [...new Set([...w3Array(review).filter(alias => requested.has(w3Word(alias))), ...w3Array(entry.w3?.approvedAliases)].map(w3Word))];
}
function w3TermAllowed(term) {
  return w3Glyphs(term).length >= 2 && !W3_GENERIC_NAMES.has(term) && !/[<>\[\]{}「」『』【】\r\n]/.test(term)
    && !/^(?:无|未知|all|none|true|false|\d+)$/i.test(term);
}
function buildVirtualGreenLightIndex(rows, { scanRevision = null, approvedAliases } = {}) {
  const members = new Map(), terms = new Map();
  const sourceRows = Array.isArray(rows) ? rows : Object.entries(rows || {}).flatMap(([domain, entries]) =>
    w3Array(entries?.all ?? entries?.entries ?? entries).map(entry => ({ domain, entry })));
  const add = (term, member, exact) => {
    if (!w3TermAllowed(term)) return;
    const hits = terms.get(term) || [];
    if (!hits.some(hit => hit.key === member.key && hit.exact === exact)) hits.push(Object.freeze({ ...member, exact }));
    terms.set(term, hits);
  };
  for (const row of sourceRows) {
    const entry = row?.entry ?? row;
    const ref = w3EntryRef(entry, row?.domain, row?.subkind);
    const name = w3Word(entry?.name);
    if (!ref || !name || !w3EntryUsable(entry)) continue;
    const key = w3RefKey(ref);
    if (members.has(key)) continue;
    const member = Object.freeze({ key, ref: Object.freeze(ref), entry });
    members.set(key, member);
    add(name, member, true);
    for (const alias of w3ApprovedAliases(entry, approvedAliases)) if (name !== alias) add(alias, member, false);
  }
  for (const hits of terms.values()) Object.freeze(hits);
  const ordered = Object.freeze([...terms.keys()].sort((a, b) => b.length - a.length || w3Cmp(a, b)));
  return Object.freeze({ scanRevision, terms: ordered, getTerm: word => terms.get(w3Word(word)) || [], getEntry: ref => members.get(w3RefKey(ref)) || null });
}
function w3ResolveGreenLightTerm(index, term, { domain, subkind, occultEnabled = true } = {}) {
  const hits = (index?.getTerm(term) || []).filter(hit => (!domain || hit.ref.domain === domain) && (!subkind || hit.ref.subkind === subkind) && w3EntryUsable(hit.entry, occultEnabled));
  const exact = hits.filter(hit => hit.exact);
  const choices = exact.length ? exact : hits;
  return { hit: choices.length === 1 ? choices[0] : null, ambiguous: choices.length > 1 };
}
function w3MatchRank(a, b) { return Number(b.exact) - Number(a.exact) || b.term.length - a.term.length || w3Cmp(a.key, b.key) || a.start - b.start; }
function w3GreenLightHits(index, text, occultEnabled) {
  const source = w3Word(text), matches = [];
  if (!source || !index) return matches;
  for (const term of index.terms) {
    const { hit, ambiguous } = w3ResolveGreenLightTerm(index, term, { occultEnabled });
    if (!hit && !ambiguous) continue;
    let start = source.indexOf(term);
    while (start !== -1) {
      const end = start + term.length;
      if (!(/[a-z0-9]/i.test(term[0]) && /[a-z0-9]/i.test(source[start - 1] || ''))
        && !(/[a-z0-9]/i.test(term[term.length - 1]) && /[a-z0-9]/i.test(source[end] || '')))
        matches.push({ ...hit, key: hit?.key || '', term, start, end, ambiguous });
      start = source.indexOf(term, start + 1);
    }
  }
  // Full proper names own contained shorter hits; a conflicting longer term is not permission
  // to silently resolve a shorter alias lying inside that ambiguous term.
  const accepted = [];
  for (const hit of matches.sort((a, b) => b.term.length - a.term.length || w3MatchRank(a, b))) {
    if (accepted.some(other => hit.start < other.end && other.start < hit.end)) continue;
    accepted.push(hit);
  }
  return accepted.filter(hit => !hit.ambiguous).sort(w3MatchRank);
}
function matchVirtualGreenLight(index, options = {}) {
  const { occultEnabled = true, occupied = [], limit = 3 } = options;
  const { userText, previousAssistantText } = w3NarrativeWindow(options);
  const seen = new Set([...occupied].map(ref => typeof ref === 'string' ? ref : w3RefKey(ref)).filter(Boolean));
  const hits = [], max = Math.max(0, Math.min(3, Number.isFinite(limit) ? Math.floor(limit) : 3));
  for (const [source, text] of [['user', userText], ['assistant', previousAssistantText]]) {
    for (const hit of w3GreenLightHits(index, text, occultEnabled)) {
      if (hits.length >= max) return hits;
      if (seen.has(hit.key)) continue;
      seen.add(hit.key);
      hits.push(Object.freeze({ ...hit, source }));
    }
  }
  return hits;
}

function w3Scalar(value, max, occultEnabled = true) {
  if (typeof value !== 'string' || !value || W3_FOOTNOTE.test(value.trim())) return '';
  if (/[<>]|https?:\/\/|&(?:lt|gt|#0*60|#x0*3c);|\{\{/i.test(value) || W3_RULE_CLAUSE.test(value) || W3_SECRET_CLAUSE.test(value)
    || (!occultEnabled && W3_OCCULT_CLAUSE.test(value))) return '';
  return w3Cap(value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(), max);
}
function w3Field(entry, ...names) {
  for (const fields of [entry.w3?.fields, entry.w3?.dossier?.fields, entry.fields, entry.rule?.w3?.fields]) {
    for (const name of names) {
      let value = fields?.[name];
      if (value && typeof value === 'object' && !Array.isArray(value)) value = value.text ?? value.value;
      if (typeof value === 'string' && value.trim() && !W3_FOOTNOTE.test(value.trim())) return value;
    }
  }
  return '';
}
function w3PublicProse(value, max, occultEnabled = true, { usages = false, allowConditionalHook = false } = {}) {
  if (typeof value !== 'string') return '';
  const prose = value.replace(/<!--[\s\S]*?(?:-->|$)|<%[\s\S]*?(?:%>|$)/g, '\n');
  const out = [];
  for (let line of prose.split(/\r?\n/)) {
    line = line.trim().replace(/^[-*]\s+/, '');
    const label = /^([^\s:：]{1,24})\s*[:：]\s*/.exec(line)?.[1];
    if (W3_RULE_CLAUSE.test(line) || W3_SECRET_CLAUSE.test(line) || (label && W3_OCCULT_LABEL.test(label))) continue;
    if (label) {
      if (!usages || (!occultEnabled && W3_OCCULT_CLAUSE.test(label))) continue;
      line = line.slice(line.indexOf(label) + label.length).replace(/^\s*[:：]\s*/, '');
    }
    for (let sentence of line.split(/(?<=[。！？!?])|[；;]/)) {
      sentence = sentence.trim();
      if (!allowConditionalHook && /^在.{1,24}[:：]/.test(sentence)) continue;
      const safe = w3Scalar(sentence, max, occultEnabled);
      if (safe && !out.includes(safe)) out.push(safe);
    }
  }
  return w3Cap(out.join('；'), max);
}
function w3Geometry(entry, occultEnabled) {
  const text = w3Field(entry, '出现城市/区域', '常规产地', '出现子区', '适用子区', '出现大区', '适用大区', '栖息地貌', '出现地貌', '显现地带', '常见地带');
  return w3PublicProse(text, 35, occultEnabled);
}
function w3FragmentText(entry, lit, key, occultEnabled, max) {
  if (!lit.has(key)) return '';
  const frag = w3Array(entry.fragments).find(row => row?.key === key);
  return w3PublicProse(frag?.text ?? frag?.value ?? '', max, occultEnabled);
}
function projectW3Narrative(entry, { domain, subkind, occultEnabled = true, unlocked = false, litKeys = [], revealSource = false } = {}) {
  const ref = w3EntryRef(entry, domain, subkind);
  if (!ref || !w3EntryUsable(entry, occultEnabled)) return null;
  const name = w3Scalar(entry.name, 32);
  if (!name) return null;
  const kind = ref.subkind || ref.domain;
  const rawClass = w3Field(entry, '生物分类', '材料分类', '植物分类', '天象分类', '现象归卷', '现象分类') || entry.classification || entry.category;
  const category = w3Scalar(rawClass, 20) || '未明';
  const monster = kind === 'monster';
  const grade = w3Scalar(w3Field(entry, '生命层级', '品质与层级', '天象层级', '气象层级', '灾厄等级', '现象烈度') || entry.grade, 20) || '未明';
  // A monster naming lookup does not grant access to its note, definition, abilities or drops.
  // For a discovered card, explicit fragment keys—not the presence of a card or tier—authorize detail.
  const lit = new Set(litKeys);
  const geo = monster && unlocked ? w3FragmentText(entry, lit, 'habitat', occultEnabled, 35)
    : monster ? w3PublicProse(w3Field(entry, '栖息地', '栖息地貌', '出现地貌') || entry.habitat, 35, occultEnabled) || w3Geometry(entry, occultEnabled)
      : w3Geometry(entry, occultEnabled);
  const domainLabel = (ref.domain === 'weather' && entry.subkind === 'disaster' ? '灾厄' : W3_DOMAIN_LABELS[kind]);
  const base = { ref, key: w3RefKey(ref), domainLabel, name, grade: monster && unlocked && !lit.has('lifeLevel') ? '未明' : grade,
    category: monster && unlocked && !lit.has('classification') ? '未明' : category, geoBrief: geo || '未明' };
  if (monster) {
    const appearance = unlocked ? w3FragmentText(entry, lit, 'appearance', occultEnabled, 58) : '';
    const usage = unlocked ? w3FragmentText(entry, lit, 'definition', occultEnabled, 48) || w3FragmentText(entry, lit, 'ecology', occultEnabled, 48) : '';
    return w3Freeze({ ...base, appearance, usage, source: '', occultRelevant: false });
  }
  const physicalText = w3Field(entry, '外观特征', '物理性状', '景象', '外形', '核心定义');
  const usageText = w3Field(entry, '特性与用途', '公开用途', '用途', '叙事钩子', '旅途钩子', '核心定义');
  const appearance = w3PublicProse(physicalText, 67, occultEnabled);
  const usage = physicalText !== usageText ? w3PublicProse(usageText, 52, occultEnabled, { usages: true }) : '';
  const source = revealSource ? w3Scalar(w3Field(entry, '来源生物', '来源植物', '关联来源'), 25, occultEnabled) : '';
  const occultRelevant = occultEnabled && (kind === 'material' || kind === 'plant') && (w3OccultExclusive(entry)
    || entry.w3?.occultRelevant === true || W3_OCCULT_CLAUSE.test([rawClass, physicalText, usageText].filter(Boolean).join(' ')));
  return w3Freeze({ ...base, appearance, usage, source, occultRelevant });
}

function w3CardLines(card, detail = 1) {
  const first = `- 【${card.domainLabel}｜${card.name}】（品级:${card.grade}｜分类:${card.category}｜常规产地:${card.geoBrief}）`;
  const source = card.source ? `\n  关联来源: ${card.source}` : '';
  const ceremony = first + '\n  性状与表征: \n  机制与用途: ' + source;
  const space = Math.max(0, 140 - w3Glyphs(ceremony).length);
  const appearanceMax = Math.min(Math.ceil(space * 0.57), detail ? 62 : 22);
  const usageMax = Math.min(space - appearanceMax, detail ? 49 : 16);
  return `${first}\n  性状与表征: ${w3Cap(card.appearance, appearanceMax)}\n  机制与用途: ${w3Cap(card.usage, usageMax)}${source}`;
}
function w3PromptText({ active, passive, resources, anchor }) {
  if (!active.length && !passive.length && !resources.length && !anchor) return '';
  return ['<world_materials>', ...(anchor ? [W3_OCCULT_ANCHOR] : []), W3_MATERIALS_HEADER,
    ...active, ...passive, ...resources, ...(passive.length || resources.length || (anchor && !active.length) ? [W3_PASSIVE_BOUNDARY] : []),
    ...(active.length ? [W3_STORY_DIRECTIVE] : []), '</world_materials>'].join('\n');
}
function readNextTurnCues(vars, catalogs = {}) {
  const rows = Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR] : [];
  const find = row => {
    const domain = row?.domain, subkind = row?.subkind;
    const catalog = catalogs?.[domain];
    const entries = Array.isArray(catalog) ? catalog : catalog?.all || [];
    return entries.find(entry => w3EntryRef(entry, domain, subkind)?.entryId === row?.entryId);
  };
  return rows.filter(row => row?.status !== 'consumed' && find(row)).map(row => Object.freeze({
    ...w3EntryRef(find(row), row.domain, row.subkind), key: row.key || w3RefKey(find(row)),
    deliveryId: row.deliveryId || null, queuedAt: row.queuedAt ?? null
  }));
}
function queueNextTurnCue(vars, cue, catalogs = {}) {
  const entry = cue?.entry || cue;
  const ref = w3EntryRef(entry, cue?.domain, cue?.subkind);
  if (!ref) return { ok: false, reason: 'invalid_entry' };
  const catalog = catalogs[ref.domain];
  const rows = Array.isArray(catalog) ? catalog : catalog?.all || [];
  const authorized = rows.find(row => w3EntryRef(row, ref.domain, ref.subkind)?.entryId === ref.entryId);
  if (!authorized) return { ok: false, reason: 'unknown_entry' };
  const key = w3RefKey(ref), current = Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR] : [];
  if (current.some(row => w3RefKey(row) === key && row.status !== 'consumed')) return { ok: true, changed: false, key };
  const next = [...current, { ...ref, key, status: 'queued', queuedAt: Number.isSafeInteger(cue?.queuedAt) ? cue.queuedAt : null }];
  return { ok: true, changed: true, key, patch: { [W3_CUE_VAR]: next } };
}
function prepareNextTurnCues(vars, catalogMap, identity = {}) {
  const rows = readNextTurnCues(vars, catalogMap);
  const generation = String(identity.generation ?? identity.messageHash ?? 'default');
  const prepared = rows.map(row => Object.freeze({ ...row, status: 'prepared', deliveryId: row.deliveryId || `${generation}:${row.key}` }));
  if (vars && Array.isArray(vars[W3_CUE_VAR])) {
    const byKey = new Map(prepared.map(row => [row.key, row]));
    vars[W3_CUE_VAR] = vars[W3_CUE_VAR].map(row => byKey.has(row.key)
      ? { ...row, status: 'prepared', deliveryId: byKey.get(row.key).deliveryId } : row);
  }
  return prepared;
}
function prepareNextTurnCuesPatch(vars, catalogMap, identity = {}) {
  const copy = { ...(vars || {}), [W3_CUE_VAR]: Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR].map(row => ({ ...row })) : [] };
  const prepared = prepareNextTurnCues(copy, catalogMap, identity);
  return { prepared, patch: { [W3_CUE_VAR]: copy[W3_CUE_VAR] } };
}
function ackNextTurnCues(vars, deliveryIds, msgId) {
  const ids = new Set(Array.isArray(deliveryIds) ? deliveryIds : [deliveryIds]);
  const rows = Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR] : [];
  return { [W3_CUE_VAR]: rows.map(row => ids.has(row.deliveryId) ? { ...row, status: 'consumed', consumedAtMsgId: msgId } : row) };
}

function w3ResourceLines(resources, options, occupied) {
  const rows = [];
  for (const item of w3Array(resources)) {
    const card = projectW3Narrative(item?.entry ?? item, { ...options, domain: item?.domain, subkind: item?.subkind });
    if (!card || occupied.has(card.key) || !['plant', 'material'].includes(card.ref.subkind || card.ref.domain)) continue;
    occupied.add(card.key);
    rows.push({ card, line: `- 【${card.domainLabel}｜${card.name}】（分类:${card.category}）` });
    if (rows.length === 6) break;
  }
  return rows;
}

// Inputs are pre-approved catalog references/entries, not caller-authored summaries.
// Coordinator owns which historical messages, main-pool identities and resource candidates count.
function buildWorldMaterialsPrompt({ index, cues = [], occupied = [], resources = [], resourceIntent = false,
  occultEnabled = true, occultRelevant = false, resolveNarrativeAccess, estimateTokens, passiveBudget = 600,
  activeBudget = 600, pureChassis = false, ...window } = {}) {
  const empty = () => w3Freeze({ text: '', tokens: 0, deliveredCueKeys: [], greenLightKeys: [], resourceKeys: [],
    breakdown: Object.fromEntries(['greenLight', 'resources', 'occultAnchor', 'requestedCue'].map(k => [k, { chars: 0, tokens: 0 }])) });
  if (pureChassis || typeof estimateTokens !== 'function') return empty();
  const normOccupied = [...occupied].map(ref => typeof ref === 'string' ? ref : w3RefKey(ref));
  const used = new Set(normOccupied);
  const project = member => member && projectW3Narrative(member.entry, { ...resolveNarrativeAccess?.(member.entry, member.ref),
    ...member.ref, occultEnabled });
  const current = w3NarrativeWindow(window);
  const intent = occultEnabled && (occultRelevant || W3_OCCULT_INTENT.test(current.userText));
  const active = [], passive = [], resourceLines = [], deliveredCueKeys = [], deliveredCueRefs = [], greenLightKeys = [], resourceKeys = [];
  let anchor = false;
  const cost = (list, nextAnchor) => estimateTokens(w3PromptText({ ...list, anchor: nextAnchor }));
  const fit = (card, list, type, limit, nextAnchor) => [1, 0].map(detail => w3CardLines(card, detail)).find(line =>
    cost({ ...list, [type]: [...list[type], line] }, nextAnchor) <= limit);
  for (const cue of w3Array(cues)) {
    const member = index?.getEntry(cue);
    const card = project(member);
    if (!card || used.has(card.key)) continue;
    const nextAnchor = anchor || intent || card.occultRelevant;
    const line = fit(card, { active, passive: [], resources: [] }, 'active', activeBudget, nextAnchor);
    if (!line) continue;
    active.push(line); used.add(card.key); anchor = nextAnchor;
    deliveredCueKeys.push(cue.key || card.key); deliveredCueRefs.push(card.key);
  }
  let passiveAnchor = intent && cost({ active: [], passive, resources: resourceLines }, true) <= passiveBudget;
  for (const hit of matchVirtualGreenLight(index, { ...window, occultEnabled, occupied: used })) {
    const card = project(hit);
    if (!card) continue;
    const nextAnchor = passiveAnchor || card.occultRelevant;
    const line = fit(card, { active: [], passive, resources: resourceLines }, 'passive', passiveBudget, nextAnchor);
    if (!line) continue;
    passive.push(line); passiveAnchor = nextAnchor; used.add(card.key); greenLightKeys.push(card.key);
  }
  if (resourceIntent) for (const { card, line } of w3ResourceLines(resources, { occultEnabled }, used)) {
    if (cost({ active: [], passive, resources: [...resourceLines, line] }, passiveAnchor) > passiveBudget) continue;
    resourceLines.push(line); resourceKeys.push(card.key);
  }
  anchor ||= passiveAnchor;
  const text = w3PromptText({ active, passive, resources: resourceLines, anchor });
  if (!text) return empty();
  // Charge scaffolding once. Cumulative estimates telescope exactly to the actual assembled slot.
  const parts = { greenLight: passive.join('\n'), resources: resourceLines.join('\n'), occultAnchor: anchor ? W3_OCCULT_ANCHOR : '', requestedCue: active.join('\n') };
  if (active.length) parts.requestedCue += `\n${W3_STORY_DIRECTIVE}`;
  const hasPassiveBoundary = passive.length || resourceLines.length || (anchor && !active.length);
  if (hasPassiveBoundary) parts[passive.length ? 'greenLight' : resourceLines.length ? 'resources' : 'occultAnchor'] += `\n${W3_PASSIVE_BOUNDARY}`;
  const overheadOwner = passive.length ? 'greenLight' : resourceLines.length ? 'resources' : active.length ? 'requestedCue' : 'occultAnchor';
  parts[overheadOwner] += `\n<world_materials>\n${W3_MATERIALS_HEADER}\n</world_materials>`;
  const tokens = estimateTokens(text);
  let accountedText = '', accountedChars = 0, accountedTokens = 0;
  const nonempty = Object.entries(parts).filter(([, value]) => value);
  const breakdown = {};
  for (const [key, chunk] of Object.entries(parts)) {
    if (!chunk) { breakdown[key] = { chars: 0, tokens: 0 }; continue; }
    accountedText += chunk;
    const final = key === nonempty[nonempty.length - 1][0];
    const nextTokens = final ? tokens : estimateTokens(accountedText);
    const chars = final ? text.length - accountedChars : chunk.length;
    breakdown[key] = { chars, tokens: nextTokens - accountedTokens };
    accountedChars += chars; accountedTokens = nextTokens;
  }
  return w3Freeze({ text, tokens, deliveredCueKeys, deliveredCueRefs, greenLightKeys, resourceKeys, breakdown });
}

module.exports = { buildVirtualGreenLightIndex, matchVirtualGreenLight, buildWorldMaterialsPrompt,
  projectW3Narrative, w3EntryRef, w3RefKey, w3NarrativeWindow, W3_CUE_VAR,
  readNextTurnCues, queueNextTurnCue, prepareNextTurnCues, prepareNextTurnCuesPatch, ackNextTurnCues };
