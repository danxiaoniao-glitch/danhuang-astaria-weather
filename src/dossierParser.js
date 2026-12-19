'use strict';

// Shared syntax-only parsing. Domain inference remains in loreScanner and the
// domain engines; these functions only normalize authored text and structure.
function stripWorkshopMeta(text) {
  return String(text ?? '').replace(/<%#[\s\S]*?%>/g, '').trim();
}

function maskWorkshopMeta(text) {
  return String(text ?? '').replace(/<%#[\s\S]*?%>/g, block => block.replace(/[^\r\n]/g, ' '));
}

function splitStorySections(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  let noteStart = -1;
  for (let index = 0; index < lines.length; index++) {
    if (/^\s*(?:旅行者手记|旅人手记|手记|故事)\s*[:：]/.test(lines[index])) {
      noteStart = index;
      break;
    }
  }
  return {
    publicLines: noteStart < 0 ? lines : lines.slice(0, noteStart),
    storyLines: noteStart < 0 ? [] : lines.slice(noteStart),
    storyStartLine: noteStart < 0 ? null : noteStart + 1
  };
}

function dossierParserIndent(line) {
  const match = /^(\s*)/.exec(String(line ?? ''));
  return match ? match[1].replace(/\t/g, '  ').length : 0;
}

function parseIndentedFields(text, options = {}) {
  const source = String(text ?? '');
  const lines = source.split(/\r?\n/);
  const defaultIndent = Number.isFinite(options.indent) ? options.indent : null;
  const roots = [];
  const children = [];
  const lineEntries = [];
  const warnings = [];
  let rootIndent = defaultIndent;
  let currentRoot = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) { lineEntries.push({ line: index + 1, raw: line, blank: true }); continue; }
    const indent = dossierParserIndent(line);
    const match = /^\s*([^:：]+?)\s*[:：]\s*(.*)$/.exec(line);
    if (!match) {
      if (currentRoot) currentRoot.value += `${currentRoot.value ? '\n' : ''}${line.trim()}`;
      lineEntries.push({ line: index + 1, raw: line, indent, continuation: true, parent: currentRoot?.key || null });
      continue;
    }
    const key = match[1].trim();
    const value = match[2].trim();
    if (rootIndent == null && indent <= 4) rootIndent = indent;
    if (indent === rootIndent || (rootIndent != null && indent < rootIndent)) {
      if (rootIndent != null && indent < rootIndent) {
        warnings.push({ code: 'indent-underflow', line: index + 1, indent, expected: rootIndent, key });
        rootIndent = indent;
      }
      currentRoot = { key, value, line: index + 1, indent, children: [] };
      roots.push(currentRoot);
      lineEntries.push({ line: index + 1, raw: line, indent, key, value, root: true, record: currentRoot });
    } else if (currentRoot && indent > currentRoot.indent) {
      const child = { key, value, line: index + 1, indent, parent: currentRoot.key };
      currentRoot.children.push(child);
      children.push(child);
      lineEntries.push({ line: index + 1, raw: line, indent, key, value, child: true, record: child });
    } else {
      warnings.push({ code: 'orphan-indentation', line: index + 1, indent, key });
      lineEntries.push({ line: index + 1, raw: line, indent, key, value, orphan: true });
    }
  }
  return { roots, children, lineEntries, warnings, lineCount: lines.length, source };
}

const DOSSIER_HIDDEN_TAG = /^(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|system|prompt|injection|hidden|script|style|details|summary|updatevariable|jsonpatch|tool(?:_call|_result)?|weather_current|weather_lore|world_materials|world_books|world_book_shop|book_shop_prompt|creature_ecology|memo_page_shown|char_info|stat_data|variable(?:s|_update)?|worldbook|internal)$/i;

