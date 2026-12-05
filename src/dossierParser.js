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

function stripNonNarrativeBlocks(text) {
  return String(text || '')
    .replace(/<(recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|weather_current|weather_lore|details|summary)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(?:recorder_thinking|thinking|thought|think|cot|reasoning|analysis|tp|weather_current|weather_lore|details|summary)\b[^>]*>[\s\S]*$/i, ' ');
}

function readNarrativeStoryBody(rawText) {
  const raw = String(rawText || '');
  if (!raw) return '';
  const gametxtMatches = [];
  const gmRe = /<gametxt\b[^>]*>([\s\S]*?)<\/gametxt>/gi;
  let match;
  while ((match = gmRe.exec(raw)) !== null) if (match[1]) gametxtMatches.push(match[1]);
  return stripNonNarrativeBlocks(gametxtMatches.length ? gametxtMatches.join('\n') : raw).trim();
}

function extractNarrativeBodyForCodex(rawText) {
  return readNarrativeStoryBody(rawText)
    .replace(/(?:没有|未出现|并未|不是|不可能|不会出现|绝不会|禁止出现)[^。！？\n]{0,22}/g, ' ')
    .trim();
}

function readRecentSignalChat(source, msgId) {
  const rows = Array.isArray(source) ? source : source == null ? [] : [source];
  return rows.filter(row => {
    if (typeof row === 'string') return true;
    if (!row || row.is_system || (row.role && !['user', 'assistant'].includes(row.role))) return false;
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
  readNarrativeStoryBody,
  extractNarrativeBodyForCodex,
  readRecentSignalChat
};
