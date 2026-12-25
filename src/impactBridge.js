const { entryReferenceToken, entryLooksLikeId } = require('./entryIdentity');
const { impactLinkerParse, impactLinkerResolve, impactLinkerWake } = require('./impactLinker');
const { poolImpactClamp, poolImpactTier, poolUniqueImpacts, combineImpactWeights } = require('./poolKernel');
const IMPACT_DEFAULT_MULTIPLIERS = Object.freeze({ '↓↓': .15, '↓': .5, '': 1, '↑': 2, '↑↑': 3.8, '↑↑↑': 7.5 });
const IMPACT_NUMBER_PATTERN = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const IMPACT_EXPRESSION = new RegExp(`^([^↑↓()；;、]+?)(?:(↑{1,3}|↓{1,2})\\s*)?(?:\\(\\s*(${IMPACT_NUMBER_PATTERN})\\s*\\)|(${IMPACT_NUMBER_PATTERN}))?$`);

function impactName(value) { return String(value ?? '').normalize('NFKC').trim(); }
function impactTargetKey(domain, subkind, name) { return JSON.stringify([domain, subkind ?? '', impactName(name)]); }
// One registry per runtime. Disposers remove only their own registration, so rollback is idempotent.
function createImpactRegistry({ defaults = true } = {}) {
  const sources = new Map(), targets = new Map();
  function add(map, key, descriptor) {
    if (!key || map.has(key)) throw new Error(`Invalid or duplicate impact registration: ${key}`);
    map.set(key, descriptor);
    return () => map.get(key) === descriptor && map.delete(key);
  }
  function registerSource(domain) { return add(sources, impactName(domain), {}); }
  function registerTarget({ label, domain, subkind, getEntries }) {
    if (!domain || typeof getEntries !== 'function') throw new TypeError('Impact target requires domain and getEntries');
    return add(targets, impactName(label), Object.freeze({ domain, subkind, getEntries }));
  }
  function registerDescriptor(spec) {
    const undo = [];
    try {
      if (spec.impactSources) undo.push(registerSource(spec.id));
      for (const target of spec.impactTargets || []) undo.push(registerTarget(target));
    } catch (error) { for (const dispose of undo.reverse()) dispose(); throw error; }
    return () => { for (const dispose of undo.splice(0).reverse()) dispose(); };
  }
  if (defaults) {
    registerSource('weather'); registerSource('phenology');
    registerTarget({ label: '生物', domain: 'creature', subkind: 'monster', getEntries: c => c.creature });
    registerTarget({ label: '植物', domain: 'creature', subkind: 'plant', getEntries: c => c.plants ?? c.material?.plants });
    registerTarget({ label: '材料', domain: 'material', getEntries: c => c.material });
  }
  return Object.freeze({ registerSource, registerTarget, registerDescriptor, hasSource: domain => sources.has(impactName(domain)),
    resolveLabel: label => targets.get(impactName(label)), listTargets: () => [...targets.values()] });
}

// The compatibility path exposes only lookup capabilities; never allow a caller to
// mutate registrations shared by unrelated runtimes via buildImpactIndex().registry.
const impactBridgeDefaults = (() => {
  const { hasSource, resolveLabel, listTargets } = createImpactRegistry();
  return Object.freeze({ hasSource, resolveLabel, listTargets });
})();