// Scan boundaries before selecting gametxt. This deliberately prevents a gametxt
// nested inside analysis/thinking from becoming visible to any caller.
function readVisibleDossierText(text, preferGameText = true, { preserveDisclosureTags = false } = {}) {
  const source = String(text ?? '');
  if (!source) return '';
  const tokens = /<!--[\s\S]*?(?:-->|$)|<%[\s\S]*?(?:%>|$)|```[\s\S]*?(?:```|$)|<\/?([\w-]+)\b[^>]*(?:>|$)/g;
  const stack = [];
  let cursor = 0;
  let visible = '';
  let disclosure = null;
  for (const token of source.matchAll(tokens)) {
    if (!stack.length) visible += source.slice(cursor, token.index);
    cursor = token.index + token[0].length;
    const tag = token[1]?.toLowerCase();
    if (!tag) continue;
    if (DOSSIER_HIDDEN_TAG.test(tag.replace(/-/g, '_'))) {
      if (token[0].startsWith('</')) {
        if (stack[stack.length - 1] === tag) stack.pop();
      } else if (!token[0].endsWith('/>')) stack.push(tag);
      if (!stack.length) visible += ' ';
    } else if (!stack.length) {
      if (preserveDisclosureTags && (tag === 'world_appear' || tag === 'books_info' || tag === 'world_book_shelf' || tag === 'world_book_read')) {
        disclosure = token[0].startsWith('</') ? null : tag;
        visible += token[0];
      } else if (tag === 'gametxt') {
        disclosure = null;
        visible += token[0];
      } else if (!disclosure) visible += ' ';
      else if (tag === 'br') visible += '\n';
    }
  }
  if (!stack.length) visible += source.slice(cursor);
  if (!preferGameText) return visible.replace(/<\/?gametxt\b[^>]*>/gi, ' ').trim();
  const bodies = [...visible.matchAll(/<gametxt\b[^>]*>([\s\S]*?)<\/gametxt>/gi)];
  return (bodies.length ? bodies.map(match => match[1]).join('\n') : visible.replace(/<\/?gametxt\b[^>]*>/gi, ' ')).trim();
}

function stripNonNarrativeBlocks(text) {
  return readVisibleDossierText(text, false);
}

function readNarrativeStoryBody(rawText) {
  return readVisibleDossierText(rawText, true);
}

function extractNarrativeBodyForCodex(rawText) {
  return readNarrativeStoryBody(rawText)
    .replace(/(?:没有|未出现|并未|不是|不可能|不会出现|绝不会|禁止出现)[^。！？\n]{0,22}/g, ' ')
    .trim();
}

const DOSSIER_ITEM_STRIP_NOISE_RE = /<!--[\s\S]*?(?:-->|$)|<%[\s\S]*?(?:%>|$)|```[\s\S]*?(?:```|$)/g;
const DOSSIER_ITEM_ESCAPED_HIDDEN_RE = /&lt;(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|system|prompt|injection|hidden|script|style|details|summary|weather_current|weather_lore|world_materials|world_books|world_book_shop|book_shop_prompt|creature_ecology|memo_page_shown|char_info|task_info|action_info|scene_info|stat_data|worldbook|internal)\b[^&]*&gt;[\s\S]*?&lt;\/(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|system|prompt|injection|hidden|script|style|details|summary|weather_current|weather_lore|world_materials|world_books|world_book_shop|book_shop_prompt|creature_ecology|memo_page_shown|char_info|task_info|action_info|scene_info|stat_data|worldbook|internal)\s*&gt;/gi;
const DOSSIER_ITEM_HIDDEN_TAG = /^(?:recorder_thinking|thinking|thought|think|cot|reasoning|tp|system|prompt|injection|hidden|script|style|details|summary|tool(?:_call|_result)?|weather_current|weather_lore|world_materials|world_books|world_book_shop|book_shop_prompt|creature_ecology|memo_page_shown|char_info|task_info|action_info|scene_info|stat_data|worldbook|internal)$/i;
const DOSSIER_ITEM_MENU_HEADER_RE = /^(?:菜单|商品菜单|价目表|酒水单|货单|今日货单|新货单|在售商品|商品列表|商品清单|店铺货架|商店菜单)$/u;
const DOSSIER_ITEM_NON_RESOURCE_CARD_RE = /(?:唯一|普通|优良|稀有|史诗|传说|神话)(?:至(?:普通|优良|稀有|史诗|传说|神话))?\s*[·•|｜/／-]\s*(?:武器|防具|护甲|装备|饰品|技能|主动|被动|载具|资产|建筑|领地|法术|契约)|\b类型\s*[:：]\s*(?:武器|防具|护甲|装备|饰品|技能|主动|被动|载具|资产|建筑|领地)/u;
const DOSSIER_ITEM_RESOURCE_BADGE_RE = /(?:唯一|普通|优良|稀有|史诗|传说|神话)(?:至(?:普通|优良|稀有|史诗|传说|神话))?\s*[·•|｜/／-]\s*(?:材料|消耗品|道具|植物|草药|药材|矿石|素材|炼金素材|生物材料|元素材料|炼金|战利品|杂物|藏品|书籍|典籍)/u;
const DOSSIER_ITEM_STAT_NOISE_RE = /(?:伤害|检定|修正|先攻|属性|层级|回合|范围|面积|卧室|房间|集群|目标|基础DC|最终DC|威力|防御|闪避|经验|报酬|叙事技巧|电影剪辑)/u;

