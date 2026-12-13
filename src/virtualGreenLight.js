const { getLoreAuthorSource } = require('./loreScanner');
const { readVisibleDossierText } = require('./dossierParser');
const { BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_SECTION_TEXT, formatDisclosureFragmentLines, ecologyPublicFeature, creaturePublicHabitat } = require('./creatures');

const W3_CUE_VAR = 'astaria_next_turn_cues_v1';
const W3_MATERIALS_HEADER = '[风物与设定参考 · 按需唤醒]';
const W3_OCCULT_ANCHOR = '[超凡材料体系准则] 神秘学材料须遵循灵性活性保存、相性共鸣与调配禁忌；未经处理的生材不可直接吞服，高阶超凡特性受环境魔力潮汐与容器材质制约。';
const W3_PASSIVE_BOUNDARY = '引用边界: 以上词条因对话/环境提及而唤醒以保证设定一致；若非主角身处对应产地且具备获取条件，仅作谈资、见闻或既有库存描写，严禁违背时令地貌凭空刷新在脚下。';
const W3_STORY_DIRECTIVE = '[玩家指定本轮引入线索] 请在本轮叙事中顺畅自然地让上述词条（或其直接线索/实物/见闻）切入当前场景，贴合上下文逻辑，不生硬报菜名。';
const W3_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', plant: '植物', material: '材料' });
const VGL_DEFAULT_DOMAINS = Object.freeze({
  weather: Object.freeze({ label: '天象', passive: false, quotaBucket: 'weatherPheno', capKey: 'capWeatherPheno', cap: 1, receiptSlot: 'material' }),
  phenology: Object.freeze({ label: '现象', passive: false, quotaBucket: 'weatherPheno', capKey: 'capWeatherPheno', cap: 1, receiptSlot: 'material' }),
  creature: Object.freeze({ label: '生物', passive: true, quotaBucket: 'monster', capKey: 'capMonsterBlue', cap: 2, receiptSlot: 'creature' }),
  'creature:monster': Object.freeze({ label: '魔物', passive: true, quotaBucket: 'monster', capKey: 'capMonsterBlue', cap: 2, receiptSlot: 'creature', renderer: 'monster' }),
  'creature:plant': Object.freeze({ resource: true, label: '植物', passive: true, quotaBucket: 'plant', capKey: 'capPlant', cap: 2, receiptSlot: 'material' }),
  material: Object.freeze({ resource: true, label: '材料', passive: true, quotaBucket: 'material', capKey: 'capMaterial', cap: 2, receiptSlot: 'material' })
});
function w3DomainKey(domain, subkind) { return domain === 'creature' && subkind ? `creature:${subkind}` : String(domain || ''); }
function createVglRegistry({ defaults = true, metadata = {} } = {}) {
  const domains = new Map();
  if (defaults) for (const [key, value] of Object.entries(VGL_DEFAULT_DOMAINS)) domains.set(key, value);
  const registerVglDomain = (domain, descriptor = {}) => {
    const key = String(domain || '').trim();
    if (!/^(?:[a-z][a-z0-9_]*|creature:[a-z][a-z0-9_]*)$/.test(key)) throw new TypeError('Invalid VGL domain id');
    const policy = Object.freeze({ passive: true, quotaBucket: key, cap: Infinity, receiptSlot: 'material', ...domains.get(key), ...descriptor });
    if (typeof policy.receiptSlot !== 'string' || !/^[a-z][a-z0-9_]*$/.test(policy.receiptSlot)
      || (policy.cueSlot != null && (typeof policy.cueSlot !== 'string' || !/^[a-z][a-z0-9_]*$/.test(policy.cueSlot)))) throw new TypeError('Invalid VGL receipt slot');
    domains.set(key, policy);
    return () => domains.get(key) === policy && domains.delete(key);
  };
  const unregisterVglDomain = domain => domains.delete(String(domain || '').trim());
  for (const [key, value] of Object.entries(metadata || {})) registerVglDomain(key, value);
  const getVglDomain = (domain, subkind) => domains.get(w3DomainKey(domain, subkind)) || null;
  return { registerVglDomain, unregisterVglDomain, listVglDomains: () => [...domains].map(([domain, descriptor]) => Object.freeze({ domain, ...descriptor })), getVglDomain };
}
function registerVglDomain(registry, domain, descriptor) { return registry?.registerVglDomain?.(domain, descriptor) || (() => false); }
function unregisterVglDomain(registry, domain) { return registry?.unregisterVglDomain?.(domain) || false; }
function listVglDomains(registry) { return registry?.listVglDomains?.() || []; }
function w3DomainMetadata(registry, domain, subkind) { const key = w3DomainKey(domain, subkind); return registry ? registry.getVglDomain(domain, subkind) : Object.hasOwn(VGL_DEFAULT_DOMAINS, key) ? VGL_DEFAULT_DOMAINS[key] : null; }
const W3_GENERIC_NAMES = new Set(('世界脚本托管中 天气 气象 天象 灾厄 现象 物候 生物 魔物 魔兽 魔宠 植物 材料 掉落素材 素材 晴朗 晴天 少云 多云 阴天 雾天 雨天 雪天 小雨 中雨 大雨 风暴 雷暴 暴雨 暴雪 暴风雨 暴风雪 沙尘暴 大风 强风 降水 冻雨 雨雪 冰雹 山地 森林 沙漠 海岸 海洋 天空 月光 露水 蜂蜜 矿石 草药 药草 魔晶 冰晶 宝石 石头 麦穗 面包 谷物 野兽 [必现] 必现 环境伴生风物 天象格式 材料 炼金').split(' '));
const W3_OCCULT_LABEL = /神秘学|超凡特性|灵性(?:反应|活性|提纯)|调配禁忌|仪式(?:用途|效果)|星曜|相性共鸣|魔药(?:用途|配方)/;
const W3_OCCULT_CLAUSE = /神秘学|七曜|星曜|超凡|灵性|魔力|魔法|魔晶|魔导|魔药|仪式|占星|相性|诅咒|祈愿|神明|禁忌|赐福|附魔|炼金|法术|施法|属性塑能/;
const W3_RULE_CLAUSE = /(?:^|[\s\[【（(；;])(?:影响|三维(?:约束|偏好)?|五槽|关联趋势|硬?门控|安全度|跨槽(?:改写|余波)|稀有权重|(?:出现|触发)条件|天色前提|生态族|参数|数值区间|规则节|作者注|隐藏(?:弱点|能力|掉落)|系统指令)\s*[:：]|\b(?:weather|phenology|creature|plant|material|custom)-rules\b|\[\s*[-+]?\d+(?:\.\d+)?\s*[,，]\s*[-+]?\d+(?:\.\d+)?\s*\]|[↑↓]\s*\d|\[必现\]/i;
const W3_SECRET_CLAUSE = /弱点|隐(?:藏|蔽).{0,8}(?:能力|材料|掉落)|(?:掉落物|掉落材料|材料价值|作者注|编辑注)\s*[:：]/;
const W3_FOOTNOTE = /^(?:无|暂无|无固定|不限|未知|N\/A)$/i;
const W3_OCCULT_INTENT = /神秘学|(?:调[配制]|炼制|熬制|配制|提纯|研究|制作|处理|分析|实验).{0,9}(?:魔药|灵性|超凡材料|魔力材料|炼金|试剂)|(?:魔药|灵性|超凡材料|魔力材料|炼金|仪式|占星).{0,9}(?:调[配制]|炼制|熬制|配制|提纯|处理|准备|研究|制作|分析|实验|举行)|举行仪式|仪式准备|魔药调配|灵性提纯/;
const W3_HIDDEN_TAG = /^(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|system|prompt|injection|hidden|script|style|details|summary|updatevariable|jsonpatch|tool(?:_call|_result)?|weather_current|weather_lore|world_materials|creature_ecology|memo_page_shown|char_info|stat_data|variable(?:s|_update)?|worldbook|internal)$/i;

function w3Glyphs(value) { return Array.from(value); }
function w3Cap(value, max) {
  if (max == null) return value;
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

function w3EntryRef(entry, domain, subkind, registry) {
  if (!entry || typeof entry !== 'object') return null;
  const d = domain ?? entry.domain;
  const k = subkind ?? entry.subkind ?? entry.subdomain ?? (d === 'creature' ? 'monster' : undefined);
  const id = entry.entryId ?? (d === 'creature' && k === 'monster' ? entry.codexId : undefined) ?? entry.id ?? entry.codexId ?? entry.w3Id ?? entry.name;
  if (typeof d !== 'string' || !/^[a-z][a-z0-9_]*$/.test(d) || !w3DomainMetadata(registry, d, k) || typeof id !== 'string' || !id.trim()) return null;
  return { domain: d, ...(d === 'creature' ? { subkind: k } : {}), entryId: id };
}
function w3RefKey(ref, registry) {
  const r = w3EntryRef(ref, undefined, undefined, registry);
  return r ? `${r.domain}${r.subkind ? `:${r.subkind}` : ''}:${r.entryId}` : '';
}
function w3CueIdentifiers(value) {
  if (!value || typeof value !== 'object') return [];
  return [...new Set([value.entryId, value.id, value.codexId, value.w3Id, value.name]
    .filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()))];
}
function w3CueRowMatches(row, cue, domain, subkind, registry) {
  const wanted = new Set(w3CueIdentifiers(cue));
  if (!wanted.size) return false;
  const rowIds = w3CueIdentifiers(row);
  const canonical = w3EntryRef(row, domain, subkind, registry);
  if (canonical?.entryId) rowIds.push(canonical.entryId);
  return rowIds.some(id => wanted.has(id));
}
function w3SafeCueText(value) {
  const plain = String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ');
  return w3Scalar(plain, undefined, true).trim();
}
function w3EntryUsable(entry, occultEnabled = false) {
  return !!entry && !entry.disabled && entry.enabled !== false && entry.admission?.reason !== 'disabled'
    && entry.admission?.wikiEligible !== false && entry.admission?.reason !== 'invalid_record'
    && (!entry.role || entry.role === 'entry') && !entry.event && (occultEnabled || !w3OccultExclusive(entry));
}
function w3OccultExclusive(entry) { return entry?.occultExclusive === true || entry?.w3?.occultExclusive === true; }

function w3NarrativeOnly(value, preferGameText = true) {
  if (typeof value !== 'string') return '';
  return readVisibleDossierText(value, preferGameText);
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
  return { userText: w3NarrativeOnly(userText, false), previousAssistantText: w3NarrativeOnly(previousAssistantText) };
}

const { poolAdmMonths } = require('./poolAdmission');

function w3ApprovedAliases(entry, approvedAliases) {
  const raw = getLoreAuthorSource(entry) || {};
  const requested = new Set([
    ...w3Array(entry.aliases), ...w3Array(entry.keysecondary), ...w3Array(entry.strategy?.keys_secondary?.keys),
    ...w3Array(raw.keysecondary), ...w3Array(raw.strategy?.keys_secondary?.keys)
  ].map(w3Word));
  if(typeof approvedAliases==='function')return w3Array(approvedAliases(entry)).map(w3Word).filter(alias=>requested.has(alias));
  return [...requested];
}
function w3TermAllowed(term) {
  return w3Glyphs(term).length >= 2 && !W3_GENERIC_NAMES.has(term) && !/[<>\[\]{}「」『』【】\r\n]/.test(term)
    && !/^(?:无|未知|all|none|true|false|\d+)$/i.test(term);
}
function buildVirtualGreenLightIndex(rows, { scanRevision = null, approvedAliases, allowAliases = true, registry, metadata } = {}) {
  const policies = registry ? new Map(registry.listVglDomains().map(row => [row.domain, row])) : null;
  registry = policies ? Object.freeze({ getVglDomain: (d, k) => policies.get(w3DomainKey(d, k)) || null }) : createVglRegistry({ metadata });
  const members = new Map(), terms = new Map();
  const sourceRows = Array.isArray(rows) ? rows : Object.entries(rows || {}).flatMap(([domain, entries]) =>
    w3Array(Array.isArray(entries) ? entries : entries?.all ?? entries?.entries).map(entry => ({ domain, entry })));
  const add = (term, member, exact) => {
    if (!w3TermAllowed(term)) return;
    const hits = terms.get(term) || [];
    if (!hits.some(hit => hit.key === member.key && hit.exact === exact)) hits.push(Object.freeze({ ...member, exact }));
    terms.set(term, hits);
  };
  for (const row of sourceRows) {
    const entry = row?.entry ?? row;
    const ref = w3EntryRef(entry, row?.domain, row?.subkind, registry);
    const name = w3Word(entry?.name);
    if (!ref || !name || !w3EntryUsable(entry, true)) continue;
    const key = w3RefKey(ref, registry);
    if (members.has(key)) continue;
    const member = Object.freeze({ key, ref: Object.freeze(ref), entry });
    members.set(key, member);
    add(name, member, true);
    if (allowAliases) for (const alias of w3ApprovedAliases(entry, approvedAliases)) if (name !== alias) add(alias, member, false);
  }
  for (const [term,hits] of terms) {
    const names=hits.filter(hit=>hit.exact);
    if(names.length)terms.set(term,Object.freeze(names));
    else if(hits.length!==1)terms.delete(term);
    else Object.freeze(hits);
  }
  const ordered = Object.freeze([...terms.keys()].sort((a, b) => b.length - a.length || w3Cmp(a, b)));
  return Object.freeze({ scanRevision, terms: ordered, getTerm: word => terms.get(w3Word(word)) || [], getEntry: ref => members.get(w3RefKey(ref, registry)) || null,
    getDomainMetadata: (domain, subkind) => w3DomainMetadata(registry, domain, subkind) });
}
function w3ResolveGreenLightTerm(index, term, { domain, subkind, occultEnabled = false } = {}) {
  const hits = (index?.getTerm(term) || []).filter(hit => (!domain || hit.ref.domain === domain) && (!subkind || hit.ref.subkind === subkind) && w3EntryUsable(hit.entry, occultEnabled));
  const exact = hits.filter(hit => hit.exact);
  const choices = exact.length ? exact : hits;
  return { hit: choices.length === 1 ? choices[0] : null, ambiguous: choices.length > 1 };
}
function w3MatchRank(a, b) { return Number(b.exact) - Number(a.exact) || b.term.length - a.term.length || a.start - b.start || w3Cmp(a.key, b.key); }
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
  const { occultEnabled = false, occupied = [], limit = 3 } = options;
  const { userText, previousAssistantText } = w3NarrativeWindow(options);
  const texts = options.wakeMessages ? options.wakeMessages.map(row=>[row.role,row.text,row.floor]) : [['user',userText],['assistant',previousAssistantText]];
  const seen = new Set([...occupied].map(ref => typeof ref === 'string' ? ref : index?.getEntry(ref)?.key).filter(Boolean));
  const hits = [], max = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Number.isFinite(limit) ? Math.floor(limit) : 3));
  for (const [source, text, floor] of texts) {
    for (const hit of w3GreenLightHits(index, text, occultEnabled)) {
      if (hits.length >= max) return hits;
      if (seen.has(hit.key)) continue;
      seen.add(hit.key);
      hits.push(Object.freeze({ ...hit, source, ...(options.audit && { floor: floor ?? null }) }));
    }
  }
  return hits;
}

