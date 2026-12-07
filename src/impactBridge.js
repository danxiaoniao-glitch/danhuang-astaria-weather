const { impactLinkerParse, impactLinkerResolve, impactLinkerWake } = require('./impactLinker');
const IMPACT_DOMAIN_LABELS = Object.freeze({ 生物: ['creature', 'monster'], 植物: ['creature', 'plant'], 材料: ['material'] });
const IMPACT_DEFAULT_MULTIPLIERS = Object.freeze({ '↓↓': .15, '↓': .5, '': 1, '↑': 2, '↑↑': 3.8, '↑↑↑': 7.5 });
const IMPACT_NUMBER_PATTERN = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const IMPACT_EXPRESSION = new RegExp(`^([^↑↓()[\\]；;、:]+?)(?:(↑{1,3}|↓{1,2})\\s*)?(?:\\(\\s*(${IMPACT_NUMBER_PATTERN})\\s*\\)|(${IMPACT_NUMBER_PATTERN}))?$`);

function impactName(value) { return String(value ?? '').normalize('NFKC').trim(); }
function impactTargetKey(domain, subkind, name) { return JSON.stringify([domain, subkind ?? '', impactName(name)]); }
function impactClamp(multiplier) { return Math.max(.05, Math.min(10, multiplier)); }
function impactTier(multiplier) { return multiplier <= .3 ? -2 : multiplier < 1 ? -1 : multiplier === 1 ? 0 : multiplier < 3 ? 1 : 2; }

function parseImpactDirectives(text, { sourceId, line } = {}) {
  const directives = new Map(), diagnostics = [];
  const diagnostic = (code, token) => diagnostics.push({ code, token, sourceId, line });
  for (const group of impactName(text).split(/[;\n]+/)) {
    let domain, subkind;
    for (const raw of group.split('、')) {
      let token = raw.trim();
      if (!token || token === '无') continue;
      const label = token.match(/^([^:]+):\s*(.*)$/);
      if (label) {
        [domain, subkind] = Object.hasOwn(IMPACT_DOMAIN_LABELS, label[1].trim()) ? IMPACT_DOMAIN_LABELS[label[1].trim()] : [];
        token = label[2].trim();
      }
      if (!domain) { diagnostic('IMPACT_DOMAIN_REQUIRED', raw.trim()); continue; }
      const guaranteed = /(?:\[\s*必现\s*\]|\(\s*必现\s*\))$/.test(token);
      const body = token.replace(/\s*(?:\[\s*必现\s*\]|\(\s*必现\s*\))$/, '').trim();
      const match = body.match(IMPACT_EXPRESSION);
      if (!match || /[%×]/.test(body) || (/[↑↓]/.test(body) && !match[2])) {
        diagnostic('INVALID_IMPACT_DIRECTIVE', token); continue;
      }
      const [, name, arrows = '', bracketNumber, bareNumber] = match;
      const targetName = name.trim();
      const literal = bracketNumber ?? (arrows ? bareNumber : undefined);
      // Without an arrow, a bare suffix may be part of the exact name; numeric-only modifiers need parentheses.
      const fullName = !arrows && bareNumber ? body : targetName;
      if (!fullName) { diagnostic('INVALID_IMPACT_DIRECTIVE', token); continue; }
      const declared = literal == null ? (guaranteed ? 10 : IMPACT_DEFAULT_MULTIPLIERS[arrows]) : Number(literal);
      if (!Number.isFinite(declared) || (arrows[0] === '↑' && declared < 1) || (arrows[0] === '↓' && declared > 1)) {
        diagnostic('INVALID_IMPACT_MULTIPLIER', token); continue;
      }
      const multiplier = impactClamp(declared);
      if (multiplier !== declared) diagnostic('IMPACT_MULTIPLIER_CLAMPED', token);
      const key = impactTargetKey(domain, subkind, fullName);
      if (directives.has(key)) diagnostic('DUPLICATE_IMPACT', token);
      directives.set(key, { domain, ...(subkind ? { subkind } : {}), targetName: fullName, multiplier,
        tier: impactTier(multiplier), guaranteed, sourceId, line });
    }
  }
  return { directives: [...directives.values()], diagnostics };
}

function impactCatalogRows(catalog) { return Array.isArray(catalog) ? catalog : catalog?.all ?? []; }

function buildImpactIndex({ creature, material, plants = material?.plants, classifications = [] } = {}) {
  const exact = new Map(), groups = new Map();
  for (const [domain, subkind, entries] of [['creature', 'monster', creature], ['creature', 'plant', plants], ['material', null, material]]) {
    for (const entry of impactCatalogRows(entries)) {
      if (!entry?.name || (entry.role && entry.role !== 'entry')) continue;
      const entryId = entry.id ?? entry.codexId ?? entry.sourceKey ?? entry.name;
      const key = impactTargetKey(domain, subkind, entry.name);
      const matches = exact.get(key) ?? new Map();
      matches.set(entryId, { domain, ...(subkind ? { subkind } : {}), entryId, entry });
      exact.set(key, matches);
      for (const alias of [entry.codexId, entry.id, entry.w3Id, entry.sourceKey]) {
        if (!alias || alias === entry.name) continue;
        const aliasKey = impactTargetKey(domain, subkind, alias);
        const aliasMatches = exact.get(aliasKey) ?? new Map();
        aliasMatches.set(entryId, { domain, ...(subkind ? { subkind } : {}), entryId, entry });
        exact.set(aliasKey, aliasMatches);
      }
    }
  }
  // Registration is explicit and scoped; similarly named prose/categories are never scanned.
  for (const { domain, subkind, name, targets } of classifications) {
    const key = impactTargetKey(domain, subkind, name);
    const matching = [...new Set(targets ?? [])].flatMap(target => [...(exact.get(impactTargetKey(domain, subkind, target))?.values() ?? [])]);
    if (!groups.has(key)) groups.set(key, matching);
    else groups.set(key, null); // duplicate classification declarations are ambiguous
  }
  return { exact, groups };
}

