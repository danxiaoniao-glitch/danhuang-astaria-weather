const { entryHookBranch, entryLooksLikeId, entryReferenceToken, resolveEntryReference } = require('./entryIdentity');
const { parseImpactDirectives } = require('./impactBridge');
const { getLoreAuthorSource } = require('./loreScanner');

// Validate against the entire installed directory, not just this turn's enabled candidates.
function entryCatalogDiagnostics(getCatalog, draft) {
  if (typeof getCatalog !== 'function') return [];
  const groups = new Map(), issues = [];
  for (const domain of ['weather', 'phenology', 'creature', 'material', 'book']) {
    const catalog = getCatalog(domain);
    const all = Array.isArray(catalog) ? catalog : catalog?.all || [];
    if (domain === 'material') {
      groups.set('plant', [...new Set([...all.filter(e => e.subkind === 'plant'), ...(catalog?.ambientPlants || [])])]);
      groups.set(domain, all.filter(e => e.subkind !== 'plant'));
    } else groups.set(domain, all);
  }
  if (draft?.entry) {
    const { domain, entry } = draft;
    const same = e => e === entry || (entry.legacyW3Id && entry.legacyW3Id === e.legacyW3Id)
      || (e.name === entry.name && e.sourceWorld === entry.sourceWorld && e.sourceUid === entry.sourceUid);
    groups.set(domain, [...(groups.get(domain) || []).filter(e => !same(e)), entry]);
  }
  for (const [domain, entries] of groups) {
    const codes = new Map();
    for (const row of entries) if (row.code) codes.set(row.code, (codes.get(row.code) || 0) + 1);
    for (const entry of entries) {
      if (draft && entry !== draft.entry) continue;
      const issue = (code, fieldPath, token) => {
        const raw = getLoreAuthorSource(entry);
        const sourceLines = String(raw?.content || '').split(/\r?\n/);
        const line = entry.fieldRecords?.[fieldPath]?.line || sourceLines.findIndex(s => s.trimStart().startsWith(fieldPath)) + 1 || 1;
        const message = code === 'DUPLICATE_ENTRY_CODE' ? `同域编号重复：${token}` : `引用的条目不存在：${token}`;
        issues.push({ code, fieldPath, token, domain, severity: 'error', name: entry.name, sourceId: entry.stableId,
          uid: entry.sourceUid ?? raw?.uid, source: entry.sourceWorld || raw?._world || '', line, message });
      };
      if (codes.get(entry.code) > 1) issue('DUPLICATE_ENTRY_CODE', '编号', entry.stableId);
      const check = (target, value, field) => {
        const key = entryReferenceToken(value);
        if (!entryLooksLikeId(key)) return;
        const candidates = groups.get(target) || [];
        if (candidates.some(e => e.code === key || e.stableId === key)) return; // duplicate already diagnosed
        if (!resolveEntryReference(candidates, key)) issue('UNKNOWN_REFERENCE_ID', field, key);
      };
      if (entry.impactText) for (const directive of parseImpactDirectives(entry.impactText).directives) {
        check(directive.subkind === 'plant' ? 'plant' : directive.domain, directive.targetName, '影响');
      }
      if (entry.sourceCreature) for (const token of String(entry.sourceCreature).split(/[、,，;；]/)) check('creature', token, '来源生物');
      const conditions = entry.rule?.conditions;
      for (const rule of (conditions?.weatherGroups || []).flat()) {
        if (typeof rule === 'string' && rule.startsWith('name:')) check('weather', rule.slice(5), '前置天象');
      }
      for (const token of conditions?.excludeWeatherNames || []) check('weather', token, '互斥天象');
      check('weather', entry.rule?.pool?.priorityStep?.requiresEnabled, '要求启用条目');
      const hook = entry.distantHook || entry.remoteHook || entry.fields?.['远景钩子'] || '';
      for (const branch of String(hook).split(/[；;\n]/)) {
        const key = entryHookBranch(branch)?.condition;
        if (!key) continue;
        check(key.startsWith('weather:') ? 'weather' : 'phenology', key, '远景钩子');
      }
    }
  }
  return issues;
}

module.exports = { entryCatalogDiagnostics };
