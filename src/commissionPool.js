'use strict';

const { GEO_COMMISSION_RANGES } = require('./catalog/geoCatalog');
const { getEffectiveGeo } = require('./effectiveGeo');
const { readLoreDossier } = require('./loreScanner');
const { selectCommissionPublishers } = require('./injectionRegistry');
const { floraMaterialRows, floraMaterialEntryGate, floraMaterialMatchCommissionOutskirts } = require('./floraMaterialPool');
const { creatureRumorGeography, creatureRumorLocation } = require('./creaturePool');
const {
  COMMISSION_DEFAULT_MAX,
  COMMISSION_TRADE_LABELS,
  commissionLedgerClampMax,
  normalizeCommissionLedger
} = require('./commissionLedger');

const COMMISSION_PUBLISHER_ANCHOR = '【生产委托系统 · 刷新指令】';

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

function buildCommissionMaterialPool({ materialCatalog, creatureCatalog, snapshot, occultEnabled = false } = {}) {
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
    addPoolItem({
      name: String(entry.name || '').trim(),
      entryId: String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name ?? ''),
      kind: 'plant',
      sourceType: 'plant',
      locationTag: geoHit.locationTag,
      definition: flattenCommissionMaterialDefinition(entry, 'plant')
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
    addPoolItem({
      name: String(entry.name || '').trim(),
      entryId: String(entry.entryId ?? entry.id ?? entry.codexId ?? entry.name ?? ''),
      kind: 'material',
      sourceType: hasSourceCreature ? 'monster_material' : 'material',
      locationTag: geoHit.locationTag,
      definition: flattenCommissionMaterialDefinition(entry, 'material')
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
    for (const drop of drops) {
      const dropName = drop.name.trim();
      const dropDef = commissionPoolCleanSingleLine(drop.text || '', 150) || `${creature.name}产出的生物素材`;
      addPoolItem({
        name: dropName,
        entryId: `creature_drop:${creature.codexId || creature.id || creature.name}:${drop.key || dropName}`,
        kind: 'creature_drop',
        sourceType: 'creature_drop',
        parentCreatureId: String(creature.codexId || creature.id || creature.name || ''),
        locationTag: geoHit.locationTag,
        definition: dropDef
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
    return { shouldRefresh: false, reason: 'inactive', regionKey: '', regionLabel: '', dayKey: '', generateCount: 0 };
  }
  const normalized = normalizeCommissionLedger(ledger, { maxCount });
  const cap = commissionLedgerClampMax(maxCount ?? normalized.maxCount ?? COMMISSION_DEFAULT_MAX);
  const { regionKey, regionLabel, dayKey } = commissionPoolRegionAndDay(snapshot);
  if (!regionKey) {
    return { shouldRefresh: false, reason: 'no_region', regionKey: '', regionLabel, dayKey, generateCount: 0 };
  }
  if (Number.isSafeInteger(targetFloor) && normalized.lastRefreshFloor === targetFloor) {
    return { shouldRefresh: false, reason: 'already_refreshed_floor', regionKey, regionLabel, dayKey, generateCount: 0 };
  }
  const accepted = normalized.items.filter(it => it.status === 'accepted');
  const available = normalized.items.filter(it => it.status === 'available');

  let reason = '';
  if (normalized.pendingRefresh?.active) {
    reason = 'manual_refresh';
  } else if (normalized.lastRefreshFloor < 0 && !available.length && !accepted.length) {
    reason = 'initial_empty';
  } else if (normalized.lastRegionKey && normalized.lastRegionKey !== regionKey) {
    reason = 'region_changed';
  } else if (dayKey && normalized.lastDayKey && normalized.lastDayKey !== dayKey) {
    reason = 'day_changed';
  }

  if (!reason) {
    return { shouldRefresh: false, reason: 'steady', regionKey, regionLabel, dayKey, generateCount: 0 };
  }
  const generateCount = Math.max(1, Math.min(cap, cap - Math.min(accepted.length, cap - 1)));
  return {
    shouldRefresh: true,
    reason,
    regionKey,
    regionLabel,
    dayKey,
    generateCount,
    maxCount: cap
  };
}

function buildCommissionPromptBlock({
  ledger,
  snapshot,
  materialPool,
  refreshDecision,
  occultEnabled = false,
  publishers = []
} = {}) {
  const normalized = normalizeCommissionLedger(ledger);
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
      lines.push(`- [${COMMISSION_TRADE_LABELS[item.trade] || '工坊'}] ${item.title}｜委托人：${item.publisher}${matStr ? `｜需求材料：${matStr}` : ''}${item.reward ? `｜约定报酬：${item.reward}` : ''}｜要求：${item.summary}`);
    }
  }

  if (shouldRefresh) {
    const count = commissionLedgerClampMax(refreshDecision.generateCount || COMMISSION_DEFAULT_MAX);
    const regionText = refreshDecision.regionLabel || refreshDecision.regionKey || '当前大区';
    const tradeDesc = occultEnabled
      ? '锻造(forging)、炼金(alchemy)、烹饪(cooking)、裁缝(tailoring)，以及低概率神秘学(occult)'
      : '锻造(forging)、炼金(alchemy)、烹饪(cooking)、裁缝(tailoring)';
    lines.push(`${COMMISSION_PUBLISHER_ANCHOR}请在本轮回复末尾（正文 </gametxt> 之外或末尾隐藏块）额外输出一个 <commission_offer>...</commission_offer> 隐藏数据块，为「${regionText}」刷新 ${count} 条贴合当地风土的生产制作委托。`);
    if (Array.isArray(publishers) && publishers.length) {
      const names = publishers.slice(0, 4).map(p => (typeof p === 'string' ? p : p?.name)).filter(Boolean);
      if (names.length) {
        lines.push(`【优先委托人候选（绿灯激活且当前离场）】${names.join('、')}（优先考虑由其通过信使/行会发布委托；若与品类不符也可拟定当地工坊、商行或匿名居民）。`);
      }
    }
    lines.push(`- 品类范围：${tradeDesc}；可按成品、半成品或基础加工品自由设计委托内容，无需强行嵌套进当前正文叙事（该标签对玩家正文隐藏，仅展示在图鉴书签挂页委托栏）。`);
    lines.push('- 素材选取：请优先从下方【本大区可用生产素材名录】中挑选 1～3 种需求材料（严禁编造失传禁物；即使罕见或当前野外难遇的本区素材也可列入，玩家可自行采购或筹措）。');

    if (commissionPoolInspirationHooks.length) {
      const extras = [];
      for (const hookFn of commissionPoolInspirationHooks) {
        try {
          const tip = hookFn({ snapshot, refreshDecision, occultEnabled });
          if (typeof tip === 'string' && tip.trim()) extras.push(tip.trim());
        } catch { /* optional inspiration hook */ }
      }
      if (extras.length) lines.push(`- 灵感彩蛋参考（可选）：${extras.join('；')}`);
    }

    const poolItems = Array.isArray(materialPool?.items) ? materialPool.items : [];
    if (poolItems.length) {
      lines.push(`【本大区可用生产素材名录（共 ${poolItems.length} 项：名字 + 核心定义）】`);
      for (const row of poolItems) {
        lines.push(`- ${row.name}：${row.definition}`);
      }
    }

    lines.push('【输出格式协议（严格使用 <commission_offer> 包裹 JSON 数组，不要输出多余解释）】');
    lines.push('<commission_offer>');
    lines.push('[{"trade":"alchemy","title":"委托标题","publisher":"委托人名称","materials":["素材名×数量"],"reward":"报酬说明","summary":"简明委托背景与交付要求"}]');
    lines.push('</commission_offer>');
  }

  lines.push('</commission_prompt>');
  return lines.join('\n');
}

module.exports = {
  COMMISSION_PUBLISHER_ANCHOR,
  registerCommissionInspirationHook,
  flattenCommissionMaterialDefinition,
  buildCommissionMaterialPool,
  commissionPoolRegionAndDay,
  evaluateCommissionRefreshNeed,
  buildCommissionPromptBlock
};