function impactSiteKey(site) {
  const loc = site?.location ?? site;
  if (!loc?.regionId) return null;
  return JSON.stringify([loc.regionId, loc.subRegionId ?? '', impactName(loc.landmark?.id ?? loc.landmark?.name ?? loc.siteName ?? loc.raw)]);
}

function impactUniqueContributions(contributions, diagnose) {
  const result = new Map();
  for (const row of contributions ?? []) {
    if (!row || !Number.isFinite(row.multiplier)) continue;
    const key = row.sourceId != null && row.entryId != null ? JSON.stringify([row.appliesAtSlot, row.scope, row.sourceId, row.entryId]) : Symbol();
    if (result.has(key)) diagnose?.(row);
    result.set(key, row);
  }
  return [...result.values()];
}

function resolveImpacts(directives, index, site = {}) {
  const contributions = [], diagnostics = [];
  const siteKey = site.siteKey ?? impactSiteKey(site);
  for (const directive of directives ?? []) {
    const { domain, subkind, targetName, sourceId, line } = directive;
    const key = impactTargetKey(domain, subkind, targetName);
    const exact = [...(index?.exact?.get(key)?.values() ?? [])];
    const enabled = exact.filter(row => !row.entry.disabled);
    const chosen = exact.length === 1 ? exact : enabled;
    const group = index?.groups?.get(key);
    const targets = exact.length ? (chosen.length === 1 ? chosen : []) : group ?? [];
    if (!targets.length) {
      diagnostics.push({ code: exact.length || group === null ? 'AMBIGUOUS_IMPACT_TARGET' : 'UNKNOWN_IMPACT_TARGET', targetName, sourceId, line });
      continue;
    }
    for (const { entry, entryId } of targets) {
      const localGatePassed = !entry.disabled && (site.gate ? site.gate(entry, directive) === true : Boolean(siteKey));
      contributions.push({ ...directive, targetName: entry.name, entryId, siteKey, sourceId: sourceId ?? site.sourceId,
        sourceName: site.sourceName, sourceDomain: site.sourceDomain, scope: site.scope, appliesAtSlot: site.appliesAtSlot,
        localGatePassed, guaranteedEffective: directive.guaranteed && localGatePassed });
    }
  }
  return { contributions: impactUniqueContributions(contributions, row => diagnostics.push({ code: 'DUPLICATE_IMPACT', ...row })), diagnostics };
}

// Feed only actual current-site weather/local/global and the picked phenomenon, not forecasts or its eligible pool.
function collectImpactContributions(sources, index, site = {}) {
  const contributions = [], diagnostics = [];
  const siteKey = site.siteKey ?? impactSiteKey(site);
  if (!siteKey || !Number.isSafeInteger(site.appliesAtSlot)) return { contributions, diagnostics };
  for (const source of sources ?? []) {
    const entry = source?.entry;
    const sourceId = entry?.id ?? entry?.codexId ?? entry?.sourceKey ?? entry?.name;
    if (!sourceId || entry.disabled || !entry.impactText || source.stage === '平息' || entry.stage === '平息'
      || (source.siteKey != null && source.siteKey !== siteKey)
      || (source.appliesAtSlot != null && source.appliesAtSlot !== site.appliesAtSlot)
      || !['weather', 'phenology'].includes(source.sourceDomain)) continue;
    const parsed = parseImpactDirectives(entry.impactText, { sourceId, line: entry.impactLine ?? entry.w3?.impactLine });
    const resolved = resolveImpacts(parsed.directives, index, { ...site, siteKey, sourceId, sourceName: entry.name,
      sourceDomain: source.sourceDomain, scope: source.scope ?? siteKey });
    diagnostics.push(...parsed.diagnostics, ...resolved.diagnostics);
    contributions.push(...resolved.contributions);
  }
  return { contributions: impactUniqueContributions(contributions, row => diagnostics.push({ code: 'DUPLICATE_IMPACT', ...row })), diagnostics };
}

function impactContributionsFor(contributions, entryId, { domain, subkind, siteKey, appliesAtSlot } = {}) {
  return (contributions ?? []).filter(row => row.entryId === entryId && (!domain || row.domain === domain)
    && (!subkind || row.subkind === subkind) && (row.siteKey == null || row.siteKey === siteKey)
    && (row.appliesAtSlot == null || row.appliesAtSlot === appliesAtSlot));
}

function combineImpactWeights(contributions, { baseWeight = 1, localGatePassed = true } = {}) {
  const rows = impactUniqueContributions(contributions);
  let strongest = 1, positiveBonus = 0, negative = 1, guaranteed = false;
  for (const row of rows) {
    const value = impactClamp(row.multiplier);
    if (value > strongest) { positiveBonus += strongest - 1; strongest = value; }
    else if (value > 1) positiveBonus += value - 1;
    else negative = Math.min(negative, value);
    guaranteed ||= Boolean(row.guaranteed);
  }
  const multiplier = impactClamp(Math.min(10, strongest * (1 + .25 * positiveBonus)) * negative);
  const weight = localGatePassed && Number.isFinite(baseWeight) && baseWeight > 0 ? baseWeight * multiplier : 0;
  return { multiplier, tier: impactTier(multiplier), guaranteed, weight, localGatePassed, guaranteedEffective: guaranteed && weight > 0 };
}

module.exports = { parseImpactDirectives, resolveImpacts, combineImpactWeights, buildImpactIndex, collectImpactContributions, impactSiteKey, impactContributionsFor, impactLinkerParse, impactLinkerResolve, impactLinkerWake };
