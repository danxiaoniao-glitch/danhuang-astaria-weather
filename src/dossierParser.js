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
  readRecentSignalChat
};
