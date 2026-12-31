const { CREATURE_IMAGE_FIELDS } = require('./catalog/creatureEcologyCatalog');
const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { stripXsmRuleSectionsForProse } = require('./xsmYamlCompiler');
const { listDomainSignals, getDomainSignal, registerSignal, resolveSignalOptions, DOMAIN_SIGNAL_PRESETS, normalizeCustomRule, evaluateCustomDomainRule, readSignalValue } = require('./domainSignals');
const { stripWorkshopMeta, extractImageItems, loreScannerAliases, getLoreAuthorSource, expandWorldbookPackRows, classifyWorldbookEntry, w3ReadDossier, readLoreDossier } = require('./loreScanner');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, worldbookHasManagedKey, isBridgeEntry } = require('./catalog/worldbookTitleCatalog');
const { domainFrozenDto } = require('./domainRegistry');
const { authoringPersistenceProfile } = require('./domainPersistence');
const { rand01, poolModeMultiplier, poolAdmissionAllows } = require('./poolKernel');
const { poolAdmResolve } = require('./poolAdmission');
const authoringDefaultSignals = ['axis.temperature','axis.moisture','axis.mana'];

function authoringManifestPersistence(manifest) {
  const declaration = manifest?.persistenceProfile ?? manifest?.persistence;
  const profile = authoringPersistenceProfile(declaration, 'stateless');
  if (profile === 'stateless') return undefined;
  const key = profile === 'picked' ? 'picked' : profile === 'echo' ? 'echo' : 'seen';
  return {
    storageMode: 'namespaced', profile, domain: manifest.id,
    initialState: { domain: manifest.id, seen: [], [key]: [], records: [] },
    journalReducer(state, event) {
      if (!event || event.domain !== manifest.id || !event.entryId || !Number.isSafeInteger(event.originFloor)) return state;
      const current = state?.records || [];
      const row = { entryId:String(event.entryId), slot:Number.isSafeInteger(event.slot) ? event.slot : null,
        siteKey:typeof event.siteKey === 'string' ? event.siteKey : null, originFloor:event.originFloor };
      if (current.some(item => item.entryId === row.entryId && item.originFloor === row.originFloor)) return state;
      const seen = [...new Set([...(state?.seen || []).map(item => item?.entryId || item), row.entryId])];
      const records = [...current, row];
      return { ...state, seen, records, ...(key === 'seen' ? {} : { [key]: records }) };
    }
  };
}
function authoringManifestSpec(m) {
  const enabledSignals = Array.isArray(m.enabledSignals) ? [...new Set(m.enabledSignals.filter(id=>typeof id==='string'))] : [...authoringDefaultSignals];
  const dependencies = id => {
    const declared = getDomainSignal(id)?.dependsOnDomains || [];
    if (declared.length) return declared;
    const match = /^upstream\.([a-z][a-z0-9_]*)/.exec(id);
    if (match) return [match[1] === 'phenomena' ? 'phenology' : match[1]];
    if (id.startsWith('slot.')) return ['phenology'];
    return [];
  };
  const dependsOnDomains = [...new Set(Array.isArray(m.dependsOnDomains) ? m.dependsOnDomains.filter(id=>typeof id==='string').map(id=>id==='phenomena'?'phenology':id)
    : enabledSignals.flatMap(dependencies))];
  const { layout, ...rest } = m;
  return { ...rest, enabledSignals, dependsOnDomains, ...(layout && typeof layout==='object' && !Array.isArray(layout) ? {layout} : {}) };
}
function authoringReadCustomRule(content) {
  return mergeAstariaRules(readAstariaRuleBlock(content,'rules'),readAstariaRuleBlock(content,'custom-rules'));
}
const authoringIsManifestTitle = title => /^\[DLC\]\[(?:系统定义|图鉴定义)\]\[/u.test(worldbookDlcTitle(title));
function authoringTitleName(title, entryPrefix) {
  const suffix = title.replace(/\s*v?\d+(?:\.\d+)+$/i, '').trim();
  if (entryPrefix && suffix.startsWith(entryPrefix)) {
    return suffix.slice(entryPrefix.length).trim().replace(/^\[([^\]]+)\]$/, '$1');
  }
  return suffix.match(/\[([^\]]+)\]$/)?.[1];
}
function authoringValidPrefix(prefix) {
  const expansion = parseWorldExpansionTitle(prefix);
  return /^\[DLC\](?:\[[^\[\]\r\n]+\])+$/u.test(prefix) || Boolean(expansion && !expansion.domain && !expansion.isPack && expansion.prefix === prefix);
}
function authoringPrefixMatches(title,prefix) {
  const expansion = parseWorldExpansionTitle(title);
  if (!expansion) return title.startsWith(prefix);
  return !expansion.domain && !expansion.isPack && (prefix === `[DLC][${expansion.label}]` || parseWorldExpansionTitle(prefix)?.label === expansion.label);
}
function readDomainManifests(rows, warnings = []) {
  const defs = new Map(), counts = new Map();
  for (const row of rows) {
    if (!authoringIsManifestTitle(readWorldbookRowTitle(row)) || isBridgeEntry(row)
        || !/<%#\s*astaria-domain-manifest:v1\b/.test(row.content || '')) continue;
    const book = row._world || row.world || row.book || '';
    const warn = code => warnings.push({ code, source: book, uid: row.uid, severity: 'warning' });
    if (!row.disable && row.enabled !== false && !worldbookHasManagedKey(row)) warn('UNMANAGED_DOMAIN_MANIFEST');
    const m = readAstariaRuleBlock(row.content,'domain-manifest');
    if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(m.id) || typeof m.label !== 'string' || !m.label.trim()
        || typeof m.entryPrefix !== 'string' || !authoringValidPrefix(m.entryPrefix)
        || !Array.isArray(m.fields) || m.fields.length > 16 || m.fields.some(f => !f || typeof f.key !== 'string'
          || !f.key.trim() || ['__proto__','constructor','prototype'].includes(f.key) || !['text','textarea','select','number','tags'].includes(f.type))) continue;
    const { styleCss, html, ...data } = m;
    const dedicated = !/^\[DLC\]\[(?:天气|天象|灾厄|气象|现象|物候|生物|生灵|伴生|魔物|植物|材料|书籍|神秘学|系统定义|图鉴定义|总集|扩展|拓展|玩法机制)\]/u.test(m.entryPrefix);
    const spec = authoringManifestSpec({ ...data, book, allowCrossBookEntries: dedicated && m.allowCrossBookEntries === true,
      mode: m.mode === 'codex_only' ? 'codex_only' : 'sampled' });
    if (defs.has(m.id)) {
      const canonical = value => JSON.stringify({...value, book:''}, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
      if (canonical(defs.get(m.id)) !== canonical(spec)) warn('DUPLICATE_DOMAIN_MANIFEST');
      continue;
    }
    if ((counts.get(book) || 0) >= 8) { warn('DOMAIN_MANIFEST_LIMIT'); continue; }
    counts.set(book, (counts.get(book) || 0) + 1);
    defs.set(m.id, spec);
  }
  return defs;
}
function createManifestDomain(manifest) {
  const m=authoringManifestSpec(manifest);
  const parseEntries = rows => {
    const entries = new Map();
    for (const r of expandWorldbookPackRows(rows)) {
      const title = worldbookDlcTitle(readWorldbookRowTitle(r));
      const local = (r._world || r.world || r.book || '') === (m.book || '');
      if ((!local && !m.allowCrossBookEntries) || r.disable || r.enabled === false || isBridgeEntry(r)
          || authoringIsManifestTitle(title) || !authoringPrefixMatches(title,m.entryPrefix)) continue;
      const expansion = parseWorldExpansionTitle(title);
      const dossier = w3ReadDossier(r);
      const name = dossier.parent || dossier.fields['真名'] || dossier.fields['名称'] || expansion?.name || authoringTitleName(title,m.entryPrefix);
      if (!name || ['__proto__','constructor','prototype'].includes(name) || (!local && entries.has(name))) continue;
      const body = stripWorkshopMeta(stripXsmRuleSectionsForProse(r.content || '', m.id));
      const prose = readLoreDossier(body, m.id, name);
      if (/^(?:停用|禁用|关闭|false|disabled)$/i.test(prose.fields['状态'] || '')) continue;
      const fields = Object.fromEntries(m.fields.map(f => [f.key, f.slot === 'illustration' && CREATURE_IMAGE_FIELDS.includes(f.key)
        ? extractImageItems(r.content,[f.key])[0]?.url || '' : prose.fields[f.key] || (f.key === prose.travelerNoteLabel ? prose.travelerNote : '')]));
      const rules = normalizeCustomRule(authoringReadCustomRule(r.content));
      const summary = m.fields.find(f => f.visibility === 'public' && ['quote','section'].includes(f.slot) && fields[f.key]);
      const admission = poolAdmResolve({name,body,domain:m.id,fields,rules},{id:m.id,defaultChannel:m.defaultChannel||'wild_encounter',hasPoolPrerequisites:entry=>Object.keys(entry.rules||{}).length>0,classifyChannel:()=>m.defaultChannel||'wild_encounter'});
      entries.set(name,{ id:name, name, fields, rules, aliases:loreScannerAliases(r,name,fields), summary:summary ? fields[summary.key] : '',
        admission:m.mode === 'codex_only' ? {...admission, channel:'codex_only', poolEligible:false, scheduleKind:'none'} : admission });
    }
    return [...entries.values()];
  };
  const persistence = authoringManifestPersistence(m);
  return {id:m.id,label:m.label,version:1,manifest:m,consumes:m.dependsOnDomains,skipSamplingInPureChassis:true,
    codexViews:[{id:m.id,domain:m.id,label:m.label,kind:m.id,capabilities:['codex','search','prewarm'],textFloatHighlight:m.textFloatHighlight !== false,layout:m.codexView}],
    ...(persistence ? {persistence,collectTurnEvents({turnCtx,evalResult}) {
      if (!Number.isSafeInteger(turnCtx?.msgId) || !Array.isArray(evalResult?.pickedIds)) return [];
      return evalResult.pickedIds.filter(id=>typeof id==='string'&&id).map(entryId=>({domain:m.id,entryId,slot:Number.isSafeInteger(turnCtx.slot)?turnCtx.slot:null,
        siteKey:typeof turnCtx.siteKey==='string'?turnCtx.siteKey:null,originFloor:turnCtx.msgId}));
    }} : {}), worldbook:{parseEntries},
    evaluate({ envView, catalog, poolPolicy = {}, signalCtx, turnCtx }) {
      if (m.mode === 'codex_only') return { pickedIds: [], customSummary: '' };
      const items = [];
      for (const entry of catalog?.enabled ?? catalog?.all ?? []) {
        if (!poolAdmissionAllows(entry, true) || poolPolicy.mutedIds?.includes(entry.id)) continue;
        const { active, weight } = evaluateCustomDomainRule(entry.rules, signalCtx ?? { envView });
        if (!active) continue;
        const effectiveWeight = weight * poolModeMultiplier(poolPolicy.modes?.[entry.id]);
        const roll = rand01(`${envView.seed}|${envView.time.totalSlots}|${m.id}|${entry.id}`);
        items.push({ entry, weight: effectiveWeight, roll, score: -Math.log(Math.max(1e-9, roll)) / effectiveWeight });
      }
      const limit = Math.min(2, Math.max(1, Number(m.maxItemsPerTurn) || 1));
      const picked = items.sort((a, b) => a.score - b.score).slice(0, limit).map(item => item.entry);
      const lines = picked.map(entry => [entry.name, ...m.fields.filter(field => field.injectOnHere && field.slot !== 'illustration')
        .map(field => entry.fields[field.key])].filter(Boolean).join('：'));
      const text = lines.join('；');
      const result = { pickedIds: picked.map(entry => entry.id), customSummary: text ? `${m.promptHeader || m.label}：${text}` : '' };
      if (turnCtx?.auditInjection) {
        const selected = new Set(picked);
        const total = items.reduce((sum, item) => sum + item.weight, 0);
        result.auditCustomDraw = { domain: m.id, channel: 'custom_pool', outcome: picked.length ? 'picked' : 'empty',
          reason: picked.length ? '按加权随机得分排序取域内名额' : '无符合条件的候选', picked: result.pickedIds, limit,
          candidates: items.map(item => ({ id: item.entry.id, name: item.entry.name, weight: item.weight,
            probability: total > 0 ? item.weight / total : null, probabilityBasis: 'first_pick', roll: item.roll,
            score: Number.isFinite(item.score) ? item.score : null, picked: selected.has(item.entry),
            reason: selected.has(item.entry) ? '加权随机得分进入域内名额' : '权重竞争落选（达到本域抽选名额上限）' })) };
        result.auditItems = picked.map((entry, index) => ({ domain: m.id, name: entry.name, channel: 'random_pool',
          weight: items[index].weight, text: lines[index] }));
      }
      return result;
    }};
}

// Runtime metadata, codex prose and extension signals. No worldbook writer is needed.
function createAuthoringRegistry({ getSnap, getCatalog, getSignalContext, isDomainAvailable } = {}) {
  const adapters = new Map();
  const canonical = id => id === 'phenomena' ? 'phenology' : id;
  const prefixes = {
    weather: '[DLC][天气]', creature: '[DLC][魔物]', phenology: '[DLC][现象]',
    plant: '[DLC][植物]', material: '[DLC][材料]'
  };
  const available = id => !isDomainAvailable || isDomainAvailable(id === 'plant' ? 'material' : id);
  function getDomainMeta(domain) {
    const id = canonical(domain);
    const builtin = Object.hasOwn(prefixes, id);
    if (builtin && !available(id)) {
      throw Error('Unavailable authoring domain: ' + id);
    }
    if (adapters.has(id)) return { ...adapters.get(id) };
    if (!builtin) throw Error('Unknown authoring domain: ' + id);
    return { entryPrefix: prefixes[id], capabilities: ['codexPage'] };
  }
  function dossierSource(id, entry) {
    const source = entry.sourceEntry || entry.rawEntry || getLoreAuthorSource(entry);
    if (source) return source;
    if (!entry.rule || !entry.name) return entry;
    // A copied projection can lose its WeakMap association. Never guess between namesakes.
    const rows = getCatalog?.(id)?.all || [];
    const matches = rows.filter(row => row.name === entry.name && (!entry.sourceWorld || row.sourceWorld === entry.sourceWorld));
    return matches.length === 1 ? getLoreAuthorSource(matches[0]) : null;
  }
  function getEntryDossier(domain, entry) {
    const id = canonical(domain);
    let text = entry?.narrativeContent || entry?.content || entry?.body || '';
    if (entry && Object.hasOwn(prefixes, id) && available(id)) {
      const source = dossierSource(id, entry);
      if (typeof source?.content === 'string') {
        const rows = expandWorldbookPackRows([source]).filter(row => {
          if (row === source) return true;
          const kind = classifyWorldbookEntry(row);
          return kind?.role === 'entry' && (kind.subkind === 'plant' ? 'plant' : kind.domain) === id;
        });
        if (rows.length === 1) text = stripXsmRuleSectionsForProse(rows[0].content, id).trim() || text;
      }
    }
    const { fields, travelerNoteLabel, travelerNote, publicBody } = readLoreDossier(String(text), id, entry?.name || '');
    return domainFrozenDto({ fields, travelerNoteLabel, travelerNote, publicBody });
  }
  return {
    getDomainMeta, getEntryDossier,
    stripRuleSections: (domain, text) => stripXsmRuleSectionsForProse(String(text || ''), canonical(domain)),
    normalizeCustomRuleValue: normalizeCustomRule,
    evaluateCustomRule(id, entry, opt = {}) {
      const rule = entry?.rules || entry?.rule || authoringReadCustomRule(entry?.content || '');
      const defaults = getSignalContext?.(id) || {};
      return evaluateCustomDomainRule(rule, { ...defaults, ...opt, snapshot: opt.snapshot || getSnap?.(),
        envView: opt.envView || getSnap?.()?.environment }, opt);
    },
    readSignalValue, listDomainSignals, getDomainSignal, registerSignal, resolveSignalOptions,
    getDomainSignalPresets: () => DOMAIN_SIGNAL_PRESETS,
    registerAdapter(id, adapter) {
      adapters.set(id, adapter);
      return () => adapters.get(id) === adapter && adapters.delete(id);
    }
  };
}

module.exports = { createAuthoringRegistry, readDomainManifests, createManifestDomain };