function normalizeAcquiredItemKey(raw) {
  let s = String(raw ?? '').normalize('NFKC').trim();
  if (!s) return '';
  s = s
    .replace(/^(?:【?(?:获得(?:物品|材料|道具|战利品)?|战利品|采集所得|物品名称|物品|名称)】?\s*[:：]\s*)/u, '')
    .replace(/^[《〈「『【\[("'“‘༺]+|[》〉」』】\]"'”’༻]+$/gu, '')
    .replace(/\s*[×xX✕✖*]\s*\d+(?:\s*(?:份|株|朵|片|枚|颗|块|瓶|支|根|丛|束|滴|克|两|斤|个|件|本|册|捆|包|袋|盒|箱|只|条))?\s*$/u, '')
    .replace(/\s*(?:（[^）]{1,18}）|\([^)]{1,18}\))\s*$/u, '')
    .replace(/\s*[×xX✕✖*]\s*\d+(?:\s*(?:份|株|朵|片|枚|颗|块|瓶|支|根|丛|束|滴|克|两|斤|个|件|本|册|捆|包|袋|盒|箱|只|条))?\s*$/u, '')
    .replace(/^[《〈「『【\[("'“‘༺]+|[》〉」』】\]"'”’༻]+$/gu, '')
    .replace(/[\u3000\s]+/g, ' ')
    .trim();
  if (!s || /^(?:无|空|暂无|空无|未知|none|null|undefined|\$__META_EXTENSIBLE__\$)$/iu.test(s)) return '';
  return s;
}

function dossierParserDecodeCardEntities(html) {
  return String(html ?? '')
    .replace(/&times;|&#215;|&#x0*d7;/gi, '×')
    .replace(/&middot;|&#183;|&#x0*b7;/gi, '·')
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function dossierParserHtmlToCardLines(html) {
  const decoded = dossierParserDecodeCardEntities(html)
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style>|$)/gi, '\n')
    .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script>|$)/gi, '\n')
    .replace(/<\/?(?:div|p|li|tr|h[1-6]|header|section|article|br|hr|table|thead|tbody|dl|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decoded
    .split(/\r?\n/)
    .map(line => line.replace(/[\u3000\t ]+/g, ' ').trim())
    .filter(Boolean);
}

function dossierParserExtractCardLines(lines, { fromExplicitItemTag = false } = {}) {
  if (!Array.isArray(lines) || !lines.length) return [];
  const headSample = lines.slice(0, 6);
  const fullText = lines.join(' | ');
  if (headSample.some(line => DOSSIER_ITEM_MENU_HEADER_RE.test(line))) return [];
  if (DOSSIER_ITEM_NON_RESOURCE_CARD_RE.test(fullText)) return [];
  if (fromExplicitItemTag && /(?:售价|单价|价格)\s*[:：]?\s*\d+\s*(?:Z|FP|金币|银币|铜币)/iu.test(fullText) && !/(?:获得|入包|入手|采得|摘得|拾得|存入)/u.test(fullText)) {
    const pricedLines = lines.filter(line => /\d+\s*(?:Z|FP|金币|银币|铜币)\b/iu.test(line));
    if (pricedLines.length >= 2) return [];
  }
  const results = [];
  const scanLimit = fromExplicitItemTag ? Math.min(lines.length, 8) : lines.length;
  for (let i = 0; i < scanLimit; i++) {
    const rawLine = lines[i];
    if (/\d+\s*(?:Z|FP|金币|银币|铜币)\s*(?:\/|每|$)/iu.test(rawLine)) continue;
    const strippedBadge = rawLine
      .replace(/\s+(?:唯一|普通|优良|稀有|史诗|传说|神话)(?:至(?:普通|优良|稀有|史诗|传说|神话))?\s*[·•|｜/／-]\s*\S+.*$/u, '')
      .trim();
    const qtyMatch = /^(?:【?(?:获得(?:物品|材料|道具|战利品)?|战利品|采集所得|物品名称|物品|名称)】?\s*[:：]?\s*)?([^\r\n|｜:：×xX✕✖*=+\d][^\r\n|｜:：×xX✕✖*=]{1,27}?)\s*[×xX✕✖*]\s*(\d+)(?:\s*(?:份|株|朵|片|枚|颗|块|瓶|支|根|丛|束|滴|克|两|斤|个|件|本|册|捆|包|袋|盒|箱|只|条))?$/u.exec(strippedBadge);
    if (qtyMatch && Number(qtyMatch[2]) > 0) {
      const candidate = normalizeAcquiredItemKey(qtyMatch[1]);
      if (!candidate || DOSSIER_ITEM_STAT_NOISE_RE.test(candidate)) continue;
      const nearby = lines.slice(i, i + 5).join(' | ');
      if (DOSSIER_ITEM_NON_RESOURCE_CARD_RE.test(nearby)) continue;
      if (fromExplicitItemTag || DOSSIER_ITEM_RESOURCE_BADGE_RE.test(nearby)) {
        results.push(candidate);
      }
    }
  }
  if (!results.length && fromExplicitItemTag) {
    const first = lines[0]
      .replace(/\s+(?:唯一|普通|优良|稀有|史诗|传说|神话)(?:至(?:普通|优良|稀有|史诗|传说|神话))?\s*[·•|｜/／-]\s*\S+.*$/u, '')
      .trim();
    const second = lines[1] || '';
    const hasSplitQty = /^[×xX✕✖*]\s*[1-9]\d*(?:\s*(?:份|株|朵|片|枚|颗|块|瓶|支|根|丛|束|滴|克|两|斤|个|件|本|册))?$/u.test(second);
    const hasBadgeOrSchema = hasSplitQty
      || DOSSIER_ITEM_RESOURCE_BADGE_RE.test(lines.slice(0, 5).join(' | '))
      || /^(?:品质|类型)\s*[:：]/u.test(second);
    if (hasBadgeOrSchema && !/[:：|｜=<>。！？]/u.test(first)) {
      const candidate = normalizeAcquiredItemKey(first);
      if (candidate && Array.from(candidate).length <= 24 && !DOSSIER_ITEM_STAT_NOISE_RE.test(candidate)
        && !/^(?:唯一|普通|优良|稀有|史诗|传说|神话|材料|消耗品|道具|植物|草药|炼金|物品详情|物品信息|获得物品)$/u.test(candidate)) {
        results.push(candidate);
      }
    }
  }
  return results;
}

function dossierParserExtractPatchItems(updateVarXml) {
  const out = [];
  for (const patchMatch of String(updateVarXml ?? '').matchAll(/<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch\s*>/gi)) {
    const rawJson = String(patchMatch[1] || '').trim();
    if (!rawJson) continue;
    let ops = null;
    try { ops = JSON.parse(rawJson); } catch { ops = null; }
    if (!Array.isArray(ops)) continue;
    for (const opObj of ops) {
      const op = String(opObj?.op || '').toLowerCase();
      if (!['insert', 'add', 'replace', 'delta'].includes(op)) continue;
      const pathMatch = /^\/(?:主角\/)?(?:背包|物品)\/([^/]+)(?:\/(数量|count|quantity))?$/u.exec(String(opObj?.path || ''));
      if (!pathMatch) continue;
      const itemKey = pathMatch[1].replace(/~1/g, '/').replace(/~0/g, '~').trim();
      const countField = pathMatch[2] || '';
      const val = opObj.value;
      if (countField) {
        if (!(Number(val) > 0)) continue;
      } else {
        if (val == null || val === false || val === 0 || val === '0') continue;
        if (typeof val === 'number' && val <= 0) continue;
        if (typeof val === 'object' && !Array.isArray(val)) {
          const cnt = val.数量 ?? val.count ?? val.quantity;
          if (cnt === 0 || cnt === '0' || cnt === false || (typeof cnt === 'number' && cnt <= 0)) continue;
          const typ = String(val.类型 ?? val.type ?? '').trim();
          if (/^(?:武器|防具|护甲|装备|饰品|技能|主动|被动|载具|资产|建筑|领地)$/u.test(typ)) continue;
        }
      }
      const norm = normalizeAcquiredItemKey(itemKey);
      if (norm) out.push(norm);
    }
  }
  return out;
}

function extractAcquiredItemsFromMessage(rawText) {
  const source = String(rawText ?? '');
  if (!source || (!source.includes('<') && !source.includes('&lt;'))) return [];
  const cleaned = source
    .replace(DOSSIER_ITEM_STRIP_NOISE_RE, ' ')
    .replace(DOSSIER_ITEM_ESCAPED_HIDDEN_RE, ' ');
  const tokenRe = /<\/?([\w-]+)\b[^>]*(?:>|$)/g;
  const stack = [];
  let cursor = 0;
  let visibleHtml = '';
  const updateBlocks = [];
  let updateStart = -1;
  for (const token of cleaned.matchAll(tokenRe)) {
    const rawTag = token[0];
    const tag = String(token[1] || '').toLowerCase();
    const normTag = tag.replace(/-/g, '_');
    const isClose = rawTag.startsWith('</');
    const isSelfClose = rawTag.endsWith('/>');
    if (normTag === 'updatevariable') {
      if (!stack.length) {
        visibleHtml += cleaned.slice(cursor, token.index);
        if (!isClose && !isSelfClose) {
          stack.push(tag);
          updateStart = token.index + rawTag.length;
        }
      } else if (isClose && stack[stack.length - 1] === tag) {
        stack.pop();
        if (!stack.length && updateStart >= 0) {
          updateBlocks.push(cleaned.slice(updateStart, token.index));
          updateStart = -1;
        }
      }
      cursor = token.index + rawTag.length;
      continue;
    }
    const inUpdate = stack.includes('updatevariable');
    const isHidden = DOSSIER_ITEM_HIDDEN_TAG.test(normTag) || (normTag === 'analysis' && !inUpdate);
    if (isHidden) {
      if (!stack.length) visibleHtml += cleaned.slice(cursor, token.index);
      if (isClose) {
        if (stack[stack.length - 1] === tag) stack.pop();
      } else if (!isSelfClose) {
        stack.push(tag);
      }
      cursor = token.index + rawTag.length;
      continue;
    }
    if (!stack.length) {
      visibleHtml += cleaned.slice(cursor, token.index) + rawTag;
    }
    cursor = token.index + rawTag.length;
  }
  if (!stack.length) visibleHtml += cleaned.slice(cursor);

  const gameBodies = [...visibleHtml.matchAll(/<gametxt\b[^>]*>([\s\S]*?)<\/gametxt\s*>/gi)];
  const bodyHtml = gameBodies.length
    ? gameBodies.map(m => m[1]).join('\n')
    : visibleHtml.replace(/<\/?gametxt\b[^>]*>/gi, '\n');

  const collected = [];
  const itemTagRe = /<item_info\b[^>]*>([\s\S]*?)<\/item_info\s*>|&lt;item_info\b[^&]*&gt;([\s\S]*?)&lt;\/item_info\s*&gt;/gi;
  let residualHtml = bodyHtml;
  for (const match of bodyHtml.matchAll(itemTagRe)) {
    const inner = match[1] ?? match[2] ?? '';
    collected.push(...dossierParserExtractCardLines(dossierParserHtmlToCardLines(inner), { fromExplicitItemTag: true }));
  }
  residualHtml = residualHtml.replace(itemTagRe, '\n');
  if (/<(?:div|span|section|article|table)\b/i.test(residualHtml) && DOSSIER_ITEM_RESOURCE_BADGE_RE.test(residualHtml)) {
    collected.push(...dossierParserExtractCardLines(dossierParserHtmlToCardLines(residualHtml), { fromExplicitItemTag: false }));
  }
  for (const block of updateBlocks) {
    collected.push(...dossierParserExtractPatchItems(block));
  }
  return [...new Set(collected.filter(Boolean))];
}

function matchAcquiredLoreEntries(rawItemNames, entries) {
  const names = Array.isArray(rawItemNames) ? rawItemNames : [];
  const list = Array.isArray(entries) ? entries : [];
  if (!names.length || !list.length) return [];
  const aliasMap = new Map();
  const canonicalMap = new Map();
  const suffixList = [];
  for (const entry of list) {
    if (!entry?.name || entry.disabled) continue;
    for (const alias of (Array.isArray(entry.aliases) ? entry.aliases : [])) {
      const normAlias = normalizeAcquiredItemKey(alias);
      if (!normAlias) continue;
      if (!aliasMap.has(normAlias)) aliasMap.set(normAlias, []);
      aliasMap.get(normAlias).push(entry);
      const glyphLen = Array.from(normAlias).length;
      if (glyphLen >= 3 && /^[\u4e00-\u9fff·•]+$/u.test(normAlias)) {
        suffixList.push({ key: normAlias, len: glyphLen, entry });
      }
    }
    const normName = normalizeAcquiredItemKey(entry.name);
    if (!normName) continue;
    if (!canonicalMap.has(normName)) canonicalMap.set(normName, []);
    canonicalMap.get(normName).push(entry);
    const glyphLen = Array.from(normName).length;
    if (glyphLen >= 3 && /^[\u4e00-\u9fff·•]+$/u.test(normName)) {
      suffixList.push({ key: normName, len: glyphLen, entry });
    }
  }
  suffixList.sort((a, b) => b.len - a.len);

  const matched = [];
  const seenEntries = new Set();
  const addEntry = entry => {
    if (entry && !seenEntries.has(entry)) {
      seenEntries.add(entry);
      matched.push(entry);
    }
  };
  for (const raw of names) {
    const norm = normalizeAcquiredItemKey(raw);
    if (!norm) continue;
    const exactHits = canonicalMap.get(norm) || aliasMap.get(norm);
    if (exactHits?.length) {
      exactHits.forEach(addEntry);
      continue;
    }
    let bestLen = 0;
    const bestEntries = new Set();
    for (const cand of suffixList) {
      if (bestLen > 0 && cand.len < bestLen) break;
      if (norm.length <= cand.key.length || !norm.endsWith(cand.key)) continue;
      const prefix = norm.slice(0, norm.length - cand.key.length);
      if (!/^[\u4e00-\u9fff]{1,5}的?$/u.test(prefix)) continue;
      if (/^(?:伪|假|仿|仿制|人造|并非|不是|克制|反)/u.test(prefix)) continue;
      bestLen = cand.len;
      bestEntries.add(cand.entry);
    }
    if (bestEntries.size === 1) {
      addEntry([...bestEntries][0]);
    }
  }
  return matched;
}

const { hostIsCompletedChatMessage } = require('./chatMessageState');
function readRecentSignalChat(source, msgId) {
  const rows = Array.isArray(source) ? source : source == null ? [] : [source];
  return rows.filter(row => {
    if (typeof row === 'string') return true;
    if (!hostIsCompletedChatMessage(row)) return false;
    const floor = row.message_id ?? row.msgId ?? row.id;
    return floor == null || msgId == null || Number(floor) <= msgId;
  }).slice(-2).map(row => readNarrativeStoryBody(typeof row === 'string' ? row : row.message ?? row.mes ?? row.text ?? row.content)).filter(Boolean);
}

module.exports = {
  stripWorkshopMeta,
  maskWorkshopMeta,
  splitStorySections,
  parseIndentedFields,
  stripNonNarrativeBlocks,
  readVisibleDossierText,
  readNarrativeStoryBody,
  extractNarrativeBodyForCodex,
  normalizeAcquiredItemKey,
  extractAcquiredItemsFromMessage,
  matchAcquiredLoreEntries,
  readRecentSignalChat
};
