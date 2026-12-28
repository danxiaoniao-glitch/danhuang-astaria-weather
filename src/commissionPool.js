'use strict';

const { GEO_COMMISSION_RANGES } = require('./catalog/geoCatalog');
const { rand01 } = require('./poolKernel');
const { getEffectiveGeo } = require('./effectiveGeo');
const { readLoreDossier } = require('./loreScanner');
const { floraMaterialRows, floraMaterialEntryGate, floraMaterialMatchCommissionOutskirts } = require('./floraMaterialPool');
const { creatureRumorGeography, creatureRumorLocation } = require('./creaturePool');
const {
  COMMISSION_DEFAULT_MAX,
  COMMISSION_CORE_TRADES,
  COMMISSION_TRADE_LABELS,
  commissionLedgerClampMax,
  commissionLedgerNormalizeMatName,
  normalizeCommissionTrades,
  normalizeCommissionLedger
} = require('./commissionLedger');

const COMMISSION_PUBLISHER_ANCHOR = '【生产委托系统 · 刷新指令】';
const COMMISSION_OCCULT_PROBABILITY = 0.18;

const commissionPoolInspirationHooks = [];

function registerCommissionInspirationHook(hookFn) {
  if (typeof hookFn !== 'function') return () => false;
  commissionPoolInspirationHooks.push(hookFn);
  return () => {
    const idx = commissionPoolInspirationHooks.indexOf(hookFn);
    if (idx < 0) return false;
    commissionPoolInspirationHooks.splice(idx, 1);
    return true;
  };
}