function w3Scalar(value, max, occultEnabled = false) {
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
function w3PublicProse(value, max, occultEnabled = false, { usages = false, allowConditionalHook = false } = {}) {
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
  return w3PublicProse(text, undefined, occultEnabled);
}
function w3FragmentText(entry, lit, key, occultEnabled, max) {
  if (!lit.has(key)) return '';
  const frag = w3Array(entry.fragments).find(row => row?.key === key);
  return w3PublicProse(frag?.text ?? frag?.value ?? '', max, occultEnabled);
}
function w3ExtractFallbackProse(entry) {
  const body = entry?.body ?? entry?.content;
  if (typeof body !== 'string') return '';
  const prose = body.split(/\r?\n/).filter(line => {
    const text = line.trim();
    if (!text) return false;
    const label = /^([^\s:：]{1,24})\s*[:：]/.exec(text)?.[1];
    return !label || !/^(?:影响|三维|五槽|关联趋势|门控|安全度|稀有权重|出现条件|触发条件|天色前提|生态族|参数|数值区间|规则节|作者注|隐藏弱点|隐藏能力|隐藏掉落|系统指令|材料分类|植物分类|天象分类|现象分类|品质与层级|生命层级|栖息地貌|出现地貌|出现大区|出现子区|出现城市\/区域)$/.test(label);
  }).join('\n');
  return w3PublicProse(prose, undefined, false);
}
function projectW3Narrative(entry, { domain, subkind, occultEnabled = false, unlocked = false, litKeys = [], revealSource = false, registry } = {}) {
  const ref = w3EntryRef(entry, domain, subkind, registry);
  if (!ref || !w3EntryUsable(entry, occultEnabled)) return null;
  const name = w3Scalar(entry.name, undefined, true);
  if (!name) return null;
  const kind = ref.subkind || ref.domain;
  const rawClass = w3Field(entry, '生物分类', '材料分类', '植物分类', '天象分类', '现象归卷', '现象分类') || entry.classification || entry.category;
  const category = w3Scalar(rawClass, undefined, true) || '未明';
  const monster = kind === 'monster';
  const grade = w3Scalar(w3Field(entry, '生命层级', '品质与层级', '天象层级', '气象层级', '灾厄等级', '现象烈度') || entry.grade, undefined, true) || '未明';
  // This projection is for lookup/cues. Passive monster matches use renderMonster and their own budget.
  const lit = new Set(litKeys);
  const geo = monster && unlocked ? w3FragmentText(entry, lit, 'habitat', occultEnabled, undefined)
    : monster ? w3PublicProse(creaturePublicHabitat(entry.fields || {}), 48, occultEnabled)
      : w3Geometry(entry, occultEnabled);
  const domainLabel = (ref.domain === 'weather' && entry.subkind === 'disaster' ? '灾厄' : w3DomainMetadata(registry, ref.domain, ref.subkind).label || W3_DOMAIN_LABELS[kind] || ref.domain);
  const base = { ref, key: w3RefKey(ref, registry), domainLabel, name, nameUnlocked: Boolean(unlocked), grade: monster && unlocked && !lit.has('lifeLevel') ? '未明' : grade,
    category: monster && unlocked && !lit.has('classification') ? '未明' : category, geoBrief: geo || '未明', season: !monster||unlocked?w3SeasonBrief(entry):'' };
  if (monster) {
    const appearance = unlocked ? w3FragmentText(entry, lit, 'appearance', occultEnabled, undefined) : '';
    const usage = unlocked ? [w3FragmentText(entry, lit, 'definition', occultEnabled, undefined), w3FragmentText(entry, lit, 'ecology', occultEnabled, undefined)].filter(Boolean).join('；') : '';
    return w3Freeze({ ...base, appearance, usage, source: '', occultRelevant: false });
  }
  const physicalText = w3Field(entry, '外观特征', '物理性状', '景象', '预报简介', '地图简介', '外形', '核心定义')
    || (!monster ? String(entry.summary || '') : '')
    || (!monster && ['weather', 'phenology'].includes(ref.domain) ? w3ExtractFallbackProse(entry) : '');
  const usageTexts = [w3Field(entry, '特性与用途', '公开用途', '用途', '观测影响', '叙事钩子', '旅途钩子', '交互提示', '余韵'),
    w3Field(entry, '禁忌', '使用禁忌', '调配禁忌'), (!monster && entry.hook) ? String(entry.hook) : '',
    (!monster && entry.travelerNote) ? String(entry.travelerNote) : ''];
  const appearance = w3PublicProse(physicalText, undefined, occultEnabled);
  const usage = [...new Set(usageTexts.map(value => w3PublicProse(value, undefined, occultEnabled, { usages: true })).filter(value => value && value !== appearance))].join('；');
  const source = revealSource ? w3Scalar(w3Field(entry, '来源生物', '来源植物', '关联来源'), undefined, occultEnabled) : '';
  const occultRelevant = occultEnabled && (kind === 'material' || kind === 'plant') && (w3OccultExclusive(entry)
    || entry.w3?.occultRelevant === true || W3_OCCULT_CLAUSE.test([rawClass, physicalText, usageTexts.join(' ')].filter(Boolean).join(' ')));
  return w3Freeze({ ...base, appearance, usage, source, occultRelevant });
}

function w3SeasonBrief(entry) {
  const parsed=poolAdmMonths(w3Field(entry,'时令'));
  const months=entry.allowedMonths || entry.months || parsed.allowedMonths;
  const excluded=entry.excludedMonths || parsed.excludedMonths;
  const format=values=>values.length>=2&&values.every((n,i)=>n===values[0]+i)?`${values[0]}–${values.at(-1)}月`:values.map(n=>`${n}月`).join('、');
  return [months?.length&&months.length!==12?format(months):'',excluded?.length?`不含${format(excluded)}`:''].filter(Boolean).join('；');
}

function w3CardLines(card) {
  const known = card.appearanceUnlocked ?? Boolean(card.appearance && card.appearance !== '???');
  const state = `解锁:名${card.nameUnlocked ? '已' : '未'}/貌${known ? '已' : '未'}`;
  const season = card.season ? `｜时令:${card.season}` : '';
  if (card.publicRumor) return `- 【${card.domainLabel}｜${card.name}】（品级:${card.grade}${season}｜${state}）\n公开传闻: ${card.publicRumor}；仅限耳闻，不得据此声明<books_info>。`;
  const first = `- 【${card.domainLabel}｜${card.name}】（品级:${card.grade}｜分类:${card.category}｜常规产地:${card.geoBrief}${season}｜${state}）`;
  if (card.disclosureLines) return [first, ...card.disclosureLines].join('\n');
  const source = card.source ? `\n  关联来源: ${card.source}` : '';
  const lines = [first];
  if (card.appearance) lines.push(`  性状与表征: ${card.appearance}`);
  if (card.usage) lines.push(`  机制与用途: ${card.usage}`);
  if (source) lines.push(source.trimStart());
  return lines.join('\n');
}
function w3PromptText({ active, passive, resources, anchor, ecology = [], sharedRule = true }) {
  if (!active.length && !passive.length && !resources.length && !anchor && !ecology.length) return '';
  return ['<world_materials>', ...(anchor ? [W3_OCCULT_ANCHOR] : []), W3_MATERIALS_HEADER,
    ...ecology, ...active, ...passive, ...resources, ...(passive.length || resources.length || (anchor && !active.length) ? [W3_PASSIVE_BOUNDARY] : []),
    ...(sharedRule && [...ecology, ...passive].some(line => line.includes(BOOKS_INFO_LOCKED_SECTION_TEXT)) ? [BOOKS_INFO_RULE_TEXT] : []),
    ...(active.length ? [W3_STORY_DIRECTIVE] : []), '</world_materials>'].join('\n');
}
function w3CueCatalog(catalogs, domain) {
  const catalog = catalogs?.[domain];
  return Array.isArray(catalog) ? catalog : catalog?.all || [];
}
function w3FindCueEntry(catalogs, cue, registry) {
  const domain = cue?.domain, subkind = cue?.subkind;
  const rows=domain==='creature'&&subkind==='plant' ? w3CueCatalog(catalogs,'material').filter(row=>row.subkind==='plant') : w3CueCatalog(catalogs,domain);
  return rows.find(row => w3CueRowMatches(row, cue, domain, subkind, registry)) || null;
}
function readNextTurnCues(vars, catalogs = {}, registry) {
  const rows = Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR] : [];
  return rows.filter(row => row && row.status !== 'consumed').map(row => {
    const entry = w3FindCueEntry(catalogs, row, registry);
    const ref = w3EntryRef(entry, row.domain, row.subkind, registry);
    if (!ref) return null;
    return Object.freeze({ ...ref, key: w3RefKey(ref, registry), deliveryId: row.deliveryId || null,
      queuedAt: row.queuedAt ?? null, question: row.question || null, directive: row.directive || null });
  }).filter(Boolean);
}
function queueNextTurnCue(vars, cue, catalogs = {}, registry) {
  const entry = cue?.entry || cue;
  const refHint = w3EntryRef(entry, cue?.domain, cue?.subkind, registry);
  if (!refHint) return { ok: false, reason: 'invalid_entry' };
  const authorized = w3FindCueEntry(catalogs, { ...cue, ...refHint }, registry);
  if (!authorized) return { ok: false, reason: 'unknown_entry' };
  const ref = w3EntryRef(authorized, refHint.domain, refHint.subkind, registry);
  const key = w3RefKey(ref, registry), current = Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR] : [];
  if (current.some(row => w3RefKey(row, registry) === key && row.status !== 'consumed')) return { ok: true, changed: false, key };
  const question = w3SafeCueText(cue?.question), directive = w3SafeCueText(cue?.directive);
  const next = [...current, { ...ref, key, status: 'queued', queuedAt: Number.isSafeInteger(cue?.queuedAt) ? cue.queuedAt : null,
    ...(question ? { question } : {}), ...(directive ? { directive } : {}) }];
  return { ok: true, changed: true, key, patch: { [W3_CUE_VAR]: next } };
}
function prepareNextTurnCues(vars, catalogMap, identity = {}, registry) {
  const rows = readNextTurnCues(vars, catalogMap, registry);
  const generation = String(identity.generation ?? identity.messageHash ?? 'default');
  const prepared = rows.map(row => Object.freeze({ ...row, status: 'prepared', deliveryId: row.deliveryId || `${generation}:${row.key}` }));
  if (vars && Array.isArray(vars[W3_CUE_VAR])) {
    const byKey = new Map(prepared.map(row => [row.key, row]));
    vars[W3_CUE_VAR] = vars[W3_CUE_VAR].map(row => {
      if (!row || row.status === 'consumed') return row;
      const entry = w3FindCueEntry(catalogMap, row, registry);
      const next = entry && byKey.get(w3RefKey(w3EntryRef(entry, row.domain, row.subkind, registry), registry));
      return next ? { ...row, status: 'prepared', deliveryId: next.deliveryId } : row;
    });
  }
  return prepared;
}
function prepareNextTurnCuesPatch(vars, catalogMap, identity = {}, registry) {
  const copy = { ...(vars || {}), [W3_CUE_VAR]: Array.isArray(vars?.[W3_CUE_VAR]) ? vars[W3_CUE_VAR].map(row => ({ ...row })) : [] };
  const prepared = prepareNextTurnCues(copy, catalogMap, identity, registry);
  return { prepared, patch: { [W3_CUE_VAR]: copy[W3_CUE_VAR] } };
}
function ackNextTurnCues(vars, deliveryIds, msgId) {
  const ids = new Set(w3Array(Array.isArray(deliveryIds) ? deliveryIds : [deliveryIds]).filter(id => typeof id === 'string' && id));
  const rows = w3Array(vars?.[W3_CUE_VAR]);
  return { [W3_CUE_VAR]: rows.map(row => w3IsFloor(msgId) && row?.status === 'prepared' && ids.has(row.deliveryId)
    ? { ...row, status: 'consumed', consumedAtMsgId: msgId } : row) };
}