function parseImpactDirectives(text, { sourceId, line, registry = impactBridgeDefaults } = {}) {
  const directives = new Map(), diagnostics = [];
  const diagnostic = (code, token) => diagnostics.push({ code, token, sourceId, line });
  for (const group of impactName(text).split(/[;\n]+/)) {
    let domain, subkind;
    for (const raw of group.split('、')) {
      let token = raw.trim();
      if (!token || token === '无') continue;
      const label = token.match(/^([^:]+):\s*(.*)$/);
      // A qualified ID can also stand alone or follow another directive in the same group.
      const qualified = label && registry.listTargets().find(t => (t.subkind === 'plant' ? 'plant' : t.domain) === label[1]);
      if (qualified) {
        ({ domain, subkind } = qualified);
      } else if (label) {
        ({ domain, subkind } = registry.resolveLabel(label[1].trim()) ?? {});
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
      const fullName = entryReferenceToken(!arrows && bareNumber ? body : targetName);
      if (!fullName) { diagnostic('INVALID_IMPACT_DIRECTIVE', token); continue; }
      const declared = literal == null ? (guaranteed ? 10 : IMPACT_DEFAULT_MULTIPLIERS[arrows]) : Number(literal);
      if (!Number.isFinite(declared) || (arrows[0] === '↑' && declared < 1) || (arrows[0] === '↓' && declared > 1)) {
        diagnostic('INVALID_IMPACT_MULTIPLIER', token); continue;
      }
      const multiplier = poolImpactClamp(declared);
      if (multiplier !== declared) diagnostic('IMPACT_MULTIPLIER_CLAMPED', token);
      const key = impactTargetKey(domain, subkind, fullName);
      if (directives.has(key)) diagnostic('DUPLICATE_IMPACT', token);
      directives.set(key, { domain, ...(subkind ? { subkind } : {}), targetName: fullName, multiplier,
        tier: poolImpactTier(multiplier), guaranteed, sourceId, line });
    }
  }
  return { directives: [...directives.values()], diagnostics };
}

function impactCatalogRows(catalog) { return Array.isArray(catalog) ? catalog : catalog?.all ?? []; }

function buildImpactIndex(catalogs = {}, registry = impactBridgeDefaults) {
  const exact = new Map(), groups = new Map(), ranks = new Map();
  for (const { domain, subkind, getEntries } of registry.listTargets()) {
    for (const entry of impactCatalogRows(getEntries(catalogs))) {
      if (!entry?.name || (entry.role && entry.role !== 'entry') || entry.admission?.channel === 'ambient_base') continue;
      if (domain === 'material' && entry.subkind === 'plant') continue;
      const entryId = (entry.code && entry.stableId || entry.id) ?? entry.codexId ?? entry.sourceKey ?? entry.name;
      const target = { domain, ...(subkind ? { subkind } : {}), entryId, entry };
      const levels = [[entry.stableId], [entry.code], [entry.name], entry.aliases || [], [entry.codexId, entry.id, entry.w3Id, entry.sourceKey]];
      for (const [rank, tokens] of levels.entries()) for (const token of tokens) {
        if (!token) continue;
        const key = impactTargetKey(domain, subkind, token);
        const previous = ranks.get(key) ?? Infinity;
        if (rank > previous) continue;
        if (rank < previous) { exact.set(key, new Map()); ranks.set(key, rank); }
        exact.get(key).set(entry, target);
      }
    }
  }
  // Registration is explicit and scoped; similarly named prose/categories are never scanned.
  for (const { domain, subkind, name, targets } of catalogs.classifications ?? []) {
    const key = impactTargetKey(domain, subkind, name);
    const matching = [...new Set(targets ?? [])].flatMap(target => [...(exact.get(impactTargetKey(domain, subkind, target))?.values() ?? [])]);
    if (!groups.has(key)) groups.set(key, matching);
    else groups.set(key, null); // duplicate classification declarations are ambiguous
  }
  return { exact, groups, registry };
}

function impactSiteKey(site) {
  const loc = site?.location ?? site;
  if (!loc?.regionId) return null;
  return JSON.stringify([loc.regionId, loc.subRegionId ?? '', impactName(loc.landmark?.id ?? loc.landmark?.name ?? loc.siteName ?? loc.raw)]);
}

function resolveImpacts(directives, index, site = {}) {
  const contributions = [], diagnostics = [];
  const siteKey = site.siteKey ?? impactSiteKey(site);
  for (const directive of directives ?? []) {
    const { domain, subkind, targetName, sourceId, line } = directive;
    const key = impactTargetKey(domain, subkind, targetName);
    const exact = [...(index?.exact?.get(key)?.values() ?? [])];
    const enabled = exact.filter(row => !row.entry.disabled);
    const chosen = exact.length === 1 ? exact : exact.some(row => row.entry.code && [row.entry.code, row.entry.stableId].includes(targetName)) ? [] : enabled;
    const group = index?.groups?.get(key);
    const targets = exact.length ? (chosen.length === 1 ? chosen : []) : group ?? [];
    if (!targets.length) {
      diagnostics.push({ code: exact.length || group === null ? 'AMBIGUOUS_IMPACT_TARGET' : entryLooksLikeId(targetName) ? 'UNKNOWN_REFERENCE_ID' : 'UNKNOWN_IMPACT_TARGET', targetName, sourceId, line });
      continue;
    }
    for (const { entry, entryId } of targets) {
      const localGatePassed = !entry.disabled && (site.gate ? site.gate(entry, directive) === true : Boolean(siteKey));
      contributions.push({ ...directive, targetName: entry.name, entryId, siteKey, sourceId: sourceId ?? site.sourceId,
        sourceName: site.sourceName, sourceDomain: site.sourceDomain, scope: site.scope, appliesAtSlot: site.appliesAtSlot,
        localGatePassed, guaranteedEffective: directive.guaranteed && localGatePassed });
    }
  }
  return { contributions: poolUniqueImpacts(contributions, row => diagnostics.push({ code: 'DUPLICATE_IMPACT', ...row })), diagnostics };
}

// Feed only actual current-site weather/local/global and the picked phenomenon, not forecasts or its eligible pool.
function collectImpactContributions(sources, index, site = {}) {
  const contributions = [], diagnostics = [];
  const siteKey = site.siteKey ?? impactSiteKey(site);
  if (!siteKey || !Number.isSafeInteger(site.appliesAtSlot)) return { contributions, diagnostics };
  for (const source of sources ?? []) {
    const entry = source?.entry;
    const sourceId = (entry?.code && entry.stableId || entry?.id) ?? entry?.codexId ?? entry?.sourceKey ?? entry?.name;
    if (!sourceId || entry.disabled || !entry.impactText || source.stage === '平息' || entry.stage === '平息'
      || (source.siteKey != null && source.siteKey !== siteKey)
      || (source.appliesAtSlot != null && source.appliesAtSlot !== site.appliesAtSlot)
      || !(index?.registry ?? impactBridgeDefaults).hasSource(source.sourceDomain)) continue;
    const parsed = parseImpactDirectives(entry.impactText, { sourceId, line: entry.impactLine ?? entry.w3?.impactLine, registry: index?.registry });
    const resolved = resolveImpacts(parsed.directives, index, { ...site, siteKey, sourceId, sourceName: entry.name,
      sourceDomain: source.sourceDomain, scope: source.scope ?? siteKey });
    diagnostics.push(...parsed.diagnostics, ...resolved.diagnostics);
    contributions.push(...resolved.contributions);
  }
  return { contributions: poolUniqueImpacts(contributions, row => diagnostics.push({ code: 'DUPLICATE_IMPACT', ...row })), diagnostics };
}

module.exports = { createImpactRegistry, parseImpactDirectives, resolveImpacts, combineImpactWeights, buildImpactIndex, collectImpactContributions, impactSiteKey, impactLinkerParse, impactLinkerResolve, impactLinkerWake };
