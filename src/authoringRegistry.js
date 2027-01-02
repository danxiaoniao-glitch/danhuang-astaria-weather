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
function authoringCleanPackText(value, maxLen = 80) {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return clean ? clean.slice(0, maxLen) : undefined;
}
function authoringCleanPackCoverUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value.trim())
      || /[\s\p{Cc}\p{Cf}\\<>"']|%(?:0[\da-f]|1[\da-f]|20|7f)/iu.test(value.trim())) return undefined;
  try {
    const parsed = new URL(value.trim());
    return parsed.hostname && !parsed.username && !parsed.password && parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}
function authoringSanitizePackMeta(m) {
  if (!m || typeof m !== 'object') return {};
  const packId = typeof m.packId === 'string' && /^[a-z0-9_-]{1,48}$/i.test(m.packId.trim())
    && !['__proto__', 'constructor', 'prototype'].includes(m.packId.trim()) ? m.packId.trim() : undefined;
  const packLabel = authoringCleanPackText(m.packLabel, 48);
  const packSummary = authoringCleanPackText(m.packSummary, 160);
  const packAuthor = authoringCleanPackText(m.packAuthor, 64);
  const packCover = authoringCleanPackCoverUrl(m.packCover);
  return {
    ...(packId ? { packId } : {}),
    ...(packLabel ? { packLabel } : {}),
    ...(packSummary ? { packSummary } : {}),
    ...(packAuthor ? { packAuthor } : {}),
    ...(packCover ? { packCover } : {})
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
  const { layout, packId, packLabel, packSummary, packAuthor, packCover, ...rest } = m;
  return {
    ...rest,
    ...authoringSanitizePackMeta({ packId, packLabel, packSummary, packAuthor, packCover }),
    enabledSignals,
    dependsOnDomains,
    ...(layout && typeof layout==='object' && !Array.isArray(layout) ? {layout} : {})
  };
}
function authoringReadCustomRule(content) {
  return mergeAstariaRules(readAstariaRuleBlock(content,'rules'),readAstariaRuleBlock(content,'custom-rules'));
}
const authoringDefinitionTags = new Set(['系统定义', '图鉴定义']);
const authoringReservedTags = new Set(['天气','天象','灾厄','气象','现象','物候','生物','生灵','伴生','魔物','植物',
  '材料','书籍','神秘学','总集','地理','世界','事件', ...authoringDefinitionTags]);
const authoringWorkshopTags = new Set(['扩展','拓展','玩法机制']);

// Never search past prose or a second DLC root. Only the host title may have leading tags or a suffix.
function authoringTitleSegments(text, isPrefix = false) {
  if (!text || /[\r\n\v\f\u2028\u2029]|\[[\t\p{Zs}]*\]/u.test(text)) return null;
  const title = isPrefix ? text.trim() : worldbookDlcTitle(text, { preserveCategory: true });
  const rooted = title.startsWith('[DLC]');
  const token = /[\t\p{Zs}]*\[([^\[\]]+)\]/uy;
  const parts = [];
  let end = rooted ? '[DLC]'.length : 0;
  while (end < title.length) {
    token.lastIndex = end;
    const match = token.exec(title);
    if (!match) break;
    const part = match[1].trim();
    if (!part || /^DLC$/i.test(part)) return null;
    parts.push(part);
    end = token.lastIndex;
  }
  if (!parts.length || (isPrefix ? end !== title.length : /[\[\]]/u.test(title.slice(end)))) return null;
  return { parts, dlc: rooted ? parts : null };
}

function authoringIsManifestTitle(parts) {
  if (!parts) return false;
  const index = parts.findIndex(part => authoringReservedTags.has(part));
  return index >= 0 && authoringDefinitionTags.has(parts[index]) && index + 1 < parts.length;
}

function authoringManifestPrefix(prefix) {
  if (typeof prefix !== 'string') return null;
  const parts = authoringTitleSegments(prefix, true)?.dlc;
  if (parts && !parts.some(part => authoringDefinitionTags.has(part))) {
    return { parts, packLabel: null, dedicated: !parts.some(part => authoringReservedTags.has(part) || authoringWorkshopTags.has(part)) };
  }
  const expansion = parseWorldExpansionTitle(prefix);
  if (!expansion?.label || expansion.domain || expansion.metaKind || expansion.isPack || expansion.prefix !== prefix) return null;
  return {
    packLabel: expansion.packLabel || null,
    label: expansion.label,
    dedicated: Boolean(expansion.packLabel) || (!authoringReservedTags.has(expansion.label) && !authoringWorkshopTags.has(expansion.label))
  };
}

// null = no match. A custom world expansion may omit its name and use the dossier instead.
function authoringTitleName(title, prefix) {
  const tokens = authoringTitleSegments(title);
  if (!prefix || !tokens || tokens.parts.some(part => authoringDefinitionTags.has(part))) return null;
  const expansion = parseWorldExpansionTitle(title);
  if (expansion) {
    const label = prefix.label || (prefix.parts?.length === 1 && prefix.parts[0]);
    if (expansion.domain || expansion.metaKind || expansion.isPack || expansion.label !== label) return null;
    if ((prefix.packLabel || null) !== (expansion.packLabel || null)) return null;
    const index = tokens.parts.indexOf(expansion.prefix.slice(1, -1));
    if (index < 0 || tokens.parts.slice(0, index).some(part => authoringReservedTags.has(part))) return null;
    return expansion.name;
  }
  const parts = tokens.dlc, path = prefix.parts;
  if (!parts || !path) return null;
  for (let i = 0; i + path.length < parts.length; i++) {
    if (path.every((part, j) => part === parts[i + j])) return parts[i + path.length];
    if (authoringReservedTags.has(parts[i])) break;
  }
  return null;
}
function readDomainManifests(rows, warnings = []) {
  const defs = new Map(), counts = new Map();
  for (const row of rows) {
    if (!/<%#\s*astaria-domain-manifest:v1\b/.test(row?.content || '') || isBridgeEntry(row)) continue;
    const book = row._world || row.world || row.book || '';
    const warn = code => warnings.push({ code, source: book, uid: row.uid, severity: 'warning' });
    if (!authoringIsManifestTitle(authoringTitleSegments(readWorldbookRowTitle(row))?.dlc)) {
      warn('IGNORED_DOMAIN_MANIFEST_TITLE');
      continue;
    }
    const m = readAstariaRuleBlock(row.content,'domain-manifest');
    const prefix = authoringManifestPrefix(m.entryPrefix);
    if (typeof m.id !== 'string' || !/^custom_[a-z][a-z0-9_]{0,48}$/.test(m.id) || typeof m.label !== 'string' || !m.label.trim() || !prefix
        || !Array.isArray(m.fields) || m.fields.length > 16 || m.fields.some(f => !f || typeof f.key !== 'string'
          || !f.key.trim() || ['__proto__','constructor','prototype'].includes(f.key) || !['text','textarea','select','number','tags'].includes(f.type))) {
      warn('INVALID_DOMAIN_MANIFEST');
      continue;
    }
    if (!row.disable && row.enabled !== false && !worldbookHasManagedKey(row)) warn('UNMANAGED_DOMAIN_MANIFEST');
    const { styleCss, html, ...data } = m;
    const { dedicated } = prefix;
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
const authoringDisplayCommentUnwrapRe = /<%#(?!\s*astaria-(?:domain-manifest|custom-rules|rules|geo-patch|plugin|injection)\b)([\s\S]*?)%>/gu;
const authoringDisplayPackBlockRe = /^===[ \t]*(\[[^\r\n]+?)[ \t]*===[ \t]*(?=\r?\n|\r|$)/gmu;
function authoringUnwrapDisplayContent(text) {
  return String(text || '').replace(authoringDisplayCommentUnwrapRe, '$1');
}
function authoringExpandVirtualDisplayRows(rows) {
  const list = Array.isArray(rows) ? rows : Object.values(rows || {});
  const out = [];
  for (const row of list) {
    if (!row || isBridgeEntry(row)) continue;
    if (row._isPackedBlock) {
      out.push({ ...row, content: authoringUnwrapDisplayContent(row.content) });
      continue;
    }
    const unwrapped = authoringUnwrapDisplayContent(row.content);
    const blocks = unwrapped.includes('===')
      ? [...unwrapped.matchAll(authoringDisplayPackBlockRe)].filter(b => parseWorldExpansionTitle(b[1])?.isDisplayOnly)
      : [];
    if (!blocks.length) {
      out.push({ ...row, content: unwrapped });
      continue;
    }
    const containerUid = row.uid ?? readWorldbookRowTitle(row);
    for (const [idx, block] of blocks.entries()) {
      const comment = block[1];
      const next = blocks[idx + 1]?.index ?? unwrapped.length;
      const delimiterEnd = block.index + block[0].length;
      const headerEnd = delimiterEnd + (/^(?:\r\n|\n|\r)/u.exec(unwrapped.slice(delimiterEnd))?.[0].length || 0);
      const blockBody = unwrapped.slice(headerEnd, next);
      out.push({
        ...row,
        comment,
        content: blockBody,
        disable: false,
        enabled: true,
        uid: `${containerUid}::${idx}`,
        _isPackedBlock: true
      });
    }
  }
  return out;
}
function authoringExtractDisplayMaskFlags(content, entryName) {
  const lines = String(content || '').split(/\r?\n/);
  const kept = [];
  const lockedFields = [];
  let defaultMasked = false;
  let parentIndent = -1;
  let currentFieldKey = '';
  let currentFieldIndent = -1;
  const truthyRe = /^(?:是|开启|锁定|加锁|true|yes|1)$/iu;
  for (const line of lines) {
    const kv = /^([ \t]*)([^:：]+?)\s*[:：]\s*(.*?)\s*$/u.exec(line);
    if (!kv) {
      kept.push(line);
      continue;
    }
    const indent = kv[1].replace(/\t/g, '  ').length;
    const key = kv[2].trim();
    const val = kv[3].trim();
    if (entryName && key === entryName && !val && parentIndent < 0) {
      parentIndent = indent;
      kept.push(line);
      continue;
    }
    if (key === '默认遮罩') {
      const isMaskedVal = truthyRe.test(val);
      if (currentFieldKey && indent > currentFieldIndent) {
        if (isMaskedVal && !lockedFields.includes(currentFieldKey)) lockedFields.push(currentFieldKey);
      } else if (isMaskedVal) {
        defaultMasked = true;
      }
      continue;
    }
    if (currentFieldIndent < 0 || indent <= currentFieldIndent) {
      currentFieldKey = key;
      currentFieldIndent = indent;
    }
    kept.push(line);
  }
  return { content: kept.join('\n'), defaultMasked, lockedFields };
}

function createManifestDomain(manifest) {
  const m=authoringManifestSpec(manifest);
  const prefix = authoringManifestPrefix(m.entryPrefix);
  const isVirtualDisplay = m.isVirtualDisplayPack === true;
  const parseEntries = rows => {
    const entries = new Map();
    const candidateRows = isVirtualDisplay ? authoringExpandVirtualDisplayRows(rows) : expandWorldbookPackRows(rows);
    for (const r of candidateRows) {
      const sourceWorld = String(r._world || r.world || r.book || '');
      const local = sourceWorld === (m.book || '');
      if ((!local && !m.allowCrossBookEntries) || (!isVirtualDisplay && (r.disable || r.enabled === false)) || isBridgeEntry(r)) continue;
      const rowTitle = readWorldbookRowTitle(r);
      const titleName = authoringTitleName(rowTitle, prefix);
      if (titleName == null) continue;
      const preDossier = w3ReadDossier(r);
      const name = preDossier.parent || preDossier.fields['真名'] || preDossier.fields['名称'] || titleName;
      if (!name || ['__proto__','constructor','prototype'].includes(name) || (!local && !isVirtualDisplay && entries.has(name))) continue;
      const maskInfo = isVirtualDisplay
        ? authoringExtractDisplayMaskFlags(r.content || '', name)
        : { content: r.content || '', defaultMasked: false, lockedFields: [] };
      const sourceContent = maskInfo.content;
      const body = stripWorkshopMeta(stripXsmRuleSectionsForProse(sourceContent, m.id));
      const prose = readLoreDossier(body, m.id, name);
      if (/^(?:停用|禁用|关闭|false|disabled)$/i.test(prose.fields['状态'] || preDossier.fields['状态'] || '')) continue;
      const imageMap = {};
      const pureProseFallback = isVirtualDisplay && !prose.travelerNote && Object.keys(prose.fields).length === 0
        ? String(prose.publicBody || '').trim()
        : '';
      const fields = Object.fromEntries(m.fields.map(f => {
        if (f.slot === 'illustration') {
          const imgs = extractImageItems(sourceContent, [f.key]);
          if (imgs.length) imageMap[f.key] = imgs;
          return [f.key, imgs[0]?.url || prose.fields[f.key] || ''];
        }
        return [f.key, prose.fields[f.key] || (f.key === prose.travelerNoteLabel ? prose.travelerNote : '') || (f.key === '概述' ? pureProseFallback : '')];
      }));
      const rules = normalizeCustomRule(authoringReadCustomRule(sourceContent));
      const summary = m.fields.find(f => f.visibility === 'public' && ['quote','section'].includes(f.slot) && fields[f.key]);
      const admission = poolAdmResolve({name,body,domain:m.id,fields,rules},{id:m.id,defaultChannel:m.defaultChannel||'wild_encounter',hasPoolPrerequisites:entry=>Object.keys(entry.rules||{}).length>0,classifyChannel:()=>m.defaultChannel||'wild_encounter'});
      const expPackLabel = parseWorldExpansionTitle(rowTitle)?.packLabel || null;
      entries.set(name,{
        id:name, name, fields,
        ...(Object.keys(imageMap).length ? { imageMap } : {}),
        rules, aliases:loreScannerAliases({ ...r, content: sourceContent },name,fields),
        summary:summary ? fields[summary.key] : '',
        ...(sourceWorld ? { sourceWorld } : {}),
        ...(m.packId ? { packId: m.packId } : {}),
        ...(expPackLabel ? { packLabel: expPackLabel } : {}),
        ...(maskInfo.defaultMasked ? { defaultMasked: true } : {}),
        ...(maskInfo.lockedFields.length ? { lockedFields: maskInfo.lockedFields } : {}),
        admission:m.mode === 'codex_only' ? {...admission, channel:'codex_only', poolEligible:false, scheduleKind:'none'} : admission
      });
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
    }} : {}), worldbook:{includeDisabled:isVirtualDisplay,parseEntries},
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