function w3CausalLine(card, source) {
  const reason=w3Scalar(source,undefined);
  if(!reason||!card.appearance)return '';
  return `- 受「${reason}」影响，【${card.domainLabel}｜${card.name}】在场可见：${card.appearance.replace(/[。；]$/,'')}。仅作环境风物；未实际采集，不写入背包。`;
}
function w3ResourceLines(resources, options, occupied, skip) {
  const rows = [];
  for (const item of w3Array(resources)) {
    const entry = item?.entry ?? item;
    // The resource provider owns pool admission. Static resources can be
    // guaranteed-effective without being eligible for random sampling.
    const admitted = item?.active !== false && item?.eligibleHere !== false && item?.localGatePassed !== false;
    const card = admitted && projectW3Narrative(entry, { ...options, domain: item?.domain, subkind: item?.subkind });
    if (!card || occupied.has(card.key) || w3DomainMetadata(options.registry, card.ref.domain, card.ref.subkind)?.resource !== true) {
      if (item?.guaranteedEffective) skip?.(entry, item, !options.occultEnabled && w3OccultExclusive(entry) ? '神秘学开关关闭' : '条目不可投递或已由其他通道占用');
      continue;
    }
    const guaranteed=item.guaranteedEffective===true;
    const line=guaranteed?w3CausalLine(card,item.sources?.[0]?.sourceName):`- 【${card.domainLabel}｜${card.name}】（分类:${card.category}）`;
    if (line) rows.push({ card, line, guaranteed, sourceName: item.sources?.[0]?.sourceName });
    else if (guaranteed) skip?.(card, card.ref, '必现短卡无法满足长度限制');
  }
  return rows;
}

