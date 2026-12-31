const TF_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
};
const PUBLIC_DOMAIN_LABELS = Object.freeze({ weather: '天象', phenology: '现象', monster: '魔物', creature: '魔物', plant: '植物', material: '材料' }); function publicTermArray(value) { return Array.isArray(value) ? value : []; } function tfDomainRank(domains, domain) { const index = Array.isArray(domains) ? domains.indexOf(domain) : -1; return index < 0 ? 999 : index; }



function publicTermId(entry) { return String(entry?.codexId ?? entry?.id ?? entry?.w3Id ?? entry?.sourceKey ?? entry?.name ?? ''); }
function publicTermCodexState(api, domain) {
  if (!api?.codex?.getDomainCodex) return {}; try { return api.codex.getDomainCodex(domain) || {}; } catch (error) { return {}; }
}
function publicTermEvaluatedState(api, domain, legacy) {
  try { return api?.domains?.getEvaluatedState?.(domain) || legacy?.() || {}; } catch (error) { return {}; }
}
function publicTermUnlocked(codex, entry, domain, state) {
  const name = entry?.name, id = publicTermId(entry); if (domain === 'monster') return Boolean(codex.unlocked?.[id] || codex.unlocked?.[name] || state.unlocked?.[id] || state.unlocked?.[name]); if (codex.unlocked?.[name] != null || codex.unlocked?.[id] != null) return Boolean(codex.unlocked[name] || codex.unlocked[id]); const pickedIds = publicTermArray(state?.pickedIds); const picked = publicTermArray(state?.picked).map(row => row?.id || row?.codexId || row?.entryId || row?.name); const seen = publicTermArray(codex.seen).concat(publicTermArray(codex.records).map(row => row?.entryId || row?.id)); const current = publicTermArray(state?.all).concat(publicTermArray(state?.candidates)).filter(row => row?.picked || row?.selected)
    .map(row => row?.id || row?.entryId || row?.entry?.id || row?.entry?.name); return [id, name].some(key => key && (pickedIds.includes(key) || picked.includes(key) || seen.includes(key) || current.includes(key)));
}
function publicTermCreatureLights(codex, state, entry) {
  const light = codex.fragmentLights?.[publicTermId(entry)] || state.fragmentLights?.[publicTermId(entry)] || {}; const manual = light.manual && typeof light.manual === 'object' ? light.manual : {}; const encounter = light.encounter && typeof light.encounter === 'object' ? light.encounter : {}; return { manual, encounter, keys: new Set([...Object.keys(manual), ...Object.keys(encounter)]) };
}
function publicTermPlantCandidateKeys(entry) {
  const name = entry?.name;
  return [...new Set([publicTermId(entry), entry?.entryId, entry?.id, entry?.codexId, entry?.w3Id, entry?.sourceKey, name, name ? 'plant:' + name : ''].filter(Boolean).map(String))];
}
function publicTermPlantSectionFloorsBag(codex, state) {
  for (const bag of [codex?.sectionFloors, state?.sectionFloors]) {
    if (bag && typeof bag === 'object') return bag;
  }
  return null;
}
function publicTermPlantSectionFloors(codex, state, entry) {
  const bag = publicTermPlantSectionFloorsBag(codex, state);
  if (!bag) return null;
  for (const key of publicTermPlantCandidateKeys(entry)) {
    if (Object.prototype.hasOwnProperty.call(bag, key) && bag[key] && typeof bag[key] === 'object') return bag[key];
  }
  return {};
}
const PUBLIC_PLANT_SECTION_ALIASES = Object.freeze({ growth: ['harvest'], harvest: ['growth'], usage: ['use_0'], use_0: ['usage'] });
function publicTermPlantLights(codex, state, entry) {
  const secMap = publicTermPlantSectionFloors(codex, state, entry);
  const encounter = {};
  if (secMap) {
    for (const key of Object.keys(secMap)) {
      if (!key) continue;
      encounter[key] = secMap[key];
      for (const alias of PUBLIC_PLANT_SECTION_ALIASES[key] || []) encounter[alias] = secMap[key];
    }
  }
  return { manual: {}, encounter, keys: new Set(Object.keys(encounter)) };
}
function publicTermPlantBrief(entry, lights) {
  const keys = lights?.keys instanceof Set ? lights.keys : new Set();
  const fields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  if (keys.has('definition')) {
    const def = String(fields['核心定义'] || entry?.summary || '').trim();
    if (def) return def;
  }
  if (keys.has('appearance')) {
    const app = String(fields['外观特征'] || fields['外形'] || entry?.appearance || '').trim();
    if (app) return app;
  }
  return '其余档案尚未点亮。';
}
function publicTermVisibleFragments(entry, lights, unlocked) {
  return unlocked ? publicTermArray(entry?.fragments).filter(fragment => lights.keys.has(fragment.key)) : [];
}
function publicTermImageUrls(entry) {
  const values = publicTermArray(entry?.imageUrls).concat(entry?.imageUrl || []); return [...new Set(values.map(value => String(value || '').trim()).filter(value => /^https?:\/\/[^\s"'<>]+$/i.test(value)))];
}
function publicTermSearchText(entry, domain, unlocked, fragments) {
  if (!unlocked) return ''; const values = domain === 'monster'
    ? [entry.name, ...fragments.map(fragment => fragment.label), ...fragments.map(fragment => fragment.name)]
    : [entry.name, entry.category, entry.categoryLabel, entry.severityLabel, entry.grade, entry.classification,
      entry.summary, entry.hook, entry.appearance, entry.usage, entry.travelerNote,
      entry.fields?.['景象'], entry.fields?.['核心定义'], entry.fields?.['外观特征'], entry.fields?.['特性与用途']]; return values.filter(value => typeof value === 'string' && value.trim()).join('\n');
}
function publicTermImageUnmasked(codex, entry, domain, state, unlocked, lights) {
  if (!unlocked) return false;
  const id = publicTermId(entry), name = entry?.name;
  if (domain === 'monster') {
    if (lights?.keys?.has('appearance')) return true;
    if (codex?.imageUnmasked && Object.prototype.hasOwnProperty.call(codex.imageUnmasked, id)) return Boolean(codex.imageUnmasked[id]);
    const card = state?.unlocked?.[id] ?? codex?.unlocked?.[id];
    if (card && typeof card === 'object' && Object.prototype.hasOwnProperty.call(card, 'imageUnmasked')) return Boolean(card.imageUnmasked);
    return true;
  }
  if (domain === 'plant') {
    for (const key of publicTermPlantCandidateKeys(entry)) {
      if (codex?.imageUnmasked && Object.prototype.hasOwnProperty.call(codex.imageUnmasked, key)) return Boolean(codex.imageUnmasked[key]);
      if (state?.imageUnmasked && Object.prototype.hasOwnProperty.call(state.imageUnmasked, key)) return Boolean(state.imageUnmasked[key]);
    }
    const secMap = publicTermPlantSectionFloors(codex, state, entry);
    if (secMap) return Object.prototype.hasOwnProperty.call(secMap, 'appearance') || Boolean(lights?.keys?.has('appearance'));
  }
  return true;
}
function buildPublicTermIndex({ api, catalogs = {}, legacy = {} } = {}) {
  if (typeof api?.codex?.getDisclosureIndex === 'function') {
    const disclosure = api.codex.getDisclosureIndex();
    const views = (disclosure.views || []).filter(view => view.textFloatHighlight !== false);
    const excluded = new Set((disclosure.views || []).filter(view => view.textFloatHighlight === false).map(view => view.id));
    const visibleRows = (disclosure.rows || []).filter(row => !excluded.has(row.viewId));
    const byDomain = new Map();
    for (const item of visibleRows) {
      const id = item.subkind === 'plant' ? 'plant' : item.catalogDomain;
      if (!byDomain.has(id)) byDomain.set(id, {
        codex: publicTermCodexState(api, id), state: publicTermEvaluatedState(api, id)
      });
    }
    const rows = visibleRows.map(item => {
      const domain = item.kind === 'creature' ? 'monster' : item.kind;
      const backendDomain = item.subkind === 'plant' ? 'plant' : item.catalogDomain;
      const { codex, state } = byDomain.get(backendDomain);
      const entry = { ...item.entry, _awDisclosure: item };
      const lights = domain === 'monster' ? publicTermCreatureLights(codex, state, entry)
        : domain === 'plant' ? publicTermPlantLights(codex, state, entry)
          : { manual: {}, encounter: {}, keys: new Set() };
      const fragments = publicTermVisibleFragments(entry, lights, item.unlocked);
      return { domain, backendDomain, entry, codex, state, unlocked: item.unlocked, imageUnmasked: item.imageUnmasked,
        lights, fragments, hasSectionGate: item.hasSectionGate, brief: item.brief, scopeText: item.scopeText,
        ref: item.ref, pageId: item.pageId, imageUrls: publicTermImageUrls(entry),
        searchText: publicTermSearchText(entry, domain, item.unlocked, fragments) };
    });
    const domains = views.map(view => view.kind === 'creature' ? 'monster' : view.kind);
    rows.sort((a, b) => b.entry.name.length - a.entry.name.length || tfDomainRank(domains, a.domain) - tfDomainRank(domains, b.domain));
    const byName = new Map();
    const registerTerm = (term, row) => {
      const key = String(term || '').trim(); if (!key) return;
      const list = byName.get(key) || [];
      if (!list.some(item => item.domain === row.domain && publicTermId(item.entry) === publicTermId(row.entry))) list.push(row);
      byName.set(key, list);
    };
    for (const row of rows) { registerTerm(row.entry.name, row); for (const alias of publicTermArray(row.entry.aliases)) registerTerm(alias, row); }
    const labels = { ...PUBLIC_DOMAIN_LABELS };
    for (const view of views) labels[view.kind === 'creature' ? 'monster' : view.kind] = view.label;
    return { rows, byName, domains, labels, revision: disclosure.revision };
  }
  const codexCache = new Map();
  const getCodex = backendDomain => {
    if (!codexCache.has(backendDomain)) {
      const base = backendDomain === 'weather' && !api?.codex?.getDomainCodex && legacy.weatherCodex
        ? legacy.weatherCodex() : publicTermCodexState(api, backendDomain);
      if (backendDomain === 'plant') {
        const own = base && typeof base === 'object' ? base : {};
        const hasOwn = Boolean(
          (own.unlocked && Object.keys(own.unlocked).length)
          || (Array.isArray(own.seen) && own.seen.length)
          || (own.sectionFloors && Object.keys(own.sectionFloors).length)
          || (own.imageUnmasked && Object.keys(own.imageUnmasked).length));
        if (!hasOwn) {
          // Legacy hosts only expose a combined material codex; merge its unlock records.
          const material = getCodex('material') || {};
          codexCache.set(backendDomain, {
            ...material, ...own,
            unlocked: { ...(material.unlocked || {}), ...(own.unlocked || {}) },
            seen: [...(Array.isArray(material.seen) ? material.seen : []), ...(Array.isArray(own.seen) ? own.seen : [])]
          });
          return codexCache.get(backendDomain);
        }
      }
      codexCache.set(backendDomain, base);
    }
    return codexCache.get(backendDomain);
  };
  const rows = []; const add = (entry, domain, backendDomain, state) => {
    if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || entry.disabled || (entry.role && entry.role !== 'entry')) return; const codex = getCodex(backendDomain); const unlocked = publicTermUnlocked(codex, entry, domain, state); const lights = domain === 'monster' ? publicTermCreatureLights(codex, state, entry) : domain === 'plant' ? publicTermPlantLights(codex, state, entry) : { manual: {}, encounter: {}, keys: new Set() }; const imageUnmasked = publicTermImageUnmasked(codex, entry, domain, state, unlocked, lights); const fragments = publicTermVisibleFragments(entry, lights, unlocked); const hasSectionGate = domain === 'plant' && Boolean(publicTermPlantSectionFloorsBag(codex, state)); rows.push({ domain, backendDomain, entry, codex, state, unlocked, imageUnmasked, lights, fragments, hasSectionGate,
      imageUrls: publicTermImageUrls(entry), searchText: publicTermSearchText(entry, domain, unlocked, fragments) });
  }; const weather = catalogs.weather || legacy.weather?.(), phenology = catalogs.phenology || legacy.phenology?.(); const creature = catalogs.creature || legacy.creature?.(), material = catalogs.material || legacy.material?.(); const weatherState = publicTermEvaluatedState(api, 'weather'); const phenologyState = publicTermEvaluatedState(api, 'phenology', legacy.phenologyState); const creatureState = publicTermEvaluatedState(api, 'creature', legacy.creatureState); const materialState = publicTermEvaluatedState(api, 'material'); for (const entry of publicTermArray(weather?.all ?? weather?.enabled)) add(entry, 'weather', 'weather', weatherState); for (const entry of publicTermArray(phenology?.all ?? phenology?.enabled)) add(entry, 'phenology', 'phenology', phenologyState); for (const entry of publicTermArray(creature?.all ?? creature?.entries)) {
    if (entry.subkind === 'plant' || entry.subdomain === 'plant' || entry.domain === 'plant') add(entry, 'plant', 'plant', materialState); else add(entry, 'monster', 'creature', creatureState);
  }
  for (const entry of publicTermArray(material?.all ?? material?.enabled)) {
    if (entry.subkind === 'plant' || entry.domain === 'creature') {
      if (!rows.some(row => row.domain === 'plant' && publicTermId(row.entry) === publicTermId(entry))) add(entry, 'plant', 'plant', materialState);
    } else add(entry, 'material', 'material', materialState);
  }
  const domains = Array.from(new Set(rows.map(row => row.domain)));
  rows.sort((a, b) => b.entry.name.length - a.entry.name.length || tfDomainRank(domains, a.domain) - tfDomainRank(domains, b.domain)); const byName = new Map();
  const registerTerm = (term, row) => {
    const key = String(term || '').trim();
    if (!key) return;
    const list = byName.get(key) || [];
    if (!list.some(item => item.domain === row.domain && publicTermId(item.entry) === publicTermId(row.entry))) list.push(row);
    byName.set(key, list);
  };
  for (const row of rows) {
    registerTerm(row.entry.name, row);
    for (const alias of publicTermArray(row.entry.aliases)) registerTerm(alias, row);
  }
  return { rows, byName, domains, labels: PUBLIC_DOMAIN_LABELS };
}
function tfNormalizeMiniDomain(domain) {
  const aliases = { creature: 'monster', phenomena: 'phenology', flora: 'plant' };
  const value = String(domain || '').trim();
  return aliases[value] || value || 'weather';
}

function tfMiniDomainLabel(index, domain) {
  const id = tfNormalizeMiniDomain(domain);
  return (index && index.labels && index.labels[id]) || PUBLIC_DOMAIN_LABELS[id] || '天象';
}

function findPublicTermRows(index, name, domain) {
  const rows = index?.byName?.get?.(name) || []; if (!domain) return rows[0] ? [rows[0]] : []; const aliases = domain === 'creature' ? ['monster', 'plant'] : domain === 'phenomena' ? ['phenology'] : [domain]; const exact = rows.find(row => aliases.includes(row.domain)); return exact ? [exact] : [];
}
function publicTermLabel(row) {
  if (row?.domain?.startsWith('custom_')) return row.entry?._awDisclosure?.label || '附录';
  if (!row || !row.entry) return ''; const cleanMacro = (raw, fallback) => (String(raw || '').split(/\s*[-－—~～·/／|｜]\s*/)[0].trim() || fallback); if (row.domain === 'monster') return row.unlocked ? (row.entry.category || '魔物') : cleanMacro(row.entry.category, '魔物'); if (row.domain === 'plant' || row.domain === 'material') return PUBLIC_DOMAIN_LABELS[row.domain]; if (row.domain === 'phenology') {
    const rawCat = row.entry.categoryLabel || row.entry.category || '现象'; return row.unlocked ? rawCat : cleanMacro(rawCat, '现象');
  }
  return TF_TIER_LABELS[row.entry.tier] || row.entry.tierLabel || cleanMacro(row.entry.tier, '天象');
}

module.exports = {
  TF_TIER_LABELS,
  publicTermId,
  publicTermCodexState,
  publicTermEvaluatedState,
  publicTermUnlocked,
  publicTermCreatureLights,
  publicTermPlantCandidateKeys,
  publicTermPlantSectionFloorsBag,
  publicTermPlantSectionFloors,
  publicTermPlantLights,
  publicTermPlantBrief,
  publicTermVisibleFragments,
  publicTermImageUrls,
  publicTermSearchText,
  publicTermImageUnmasked,
  buildPublicTermIndex,
  tfNormalizeMiniDomain,
  tfMiniDomainLabel,
  findPublicTermRows,
  publicTermLabel
};
