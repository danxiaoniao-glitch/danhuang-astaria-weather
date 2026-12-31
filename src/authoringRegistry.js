const { CREATURE_IMAGE_FIELDS } = require('./catalog/creatureEcologyCatalog');
const { readAstariaRuleBlock, mergeAstariaRules, normalizeWeatherRule } = require('./weatherRuleEngine');
const { compileXsmNaturalYaml, mergeThreeLayerRules, serializeXsmNaturalYaml, xsmYamlLeafRecords, xsmYamlComparable, xsmYamlEditNatural,
  xsmYamlStripSpans, xsmYamlConversionError, xsmYamlEqual, xsmYamlMerge, xsmYamlGet, xsmYamlSet, stripXsmRuleSectionsForProse, splitEntrySections } = require('./xsmYamlCompiler');
const { listDomainSignals, getDomainSignal, registerSignal, resolveSignalOptions, DOMAIN_SIGNAL_PRESETS, normalizeCustomRule, evaluateCustomDomainRule, readSignalValue } = require('./domainSignals');
const { parseLoreEntries, stripWorkshopMeta, extractField, extractImageItems, loreScannerAliases, getLoreAuthorSource, expandWorldbookPackRows, classifyWorldbookEntry, w3ReadDossier, readLoreDossier, parseMonths } = require('./loreScanner');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, worldbookHasManagedKey, isBridgeEntry } = require('./catalog/worldbookTitleCatalog');
const { parseCreatureEntries, evaluateCreature } = require('./creatures');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('./phenologyRuleEngine');
const { entryCatalogDiagnostics } = require('./entryDiagnostics');
const { parseW3ResourceEntries } = require('./floraMaterialPool');
const { computeRawSubRegion, projectSiteSafety, normalizeEnvironmentView } = require('./envKernel');
const { readSite } = require('./phenology');
const { parseWorldTime, FESTIVALS } = require('./calendar');
const { REGIONS } = require('./regions');
const { domainFrozenDto } = require('./domainRegistry');
const { getEffectiveGeo, getGeoRevision, effGeoMatchesScope } = require('./effectiveGeo');
const { computeWorldWeather, evaluateEntryRadar, matchEntryCondition, buildRegionSpecialPlan, buildLocalSurprisePlan,
  executeWeatherPlan, resolvePhenomenonBaseOverride, weatherFixedGlobalVisible } = require('./engine');