// Inputs are pre-approved catalog references/entries, not caller-authored summaries.
// Coordinator owns which historical messages, main-pool identities and resource candidates count.
function buildWorldMaterialsPrompt({ index, cues = [], occupied = [], resources = [], resourceIntent = false,
  registry, occultEnabled = false, occultRelevant = false, resolveNarrativeAccess, estimateTokens, passiveBudget = 600,
  activeBudget = 600, pureChassis = false, quota = {}, cooldownKeys = [], renderMonster,
  renderCreatureSlot, plantNear = [], plantFar = '',
  audit = false, cooldownRemaining = {}, ...window } = {}) {
  const empty = () => w3Freeze({ text: '', tokens: 0, deliveredCueKeys: [], greenLightKeys: [], resourceKeys: [], guaranteedKeys: [], receipts:[], creatureLines:[],
    breakdown: Object.fromEntries(['greenLight', 'resources', 'occultAnchor', 'requestedCue'].map(k => [k, { chars: 0, tokens: 0 }])) });
  if (pureChassis || typeof estimateTokens !== 'function') return empty();
  if (index?.getDomainMetadata) registry = { getVglDomain: index.getDomainMetadata };
  const normOccupied = [...occupied].map(ref => typeof ref === 'string' ? ref : w3RefKey(ref, registry));
  const used = new Set(normOccupied);
  const cooled = new Set(cooldownKeys);
  const counts = Object.create(null);
  const domainPolicy = ref => w3DomainMetadata(registry, ref.domain, ref.subkind);
  const category = ref => domainPolicy(ref).quotaBucket || ref.domain;
  const capFor = ref => { const policy = domainPolicy(ref); return quota[policy.capKey] ?? policy.cap ?? Infinity; };
  const hasRoom = ref => (counts[category(ref)] || 0) < capFor(ref);
  const charge = ref => { const key = category(ref); counts[key] = (counts[key] || 0) + 1; };
  const project = member => member && projectW3Narrative(member.entry, { ...resolveNarrativeAccess?.(member.entry, member.ref),
    ...member.ref, registry, occultEnabled });
  const current = w3NarrativeWindow(window);
  const intent = occultEnabled && (occultRelevant || W3_OCCULT_INTENT.test(window.wakeMessages?.find(row=>row.role==='user')?.text ?? current.userText));
  const receipts=[], creatureLines=[], guaranteedKeys=[];
  const observed = audit ? { delivered: [], skipped: [], greenLightHits: [] } : null;
  const identify = (entry, ref) => ({ domain: ref?.subkind === 'plant' ? 'plant' : ref?.domain || 'material', name: entry?.name || '未知条目' });
  const skip = observed ? (entry, ref, reason) => observed.skipped.push({ ...identify(entry, ref), reason }) : null;
  const deliver = observed ? (entry, ref, channel, reason, line, slotId = 'material') => observed.delivered.push({
    ...identify(entry, ref), channel, reason, slotId, text: line
  }) : null;
  const active = [], passive = [], resourceLines = [], deliveredCueKeys = [], deliveredCueRefs = [], greenLightKeys = [], resourceKeys = [];
  const plantDisclosure = (entry, ref, card, passive = false) => {
    const access = resolveNarrativeAccess?.(entry, ref) || {};
    const lit = new Set(access.litKeys);
    const appearanceUnlocked = lit.has('appearance');
    if (passive && !entry.fragments?.some(fragment => lit.has(fragment.key))) {
      return { ...card, appearanceUnlocked, publicRumor: w3PublicProse(ecologyPublicFeature(entry), 66, occultEnabled) || '公开外观未详' };
    }
    const lines = entry.fragments?.length
      ? formatDisclosureFragmentLines(entry.fragments, access.litKeys,
        fragment => w3PublicProse(fragment.text, undefined, occultEnabled, { usages: true }) || '（无可引用正文）')
      : [];
    // Passive blue-light delivery may mention the public silhouette, but must not
    // turn that mention into an appearance/fragment unlock.
    if (passive && !appearanceUnlocked) {
      const appearance = w3PublicProse(ecologyPublicFeature(entry), 66, occultEnabled);
      if (appearance) lines.unshift(`公开传闻: ${appearance}`);
    }
    return lines.length ? { ...card, appearanceUnlocked, disclosureLines: lines } : card;
  };
  const ecology = [plantFar, ...plantNear.flatMap(entry => {
    const ref = w3EntryRef(entry, 'creature', 'plant');
    const card = project({ entry, ref });
    return card ? [`[植物近距观察 · 已观察外观与生长形态]\n${w3CardLines(plantDisclosure(entry, ref, card, false))}`] : [];
  })].filter(Boolean);
  const creatureSlot = renderCreatureSlot || (lines => [...lines, ...(lines.some(line => line.includes(BOOKS_INFO_LOCKED_SECTION_TEXT)) ? [BOOKS_INFO_RULE_TEXT] : [])].join('\n'));
  // Keep each card and its protocol scaffolding on the wire named by its receipt.
  const routed = (text, slotId) => slotId === 'material' ? text : { text, slotId };
  const render = (list, nextAnchor, lines, ecologyRows = ecology, creatureResult = creatureSlot(lines)) => {
    const creatureText = typeof creatureResult === 'string' ? creatureResult : (creatureResult?.text || '');
    const creatureTextRaw = typeof creatureResult === 'string' ? creatureResult : (creatureResult?.raw || '');
    const sharedRule = !creatureText.includes(BOOKS_INFO_RULE_TEXT);
    const groups = new Map([['material', { active: [], passive: [], resources: [] }]]);
    for (const [kind, rows] of Object.entries(list)) for (const row of rows) {
      const id = row.slotId || 'material';
      if (!groups.has(id)) groups.set(id, { active: [], passive: [], resources: [] });
      groups.get(id)[kind].push(row.text ?? row);
    }
    const material = groups.get('material');
    const slotTexts = Object.fromEntries([...groups].filter(([id]) => id !== 'material').map(([id, parts]) =>
      [id, w3PromptText({ ...parts, anchor: nextAnchor })]));
    const text = w3PromptText({ ...material, anchor: nextAnchor && (groups.size === 1 || Object.values(material).some(rows => rows.length)), ecology: ecologyRows, sharedRule });
    return { creatureText, creatureTextRaw, sharedRule, material, text, slotTexts };
  };
  let anchor = false;
  const slotCost = ({ text, creatureText, slotTexts }) => [text, creatureText, ...Object.values(slotTexts)].reduce((n, s) => n + (s ? estimateTokens(s) : 0), 0);
  const cost = (list, nextAnchor) => slotCost(render(list, nextAnchor, [], [], ''));
  // Guaranteed scene resources take precedence over a cue for the same species.
  const resourceRows = w3ResourceLines(resources, { occultEnabled, registry }, used, skip);
  const sceneKeys = new Set(resourceRows.filter(row => row.guaranteed).map(row => row.card.key));
  for (const cue of w3Array(cues)) {
    const member = index?.getEntry(cue);
    const card = project(member);
    if (!card || used.has(card.key) || sceneKeys.has(card.key)) {
      skip?.(member?.entry, member?.ref || cue, !occultEnabled && w3OccultExclusive(member?.entry) ? '神秘学开关关闭' : '条目不可投递或已由其他通道占用');
      continue;
    }
    const nextAnchor = anchor || intent || card.occultRelevant;
    const hasQuestion = Boolean(w3SafeCueText(cue.question) || w3SafeCueText(cue.directive));
    const silentMonsterQuestion = card.ref.subkind === 'monster' && hasQuestion;
    if (!card.appearance && !card.usage && !card.source && !silentMonsterQuestion) {
      skip?.(member?.entry, member?.ref || cue, '无有效正文描述');
      continue;
    }
    const line = w3CardLines(card);
    const policy = domainPolicy(card.ref);
    const cueSlot = policy.cueSlot || (policy.renderer === 'monster' ? 'material' : policy.receiptSlot);
    const question = w3SafeCueText(cue.question), directive = w3SafeCueText(cue.directive);
    const questionLine = question || directive
      ? `【玩家本轮询问线索（防剧透边界）】${question ? `玩家询问：${question}` : ''}${directive ? ` 引导要求：${directive}` : ''} 仅依据上方已授权条目回答；不得扩写未解锁能力、弱点、材料或规则。`
      : '';
    const combined = questionLine ? `${line}\n${questionLine}` : line;
    if (cost({ active:[...active,routed(combined, cueSlot)], passive:[], resources:[] }, nextAnchor) > activeBudget) {
      skip?.(card, card.ref, '主动投递 Token预算截断');
      continue;
    }
    deliver?.(card, card.ref, questionLine ? 'silent_ask' : 'manual_cue',
      questionLine ? '玩家「问正文」静默提问排入' : '玩家「告诉正文」主动排入', combined, cueSlot);
    active.push(routed(combined, cueSlot)); used.add(card.key); anchor = nextAnchor;
    deliveredCueKeys.push(cue.key || card.key); deliveredCueRefs.push(card.key);
    receipts.push({key:cue.key||card.key,ref:card.ref,kind:'cue',slotId:cueSlot,deliveryId:cue.deliveryId});
  }
  const baseline = slotCost(render({ active, passive: [], resources: [] }, anchor, []));
  const passiveCost = (list, nextAnchor, lines = creatureLines) => slotCost(render({ ...list, active }, anchor || nextAnchor, lines)) - baseline;
  let passiveAnchor = intent && passiveCost({ passive, resources: resourceLines }, true) <= passiveBudget;
  for (const { card, line, guaranteed, sourceName } of resourceRows) {
    if (used.has(card.key) || (!guaranteed && !resourceIntent)) continue;
    if (used.has(card.key)) continue;
    if (!hasRoom(card.ref)) { skip?.(card, card.ref, '达到分域上限'); continue; }
    const heading=guaranteed&&!guaranteedKeys.length?['[天象/现象伴生风物 · 环境实景显现]']:[];
    const slotId = domainPolicy(card.ref).receiptSlot;
    const addition = [...heading, line].map(part => routed(part, slotId));
    const next=[...resourceLines,...addition];
    if (passiveCost({ active: [], passive, resources: next }, passiveAnchor) > passiveBudget) {
      skip?.(card, card.ref, 'Token预算截断');
      continue;
    }
    deliver?.(card, card.ref, guaranteed ? 'impact_guaranteed' : 'resource_intent',
      guaranteed ? `天象/现象「${sourceName}」[必现] 因果牵引` : '玩家发起采集或查找风物，地点与时令匹配', [...heading, line].join('\n'), slotId);
    resourceLines.push(...addition); used.add(card.key); charge(card.ref); resourceKeys.push(card.key);
    if(guaranteed)guaranteedKeys.push(card.key);
    receipts.push({key:card.key,ref:card.ref,kind:guaranteed?'guaranteed':'resource',slotId});
  }
  const hits = matchVirtualGreenLight(index, { ...window, occultEnabled, occupied: audit ? [] : used, audit, limit: Number.MAX_SAFE_INTEGER });
  if (observed && !occultEnabled) {
    for (const hit of matchVirtualGreenLight(index, { ...window, occultEnabled: true, audit, limit: Number.MAX_SAFE_INTEGER })) {
      if (!w3OccultExclusive(hit.entry)) continue;
      skip(hit.entry, hit.ref, '神秘学开关关闭');
      observed.greenLightHits.push({ ...identify(hit.entry, hit.ref), term: hit.term, floor: hit.floor, source: hit.source, status: 'skipped', reason: '神秘学开关关闭' });
    }
  }
  for (const hit of hits) {
    const clue = observed ? { ...identify(hit.entry, hit.ref), term: hit.term, floor: hit.floor, source: hit.source, status: 'delivered' } : null;
    if (clue) observed.greenLightHits.push(clue);
    const block = reason => { if (clue) Object.assign(clue, { status: 'skipped', reason }); skip?.(hit.entry, hit.ref, reason); };
    if (greenLightKeys.length >= (quota.greenLightMaxTotal ?? 4)) {
      if (!observed) break;
      block('达到总上限'); continue;
    }
    const policy = domainPolicy(hit.ref);
    if (policy.passive === false) { block(policy.passiveReason || '被动通道剔除 weather/phenology'); continue; }
    if (hit.entry?.disabled === true || hit.entry?.admission?.reason === 'disabled') { block('条目已停用'); continue; }
    if (hit.entry?.admission?.wikiEligible === false || hit.entry?.admission?.reason === 'invalid_record') { block('无效档案不可被动投递'); continue; }
    if (used.has(hit.key)) { block('已由其他通道投递'); continue; }
    if (cooled.has(hit.key)) { block(`冷却中（剩余${cooldownRemaining[hit.key] ?? quota.greenLightCooldownTurns ?? 2}轮）`); continue; }
    if (!hasRoom(hit.ref)) { block('达到分域上限'); continue; }
    const reason = observed ? `虚拟蓝灯扫描${hit.floor == null ? '近期消息' : `第${hit.floor}楼`}命中「${hit.term}」` : '';
    const monsterRenderer = renderMonster || (typeof policy.render === 'function' ? policy.render : null);
    if (policy.renderer === 'monster' && monsterRenderer && policy.receiptSlot === 'creature') {
      const line=monsterRenderer(hit.entry, hit.ref);
      if (!line) { block('魔物条目未生成可投递文本'); continue; }
      if (passiveCost({ active: [], passive, resources: resourceLines }, passiveAnchor, [...creatureLines, line]) > passiveBudget) {
        block('Token预算截断'); continue;
      }
      deliver?.(hit.entry, hit.ref, 'green_light', reason, line, policy.receiptSlot || 'creature');
      creatureLines.push(line); used.add(hit.key); charge(hit.ref); greenLightKeys.push(hit.key);
      receipts.push({key:hit.key,ref:hit.ref,kind:'passive',slotId:policy.receiptSlot || 'creature'});
      continue;
    }
    const projected = project(hit);
    if (!projected) { block('条目不可投递'); continue; }
    const card = hit.ref.subkind === 'plant' ? plantDisclosure(hit.entry, hit.ref, projected, true) : projected;
    const nextAnchor = passiveAnchor || card.occultRelevant;
    const slotId = policy.renderer === 'monster' && policy.receiptSlot === 'creature' ? 'material' : policy.receiptSlot;
    const line = routed(w3CardLines(card), slotId);
    if (passiveCost({ passive: [...passive, line], resources: resourceLines }, nextAnchor) > passiveBudget) { block('Token预算截断'); continue; }
    deliver?.(card, card.ref, 'green_light', reason, line.text ?? line, slotId);
    passive.push(line); passiveAnchor = nextAnchor; used.add(card.key); charge(card.ref); greenLightKeys.push(card.key);
    receipts.push({key:card.key,ref:card.ref,kind:'passive',slotId});
  }
  anchor ||= passiveAnchor;
  const { text, creatureText, creatureTextRaw, sharedRule, slotTexts, material } = render({ active, passive, resources: resourceLines }, anchor, creatureLines);
  const auditResult = observed ? { audit: observed } : {};
  if (!text) return w3Freeze({ ...empty(), receipts, deliveredCueKeys, deliveredCueRefs, resourceKeys, guaranteedKeys, greenLightKeys, creatureLines, creatureText, creatureTextRaw, slotTexts, ...auditResult });
  // The legacy breakdown describes the material wire only.
  const materialActive = material.active, materialPassive = material.passive, materialResources = material.resources;
  // Charge scaffolding once. Cumulative estimates telescope exactly to the actual assembled slot.
  const parts = { greenLight: materialPassive.join('\n'), resources: [...ecology, ...materialResources].join('\n'), occultAnchor: text.includes(W3_OCCULT_ANCHOR) ? W3_OCCULT_ANCHOR : '', requestedCue: materialActive.join('\n') };
  if (sharedRule && [...ecology, ...materialPassive].some(line => line.includes(BOOKS_INFO_LOCKED_SECTION_TEXT))) parts.greenLight += `\n${BOOKS_INFO_RULE_TEXT}`;
  if (materialActive.length) parts.requestedCue += `\n${W3_STORY_DIRECTIVE}`;
  if (text.includes(W3_PASSIVE_BOUNDARY)) parts[materialPassive.length ? 'greenLight' : materialResources.length ? 'resources' : 'occultAnchor'] += `\n${W3_PASSIVE_BOUNDARY}`;
  const overheadOwner = materialPassive.length ? 'greenLight' : (materialResources.length || ecology.length) ? 'resources' : materialActive.length ? 'requestedCue' : 'occultAnchor';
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
  return w3Freeze({ text, tokens, deliveredCueKeys, deliveredCueRefs, greenLightKeys, resourceKeys, guaranteedKeys, receipts, creatureLines, creatureText, creatureTextRaw, slotTexts, breakdown, ...auditResult });
}