function commissionPoolCleanSingleLine(raw, maxLen = 140) {
  if (!raw) return '';
  const lines = String(raw)
    .replace(/<%#[\s\S]*?%>/g, '')
    .split(/\r?\n/)
    .map(line => line.replace(/^[\s\u3000\-*•·]+/, '').replace(/[\s\u3000]+/g, ' ').trim())
    .filter(Boolean);
  if (!lines.length) return '';
  const joined = lines
    .map(line => line.replace(/[。；;]+$/u, '').trim())
    .filter(Boolean)
    .join('；');
  if (!joined) return '';
  return maxLen > 0 && joined.length > maxLen ? `${joined.slice(0, maxLen - 1).trim()}…` : joined;
}

function flattenCommissionMaterialDefinition(entry, domain = 'material') {
  if (!entry || typeof entry !== 'object') return '';
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  let dossierFields = {};
  if (!fields['核心定义'] && !fields['特性与用途'] && !entry.usage && (entry.content || entry.body)) {
    try {
      dossierFields = readLoreDossier(entry.content || entry.body || '', domain === 'plant' ? 'creature' : domain, entry.name)?.fields || {};
    } catch {
      dossierFields = {};
    }
  }
  const pickField = (...keys) => {
    for (const k of keys) {
      if (typeof fields[k] === 'string' && fields[k].trim()) return fields[k];
      if (typeof dossierFields[k] === 'string' && dossierFields[k].trim()) return dossierFields[k];
    }
    return '';
  };

  const defFrag = Array.isArray(entry.fragments)
    ? entry.fragments.find(f => f && f.key === 'definition' && typeof f.text === 'string' && f.text.trim())
    : null;
  const coreDef = pickField('核心定义') || (defFrag ? defFrag.text : '');
  if (coreDef) return commissionPoolCleanSingleLine(coreDef, 150);

  const usageFrag = Array.isArray(entry.fragments)
    ? entry.fragments.find(f => f && (f.key === 'usage' || f.label === '特性与用途') && typeof f.text === 'string' && f.text.trim())
    : null;
  const featUse = pickField('特性与用途')
    || (typeof entry.usage === 'string' && entry.usage.trim() ? entry.usage : '')
    || (usageFrag ? usageFrag.text : '');
  if (featUse) return commissionPoolCleanSingleLine(featUse, 150);

  const appFrag = Array.isArray(entry.fragments)
    ? entry.fragments.find(f => f && f.key === 'appearance' && typeof f.text === 'string' && f.text.trim())
    : null;
  const appearance = pickField('外观特征', '外形')
    || (typeof entry.appearance === 'string' && entry.appearance.trim() ? entry.appearance : '')
    || (appFrag ? appFrag.text : '');
  if (appearance) return commissionPoolCleanSingleLine(appearance, 150);

  const cat = commissionPoolCleanSingleLine(
    pickField('材料分类', '植物分类') || entry.category || entry.classification || (domain === 'plant' ? '植物素材' : '生产材料'),
    36
  );
  const grade = commissionPoolCleanSingleLine(pickField('品质与层级') || entry.grade || '', 36);
  return [cat, grade].filter(Boolean).join(' · ') || '当地可筹措的生产素材';
}

function commissionPoolInferTrades(entry, definition, domain = 'material') {
  const fields = (entry?.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const cat = String(fields['材料分类'] ?? fields['植物分类'] ?? entry?.category ?? entry?.classification ?? '');
  const probe = `${entry?.name || ''} ${cat} ${definition || ''} ${fields['特性与用途'] || ''}`;
  const out = [];
  if (/矿|铁|钢|铜|银|金|金属|岩|石|晶|炭|骨|角|甲|壳|爪|牙|鳞|锻|铸|武器|护甲|炉|刃/u.test(probe)) out.push('forging');
  if (/药|炼金|孢|菌|粉|毒|液|血|囊|腺|晶|露|草|花|叶|根|脂|油|膏|香|魔力|中和|溶剂/u.test(probe) || domain === 'plant') out.push('alchemy');
  if (/食|果|麦|谷|肉|鱼|虾|蟹|蜜|糖|奶|酒|茶|汤|香辛|调味|烘焙|料理|饮|菇|甜|鲜|嫩/u.test(probe)) out.push('cooking');
  if (/丝|麻|棉|布|织|纺|皮|毛|羽|绒|革|染|墨|颜料|纤维|藤|壳|服饰|斗篷|衣|缝|线/u.test(probe)) out.push('tailoring');
  if (!out.length) {
    out.push(domain === 'plant' ? 'alchemy' : 'forging', 'alchemy');
  }
  return [...new Set(out)];
}

function commissionPoolExtractGeoBrief(entry, fallbackTag = '') {
  const fields = (entry?.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const rawList = [fields['出现城市/区域'], fields['出现子区'], fields['出现大区']]
    .map(v => String(v || '').trim())
    .filter(v => v && !/^(?:无|不限|任意|全大陆|全域|未知)$/u.test(v));
  const tokens = [];
  for (const seg of rawList) {
    for (const part of seg.split(/[、,，/／;；]+/)) {
      const t = part.replace(/（[^）]*）|\([^)]*\)/g, '').trim();
      if (t && !/^(?:无|不限)$/u.test(t) && !tokens.includes(t)) tokens.push(t);
      if (tokens.length >= 2) break;
    }
    if (tokens.length >= 2) break;
  }
  if (tokens.length) return tokens.join('、');
  const cleanTag = String(fallbackTag || '').trim();
  if (cleanTag && cleanTag !== '本地' && cleanTag !== '本大区') return cleanTag;
  return '本大区城外野外';
}

function commissionPoolCreatureKnown(creatureIdOrName, unlockedCreatureIds) {
  if (!creatureIdOrName) return false;
  if (!unlockedCreatureIds) return true;
  if (unlockedCreatureIds instanceof Set) return unlockedCreatureIds.has(String(creatureIdOrName));
  if (typeof unlockedCreatureIds === 'object') return Boolean(unlockedCreatureIds[String(creatureIdOrName)]);
  return false;
}

function buildCommissionMaterialOriginHint(entry, domain = 'material', locationTag = '', options = {}) {
  const place = commissionPoolExtractGeoBrief(options.parentCreature || entry, locationTag);
  const unlockedIds = options.unlockedCreatureIds ?? null;
  if (domain === 'plant') {
    return `可前往${place}采集，或于当地草药铺/市集采购`;
  }
  if (domain === 'creature_drop') {
    const parent = options.parentCreature || {};
    const cId = parent.codexId || parent.id || parent.name || '';
    const cName = String(parent.name || '').trim();
    const canName = cName && commissionPoolCreatureKnown(cId, unlockedIds);
    return canName
      ? `可于城外${place}狩猎/采集自「${cName}」，或于当地行会/市集收购`
      : `可前往城外${place}猎取对应栖息魔物素材，或于当地行会/市集收购`;
  }
  const fields = (entry?.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const rawSourceCreature = commissionPoolCleanSingleLine(entry?.sourceCreature || fields['来源生物'] || '', 32)
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .trim();
  if (rawSourceCreature && !/^(?:无|不详|未知)$/u.test(rawSourceCreature)) {
    const canName = !unlockedIds || commissionPoolCreatureKnown(rawSourceCreature, unlockedIds);
    return canName
      ? `可于城外${place}自「${rawSourceCreature}」获取，或于当地工坊/市集采购`
      : `可前往城外${place}猎取对应魔物素材，或于当地工坊/市集采购`;
  }
  return `可前往${place}搜集采掘，或于当地工坊/商会市集采购`;
}

function commissionPoolEntryLost(entry) {
  const fields = (entry?.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const tier = String(entry?.infoTier ?? fields['信息分级'] ?? entry?.rule?.infoTier ?? '').trim();
  return tier === '失传';
}

function commissionPoolEntryOccultOnly(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.occultExclusive === true || entry.w3?.occultExclusive === true) return true;
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const nature = String(fields['性质与神秘学定性'] || '').trim();
  return /^神秘学专属/u.test(nature);
}

function commissionPoolEntryOccultNature(entry, occultEnabled) {
  if (!occultEnabled || !entry || typeof entry !== 'object') return '';
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const raw = String(entry.occultProperty ?? fields['性质与神秘学定性'] ?? '').trim();
  if (!raw || /^(?:无|暂无|未知)$/u.test(raw)) return '';
  return commissionPoolCleanSingleLine(raw, 72);
}

function commissionPoolMatchesRegionFloraOrMaterial(entry, site, geo, commissionRange, isPlant) {
  const regionId = site.regionId;
  if (!regionId) return { ok: true, locationTag: '本地' };
  const localGate = floraMaterialEntryGate(entry, site, { plant: isPlant });
  if (localGate.geography?.regionOk && localGate.geography?.subOk && localGate.geography?.placeOk && localGate.geography?.scopeOk) {
    return { ok: true, locationTag: '本地' };
  }
  if (commissionRange) {
    const outTag = floraMaterialMatchCommissionOutskirts(entry, site, commissionRange, { plant: isPlant });
    if (outTag) return { ok: true, locationTag: outTag };
  }
  const scope = entry.v2GeoScope || entry.geoScope;
  if (scope?.excludedRegionIds?.includes(regionId)) return { ok: false, locationTag: '' };
  if (Array.isArray(entry.regionIds) && entry.regionIds.includes(regionId)) {
    return { ok: true, locationTag: '本大区' };
  }
  if (scope && (scope.unrestricted === true || scope.restricted === false
      || scope.regionIds?.includes(regionId) || scope.wholeRegionIds?.includes(regionId))) {
    return { ok: true, locationTag: '本大区' };
  }
  const subs = (geo.subRegions || []).filter(sub => sub.regionId === regionId);
  for (const sub of subs) {
    const subSite = {
      ...site,
      subRegionId: sub.id,
      siteName: sub.name,
      environment: {
        ...(site.environment || {}),
        location: {
          ...(site.environment?.location || {}),
          regionId,
          subRegionId: sub.id,
          explicitSubRegionId: sub.id,
          raw: sub.name
        }
      }
    };
    const subGate = floraMaterialEntryGate(entry, subSite, { plant: isPlant });
    if (subGate.geography?.regionOk && subGate.geography?.subOk && subGate.geography?.scopeOk) {
      return { ok: true, locationTag: sub.name || '本大区' };
    }
  }
  return { ok: false, locationTag: '' };
}

function commissionPoolMatchesRegionCreature(entry, location, geo, commissionRange) {
  const regionId = location.regionId;
  if (!regionId) return { ok: true, locationTag: '本地' };
  const place = creatureRumorGeography(entry, location, geo, commissionRange);
  if (place) return { ok: true, locationTag: place.tag || '本地' };
  const scope = entry.v2GeoScope || entry.geoScope;
  const geoEntry = entry.geography || {};
  if (scope?.excludedRegionIds?.includes(regionId)) return { ok: false, locationTag: '' };
  if (scope?.unrestricted === true || scope?.restricted === false
      || scope?.regionIds?.includes(regionId) || scope?.wholeRegionIds?.includes(regionId)
      || geoEntry.regionIds?.includes(regionId)) {
    return { ok: true, locationTag: '本大区' };
  }
  const subIds = [...(scope?.subRegionIds || []), ...(geoEntry.subRegionIds || [])];
  for (const subId of subIds) {
    const sub = geo.subRegionById?.[subId];
    if (sub && sub.regionId === regionId) {
      return { ok: true, locationTag: sub.name || '本大区' };
    }
  }
  if (Array.isArray(scope?.places)) {
    const hitParent = scope.places.some(p => Array.isArray(p.parents) && p.parents.some(par => par.regionId === regionId));
    if (hitParent) return { ok: true, locationTag: '本大区' };
  }
  return { ok: false, locationTag: '' };
}

function buildCommissionMaterialPool({ materialCatalog, creatureCatalog, snapshot, occultEnabled = false, unlockedCreatureIds = null } = {}) {
  const view = snapshot?.environment || snapshot || {};
  const location = creatureRumorLocation(snapshot || view);
  const site = {
    environment: view,
    regionId: location.regionId || view.location?.regionId || snapshot?.location?.regionId || '',
    subRegionId: location.subRegionId || view.location?.subRegionId || snapshot?.location?.subRegionId || '',
    siteName: view.location?.landmark?.name || location.raw || '',
    siteTags: view.location?.siteTags || view.location?.tags,
    isOutdoor: view.location?.isOutdoor,
    month: view.time?.month ?? snapshot?.time?.month,
    periodId: view.time?.periodId ?? snapshot?.time?.periodId,
    totalSlots: view.time?.totalSlots ?? snapshot?.time?.totalSlots
  };
  const geo = getEffectiveGeo();
  const commissionRange = GEO_COMMISSION_RANGES.find(range =>
    range.regionId === site.regionId && range.subRegionId === site.subRegionId) || null;

  const byNormName = new Map();
  const items = [];
  const addPoolItem = row => {
    const name = String(row.name || '').trim();
    if (!name || !row.definition) return;
    const normKey = name.normalize('NFKC').toLowerCase();
    if (byNormName.has(normKey)) return;
    byNormName.set(normKey, row);
    items.push(row);
  };

  const plants = floraMaterialRows(materialCatalog?.plants);
  for (const entry of plants) {
    if (!entry || entry.disabled || entry.enabled === false || entry.geoDenied
        || entry.ambientRole === 'pure' || entry.admission?.channel === 'ambient_base'
        || entry.admission?.wikiEligible === false || entry.admission?.reason === 'xsm_rule_error'
        || (entry.role && entry.role !== 'entry')
        || commissionPoolEntryLost(entry)
        || (!occultEnabled && commissionPoolEntryOccultOnly(entry))) continue;
    const geoHit = commissionPoolMatchesRegionFloraOrMaterial(entry, site, geo, commissionRange, true);
    if (!geoHit.ok) continue;
    const definition = flattenCommissionMaterialDefinition(entry, 'plant');
    addPoolItem({
      name: String(entry.name || '').trim(),
      aliases: Array.isArray(entry.aliases) ? entry.aliases.slice() : [],
      entryId: String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name ?? ''),
      kind: 'plant',
      sourceType: 'plant',
      locationTag: geoHit.locationTag,
      definition,
      trades: commissionPoolInferTrades(entry, definition, 'plant'),
      occultNature: commissionPoolEntryOccultNature(entry, occultEnabled),
      originHint: buildCommissionMaterialOriginHint(entry, 'plant', geoHit.locationTag, { unlockedCreatureIds })
    });
  }

  const materials = floraMaterialRows(materialCatalog?.materials);
  for (const entry of materials) {
    if (!entry || entry.disabled || entry.enabled === false || entry.geoDenied
        || entry.admission?.wikiEligible === false || entry.admission?.reason === 'xsm_rule_error'
        || (entry.role && entry.role !== 'entry')
        || commissionPoolEntryLost(entry)
        || (!occultEnabled && commissionPoolEntryOccultOnly(entry))) continue;
    const geoHit = commissionPoolMatchesRegionFloraOrMaterial(entry, site, geo, commissionRange, false);
    if (!geoHit.ok) continue;
    const hasSourceCreature = Boolean(entry.sourceCreature || entry.fields?.['来源生物']);
    const definition = flattenCommissionMaterialDefinition(entry, 'material');
    addPoolItem({
      name: String(entry.name || '').trim(),
      aliases: Array.isArray(entry.aliases) ? entry.aliases.slice() : [],
      entryId: String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name ?? ''),
      kind: 'material',
      sourceType: hasSourceCreature ? 'monster_material' : 'material',
      locationTag: geoHit.locationTag,
      definition,
      trades: commissionPoolInferTrades(entry, definition, 'material'),
      occultNature: commissionPoolEntryOccultNature(entry, occultEnabled),
      originHint: buildCommissionMaterialOriginHint(entry, 'material', geoHit.locationTag, { unlockedCreatureIds })
    });
  }

  const creatures = floraMaterialRows(creatureCatalog?.all || creatureCatalog?.entries || creatureCatalog);
  for (const creature of creatures) {
    if (!creature || creature.disabled || creature.enabled === false || creature.geoDenied
        || creature.xsmRuleError || creature.admission?.reason === 'xsm_rule_error'
        || creature.subkind === 'plant'
        || ['事件总纲'].includes(creature.category)
        || commissionPoolEntryLost(creature)
        || (!occultEnabled && commissionPoolEntryOccultOnly(creature))) continue;
    const drops = (creature.fragments || []).filter(f => f && f.group === 'drop' && typeof f.name === 'string' && f.name.trim());
    if (!drops.length) continue;
    const geoHit = commissionPoolMatchesRegionCreature(creature, location, geo, commissionRange);
    if (!geoHit.ok) continue;
    const creatureOccult = commissionPoolEntryOccultNature(creature, occultEnabled);
    for (const drop of drops) {
      const dropName = drop.name.trim();
      const dropDef = commissionPoolCleanSingleLine(drop.text || '', 150) || '栖息魔物产出的生物素材';
      addPoolItem({
        name: dropName,
        aliases: [],
        entryId: `creature_drop:${creature.codexId || creature.id || creature.name}:${drop.key || dropName}`,
        kind: 'creature_drop',
        sourceType: 'creature_drop',
        parentCreatureId: String(creature.codexId || creature.id || creature.name || ''),
        locationTag: geoHit.locationTag,
        definition: dropDef,
        trades: commissionPoolInferTrades({ name: dropName }, dropDef, 'creature_drop'),
        occultNature: creatureOccult,
        originHint: buildCommissionMaterialOriginHint(drop, 'creature_drop', geoHit.locationTag, {
          parentCreature: creature,
          unlockedCreatureIds
        })
      });
    }
  }

  return {
    regionId: site.regionId,
    subRegionId: site.subRegionId,
    occultEnabled: Boolean(occultEnabled),
    items,
    counts: {
      total: items.length,
      plant: items.filter(it => it.sourceType === 'plant').length,
      material: items.filter(it => it.sourceType === 'material').length,
      monsterMaterial: items.filter(it => it.sourceType === 'monster_material').length,
      creatureDrop: items.filter(it => it.sourceType === 'creature_drop').length
    }
  };
}

function enrichCommissionOffersWithOriginHints(offers, {
  materialPool = null,
  materialCatalog = null,
  creatureCatalog = null,
  snapshot = null,
  occultEnabled = false,
  unlockedCreatureIds = null
} = {}) {
  if (!Array.isArray(offers) || !offers.length) return [];
  const pool = materialPool || ((materialCatalog || creatureCatalog)
    ? buildCommissionMaterialPool({ materialCatalog, creatureCatalog, snapshot, occultEnabled, unlockedCreatureIds })
    : { items: [] });
  const hintByNorm = new Map();
  const registerHint = (name, hint) => {
    const clean = commissionLedgerNormalizeMatName(name) || String(name || '').trim();
    if (!clean || !hint) return;
    const norm = clean.normalize('NFKC').toLowerCase();
    if (!hintByNorm.has(norm)) hintByNorm.set(norm, hint);
  };
  for (const item of pool.items || []) {
    if (!item?.originHint) continue;
    registerHint(item.name, item.originHint);
    if (Array.isArray(item.aliases)) {
      for (const alias of item.aliases) registerHint(alias, item.originHint);
    }
  }
  for (const entry of floraMaterialRows(materialCatalog?.plants)) {
    if (!entry || entry.disabled || commissionPoolEntryLost(entry)) continue;
    const hint = buildCommissionMaterialOriginHint(entry, 'plant', '', { unlockedCreatureIds });
    registerHint(entry.name, hint);
    if (Array.isArray(entry.aliases)) entry.aliases.forEach(a => registerHint(a, hint));
  }
  for (const entry of floraMaterialRows(materialCatalog?.materials)) {
    if (!entry || entry.disabled || commissionPoolEntryLost(entry)) continue;
    const hint = buildCommissionMaterialOriginHint(entry, 'material', '', { unlockedCreatureIds });
    registerHint(entry.name, hint);
    if (Array.isArray(entry.aliases)) entry.aliases.forEach(a => registerHint(a, hint));
  }
  for (const creature of floraMaterialRows(creatureCatalog?.all || creatureCatalog?.entries || creatureCatalog)) {
    if (!creature || creature.disabled || creature.subkind === 'plant' || commissionPoolEntryLost(creature)) continue;
    for (const drop of creature.fragments || []) {
      if (drop?.group !== 'drop' || !drop.name) continue;
      registerHint(drop.name, buildCommissionMaterialOriginHint(drop, 'creature_drop', '', {
        parentCreature: creature,
        unlockedCreatureIds
      }));
    }
  }

  return offers.map(offer => {
    if (!offer || typeof offer !== 'object') return offer;
    const specs = Array.isArray(offer.materialSpecs) && offer.materialSpecs.length
      ? offer.materialSpecs
      : (Array.isArray(offer.materials) ? offer.materials.map(name => ({ name: String(name || '').trim() })) : []);
    const summaryHints = [];
    const nextSpecs = specs.map(spec => {
      const cleanName = commissionLedgerNormalizeMatName(spec?.name || '') || String(spec?.name || '').trim();
      const norm = cleanName.normalize('NFKC').toLowerCase();
      const matchedHint = spec?.originHint || hintByNorm.get(norm) || '可于当地市集、商会或工坊采购筹措';
      if (cleanName && summaryHints.length < 3) {
        summaryHints.push(`${cleanName}：${matchedHint}`);
      }
      return {
        ...spec,
        name: cleanName || spec?.name,
        originHint: matchedHint
      };
    });
    const combinedOriginHint = String(offer.originHint || '').trim()
      || (summaryHints.length ? summaryHints.join('；') : '可于当地工坊或商会市集筹措所需原料');
    return {
      ...offer,
      materialSpecs: nextSpecs,
      originHint: combinedOriginHint
    };
  });
}

function rollCommissionOccultGate({
  seed = '',
  targetFloor = 0,
  regionKey = '',
  occultEnabled = false,
  materialPool = null,
  rate = COMMISSION_OCCULT_PROBABILITY
} = {}) {
  const prob = Number.isFinite(Number(rate)) ? Math.max(0, Math.min(1, Number(rate))) : COMMISSION_OCCULT_PROBABILITY;
  if (!occultEnabled || prob <= 0) {
    return { allowed: false, probability: 0, roll: null, sampleTraits: [] };
  }
  const safeFloor = Number.isSafeInteger(Number(targetFloor)) ? Number(targetFloor) : 0;
  const roll = rand01(`commission_occult|${seed || 'astaria'}|${regionKey || ''}|${safeFloor}`);
  const allowed = roll < prob;
  const sampleTraits = [];
  if (allowed && Array.isArray(materialPool?.items)) {
    const seen = new Set();
    for (const row of materialPool.items) {
      if (!row?.occultNature || seen.has(row.occultNature)) continue;
      seen.add(row.occultNature);
      sampleTraits.push(`${row.name}（${row.occultNature}）`);
      if (sampleTraits.length >= 4) break;
    }
  }
  return { allowed, probability: prob, roll, sampleTraits };
}

function commissionPoolRegionAndDay(snapshot) {
  const regionKey = String(snapshot?.location?.regionId || snapshot?.environment?.location?.regionId || '').trim();
  const regionLabel = String(
    snapshot?.currentRegion?.name
    || snapshot?.location?.regionName
    || snapshot?.environment?.location?.region?.name
    || regionKey
  ).trim();
  const time = snapshot?.time || snapshot?.environment?.time || null;
  const dayKey = time && Number.isFinite(Number(time.year)) && Number.isFinite(Number(time.month)) && Number.isFinite(Number(time.day))
    ? `${Number(time.year)}-${Number(time.month)}-${Number(time.day)}`
    : (Number.isFinite(Number(time?.totalDays)) ? `d:${Number(time.totalDays)}` : '');
  return { regionKey, regionLabel, dayKey };
}

function evaluateCommissionRefreshNeed({ ledger, snapshot, commissionEnabled = true, pureChassisMode = false, maxCount, targetFloor } = {}) {
  if (!commissionEnabled || pureChassisMode || !snapshot || snapshot.awaitingWorldTime || snapshot.timeProvisional) {
    return { shouldRefresh: false, reason: 'inactive', regionKey: '', regionLabel: '', dayKey: '', generateCount: 0, targetFloor };
  }
  const normalized = normalizeCommissionLedger(ledger, { maxCount });
  const cap = commissionLedgerClampMax(maxCount ?? normalized.maxCount ?? COMMISSION_DEFAULT_MAX);
  const { regionKey, regionLabel, dayKey } = commissionPoolRegionAndDay(snapshot);
  if (!regionKey) {
    return { shouldRefresh: false, reason: 'no_region', regionKey: '', regionLabel, dayKey, generateCount: 0, targetFloor };
  }
  if (Number.isSafeInteger(targetFloor) && normalized.lastRefreshFloor === targetFloor) {
    return { shouldRefresh: false, reason: 'already_refreshed_floor', regionKey, regionLabel, dayKey, generateCount: 0, targetFloor };
  }
  const accepted = normalized.items.filter(it => it.status === 'accepted');
  const available = normalized.items.filter(it => it.status === 'available');
  const generateCount = Math.max(1, Math.min(cap, cap - Math.min(accepted.length, cap - 1)));
  const hasAcceptedSinceRefresh = normalized.lastRefreshFloor >= 0
    && normalized.items.some(it => it.acceptedAtFloor != null && it.acceptedAtFloor >= normalized.lastRefreshFloor);

  let reason = '';
  if (normalized.pendingRefresh?.active) {
    reason = 'manual_refresh';
  } else if (normalized.lastRefreshFloor < 0 && !available.length && !accepted.length) {
    reason = 'initial_empty';
  } else if (normalized.lastRegionKey && normalized.lastRegionKey !== regionKey) {
    reason = 'region_changed';
  } else if (dayKey && normalized.lastDayKey && normalized.lastDayKey !== dayKey) {
    reason = 'day_changed';
  } else if (hasAcceptedSinceRefresh && (available.length === 0 || available.length < generateCount)) {
    reason = 'slot_replenish';
  }

  if (!reason) {
    return { shouldRefresh: false, reason: 'steady', regionKey, regionLabel, dayKey, generateCount: 0, maxCount: cap, targetFloor };
  }

  const fail = normalized.lastRefreshFailure;
  if (reason !== 'manual_refresh' && fail && fail.code !== 'story_not_started'
      && fail.regionKey === regionKey && (!dayKey || !fail.dayKey || fail.dayKey === dayKey)
      && fail.streak >= 2) {
    return {
      shouldRefresh: false,
      reason: 'retry_paused',
      pendingRetry: true,
      regionKey,
      regionLabel,
      dayKey,
      generateCount: 0,
      maxCount: cap,
      targetFloor
    };
  }

  return {
    shouldRefresh: true,
    reason,
    regionKey,
    regionLabel,
    dayKey,
    generateCount,
    maxCount: cap,
    targetFloor
  };
}

function buildCommissionPromptBlock({
  ledger,
  snapshot,
  materialPool,
  refreshDecision,
  occultEnabled = false,
  occultGate = null,
  preferredTrades = null,
  publishers = [],
  seed = ''
} = {}) {
  const normalized = normalizeCommissionLedger(ledger, { occultEnabled });
  const accepted = normalized.items.filter(it => it.status === 'accepted');
  const shouldRefresh = Boolean(refreshDecision?.shouldRefresh);
  if (!shouldRefresh && !accepted.length) return '';

  const lines = ['<commission_prompt>'];
  if (accepted.length) {
    lines.push('【当前已接取生产委托（供剧情与交付结算参考，未主动交付前请勿强行完结）】');
    for (const item of accepted) {
      const matStr = item.materialSpecs?.length
        ? item.materialSpecs.map(s => (s.qty ? `${s.name}×${s.qty}` : s.name)).join('、')
        : item.materials.join('、');
      const gradeTag = item.grade ? `${item.grade}级·` : '';
      const occultStr = (item.occult && occultEnabled && item.occultTrait) ? `｜神秘学要求：${item.occultTrait}` : '';
      const pickupStr = item.pickup ? `｜领取/交付：${item.pickup}` : '';
      lines.push(`- [${gradeTag}${COMMISSION_TRADE_LABELS[item.trade] || '工坊'}] ${item.title}｜委托人：${item.publisher}${item.target ? `｜目标：${item.target}` : ''}${matStr ? `｜需求材料：${matStr}` : ''}${occultStr}${item.reward ? `｜约定报酬：${item.reward}` : ''}${pickupStr}｜缘由与要求：${item.reason || item.summary}`);
    }
  }

  if (shouldRefresh) {
    const count = commissionLedgerClampMax(refreshDecision.generateCount || COMMISSION_DEFAULT_MAX);
    const regionText = refreshDecision.regionLabel || refreshDecision.regionKey || '当前大区';
    const selectedTrades = normalizeCommissionTrades(preferredTrades);
    const tradeNameList = selectedTrades.map(t => `${COMMISSION_TRADE_LABELS[t]}(${t})`).join('、');
    const isSingleTrade = selectedTrades.length === 1;
    const isSubsetTrade = selectedTrades.length < COMMISSION_CORE_TRADES.length;

    const gate = occultGate || rollCommissionOccultGate({
      seed: seed || snapshot?.seed || snapshot?.environment?.seed || '',
      targetFloor: refreshDecision.targetFloor ?? 0,
      regionKey: refreshDecision.regionKey || '',
      occultEnabled,
      materialPool
    });

    lines.push(`${COMMISSION_PUBLISHER_ANCHOR}请在本轮回复末尾（正文 </gametxt> 之外）额外输出一个 <commission_offer>...</commission_offer> 隐藏数据块，为「${regionText}」刷新 ${count} 条贴合当地风土的生产制作委托。`);
    if (Array.isArray(publishers) && publishers.length) {
      const names = publishers.slice(0, 4).map(p => (typeof p === 'string' ? p : p?.name)).filter(Boolean);
      if (names.length) {
        lines.push(`【优先委托人候选（绿灯激活且当前离场）】${names.join('、')}（优先考虑由其通过信使/行会发布委托；若与品类或身份不符也可拟定当地工坊、商行或居民）。`);
      }
    }

    if (isSingleTrade) {
      lines.push(`- 玩家生产倾向（严格限定）：玩家当前仅勾选了 ${tradeNameList}，本批 ${count} 条委托请严格全部围绕该工种设计成品或加工品，请勿混入其他工种。`);
    } else if (isSubsetTrade) {
      lines.push(`- 玩家生产倾向（定向聚焦）：玩家当前偏好 ${tradeNameList}，本批委托请优先且仅从上述所选工种中出单。`);
    } else {
      lines.push(`- 品类范围：${tradeNameList} 均衡覆盖；按模拟经营/生活养成风味拟定明晰的成品目标（target）、接地气的委托缘由（reason），无需强行嵌套进当前正文叙事。`);
    }

    lines.push('- 分级与委托铁律（对齐任务与委托规则 D～S 级）：');
    lines.push('  · 等级体系：D级（常规/短时｜普/第一层级素材｜初加工与工坊杂务）、C级（短时｜优/第二层级素材｜常规锻打调配与食饮制衣）、B级（1-2周｜稀/第三层级｜中高阶原料与专项精制）、A级（约1月｜史/第四层级｜高危罕见原料与定制重器）、S级（数月/须高阶人物牵头｜传奇/第五层级+，日常工坊罕见）；');
    lines.push('  · 安全与报酬红线：城内绝对安全禁战斗，涉及战斗/狩猎/野采的原料获取必在城外野外（玩家亦可于市集采购）；报酬严禁经验/声望/积分等数值，可用本地流通货币钱款（贴合当地物价与委托等级，勿写违和古风碎银铜板套话）或等价实物/人情许可，个人委托等级与报酬须匹配委托人身份财力，并必填明确的领取/交付方式（pickup）。');

    if (occultEnabled && gate.allowed) {
      const traitHint = gate.sampleTraits?.length ? `（本区可用定性参考：${gate.sampleTraits.join('；')}）` : '';
      lines.push(`- 神秘学定性特殊委托（本轮低概率命中）：本批可夹带至多 1 条神秘学定制委托（设 "occult": true，并在 "occultTrait" 中写明神秘学定性约束${traitHint}；其余委托保持 "occult": false）。`);
    } else {
      lines.push('- 神秘学门控：本批请勿生成神秘学特殊定制单（所有条目 "occult" 均设为 false，不要填写 "occultTrait"）。');
    }

    lines.push('- 素材选取：请优先从下方【本大区可用生产素材名录】中挑选 1～3 种需求材料（允许混搭常规生活辅料如糖、面粉、基础布料或金属锭；严禁编造失传禁物）。');

    if (commissionPoolInspirationHooks.length) {
      const extras = [];
      for (const hookFn of commissionPoolInspirationHooks) {
        try {
          const tip = hookFn({ snapshot, refreshDecision, occultEnabled, occultGate: gate, preferredTrades: selectedTrades });
          if (typeof tip === 'string' && tip.trim()) extras.push(tip.trim());
        } catch { /* optional inspiration hook */ }
      }
      if (extras.length) lines.push(`- 灵感彩蛋参考（可选）：${extras.join('；')}`);
    }

    const poolItems = Array.isArray(materialPool?.items) ? materialPool.items : [];
    if (poolItems.length) {
      const tradeSet = new Set(selectedTrades);
      const orderedItems = isSubsetTrade
        ? [...poolItems].sort((a, b) => {
            const aHit = Array.isArray(a.trades) && a.trades.some(t => tradeSet.has(t)) ? 1 : 0;
            const bHit = Array.isArray(b.trades) && b.trades.some(t => tradeSet.has(t)) ? 1 : 0;
            return bHit - aHit;
          })
        : poolItems;
      lines.push(`【本大区可用生产素材名录（共 ${orderedItems.length} 项：名字 + 核心定义）】`);
      for (const row of orderedItems) {
        const matchedTrades = isSubsetTrade && Array.isArray(row.trades)
          ? row.trades.filter(t => tradeSet.has(t)).map(t => COMMISSION_TRADE_LABELS[t]).filter(Boolean)
          : [];
        const tagPrefix = matchedTrades.length ? `[契合${matchedTrades.join('/')}] ` : '';
        lines.push(`- ${tagPrefix}${row.name}：${row.definition}`);
      }
    }

    const sampleTrade = selectedTrades[0] || 'alchemy';
    lines.push('【输出格式协议（严格使用 <commission_offer> 包裹 JSON 数组，不要输出多余解释）】');
    lines.push('<commission_offer>');
    lines.push(`[{"grade":"C","trade":"${sampleTrade}","occult":false,"occultTrait":"","title":"委托标题","publisher":"委托人名称","target":"成品目标×1","reason":"生活化或工坊委托缘由","materials":["素材名×数量"],"reward":"匹配等级与委托人财力的本地钱款或实物报酬","pickup":"行会柜台或委托人居所交付领取"}]`);
    lines.push('</commission_offer>');
  }

  lines.push('</commission_prompt>');
  return lines.join('\n');
}

module.exports = {
  COMMISSION_PUBLISHER_ANCHOR,
  COMMISSION_OCCULT_PROBABILITY,
  registerCommissionInspirationHook,
  flattenCommissionMaterialDefinition,
  buildCommissionMaterialOriginHint,
  buildCommissionMaterialPool,
  enrichCommissionOffersWithOriginHints,
  rollCommissionOccultGate,
  commissionPoolRegionAndDay,
  evaluateCommissionRefreshNeed,
  buildCommissionPromptBlock
};
