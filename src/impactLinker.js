const { entryReferenceToken, resolveEntryReference } = require('./entryIdentity');
// Cross-domain 影响： linker. Catalogs are data-driven; no business-rule list is embedded here.
function impactLinkerText(entry) {
  if (!entry || typeof entry !== 'object') return '';
  const explicit = entry.impactText || entry.影响 || entry['关联影响'];
  if (explicit) return /^\s*(?:影响|关联影响)\s*[:：]/.test(explicit) ? explicit : `影响：${explicit}`;
  return [entry.body, entry.content]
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
      const modifier = clean.match(/^(.*?)(?:\s*(↑{1,3}|↓{1,2})\s*(?:\(?(\d+(?:\.\d+)?)\)?)?)?$/);
      const targetName = entryReferenceToken(modifier?.[1]);
      if (targetName) links.push(Object.freeze({ targetName, guaranteed, arrows: modifier[2] || '', multiplier: modifier[3] == null ? null : Number(modifier[3]) }));
    }
  }
  return links;
}
function impactLinkerResolve(entry, catalogs) {
  const rows = Object.entries(catalogs || {}).flatMap(([id, c]) => (Array.isArray(c) ? c : c?.all || [])
    .filter(item => item?.admission?.channel !== 'ambient_base')
    .map(item => ({ item, domain: item.subkind === 'plant' ? 'plant' : id })));
  return impactLinkerParse(impactLinkerText(entry)).flatMap(link => {
    const label = /^(生物|植物|材料):(.+)$/.exec(link.targetName);
    const domain = label && ({ 生物: 'creature', 植物: 'plant', 材料: 'material' })[label[1]];
    const entries = [...new Set(rows.filter(row => !domain || row.domain === domain).map(row => row.item))];
    const target = resolveEntryReference(entries, label ? label[2] : link.targetName);
    return target ? [{ ...link, targetName: target.name, source: entry, target }] : [];
  });
}
function impactLinkerWake(sources, catalogs, occupied = []) {
  const seen = new Set(occupied.map(entry => entry?.stableId || entry?.id).filter(Boolean));
  const occupiedNames = new Set(occupied.filter(entry => !entry?.stableId && !entry?.id).map(entry => entry?.name));
  const out = [];
  for (const source of Array.isArray(sources) ? sources : []) for (const link of impactLinkerResolve(source, catalogs)) {
    const key = link.target.stableId || link.target.id || link.target.name;
    if (seen.has(key) || occupiedNames.has(link.target.name)) continue;
    seen.add(key); out.push(Object.freeze(link));
  }
  return Object.freeze(out);
}
module.exports = { impactLinkerParse, impactLinkerResolve, impactLinkerWake };
