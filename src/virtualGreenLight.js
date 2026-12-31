const { LORE_IMAGE_BLOCK_RE } = require('./catalog/creatureEcologyCatalog');
const { getLoreAuthorSource } = require('./loreScanner');
const { readVisibleDossierText } = require('./dossierParser');
const { BOOK_POOL_VGL } = require('./bookPool');
const { BOOKS_INFO_RULE_TEXT, BOOKS_INFO_LOCKED_TITLES_MARKER, disclosureFragmentTitle,
  hasDisclosureLockedSections, formatDisclosureFragmentLines, ecologyPublicFeature, creaturePublicHabitat } = require('./creatures');

const W3_CUE_VAR = 'astaria_next_turn_cues_v1';
const W3_MATERIALS_HEADER = '[风物与设定参考 · 按需唤醒]';
const W3_OCCULT_ANCHOR = '[超凡材料体系准则] 神秘学材料须遵循灵性活性保存、相性共鸣与调配禁忌；未经处理的生材不可直接吞服，高阶超凡特性受环境魔力潮汐与容器材质制约。';
const W3_PASSIVE_BOUNDARY = '引用边界：未在场仅作谈资、见闻或库存，勿违背时令地貌凭空刷新。';
const W3_STORY_DIRECTIVE = '[玩家指定引入线索] 顺剧情自然引入，勿生硬罗列。';
const W3_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', plant: '植物', material: '材料' });
const VGL_DEFAULT_DOMAINS = Object.freeze({
  book: BOOK_POOL_VGL,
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
const W3_OCCULT_LABEL = /^(?:性质与神秘学定性|神秘学定性)$/;
const W3_OCCULT_CLAUSE = /神秘学|七曜|星曜|超凡|灵性|魔力|魔法|魔晶|魔导|魔药|仪式|占星|相性|诅咒|祈愿|神明|禁忌|赐福|附魔|炼金|法术|施法|属性塑能/;
const W3_RULE_CLAUSE = /(?:^|[\s\[【（(；;])(?:影响|三维(?:约束|偏好)?|五槽|关联趋势|硬?门控|安全度|跨槽(?:改写|余波)|稀有权重|(?:出现|触发)条件|出现日期|星期|时刻|出现时间|现象组|天色前提|生态族|参数|数值区间|规则节|作者注|隐藏(?:弱点|能力|掉落)|系统指令)\s*[:：]|\b(?:weather|phenology|creature|plant|material|custom)-rules\b|\[\s*[-+]?\d+(?:\.\d+)?\s*[,，]\s*[-+]?\d+(?:\.\d+)?\s*\]|[↑↓]\s*\d|\[必现\]/i;
const W3_SECRET_CLAUSE = /弱点|隐(?:藏|蔽).{0,8}(?:能力|材料|掉落)|(?:掉落物|掉落材料|材料价值|作者注|编辑注)\s*[:：]/;
const W3_FOOTNOTE = /^(?:无|暂无|无固定|不限|未知|N\/A)$/i;
const W3_OCCULT_INTENT = /神秘学|(?:调[配制]|炼制|熬制|配制|提纯|研究|制作|处理|分析|实验).{0,9}(?:魔药|灵性|超凡材料|魔力材料|炼金|试剂)|(?:魔药|灵性|超凡材料|魔力材料|炼金|仪式|占星).{0,9}(?:调[配制]|炼制|熬制|配制|提纯|处理|准备|研究|制作|分析|实验|举行)|举行仪式|仪式准备|魔药调配|灵性提纯/;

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
  return [...new Set([value.stableId, value.entryId, value.id, value.codexId, value.w3Id, value.name]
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
  return w3Scalar(plain).trim();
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
  const members = new Map(), terms = new Map(), rankedTerms = new Map();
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
    // A topical term can have many owners. Keep it out of the unique-alias
    // table, including raw worldbook secondary keys and container keywords.
    const policy = w3DomainMetadata(registry, ref.domain, ref.subkind);
    if (policy.rankWake) {
      const direct = new Set([name, ...(allowAliases ? w3Array(entry.aliases).map(w3Word) : [])]);
      const allowRelated = allowAliases && !entry.directMentionOnly && !entry.admission?.directMentionOnly && entry.infoTier !== '失传';
      const related = allowRelated ? w3Array(entry.relatedTerms).map(w3Word) : [];
      for (const term of new Set([...direct, ...related])) {
        if (!w3TermAllowed(term)) continue;
        if (!rankedTerms.has(term)) rankedTerms.set(term, []);
        rankedTerms.get(term).push(Object.freeze({ ...member, exact: direct.has(term) }));
      }
      continue;
    }
    add(name, member, true);
    if (allowAliases) for (const alias of w3ApprovedAliases(entry, approvedAliases)) if (name !== alias) add(alias, member, false);
  }
  for (const [term,hits] of terms) {
    const names=hits.filter(hit=>hit.exact);
    if(names.length)terms.set(term,Object.freeze(names));
    else if(hits.length!==1)terms.delete(term);
    else Object.freeze(hits);
  }
  for (const rows of rankedTerms.values()) Object.freeze(rows);
  const ordered = Object.freeze([...new Set([...terms.keys(), ...rankedTerms.keys()])].sort((a, b) => b.length - a.length || w3Cmp(a, b)));
  return Object.freeze({ scanRevision, terms: ordered, getTerm: word => terms.get(w3Word(word)) || [],
    getRankedTerm: word => rankedTerms.get(w3Word(word)) || [], getEntry: ref => members.get(w3RefKey(ref, registry)) || null,
    getDomainMetadata: (domain, subkind) => w3DomainMetadata(registry, domain, subkind) });
}
function w3ResolveGreenLightTerm(index, term, { domain, subkind, occultEnabled = false } = {}) {
  const hits = (index?.getTerm(term) || []).filter(hit => (!domain || hit.ref.domain === domain) && (!subkind || hit.ref.subkind === subkind) && w3EntryUsable(hit.entry, occultEnabled));
  const exact = hits.filter(hit => hit.exact);
  const choices = exact.length ? exact : hits;
  return { hit: choices.length === 1 ? choices[0] : null, ambiguous: choices.length > 1 };
}
function w3MatchRank(a, b) { return Number(b.exact) - Number(a.exact) || b.term.length - a.term.length || a.start - b.start || w3Cmp(a.key, b.key); }
function w3GreenLightHits(index, text, occultEnabled, options) {
  const source = w3Word(text), matches = [];
  if (!source || !index) return matches;
  for (const term of index.terms) {
    const { hit, ambiguous } = w3ResolveGreenLightTerm(index, term, { occultEnabled });
    const ranked = index.getRankedTerm?.(term) || [];
    if (!hit && !ambiguous && !ranked.length) continue;
    let start = source.indexOf(term);
    while (start !== -1) {
      const end = start + term.length;
      if (!(/[a-z0-9]/i.test(term[0]) && /[a-z0-9]/i.test(source[start - 1] || ''))
        && !(/[a-z0-9]/i.test(term[term.length - 1]) && /[a-z0-9]/i.test(source[end] || ''))) {
        if (hit || ambiguous) matches.push({ ...hit, key: hit?.key || '', term, start, end, ambiguous });
        for (const row of ranked) {
          if (!w3EntryUsable(row.entry, occultEnabled)) continue;
          const rank = index.getDomainMetadata(row.ref.domain, row.ref.subkind).rankWake(row.entry, row.exact, options);
          if (rank) matches.push({ ...row, rank, term, start, end });
        }
      }
      start = source.indexOf(term, start + 1);
    }
  }
  // Full proper names own contained shorter hits; a conflicting longer term is not permission
  // to silently resolve a shorter alias lying inside that ambiguous term.
  const accepted = [];
  for (const hit of matches.sort((a, b) => b.term.length - a.term.length || w3MatchRank(a, b))) {
    if (accepted.some(other => hit.start < other.end && other.start < hit.end
      && !(hit.rank && other.rank && hit.term === other.term && hit.exact === other.exact))) continue;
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
  const ranked = new Map();
  for (const [source, text, floor] of texts) {
    for (const hit of w3GreenLightHits(index, text, occultEnabled, options)) {
      if (seen.has(hit.key)) continue;
      const row = Object.freeze({ ...hit, source, ...(options.audit && { floor: floor ?? null }) });
      if (hit.rank) {
        const prior = ranked.get(hit.key);
        if (prior && (prior.exact || !hit.exact)) continue;
        if (!prior) hits.push(row);
        ranked.set(hit.key, row);
      } else {
        seen.add(hit.key);
        hits.push(row);
      }
    }
  }
  // Rank across the entire scan window, without moving other domains' positions.
  const sorted = [...ranked.values()].sort((a, b) => Number(b.exact) - Number(a.exact) || b.rank.score - a.rank.score);
  let cursor = 0;
  return hits.slice(0, max).map(hit => hit.rank ? sorted[cursor++] : hit);
}

function w3Scalar(value, max) {
  if (typeof value !== 'string' || !value || W3_FOOTNOTE.test(value.trim())) return '';
  if (/[<>]|https?:\/\/|&(?:lt|gt|#0*60|#x0*3c);|\{\{/i.test(value) || W3_RULE_CLAUSE.test(value) || W3_SECRET_CLAUSE.test(value)) return '';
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
function w3PublicProse(value, max, occultEnabled = false, { usages = false, allowConditionalHook = false, occultNotes } = {}) {
  if (typeof value !== 'string') return '';
  const lines = value.replace(LORE_IMAGE_BLOCK_RE, '').replace(/<!--[\s\S]*?(?:-->|$)|<%[\s\S]*?(?:%>|$)/g, '\n').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim().replace(/^[-*]\s+/, '');
    const field = /^([^\s:：]{1,24})\s*[:：]\s*/.exec(line);
    if (field && W3_OCCULT_LABEL.test(field[1])) {
      // Only the named dossier field is gated, including any indented continuation.
      const indent = lines[i].search(/\S/);
      const body = [line.slice(field[0].length)];
      while (i + 1 < lines.length && (!lines[i + 1].trim() || lines[i + 1].search(/\S/) > indent)) {
        body.push(lines[++i].trim());
      }
      if (occultEnabled) {
        const note = w3PublicProse(body.join('\n'), max, false, { usages: true });
        if (note && occultNotes) occultNotes.add(note);
        else if (note && !out.includes(`性质与神秘学定性: ${note}`)) out.push(`性质与神秘学定性: ${note}`);
      }
      continue;
    }
    if (W3_RULE_CLAUSE.test(line) || W3_SECRET_CLAUSE.test(line)) continue;
    if (field) {
      if (!usages) continue;
      line = line.slice(field[0].length);
    }
    for (let sentence of line.split(/(?<=[。！？!?])|[；;]/)) {
      sentence = sentence.trim();
      if (!allowConditionalHook && /^在.{1,24}[:：]/.test(sentence)) continue;
      const safe = w3Scalar(sentence, max);
      if (safe && !out.includes(safe)) out.push(safe);
    }
  }
  return w3Cap(out.join('；').replace(/([。！？!?])；/gu, '$1'), max);
}
function w3OccultPropertyText(entry) {
  return w3PublicProse(w3Field(entry, '性质与神秘学定性', '神秘学定性') || entry.occultProperty, undefined, false, { usages: true });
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
  const prose = body.replace(LORE_IMAGE_BLOCK_RE, '').split(/\r?\n/).filter(line => {
    const text = line.trim();
    if (!text) return false;
    const label = /^([^\s:：]{1,24})\s*[:：]/.exec(text)?.[1];
    return !label || !/^(?:影响|三维|五槽|关联趋势|门控|安全度|稀有权重|出现条件|触发条件|出现日期|星期|时刻|出现时间|现象组|天色前提|生态族|参数|数值区间|规则节|作者注|隐藏弱点|隐藏能力|隐藏掉落|系统指令|材料分类|植物分类|天象分类|现象分类|品质与层级|生命层级|栖息地貌|出现地貌|出现大区|出现子区|出现城市\/区域)$/.test(label);
  }).join('\n');
  return w3PublicProse(prose, undefined, false);
}
function projectW3Narrative(entry, { domain, subkind, occultEnabled = false, unlocked = false, litKeys = [], revealSource = false, registry } = {}) {
  const ref = w3EntryRef(entry, domain, subkind, registry);
  if (!ref || !w3EntryUsable(entry, occultEnabled)) return null;
  const name = w3Scalar(entry.name);
  if (!name) return null;
  const kind = ref.subkind || ref.domain;
  const rawClass = w3Field(entry, '生物分类', '材料分类', '植物分类', '天象分类', '现象归卷', '现象分类') || entry.classification || entry.category;
  const category = w3Scalar(rawClass) || '未明';
  const monster = kind === 'monster';
  const grade = w3Scalar(w3Field(entry, '生命层级', '品质与层级', '天象层级', '气象层级', '灾厄等级', '现象烈度') || entry.grade) || '未明';
  // This projection is for lookup/cues. Passive monster matches use renderMonster and their own budget.
  const lit = new Set(litKeys);
  const geo = monster && unlocked ? w3FragmentText(entry, lit, 'habitat', occultEnabled, undefined)
    : monster ? w3PublicProse(creaturePublicHabitat(entry.fields || {}), 48, occultEnabled)
      : w3Geometry(entry, occultEnabled);
  const domainLabel = (ref.domain === 'weather' && entry.subkind === 'disaster' ? '灾厄' : w3DomainMetadata(registry, ref.domain, ref.subkind).label || W3_DOMAIN_LABELS[kind] || ref.domain);
  const hasMonsterMetaFrag = fragKey => w3Array(entry.fragments).some(row => row?.key === fragKey);
  const base = { ref, key: w3RefKey(ref, registry), domainLabel, name, nameUnlocked: Boolean(unlocked),
    grade: monster && unlocked && hasMonsterMetaFrag('lifeLevel') && !lit.has('lifeLevel') ? '未明' : grade,
    category: monster && unlocked && hasMonsterMetaFrag('classification') && !lit.has('classification') ? '未明' : category,
    geoBrief: geo || '未明', season: !monster||unlocked?w3SeasonBrief(entry):'' };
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
  const resourceKind = kind === 'material' || kind === 'plant';
  const occultNotes = resourceKind ? new Set() : undefined;
  if (occultEnabled && occultNotes) {
    const note = w3OccultPropertyText(entry);
    if (note) occultNotes.add(note);
  }
  const appearance = w3PublicProse(physicalText, undefined, occultEnabled, { occultNotes });
  const usage = [...new Set(usageTexts.map(value => w3PublicProse(value, undefined, occultEnabled, { usages: true, occultNotes })).filter(value => value && value !== appearance))].join('；');
  const source = revealSource ? w3Scalar(w3Field(entry, '来源生物', '来源植物', '关联来源')) : '';
  const occultProperty = occultNotes ? [...occultNotes].join('；') : '';
  // The flavor lexicon selects an optional anchor; it never controls prose visibility.
  const occultRelevant = occultEnabled && resourceKind && (w3OccultExclusive(entry) || entry.w3?.occultRelevant === true
    || Boolean(occultProperty) || W3_OCCULT_CLAUSE.test([category, appearance, usage, source].join(' ')));
  return w3Freeze({ ...base, appearance, usage, source, ...(occultProperty && { occultProperty }), occultRelevant });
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
  if (card.publicRumor) {
    const lines = [
      `- 【${card.domainLabel}｜${card.name}】（品级:${card.grade}${season}｜${state}）`,
      `公开传闻: ${card.publicRumor}（未在场仅作耳闻，勿编造未知项）`
    ];
    if (card.lockedTitles?.length) {
      lines.push(`- ${BOOKS_INFO_LOCKED_TITLES_MARKER}（未知=???）：${card.lockedTitles.join(' / ')}`);
    }
    return lines.join('\n');
  }
  const first = `- 【${card.domainLabel}｜${card.name}】（品级:${card.grade}｜分类:${card.category}｜常规产地:${card.geoBrief}${season}｜${state}）`;
  if (card.disclosureLines) return [first, ...card.disclosureLines].join('\n');
  const source = card.source ? `\n  关联来源: ${card.source}` : '';
  const lines = [first];
  if (card.appearance) lines.push(`  性状与表征: ${card.appearance}`);
  if (card.usage) lines.push(`  机制与用途: ${card.usage}`);
  if (card.occultProperty) lines.push(`  性质与神秘学定性: ${card.occultProperty}`);
  if (source) lines.push(source.trimStart());
  return lines.join('\n');
}
function w3PromptText({ active, passive, resources, anchor, ecology = [], sharedRule = true }) {
  if (!active.length && !passive.length && !resources.length && !anchor && !ecology.length) return '';
  return ['<world_materials>', ...(anchor ? [W3_OCCULT_ANCHOR] : []), W3_MATERIALS_HEADER,
    ...ecology, ...active, ...passive, ...resources, ...(passive.length || resources.length || (anchor && !active.length) ? [W3_PASSIVE_BOUNDARY] : []),
    ...(sharedRule && [...ecology, ...active, ...passive].some(hasDisclosureLockedSections) ? [BOOKS_INFO_RULE_TEXT] : []),
    ...(active.length ? [W3_STORY_DIRECTIVE] : []), '</world_materials>'].join('\n');
}
function w3CueCatalog(catalogs, domain) {
  const catalog = catalogs?.[domain];
  return Array.isArray(catalog) ? catalog : catalog?.all || [];
}
function w3FindCueEntry(catalogs, cue, registry) {
  const domain = cue?.domain, subkind = cue?.subkind;
  if (w3DomainMetadata(registry, domain, subkind)?.manualCue === false) return null;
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
  const reason=w3Scalar(source);
  if(!reason||!card.appearance)return '';
  return `- 受「${reason}」影响，【${card.domainLabel}｜${card.name}】在场可见：${card.appearance.replace(/[。；]$/,'')}。仅环境风物，未采集不入包。`;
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
  renderCreatureSlot, plantNear = [], plantFar = '', ambientText = '',
  audit = false, cooldownRemaining = {}, inspection, ...window } = {}) {
  const empty = () => w3Freeze({ text: '', tokens: 0, deliveredCueKeys: [], greenLightKeys: [], resourceKeys: [], guaranteedKeys: [], receipts:[], creatureLines:[],
    breakdown: Object.fromEntries(['greenLight', 'resources', 'occultAnchor', 'requestedCue'].map(k => [k, { chars: 0, tokens: 0 }])) });
  if (pureChassis || typeof estimateTokens !== 'function') return empty();
  if (index?.getDomainMetadata) registry = { getVglDomain: index.getDomainMetadata };
  const normOccupied = [...occupied].map(ref => typeof ref === 'string' ? ref : w3RefKey(ref, registry));
  const used = new Set(normOccupied);
  const cooled = new Set(cooldownKeys);
  const counts = Object.create(null);
  const rejected = inspection && Object.create(null);
  const totalCap = quota.greenLightMaxTotal ?? 4;
  const domainPolicy = ref => w3DomainMetadata(registry, ref.domain, ref.subkind);
  const category = ref => domainPolicy(ref).quotaBucket || ref.domain;
  const capFor = ref => { const policy = domainPolicy(ref); return Math.min(policy.hardCap ?? Infinity, quota[policy.capKey] ?? policy.cap ?? Infinity); };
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
    const isOccultFragment = fragment => ['occult', 'occultProperty'].includes(fragment.key) || W3_OCCULT_LABEL.test(fragment.label);
    const occultFragments = (entry.fragments || []).filter(isOccultFragment);
    const litOccultFragments = occultEnabled ? occultFragments.filter(fragment => lit.has(fragment.key)) : [];
    const canReadOccult = occultEnabled && (!occultFragments.length || litOccultFragments.length > 0);
    const litOccultProperty = occultEnabled && !occultFragments.length
      && ['occult', 'occultProperty', '性质与神秘学定性'].some(key => lit.has(key)) ? w3OccultPropertyText(entry) : '';
    const openableFragments = (entry.fragments || []).filter(fragment => !isOccultFragment(fragment));
    const publicRumor = () => w3PublicProse(ecologyPublicFeature(entry), 66, false);
    if (passive && !litOccultProperty && !litOccultFragments.length && !openableFragments.some(fragment => lit.has(fragment.key))) {
      const rumor = publicRumor() || '公开外观未详';
      const lockedTitles = openableFragments.map(disclosureFragmentTitle).filter(Boolean);
      return { ...card, appearanceUnlocked, publicRumor: rumor, lockedTitles, occultRelevant: occultEnabled && W3_OCCULT_CLAUSE.test(rumor) };
    }
    if (!entry.fragments?.length && !litOccultProperty) return card;
    const occultNotes = new Set(litOccultProperty ? [litOccultProperty] : []);
    const lines = formatDisclosureFragmentLines(openableFragments, access.litKeys,
      fragment => w3PublicProse(fragment.text, undefined, canReadOccult, { usages: true, occultNotes }) || '（无可引用正文）');
    for (const fragment of litOccultFragments) {
      const note = w3PublicProse(fragment.text, undefined, false, { usages: true });
      if (note) occultNotes.add(note);
    }
    if (occultNotes.size) lines.push(`性质与神秘学定性：${[...occultNotes].join('；')}`);
    // Passive blue-light delivery may mention the public silhouette, but must not
    // turn that mention into an appearance/fragment unlock.
    if (passive && !appearanceUnlocked) {
      const appearance = publicRumor();
      if (appearance) lines.unshift(`公开传闻: ${appearance}`);
    }
    return { ...card, appearanceUnlocked, disclosureLines: lines,
      occultRelevant: occultEnabled && W3_OCCULT_CLAUSE.test([card.category, ...lines].join(' ')) };
  };
  const monsterDisclosure = (entry, ref, card) => {
    const access = resolveNarrativeAccess?.(entry, ref) || {};
    const lit = new Set(access.litKeys);
    const isOccultFragment = fragment => ['occult', 'occultProperty'].includes(fragment.key) || W3_OCCULT_LABEL.test(fragment.label || '');
    const fragments = w3Array(entry.fragments).filter(item =>
      item && item.key !== 'period' && item.key !== 'weight'
      && item.key !== 'classification' && item.key !== 'lifeLevel'
      && (occultEnabled || !isOccultFragment(item))
    );
    const appearanceUnlocked = lit.has('appearance');
    const anyLit = fragments.some(fragment => lit.has(fragment.key));
    const lockedTitles = fragments.filter(fragment => !lit.has(fragment.key)).map(disclosureFragmentTitle).filter(Boolean);
    const rumor = () => w3PublicProse(ecologyPublicFeature(entry), 80, false) || w3PublicProse(String(entry.summary || ''), 80, false);
    if (!anyLit) {
      const publicText = rumor();
      if (!publicText && !lockedTitles.length) return { ...card, appearanceUnlocked };
      return {
        ...card,
        appearanceUnlocked,
        publicRumor: publicText || '仅知其名，具体体貌与习性未详',
        lockedTitles,
        occultRelevant: Boolean(publicText && occultEnabled && W3_OCCULT_CLAUSE.test(publicText))
      };
    }
    const occultNotes = new Set();
    const lines = [];
    for (const fragment of fragments) {
      if (!lit.has(fragment.key)) continue;
      if (isOccultFragment(fragment)) {
        const note = w3PublicProse(fragment.text ?? fragment.value ?? '', undefined, false, { usages: true });
        if (note) occultNotes.add(note);
        continue;
      }
      const prose = w3PublicProse(fragment.text ?? fragment.value ?? '', undefined, occultEnabled, { usages: true, occultNotes });
      const title = disclosureFragmentTitle(fragment);
      const itemPrefix = fragment.name ? `[${w3Scalar(fragment.name)}] ` : '';
      if (prose) lines.push(`  ${title}：${itemPrefix}${prose}`);
    }
    if (occultEnabled && occultNotes.size) lines.push(`  性质与神秘学定性：${[...occultNotes].join('；')}`);
    if (!appearanceUnlocked) {
      const publicText = rumor();
      if (publicText) lines.unshift(`  公开传闻: ${publicText}`);
    }
    if (lockedTitles.length) {
      lines.push(`  - ${BOOKS_INFO_LOCKED_TITLES_MARKER}（未知=???）：${lockedTitles.join(' / ')}`);
    }
    return {
      ...card,
      appearanceUnlocked,
      lockedTitles,
      disclosureLines: lines,
      occultRelevant: occultEnabled && W3_OCCULT_CLAUSE.test([card.category, ...lines].join(' '))
    };
  };
  const ecology = [plantFar, ...plantNear.flatMap(entry => {
    const ref = w3EntryRef(entry, 'creature', 'plant');
    const card = project({ entry, ref });
    return card ? [`[植物近距观察 · 已观察外观与生长形态]\n${w3CardLines(plantDisclosure(entry, ref, card, false))}`] : [];
  })].filter(Boolean);
  const creatureSlot = renderCreatureSlot || (lines => [...lines, ...(lines.some(hasDisclosureLockedSections) ? [BOOKS_INFO_RULE_TEXT] : [])].join('\n'));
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
    const extra = [...groups].filter(([id]) => id !== 'material');
    const slotTexts = Object.fromEntries(extra.map(([id, parts]) =>
      [id, registry?.getVglDomain(id)?.wrapPassive?.(parts.passive) ?? w3PromptText({ ...parts, anchor: nextAnchor })]));
    const anchorOnMaterial = nextAnchor && (Object.values(material).some(rows => rows.length)
      || extra.every(([id]) => registry?.getVglDomain(id)?.wrapPassive));
    const text = w3PromptText({ ...material, anchor: anchorOnMaterial, ecology: ecologyRows, sharedRule });
    return { creatureText, creatureTextRaw, sharedRule, material, text, slotTexts };
  };
  let anchor = false;
  const slotCost = ({ text, creatureText, slotTexts }) => [text, creatureText, ...Object.values(slotTexts)].reduce((n, s) => n + (s ? estimateTokens(s) : 0), 0);
  const cost = (list, nextAnchor) => slotCost(render(list, nextAnchor, [], [], ''));
  // Guaranteed scene resources take precedence over a cue for the same species.
  const resourceRows = w3ResourceLines(resources, { occultEnabled, registry }, used, skip);
  const sceneKeys = new Set(resourceRows.filter(row => row.guaranteed).map(row => row.card.key));
  let activeCost = 0;
  for (const cue of w3Array(cues)) {
    const member = index?.getEntry(cue);
    if (member && domainPolicy(member.ref).manualCue === false) continue;
    const rawCard = project(member);
    if (!rawCard || used.has(rawCard.key) || sceneKeys.has(rawCard.key)) {
      skip?.(member?.entry, member?.ref || cue, !occultEnabled && w3OccultExclusive(member?.entry) ? '神秘学开关关闭' : '条目不可投递或已由其他通道占用');
      continue;
    }
    const card = rawCard.ref.subkind === 'monster'
      ? monsterDisclosure(member.entry, member.ref, rawCard)
      : (rawCard.ref.subkind === 'plant' && typeof resolveNarrativeAccess === 'function'
        ? plantDisclosure(member.entry, member.ref, rawCard, true)
        : rawCard);
    const nextAnchor = anchor || intent || card.occultRelevant;
    const hasQuestion = Boolean(w3SafeCueText(cue.question) || w3SafeCueText(cue.directive));
    const silentMonsterQuestion = card.ref.subkind === 'monster' && hasQuestion;
    const hasCueContent = Boolean(card.publicRumor || card.disclosureLines?.length || card.appearance || card.usage || card.source || card.occultProperty);
    if (!hasCueContent && !silentMonsterQuestion) {
      skip?.(member?.entry, member?.ref || cue, '无有效正文描述');
      continue;
    }
    const line = w3CardLines(card);
    const policy = domainPolicy(card.ref);
    const cueSlot = policy.cueSlot || (policy.renderer === 'monster' ? 'material' : policy.receiptSlot);
    const question = w3SafeCueText(cue.question), directive = w3SafeCueText(cue.directive);
    const unlockClause = hasDisclosureLockedSections(line)
      ? '若本轮在场亲眼验证了某未解锁小标题表现，应随文声明<books_info>解锁。'
      : '';
    const questionLine = question || directive
      ? `【玩家询问线索】仅依据上方条目回答，勿扩写未解锁内容。${unlockClause}${question ? `问题：${question}` : ''}${directive ? ` 引导要求：${directive}` : ''}`
      : '';
    const combined = questionLine ? `${line}\n${questionLine}` : line;
    const nextCost = cost({ active:[...active,routed(combined, cueSlot)], passive:[], resources:[] }, nextAnchor);
    if (nextCost > activeBudget) {
      skip?.(card, card.ref, '主动投递 Token预算截断');
      continue;
    }
    deliver?.(card, card.ref, questionLine ? 'silent_ask' : 'manual_cue',
      questionLine ? '玩家「问正文」静默提问排入' : '玩家「告诉正文」主动排入', combined, cueSlot);
    activeCost = nextCost;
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
    const block = reason => {
      if (rejected) {
        const key = typeof reason === 'string' && reason.startsWith('冷却中') ? '冷却中' : reason;
        if (typeof key === 'string') rejected[key] = (rejected[key] || 0) + 1;
      }
      if (clue) Object.assign(clue, { status: 'skipped', reason });
      skip?.(hit.entry, hit.ref, reason);
    };
    if (greenLightKeys.length >= totalCap) {
      if (!observed) {
        if (rejected) rejected['达到总上限'] = hits.length - hits.indexOf(hit);
        break;
      }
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
    const projected = policy.renderPassive ? hit : project(hit);
    if (!projected) { block('条目不可投递'); continue; }
    const card = hit.ref.subkind === 'plant' ? plantDisclosure(hit.entry, hit.ref, projected, true) : projected;
    const nextAnchor = passiveAnchor || Boolean(card.occultRelevant);
    const slotId = policy.renderer === 'monster' && policy.receiptSlot === 'creature' ? 'material' : policy.receiptSlot;
    // Price optional detail against the same assembled slots (including shared footers) as final admission.
    const fitsPassive = text => passiveCost({ passive: [...passive, routed(text, slotId)], resources: resourceLines }, nextAnchor) <= passiveBudget;
    const body = policy.renderPassive ? policy.renderPassive(hit, {
      fitsPassive,
      userText: current.userText,
      inventoryBookIds: window.inventoryBookIds,
      site: window.site,
      occultEnabled,
      scalar: w3Scalar,
      calendarState: window.calendarState,
      journalState: window.bookJournalState ?? window.journalState,
      inventoryItems: window.inventoryItems
    }) : w3CardLines(card);
    if (!body) { block('无有效正文描述'); continue; }
    const line = routed(body, slotId);
    if (!fitsPassive(body)) { block('Token预算截断'); continue; }
    deliver?.(hit.entry, card.ref, 'green_light', reason, line.text ?? line, slotId);
    passive.push(line); passiveAnchor = nextAnchor; used.add(card.key); charge(card.ref); greenLightKeys.push(card.key);
    receipts.push({key:card.key,ref:card.ref,kind:'passive',slotId});
  }
  anchor ||= passiveAnchor;
  const wire = render({ active, passive, resources: resourceLines }, anchor, creatureLines);
  const { creatureText, creatureTextRaw, sharedRule, slotTexts, material } = wire;
  if (inspection) {
    const limits = Object.create(null);
    for (const ref of [{domain:'creature', subkind:'monster'}, {domain:'creature', subkind:'plant'},
      {domain:'material'}, {domain:'book'}, {domain:'weather'}, {domain:'phenology'}]) {
      if (domainPolicy(ref)) limits[category(ref)] = capFor(ref);
    }
    inspection.wake = { counts, limits, totalCap, rejected, passiveBudget, activeBudget, activeCost,
      buckets: new Map(receipts.filter(r => r.kind !== 'cue').map(r => [r.key,category(r.ref)])),
      passiveCost: slotCost(wire) - baseline, proposed: greenLightKeys.length };
  }
  // Scene projection is not a discovery receipt. Attach it only after pricing every passive/cue candidate.
  const text = !ambientText ? wire.text : wire.text
    ? wire.text.replace('<world_materials>', () => `<world_materials>\n${ambientText}`)
    : `<world_materials>\n${ambientText}\n</world_materials>`;
  const auditResult = observed ? { audit: observed } : {};
  if (!text) return w3Freeze({ ...empty(), receipts, deliveredCueKeys, deliveredCueRefs, resourceKeys, guaranteedKeys, greenLightKeys, creatureLines, creatureText, creatureTextRaw, slotTexts, ...auditResult });
  // The legacy breakdown describes the material wire only.
  const materialActive = material.active, materialPassive = material.passive, materialResources = material.resources;
  // Charge scaffolding once. Cumulative estimates telescope exactly to the actual assembled slot.
  const parts = { greenLight: materialPassive.join('\n'), resources: [ambientText, ...ecology, ...materialResources].filter(Boolean).join('\n'), occultAnchor: text.includes(W3_OCCULT_ANCHOR) ? W3_OCCULT_ANCHOR : '', requestedCue: materialActive.join('\n') };
  if (sharedRule && [...ecology, ...materialActive, ...materialPassive].some(hasDisclosureLockedSections)) {
    const ruleOwner = [...ecology, ...materialPassive].some(hasDisclosureLockedSections) ? 'greenLight' : 'requestedCue';
    parts[ruleOwner] += `\n${BOOKS_INFO_RULE_TEXT}`;
  }
  if (materialActive.length) parts.requestedCue += `\n${W3_STORY_DIRECTIVE}`;
  if (text.includes(W3_PASSIVE_BOUNDARY)) parts[materialPassive.length ? 'greenLight' : materialResources.length ? 'resources' : 'occultAnchor'] += `\n${W3_PASSIVE_BOUNDARY}`;
  const overheadOwner = materialPassive.length ? 'greenLight' : (ambientText || materialResources.length || ecology.length) ? 'resources' : materialActive.length ? 'requestedCue' : 'occultAnchor';
  parts[overheadOwner] += `\n<world_materials>\n${wire.text ? W3_MATERIALS_HEADER + '\n' : ''}</world_materials>`;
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
function vglEffectiveCooldown(config = {}, frequency) {
  const multiplier = frequency?.greenLightFreqMult ?? 1;
  const turns = config.greenLightCooldownTurns ?? 2;
  return multiplier > 0 ? Math.round(turns / multiplier) : null;
}

function runVirtualGreenLightTurn({ catalogRows, history = [], config = {}, frequency, registry, metadata, ...args }) {
  const turns = vglEffectiveCooldown(config, frequency);
  const recent = turns > 0 ? history.filter(row => row.generated !== false).slice(-turns) : [];
  const cooldown = recent.flatMap((row, index) => {
    const keys = [...(row.wake?.passiveKeys || []), ...Object.values(row.domains || {}).flatMap(domain => domain?.wake?.passiveKeys || [])];
    return [...new Set(keys)].map(key => [key, turns - (recent.length - 1 - index)]);
  });
  return buildWorldMaterialsPrompt({ ...args, registry,
    index: buildVirtualGreenLightIndex(catalogRows, { allowAliases: config.greenLightAllowAliases, registry, metadata }),
    // Zero silences passive hits only. Cues, on-site resources and their budgets are unchanged.
    quota: turns === null ? { ...config, greenLightMaxTotal: 0 } : config, cooldownKeys: cooldown.map(([key]) => key),
    cooldownRemaining: args.audit ? Object.fromEntries(cooldown) : {},
    passiveBudget: config.greenLightTokenBudget ?? 800, activeBudget: Math.max(600, config.greenLightTokenBudget ?? 800) });
}

function vglDescriptorMetadata(descriptors) {
  return Object.fromEntries(descriptors.filter(spec => spec.vglDomain).map(spec => [spec.id, spec.vglDomain]));
}

module.exports = { vglEffectiveCooldown, vglDescriptorMetadata, runVirtualGreenLightTurn, buildVirtualGreenLightIndex, matchVirtualGreenLight, buildWorldMaterialsPrompt,
  createVglRegistry, registerVglDomain, unregisterVglDomain, listVglDomains,
  projectW3Narrative, w3NarrativeOnly, w3EntryRef, w3RefKey, W3_CUE_VAR,
  readNextTurnCues, queueNextTurnCue, prepareNextTurnCues, prepareNextTurnCuesPatch, ackNextTurnCues };
