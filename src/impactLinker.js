// Cross-domain 影响： linker. Catalogs are data-driven; no business-rule list is embedded here.
function impactLinkerText(entry) {
  if (!entry || typeof entry !== 'object') return '';
  return [entry.impactText, entry.影响, entry['关联影响'], entry.body, entry.content]
    .filter(value => typeof value === 'string').join('\n');
}
function impactLinkerParse(text) {
  const links = [];
  for (const line of String(text || '').split(/[\n；;]/)) {
    const match = line.match(/(?:影响|关联影响)\s*[:：]\s*(.+)$/);
    if (!match) continue;
    for (const token of match[1].split(/[、,，]/)) {
      const value = token.trim();
      if (!value || value === '无') continue;
      const guaranteed = /\[\s*必现\s*\]|\(\s*必现\s*\)/.test(value);
      const clean = value.replace(/\s*(?:\[\s*必现\s*\]|\(\s*必现\s*\))/g, '').trim();
      const modifier = clean.match(/^(.*?)(?:\s*(↑{1,3}|↓{1,2})\s*(?:\((\d+(?:\.\d+)?)\))?)?$/);
      if (modifier?.[1]) links.push(Object.freeze({ targetName: modifier[1].trim(), guaranteed, arrows: modifier[2] || '', multiplier: modifier[3] == null ? null : Number(modifier[3]) }));
    }
  }
  return links;
}
function impactLinkerAliases(entry) {
  return [entry?.name, entry?.id, entry?.codexId, entry?.w3Id, entry?.sourceKey, ...(Array.isArray(entry?.aliases) ? entry.aliases : [])]
    .filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
}
function impactLinkerIndex(catalogs) {
  const index = new Map();
  const rows = Object.values(catalogs || {}).flatMap(c => Array.isArray(c) ? c : c?.all || []);
  for (const entry of rows) for (const alias of impactLinkerAliases(entry)) index.set(alias.normalize('NFKC').toLowerCase(), entry);
  return index;
}
function impactLinkerResolve(entry, catalogs) {
  const index = impactLinkerIndex(catalogs);
  return impactLinkerParse(impactLinkerText(entry)).flatMap(link => {
    const target = index.get(link.targetName.normalize('NFKC').toLowerCase());
    return target ? [{ ...link, source: entry, target }] : [];
  });
}
function impactLinkerWake(sources, catalogs, occupied = []) {
  const seen = new Set(occupied.map(entry => entry?.id || entry?.name).filter(Boolean));
  const out = [];
  for (const source of Array.isArray(sources) ? sources : []) for (const link of impactLinkerResolve(source, catalogs)) {
    const key = link.target.id || link.target.name;
    if (seen.has(key)) continue;
    seen.add(key); out.push(Object.freeze(link));
  }
  return Object.freeze(out);
}
module.exports = { impactLinkerParse, impactLinkerIndex, impactLinkerResolve, impactLinkerWake };