const { DEV_TIER_META, COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP, createDefaultDevForm, buildAuthoringGuideText, buildTavernWorldbookEntry, buildLoreEntryContent, listAvailableWorldbooks, savePhenomenonToWorldbook, devWorldbookDefaults, createW3ResourcePersistence, authoringPersistenceProfile } = require('./devEditor');
const { rand01, poolModeMultiplier, poolAdmissionAllows } = require('./poolKernel');
const { poolAdmResolve, poolAdmMatchGeo } = require('./poolAdmission');
const authoringDefaultSignals = ['axis.temperature','axis.moisture','axis.mana'];
const { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots } = require('./catalog/authoringCatalog');
const { SCRIPT_VERSION } = require('./versioning');
const { xsmYamlLexicon } = require('./catalog/xsmLexiconCatalog');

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
// Project one draft through the production pools. Forecasts, other regions' live draws and UI DTOs
// are not needed for each probe. Only catalog-independent raw readings survive between drafts.
function createAuthoringWeatherSampler() {
  const hours = { morning:'08:00', noon:'12:00', dusk:'18:00', night:'22:00' };
  const rawSites = new Map();
  let scope;
  return function sample(entry, catalog, snap) {
    const year = snap.environment.time.year || 488, seed = snap.seed || 'astaria-default';
    const key = JSON.stringify([getGeoRevision(),seed,year]);
    if (scope !== key) { rawSites.clear(); scope = key; }
    // The runtime treats the compiled `all` sentinel as unrestricted, not an hour key.
    const periods = entry.periods?.length && !entry.periods.includes('all') ? entry.periods : Object.keys(hours);
    const dates = new Map();
    const fixed = entry.rule.effects?.globalScope === 'always';
    const sitesOf = r => {
      const targetIds = entry.subRegionIds?.length ? entry.subRegionIds : entry.v2GeoScope?.subRegionIds;
      const named = r.subRegions.filter(sr => targetIds?.includes(sr.id));
      if (!named.length) return r.subRegions;
      const defaultSub = r.subRegions[0];
      return defaultSub && !named.includes(defaultSub) ? [defaultSub, ...named] : named;
    };
    return REGIONS.map(r => ({regionId:r.id, seasons:[2,5,8,11].map(mid => {
      if (entry.regionIds?.length && !entry.regionIds.includes(r.id)) return 0;
      // Disasters are host events, not an unconditional random sky.
      if (entry.tier === 'disaster' && !snap.disasters?.some(d=>d.name===entry.name && d.regions.includes(r.id))) return 0;
      const allowed = entry.rule.time?.regionMonthOverrides?.[r.id] ?? entry.months;
      const months = !allowed?.length || allowed.includes(mid) ? [mid] : allowed.filter(m=>Math.abs(m-mid)<=1);
      const daysByMonth = new Map(months.map(m=>[m,new Set([1,15,24])]));
      for (const [date,festival] of Object.entries(FESTIVALS)) {
        const [m,d] = date.split('-').map(Number);
        if (Math.abs(m-mid)<=1 && (!allowed?.length || allowed.includes(m)) && entry.rule.time?.festivals?.includes(festival)) {
          if (!daysByMonth.has(m)) daysByMonth.set(m,new Set());
          daysByMonth.get(m).add(d);
        }
      }
      let peak = 0;
      for (const [m,days] of daysByMonth) for (const day of days) for (const period of periods) {
        if (!hours[period]) continue;
        const dateKey = `${m}-${day}-${period}`;
        if (!dates.has(dateKey)) {
          const weekday = '一二三四五六日'[((m-1)*30+day-1)%7];
          dates.set(dateKey,parseWorldTime(`复兴纪元${year}年-${m}月-${day}日-星期${weekday}-${hours[period]}`));
        }
        const dt = dates.get(dateKey);
        for (const sr of sitesOf(r)) {
          const cacheKey = `${sr.id}:${dt.totalSlots}`;
          if (!rawSites.has(cacheKey)) rawSites.set(cacheKey,computeRawSubRegion(seed,r,sr,dt,false));
          const {srLoc, srCel, axes, rawBase} = rawSites.get(cacheKey);
          if (entry.geoScope && !effGeoMatchesScope(entry.geoScope,r.id,sr.id)) continue;
          if (fixed && weatherFixedGlobalVisible(entry,srCel)) return 100;
          if (fixed && entry.v2GeoScope && !poolAdmMatchGeo(entry.v2GeoScope,{regionId:r.id,subRegionId:sr.id,geoScopeSubRegionId:sr.id,raw:sr.name})) continue;
          const local = ['local_micro','local_rare'].includes(entry.rule.pool?.channel) ||
            ((!entry.rule.pool?.channel || entry.rule.pool.channel==='auto') && ['micro','grace','sovereign'].includes(entry.tier));
          if (!local && entry.tier !== 'disaster' && !matchEntryCondition(entry,r,dt,rawBase,axes,srCel,srLoc,false)) continue;
          if (entry.v2GeoScope) return 34;
          const macro = buildRegionSpecialPlan(seed,r,dt,rawBase,axes,srCel,catalog,snap.disasters,null,null,null,srLoc);
          if (macro.disaster) { if (macro.disaster.name===entry.name) return 100; continue; }
          let plan = macro;
          if (local) {
            const special = executeWeatherPlan(macro,rand01(`${seed}|${r.id}|${sr.id}|${dt.totalSlots}|spec`));
            const base = resolvePhenomenonBaseOverride(special,rawBase,dt,srCel);
            if (!matchEntryCondition(entry,r,dt,base,axes,srCel,srLoc,false)) continue;
            plan = buildLocalSurprisePlan(seed,srLoc,dt,base,axes,srCel,catalog,null,special?.name);
          }
          const hit = plan.candidates.find(c=>c.entry.name===entry.name);
          if (hit) peak = Math.max(peak,hit.probability);
        }
      }
      return Math.round(peak*10000)/100;
    })}));
  };
}

function authoringStandaloneSource(raw) {
  if (!raw?._isPackedBlock) return raw;
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !key.startsWith('_pack') && key !== '_isPackedBlock'));
}

