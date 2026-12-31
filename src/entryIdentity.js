const { LORE_IMAGE_BLOCK_RE } = require('./catalog/creatureEcologyCatalog');
// A code belongs to a business domain, never to a host UID or a display name.
function entryIdentity(domain, raw, name, legacyW3Id) {
  const token = raw?._packCode ?? /^[ \t]*编号[ \t]*[:：][ \t]*([^\r\n]+)/mu.exec(String(raw?.content ?? '').replace(LORE_IMAGE_BLOCK_RE, ''))?.[1];
  const code = String(token ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return { code, stableId: code ? `${domain}:${code}` : legacyW3Id || `${domain}:name:${name}`, legacyW3Id: legacyW3Id || '' };
}

function entryReferenceToken(value) {
  return String(value ?? '').normalize('NFKC').split('#', 1)[0].trim();
}

// Runtime selection and offline diagnostics must recognize exactly the same hook branches.
function entryHookBranch(branch) {
  const match = /^在\s*(?:\[([^\]]+)\]|“([^”]+)”|「([^」]+)」|"([^"]+)"|((?:phenology[:：])?[^:：]+))\s*[:：]\s*(.+)$/.exec(branch.trim());
  return match && { condition: entryReferenceToken(match[1] || match[2] || match[3] || match[4] || match[5]), text: match[6].trim() };
}

function entryLooksLikeId(value) {
  return /^(?:(?:weather|phenology|creature|plant|material|book):.+|[a-zA-Z0-9_-]*\d[a-zA-Z0-9_-]*)$/.test(entryReferenceToken(value));
}

function entryReferenceTokens(entry) {
  return [...new Set([entry?.name, entry?.code, entry?.stableId, ...(Array.isArray(entry?.aliases) ? entry.aliases : [])].filter(Boolean))];
}

// Do not let an alias shadow an ID or an exact name. An ambiguous level cannot fall through.
function resolveEntryReference(entries, value) {
  const key = entryReferenceToken(value);
  if (!key) return null;
  const match = token => token && String(token).normalize('NFKC').trim() === key;
  for (const predicate of [e => match(e.stableId), e => match(e.code), e => match(e.name),
    e => Array.isArray(e.aliases) && e.aliases.some(match), e => [e.w3Id, e.id, e.codexId, e.sourceKey].some(match)]) {
    const found = (entries || []).filter(e => e && predicate(e));
    if (found.length) return found.length === 1 ? found[0] : null;
  }
  return null;
}

function entryLegacyKeys(entry) {
  const names = [entry.name, ...(entry.aliases || [])].filter(Boolean);
  const keys = [entry.stableId, ...names, entry.legacyW3Id, entry.codexId, entry.w3Id, entry.id, entry.entryId];
  const domain = entry.stableId?.split(':')[0];
  for (const name of names) {
    if (domain) keys.push(`${domain}:name:${name}`);
    if (domain === 'creature' || domain === 'phenology') keys.push(`${domain}:${name}`);
    if (entry.legacyW3Id && entry.name) keys.push(entry.legacyW3Id.replace(`[${entry.name}]`, `[${name}]`));
  }
  return [...new Set(keys.filter(Boolean).map(String))];
}

module.exports = { entryIdentity, entryHookBranch, entryLooksLikeId, entryReferenceToken, entryReferenceTokens, resolveEntryReference, entryLegacyKeys };