// Resolve membership and cooldown at the turn boundary; absent/disabled providers
// cannot authorize cues, even if a prepared queue or an old floor mentions them.
function runVirtualGreenLightTurn({ catalogRows, history = [], config = {}, registry, metadata, ...args }) {
  const turns = config.greenLightCooldownTurns ?? 2;
  const recent = turns > 0 ? history.filter(row => row.generated !== false).slice(-turns) : [];
  const cooldown = recent.flatMap((row, index) => {
    const keys = [...(row.wake?.passiveKeys || []), ...Object.values(row.domains || {}).flatMap(domain => domain?.wake?.passiveKeys || [])];
    return [...new Set(keys)].map(key => [key, turns - (recent.length - 1 - index)]);
  });
  return buildWorldMaterialsPrompt({ ...args, registry,
    index: buildVirtualGreenLightIndex(catalogRows, { allowAliases: config.greenLightAllowAliases, registry, metadata }),
    quota: config, cooldownKeys: cooldown.map(([key]) => key),
    cooldownRemaining: args.audit ? Object.fromEntries(cooldown) : {},
    passiveBudget: config.greenLightTokenBudget ?? 800, activeBudget: Math.max(600, config.greenLightTokenBudget ?? 800) });
}

module.exports = { runVirtualGreenLightTurn, buildVirtualGreenLightIndex, matchVirtualGreenLight, buildWorldMaterialsPrompt,
  createVglRegistry, registerVglDomain, unregisterVglDomain, listVglDomains,
  projectW3Narrative, w3NarrativeOnly, w3EntryRef, w3RefKey, w3NarrativeWindow, W3_CUE_VAR,
  readNextTurnCues, queueNextTurnCue, prepareNextTurnCues, prepareNextTurnCuesPatch, ackNextTurnCues };