function createAuthoringRegistry(host,refresh,getSnap,getCatalog,getSignalContext,isDomainAvailable) {
  const weatherMatrix = createAuthoringWeatherSampler();
  const adapters=new Map(), canonical=id=>id==='phenomena'?'phenology':id;
  const protocols={weather:'rules',creature:'creature-rules',phenology:'phenology-rules',plant:'plant-rules',material:'material-rules'};
  const specs={weather:{entryPrefix:'[DLC][天气]',DEV_TIER_META,COVENANT_CLAUSES,createDefaultDevForm,buildAuthoringGuideText,capabilities:['studioEditor','codexPage']},creature:{entryPrefix:'[DLC][魔物]',capabilities:['studioEditor','codexPage']},phenology:{entryPrefix:'[DLC][现象]',capabilities:['studioEditor','codexPage']},plant:{entryPrefix:'[DLC][植物]',capabilities:['studioEditor','codexPage']},material:{entryPrefix:'[DLC][材料]',capabilities:['studioEditor','codexPage']}};
  function authoringMatchesBookRow(id, raw, entryPrefix) {
    if (isBridgeEntry(raw)) return false;
    const rawContent = String(raw?.content || '');
    if (/^\s*<%[_=-]?/.test(rawContent) && !/^\s*<%#\s*astaria-/.test(rawContent) && /^\s*(?:<event>|$)/.test(rawContent.replace(/<%[\s\S]*?%>/g, ''))) return false;
    const title = worldbookDlcTitle(readWorldbookRowTitle(raw));
    if (!Object.hasOwn(specs, id)) return Boolean(entryPrefix && authoringPrefixMatches(title,entryPrefix));
    // A tagged instruction can contain a complete example dossier; its body cannot opt it into an import.
    const untagged = !title.startsWith('[') || (/^\[DLC\]\[(?:玩法机制|扩展|拓展)\]/u.test(title) && worldbookHasManagedKey(raw));
    const classification = classifyWorldbookEntry(raw, { allowDossierFallback: untagged });
    if (classification) return (classification.subkind === 'plant' ? 'plant' : classification.domain) === id && classification.role === 'entry';
    return Boolean(entryPrefix && title.startsWith(entryPrefix)) || (!raw?._isPackedBlock && untagged);
  }
  function requireAvailable(id){
    if(Object.hasOwn(specs,id)&&isDomainAvailable&&!isDomainAvailable(id==='plant'?'material':id))
      throw Error('Unavailable authoring domain: '+id);
  }
  function meta(id){id=canonical(id);requireAvailable(id);const value=adapters.get(id)||specs[id];if(!value)throw Error('Unknown authoring domain: '+id);return {...value};}
  const hasError=ds=>ds.some(d=>d.severity==='error');
  const uniqueDiagnostics=ds=>[...new Map(ds.map(d=>[`${d.line}:${d.code}:${d.fieldPath}:${d.token || ''}`,d])).values()].sort((a,b)=>a.line-b.line);
  function parseEntry(id,raw){return id==='weather'?parseLoreEntries([raw]).all[0]:id==='creature'?parseCreatureEntries([raw])[0]:['plant','material'].includes(id)?parseResource(raw):parsePhenomenaEntries([raw])[0];}
  function parseResource(raw) {
    const catalog = parseW3ResourceEntries([raw]);
    return catalog.all[0] || catalog.ambientPlants?.[0];
  }
  function rawSource(id,raw){
    if(raw?.sourceEntry)return raw.sourceEntry;if(raw?.rawEntry)return raw.rawEntry;
    const direct=getLoreAuthorSource(raw);if(direct)return direct;
    if(raw?.rule&&raw.name){
      const cat=getCatalog?.(id),matches=(cat?.all||[]).filter(e=>e.name===raw.name&&(!raw.sourceWorld||e.sourceWorld===raw.sourceWorld));
      return matches.length===1?getLoreAuthorSource(matches[0])||null:null;
    }
    return raw;
  }
  function inspectEntry(id,rawEntry){
    id=canonical(id);requireAvailable(id);
    const source=rawSource(id,rawEntry);
    const scoped=source&&expandWorldbookPackRows([source]).filter(row=>row===source||authoringMatchesBookRow(id,row,specs[id]?.entryPrefix));
    const raw=scoped?.length===1?scoped[0]:null;
    if(!protocols[id])return null;
    if(!raw||typeof raw.content!=='string')return {entry:null,sourceContent:null,narrativeContent:'',explicitRule:{},sources:{},sourceFormat:'plain',diagnostics:xsmYamlConversionError('','未找到此条目的原始世界书正文。').diagnostics};
    const sourceContent=raw.content,entry=parseEntry(id,raw)||null;
    const expectedHeader=new RegExp(`<%#\\s*astaria-${protocols[id]}:v1\\b`);
    const hasLegacy=expectedHeader.test(sourceContent);
    let decoded={},invalid=false;
    if(hasLegacy)try{decoded=readAstariaRuleBlock(sourceContent,protocols[id],{strict:true});}catch{invalid=true;}
    const legacy=id==='weather'?normalizeWeatherRule(decoded,{naturalPaths:[]}):decoded;
    const natural=compileXsmNaturalYaml(sourceContent,id,getEffectiveGeo(),{authorityTier:legacy.authorityTier,tier:entry?.tier});
    const {split}=natural,malformed=hasLegacy&&(invalid||split.legacyBlocks.length!==1);
    const canonicalLegacy=id==='weather'&&split.hasNatural?normalizeWeatherRule(legacy,{naturalPaths:['geo.allowedRegions','time.allowedPeriods'].filter(p=>xsmYamlGet(legacy,p.split('.'))!==undefined&&xsmYamlGet(legacy,p.split('.').slice(0,-1).concat(p.endsWith('Regions')?'regionIds':'periods'))===undefined)}):legacy;
    const merged=mergeThreeLayerRules({},canonicalLegacy,natural),sources={};
    const leaves=(o,path=[])=>Object.entries(o||{}).forEach(([k,v])=>{const p=[...path,k];if(v&&typeof v==='object'&&!Array.isArray(v))leaves(v,p);else sources[p.join('.')]={layer:2,line:split.legacyBlocks[0]?.line??null};});
    leaves(canonicalLegacy);for(const [p,s] of Object.entries(xsmYamlLeafRecords(natural)))sources[p]={layer:3,line:s.line};
    const refs = entry ? entryCatalogDiagnostics(getCatalog, { domain: id, entry }) : [];
    const diagnostics=uniqueDiagnostics([...merged.diagnostics,...entry?.diagnostics||[],...refs,...(malformed?[{code:'INVALID_LEGACY_BLOCK',severity:'error',line:split.legacyBlocks[0]?.line??sourceContent.slice(0,sourceContent.search(expectedHeader)).split('\n').length,fieldPath:'旧式规则',message:'旧规则块不能安全解码或重复声明。',suggestion:'核对协议头及 JSON，或显式删除有问题的旧块。'}]:[])]);
    return {entry,...(raw._isPackedBlock?{sourceEntry:raw}:{}),sourceContent,narrativeContent:stripWorkshopMeta(split.narrativeBody),explicitRule:merged.rule,sources,sourceFormat:split.hasNatural?(hasLegacy?'mixed':'yaml'):hasLegacy?'ejs':'plain',diagnostics};
  }
  function preview(id,form){
    id=canonical(id);const a=meta(id);if(a.previewEntry)return a.previewEntry(form);
    const resourceDiagnostics=[];
    if(['plant','material'].includes(id)){
      const cleanName=String(form.name||'').trim();
      const diagnostics=resourceDiagnostics;
      if(!cleanName)diagnostics.push({code:'EMPTY_NAME',severity:'error',line:1,fieldPath:'名称',message:'请填写条目名称'});
      const imageRaw=form.fields?.['图鉴配图']??form.imageUrl??'';
      if(String(imageRaw||'').trim()){
        try{const u=new URL(String(imageRaw).trim());if(!['http:','https:'].includes(u.protocol)||u.username||u.password||/\s/.test(String(imageRaw).trim()))throw Error();}
        catch{diagnostics.push({code:'INVALID_IMAGE_URL',severity:'error',line:1,fieldPath:'图鉴配图',message:'请填写以 http:// 或 https:// 开头的有效图片直链'});}
      }
    }
    const native=id==='weather'?buildTavernWorldbookEntry(form,0):devWorldbookDefaults(form);
    const title=String(form.comment ?? '').trim() || readWorldbookRowTitle(form.sourceEntry || form.rawEntry)
      || native.comment || `${a.entryPrefix}[${form.name}]`;
    const original=form.sourceContent??form.sourceEntry?.content??form.rawEntry?.content;
    const originalNarrative=typeof original==='string'&&protocols[id]?stripWorkshopMeta(compileXsmNaturalYaml(original,id,getEffectiveGeo()).split.narrativeBody):null;
    const body=(form.content===originalNarrative&&original!==undefined?original:form.content)??original??native.content??[`${form.name}:`,...Object.entries(form.fields||{}).map(([k,v])=>`  ${k}: ${v}`)].join('\n');
    const dto=content=>({...native,uid:form.uid??0,comment:title,name:title,content});
    if(!protocols[id]||authoringIsManifestTitle(title)||/<%#\s*astaria-(?:domain-manifest|geo-patch):v1/.test(body)&&!form.rule){
      const content=form.rule?`${stripWorkshopMeta(body)}\n<%# astaria-${protocols[id]||'custom-rules'}:v1\n${JSON.stringify(form.rule,null,2)}\n%>`:body;
      return {title,content,entry:dto(content),diagnostics:[],canSave:true};
    }
    const source=inspectEntry(id,{...dto(body),rule:undefined});
    const split=compileXsmNaturalYaml(body,id,getEffectiveGeo()).split, geo=getEffectiveGeo();
    const requested=form.ruleFormat||'preserve',dirty=(form.dirtyPaths||[]).filter(p=>typeof p==='string'&&!p.startsWith('fields.')&&!p.split('.').some(k=>['__proto__','constructor','prototype'].includes(k)));
    const edited=original===undefined||dirty.length||requested!=='preserve';
    const input=id==='weather'?normalizeWeatherRule(form.rule||{},{naturalPaths:[]}):form.rule||{};
    const before=source.explicitRule,after=original===undefined?xsmYamlMerge(before,input):xsmYamlMerge(before);
    for(const p of dirty){const keys=p.split('.'),v=xsmYamlGet(input,keys);xsmYamlSet(after,keys,v);}
    if(original!==undefined&&!dirty.length&&requested!=='preserve'&&form.rule)Object.assign(after,xsmYamlMerge(after,input));
    let content=body,diagnostics=source.diagnostics;
    const emitEjs=(text,rule,spans)=>{
      const data=JSON.stringify(rule,null,2).replace(/%>/g,'%\\u003e');
      const nl=text.includes('\r\n')?'\r\n':'\n';
      const block=`<%# astaria-${protocols[id]}:v1\n${data}\n%>`.replace(/\n/g,nl);
      if(spans.length===1){const s=spans[0];return text.slice(0,s.start)+block+text.slice(s.end);}
      return `${text}${text&&!text.endsWith('\n')?nl:''}${block}`;
    };
    if(!hasError(diagnostics)&&edited){
      if(requested==='yaml')({content,diagnostics}=serializeXsmNaturalYaml(id,{content:body,sourceContent:body,rule:after,effectiveGeo:geo}));
      else if(requested==='ejs'){
        const yamlRule=compileXsmNaturalYaml(body,id,geo),bad=source.diagnostics.some(d=>['UNIMPLEMENTED_ENGINE_CAPABILITY','UNKNOWN_GEO_NAME'].includes(d.code));
        const hasComment=split.sections.some(s=>s.text.split(/\r?\n/).some(l=>/^\s*#|\s+#/.test(l)));
        if(bad||hasComment||source.sourceFormat==='mixed'&&source.diagnostics.some(d=>d.code==='LEGACY_BLOCK_OVERRIDDEN'))({content,diagnostics}=xsmYamlConversionError(body,'原稿含重叠规则、未实现声明、未解析地名或规则注释；不能无损转换成旧块。'));
        else if(Object.keys(after).length||split.legacyBlocks.length){
          // Preserve top-level identity and flat prose fields. Only protocol-owned spans are removed.
          const base=xsmYamlStripSpans(split.narrativeBody,compileXsmNaturalYaml(split.narrativeBody,id,geo).split.legacyBlocks);
          const explicit=xsmYamlMerge(after);
          if(id==='weather'){
            if(Object.hasOwn(yamlRule.patch.time||{},'periods'))(explicit.time||={}).allowedPeriods=explicit.time.periods;
            if(Object.hasOwn(yamlRule.patch.geo||{},'regionIds'))(explicit.geo||={}).allowedRegions=source.entry?.geoScope?.restricted?source.entry.regionIds:null;
          }
          content=emitEjs(base,explicit,[]);
          const check=inspectEntry(id,{...dto(content),rule:undefined});
          if(!xsmYamlEqual(xsmYamlComparable(id,explicit),xsmYamlComparable(id,check.explicitRule)))({content,diagnostics}=xsmYamlConversionError(body,'目标旧式块无法保留全部显式规则。'));
        }
      }else if(split.hasNatural&&dirty.length){
        const forceLegacy=source.sourceFormat==='mixed',old=readAstariaRuleBlock(body,protocols[id]),initial=compileXsmNaturalYaml(body,id,geo,{authorityTier:old.authorityTier,tier:source.entry?.tier}).patch;
        const next=xsmYamlMerge(initial),l2=xsmYamlMerge(old),paths=[];
        for(const p of dirty){const keys=p.split('.');if(forceLegacy&&source.sources[p]?.layer===2)xsmYamlSet(l2,keys,xsmYamlGet(after,keys));else {xsmYamlSet(next,keys,xsmYamlGet(after,keys));paths.push(p);}}
        if(paths.length)({content,diagnostics}=xsmYamlEditNatural(id,body,initial,next,geo,paths));
        if(!hasError(diagnostics)&&!xsmYamlEqual(old,l2))content=emitEjs(content,l2,compileXsmNaturalYaml(content,id,geo).split.legacyBlocks);
      }else if(!split.hasNatural&&Object.keys(after).length&&(dirty.length||original===undefined&&form.rule))content=emitEjs(body,after,split.legacyBlocks);
    }
    const result=inspectEntry(id,{...dto(content),rule:undefined});
    diagnostics=uniqueDiagnostics([...resourceDiagnostics,...diagnostics,...result.diagnostics]);
    return {title,content,entry:dto(content),diagnostics,canSave:!hasError(diagnostics)};
  }
  function exportBook(id,forms,manifest){
    id=canonical(id);requireAvailable(id);
    const rows=forms.map(f=>{
      const raw=authoringStandaloneSource(f.rawEntry||f.sourceEntry);
      const rawTitle=readWorldbookRowTitle(raw);
      if(raw&&(!f.ruleFormat||f.ruleFormat==='preserve')&&!f.dirtyPaths?.length&&(f.content===undefined||f.content===raw.content)&&(!f.comment||f.comment===rawTitle)) {
        if (rawTitle && !String(raw.comment ?? '').trim()) return {...raw,comment:rawTitle};
        return {...raw};
      }
      const result=preview(id,f);if(result.canSave===false)throw Object.assign(Error('条目有未修正的规则错误。'),{code:'INVALID_DRAFT',diagnostics:result.diagnostics});
      return raw?{...result.entry,...raw,comment:result.entry.comment,name:result.entry.name,content:result.content}:result.entry;
    });
    if(manifest)rows.unshift({uid:0,comment:`[DLC][系统定义][${manifest.label}]`,constant:false,disable:true,key:[],content:`<%# astaria-domain-manifest:v1\n${JSON.stringify(manifest,null,2)}\n%>`});
    return {entries:Object.fromEntries(rows.map((r,i)=>[i,{...r,uid:i}]))};
  }
  function importBook(id,input){
    id=canonical(id);requireAvailable(id);
    const book=typeof input==='string'?JSON.parse(input.replace(/^\uFEFF/u,'')):input;
    const rows=expandWorldbookPackRows(Array.isArray(book)?book:book.entries).filter(Boolean);
    const manifests = readDomainManifests(rows);
    const manifest = manifests.get(id) || manifests.values().next().value || null;
    const spec = adapters.get(id) || specs[id] || (manifest?.id === id ? manifest : null);
    const entries = rows.flatMap(rawEntry => {
      const comment = readWorldbookRowTitle(rawEntry);
      if (authoringIsManifestTitle(comment) || !authoringMatchesBookRow(id, rawEntry, spec?.entryPrefix)) return [];
      const info = inspectEntry(id, rawEntry);
      const name = info?.entry?.name ?? authoringTitleName(worldbookDlcTitle(comment), spec?.entryPrefix);
      return [{ name, comment, content:info?.narrativeContent ?? stripWorkshopMeta(rawEntry.content),
        rule:info?.explicitRule ?? authoringReadCustomRule(rawEntry.content), rawEntry, ...info }];
    });
    return {manifest, entries};
  }
  function evaluateDraftLive(id,form,opt={}) {id=canonical(id);const a=meta(id);if(a.evaluateDraftLive)return a.evaluateDraftLive(form,opt);
    const {entry:draft,diagnostics=[]}=preview(id,form),snap=opt.snapshot||getSnap()||computeWorldWeather(),view=snap.environment;
    if(['plant','material'].includes(id))return {entry:parseEntry(id,draft)||null,diagnostics};
    if(id==='creature'){const entry=parseCreatureEntries([draft])[0];return {entry,radar:entry?evaluateCreature(entry,snap):null,diagnostics};}
    if(id==='phenology'){
      const entry=parsePhenomenaEntries([draft])[0];
      const slots=Object.fromEntries(['heat','cold','drought','mana','imbalance'].map(k=>[k,{value:Math.max(0,Math.min(155,Number(opt.slots?.[k])||0))}]));
      const base=normalizeEnvironmentView(snap);
      const parsedPreviewTime=opt.worldTime?parseWorldTime(opt.worldTime):null;
      const sandboxBase=parsedPreviewTime
        ? {...base,time:{...base.time,...parsedPreviewTime},timeProvisional:false}
        : (opt.respectTimeProvisional===true?base:{...base,timeProvisional:false});
      const environment=Number.isFinite(opt.safety)?projectSiteSafety(sandboxBase,opt.safety):sandboxBase;
      const mergedDiagnostics=uniqueDiagnostics([...diagnostics,...(entry?.diagnostics||[])]);
      return entry ? {...evaluatePhenomenaRule(entry,readSite({...snap,environment}),slots),slots,diagnostics:mergedDiagnostics,sandboxTimeProvisional:Boolean(snap?.timeProvisional&&!parsedPreviewTime)} : {active:false,siteMatches:false,requirements:[],slots,diagnostics:mergedDiagnostics};
    }
    if(id!=='weather'){
      const defaults = !opt.snapshot ? getSignalContext?.(id) : undefined;
      const signalCtx={...defaults,snapshot:snap,envView:view,...opt,...opt.signalCtx};
      if (opt.signalCtx?.chatHistory != null || opt.chatHistory != null) {
        signalCtx.recentChatText = opt.signalCtx?.recentChatText ?? opt.recentChatText;
      }
      return {entry:draft,...evaluateCustomDomainRule(authoringReadCustomRule(draft.content),signalCtx,opt)};
    }
    const entry=parseLoreEntries([draft]).all[0];if(!entry)return {active:false,probPct:0,heatmap:[],diagnostics};
    const all=[...(getCatalog('weather')?.all||[]).filter(e=>e.name!==entry.name),entry], enabled=all.filter(e=>!e.disabled);
    const catalog={all,enabled,byName:Object.fromEntries(all.map(e=>[e.name,e])),enabledByTier:Object.fromEntries(['micro','region','mana','celestial','grace','sovereign','disaster'].map(t=>[t,enabled.filter(e=>e.tier===t)]))};
    const loc=snap.location;
    const customLandmarks=loc?.landmark?[{...loc.landmark,regionId:loc.regionId,subRegionId:loc.subRegionId,aliases:[loc.raw]}]:undefined;
    const run=(where,time)=>computeWorldWeather({seed:snap.seed,worldLocation:where,worldTime:time,loreCatalog:catalog,customLandmarks});
    const time=(month,day=15)=>`复兴纪元${view.time.year||488}年-${month}月-${day}日-星期三-12:00`;
    const live=run(snap.location?.raw,snap.worldTime||time(view.time.month,view.time.day)); const radar=evaluateEntryRadar(entry,live);
    return {...radar,heatmap:weatherMatrix(entry,catalog,snap),diagnostics};
  }
  function listDomains(){
    const ids=[...new Set([...Object.keys(specs),...adapters.keys()])];
    return ids.map(id=>{
      const value=adapters.get(id)||specs[id]||{};
      return {id,label:value.label||id,entryPrefix:value.entryPrefix||'',capabilities:[...new Set(value.capabilities||[])],
        adapterType:value.adapterType||(adapters.has(id)?'registered':'builtin'),revision:value.revision||0};
    });
  }
  function preserveSourceRuleSections(domain, sourceContent, narrative) {
    if (typeof sourceContent !== 'string') return narrative;
    const id = canonical(domain);
    const split = splitEntrySections(sourceContent, id);
    if (!split.hasNatural && !(split.legacyBlocks || []).length) return narrative;
    const nl = sourceContent.includes('\r\n') ? '\r\n' : '\n';
    const ownNewSet = new Set(['体型档位', '食性角色', '社会习性', '生态位阶', '全局显现']);
    const chunks = [];
    for (const section of split.sections || []) {
      if (Object.hasOwn(xsmYamlLexicon.sections, section.key) || ownNewSet.has(section.key)) chunks.push(section.text.replace(/\r?\n$/, ''));
    }
    for (const block of split.legacyBlocks || []) chunks.push(block.text.replace(/\r?\n$/, ''));
    if (!chunks.length) return narrative;
    const cleanNarrative = String(narrative || '').replace(/\r?\n$/, '');
    return `${cleanNarrative}${cleanNarrative ? nl : ''}${chunks.join(nl)}`;
  }
  return {getDomainMeta:meta,createDefaultDevForm,buildAuthoringGuideText,previewEntry:preview,inspectEntry,listWritableBooks:()=>listAvailableWorldbooks(host),evaluateDraftLive,exportWorldbook:exportBook,importWorldbook:importBook,
    listDomains,resolveRawEntry:(id,entry)=>rawSource(canonical(id),entry),
    getCovenant:()=>({clauses:COVENANT_CLAUSES,dedication:AUTHOR_DEDICATION,tip:COVENANT_AUTHOR_TIP,scriptVersion:SCRIPT_VERSION}),
    buildEntry:(form,uid=0)=>buildTavernWorldbookEntry(form,uid),buildEntryContent:buildLoreEntryContent,
    readRuleBlock:(content,protocol='rules',options={})=>readAstariaRuleBlock(content,protocol,options),
    preserveSourceRuleSections,
    getRuleLexicon:domain=>domainFrozenDto({fields:xsmYamlLexicon.fields[canonical(domain)]||{},sections:xsmYamlLexicon.sections||{}}),
    parseMonths,
    getEntryDossier:(domain,entry)=>{
      const id=canonical(domain);
      let source=entry?.narrativeContent||entry?.content||entry?.body||'';
      try { const inspected=inspectEntry(id,entry||{}); source=inspected?.narrativeContent||source; } catch(e) { /* use supplied narrative */ }
      const dossier=readLoreDossier(String(source||''),id,entry?.name||'');
      return domainFrozenDto({fields:dossier.fields||{},travelerNoteLabel:dossier.travelerNoteLabel||'',travelerNote:dossier.travelerNote||'',publicBody:dossier.publicBody||''});
    },
    stripRuleSections:(domain,text)=>stripXsmRuleSectionsForProse(String(text||''),canonical(domain)),
    normalizeCustomRuleValue:normalizeCustomRule,
    evaluateCustomRule:(id,entry,opt={})=>{
      const rule=entry?.rules||entry?.rule||authoringReadCustomRule(entry?.content||'');
      const defaults=getSignalContext?.(id)||{};
      return evaluateCustomDomainRule(rule,{...defaults,...opt,snapshot:opt.snapshot||getSnap(),envView:opt.envView||getSnap()?.environment},opt);
    },
    readSignalValue,
    listDomainSignals,getDomainSignal,registerSignal,resolveSignalOptions,getDomainSignalPresets:()=>DOMAIN_SIGNAL_PRESETS,
    registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots,
    registerAdapter(id,adapter){adapters.set(id,adapter);return ()=>adapters.get(id)===adapter && adapters.delete(id);},
    async saveEntry(id, form) {
      const draft=preview(id,form);if(draft.canSave===false)return {ok:false,diagnostics:draft.diagnostics};
      const result = await savePhenomenonToWorldbook(host, form, (_value, uid) => ({...draft.entry,uid}));
      if (result.ok) await refresh();
      return { ...result, bookName: result.book };
    }
  };
}
module.exports={createAuthoringRegistry,readDomainManifests,createManifestDomain,authoringPersistenceProfile};
