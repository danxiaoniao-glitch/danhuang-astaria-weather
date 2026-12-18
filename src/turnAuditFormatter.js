const { estimateTextTokens } = require('./bridge');
const { domainFrozenDto } = require('./domainRegistry');
const { getLoreAuthorSource } = require('./loreScanner');
const { poolAdmMatchGeo } = require('./poolAdmission');

function turnAuditFormatterPromptBlocks(text, items) {
  const ranges = [];
  for (const item of items) {
    for (const fragment of item.fragments || [item.text]) {
      if (!fragment) continue;
      let start = text.indexOf(fragment);
      while (start >= 0) {
        const end = start + fragment.length;
        if (!ranges.some(range => start < range.end && end > range.start)) {
          ranges.push({ start, end, domain: item.domain, channel: item.channel, name: item.name });
          break;
        }
        start = text.indexOf(fragment, start + 1);
      }
    }
  }
  const tags = [...text.matchAll(/^<(\w+)>\r?$/gm)].filter(match =>
    ['weather_current', 'weather_lore', 'memo_page_shown', 'creature_ecology', 'world_materials', 'world_books', 'world_book_shop', 'book_shop_prompt'].includes(match[1]));
  const blocks = [];
  const addBlock = (start, end, item) => {
    if (start === end) return;
    const section = tags.findLast(match => match.index <= start)?.[1] ?? 'slot';
    blocks.push({ section, ...(item && { domain: item.domain, channel: item.channel, name: item.name }), text: text.slice(start, end) });
  };
  let offset = 0;
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    for (const match of tags) {
      if (match.index > offset && match.index < range.start) {
        addBlock(offset, match.index);
        offset = match.index;
      }
    }
    addBlock(offset, range.start);
    addBlock(range.start, range.end, range);
    offset = range.end;
  }
  for (const match of tags) {
    if (match.index > offset) { addBlock(offset, match.index); offset = match.index; }
  }
  addBlock(offset, text.length);
  return blocks;
}

function turnAuditFormatterReport({ turnCtx, snapshot, evaluated, prompts, rendered, patch, catalogs, scanWarnings, revision, occultEnabled }) {
  const delivered = [];
  const skipped = [];
  const injectedPayloads = [];
  const location = snapshot.location || {};
  const time = snapshot.time || {};
  const current = snapshot.currentRegion;
  const micro = snapshot.currentSubRegion;
  const { creature, material, phenology } = evaluated.outputs;
  const virtual = evaluated.delivery?.audit;
  const addSkip = (domain, name, reason) => skipped.push({ domain, name, reason });
  const reasons = {
    fixed_cycle: '星历周期规律在场', regional_brief: '作为周边或全大陆天象参考', disaster_stage: '宿主灾厄调度进入当前阶段',
    phenology_context: '当前环境存在现象变化', companion_rail: '伴生日常微池抽中', encounter_continuation: '沿用当前场景的生灵遭遇',
    directory: '玩家查询本地生物名录', green_light: '近期正文点名已收录生灵', manual_cue: '玩家主动投递', memo_share: '玩家主动分享手账页面'
  };
  const addItems = (items, slotId, text, matched) => {
    for (const item of items || []) {
      const fragments = item.fragments || [item.text];
      if (!fragments.length || !fragments.every(fragment => fragment && text.includes(fragment))) continue;
      matched.push(item);
      const candidate = item.domain === 'weather' && item.scope !== 'global' && snapshot.auditDraws?.find(draw =>
        draw.channel === item.scope && draw.regionId === location.regionId
        && (item.scope === 'local' || draw.subRegionId === (current?.activeSubRegionId || null)))?.candidates.find(row => row.picked && row.name === item.name);
      const probability = item.probability ?? candidate?.probability;
      const weight = item.weight ?? candidate?.weight;
      const metrics = [Number.isFinite(weight) && `weight=${+weight.toPrecision(5)}`, Number.isFinite(probability) && `prob=${+(probability * 100).toFixed(4)}%`].filter(Boolean);
      const reason = item.reason ?? (item.channel === 'random_pool' ? '随机池加权抽中' : reasons[item.channel] || '已写入注入槽');
      const body = fragments.join('\n');
      delivered.push({ domain: item.domain, name: item.name, channel: item.channel, slotId,
        reason: metrics.length ? `${reason} (${metrics.join(', ')})` : reason,
        ...(Number.isFinite(weight) && { weight }), ...(Number.isFinite(probability) && { probability }),
        estimatedChars: body.length, estimatedTokens: estimateTextTokens(body) });
    }
  };
  for (const { slotId, varKey, label } of rendered.auditSlots || []) {
    const text = patch[varKey]?.text;
    if (!text) continue;
    const chars = text.length;
    const tokens = estimateTextTokens(text);
    const start = delivered.length;
    const matched = [];
    if (slotId === 'weather') addItems(prompts.weatherAuditItems, slotId, text, matched);
    if (slotId === 'creature') addItems(creature?.auditItems, slotId, text, matched);
    if (slotId === 'extensions') {
      for (const output of Object.values(evaluated.outputs)) {
        if (!output?.auditCustomDraw) continue;
        for (const item of output.auditItems || []) {
          if (text.includes(item.text)) addItems([item], slotId, text, matched);
          else addSkip(item.domain, item.name, '扩展汇总 Token预算截断');
        }
      }
    }
    addItems(virtual?.delivered.filter(row => row.slotId === slotId), slotId, text, matched);
    const blocks = turnAuditFormatterPromptBlocks(text, matched);
    injectedPayloads.push({ slotId, varKey, label, text, blocks, estimatedChars: chars, estimatedTokens: tokens });
    const context = blocks.filter(block => !block.channel).map(block => block.text).join('');
    if (context || delivered.length === start) delivered.push({ domain: 'base', slotId,
      name: slotId === 'weather' ? '环境底色' : label,
      channel: slotId === 'weather' ? 'climate_base' : 'slot_context',
      reason: slotId === 'weather' ? '当前地点、时令、天气与叙事边界' : '注入槽上下文与叙事边界',
      estimatedChars: context.length, estimatedTokens: estimateTextTokens(context) });
  }
  skipped.push(...(virtual?.skipped || []));
  if (turnCtx.pureChassisMode) addSkip('base', '非底盘注入', '纯底盘模式已开启');
  for (const [domain, result] of Object.entries(evaluated.journals)) {
    if (!result.policy.enabled) addSkip(domain, '域投递', '域开关关闭');
  }
  for (const [domain, rows] of Object.entries(catalogs)) {
    for (const entry of rows || []) {
      if (entry.disabled || entry.admission?.channel !== 'codex_only') continue;
      addSkip(entry.subkind === 'plant' ? 'plant' : domain, entry.name, '仅图鉴(codex_only)不入随机池');
    }
  }
  const entryOnSite = snapshot.environment?.location || location;
  const weatherCandidates = new Set((current?.candidates || []).map(row => row.name));
  for (const entry of catalogs.weather || []) {
    if (entry.disabled || entry.admission?.channel === 'codex_only' || weatherCandidates.has(entry.name)
      || delivered.some(row => row.domain === 'weather' && row.name === entry.name)) continue;
    const months = entry.rule?.time?.months;
    const periods = entry.rule?.time?.periods;
    if ((entry.v2GeoScope && !poolAdmMatchGeo(entry.v2GeoScope, entryOnSite))
      || (months?.length && !months.includes(time.month)) || entry.rule?.time?.excludedMonths?.includes(time.month)
      || (periods?.length && !periods.includes(time.periodId) && !(snapshot.eternalNight && periods.includes('night')))) {
      addSkip('weather', entry.name, '地区或时令不匹配');
    }
  }
  for (const entry of phenology?.entries || []) {
    if (entry.disabled || entry.admission?.channel === 'codex_only') continue;
    const remaining = phenology.cooldownRemainingSlots?.[entry.id];
    if (remaining > 0) addSkip('phenology', entry.name, `冷却中（剩余${remaining}时段）`);
    else if (entry.active && entry.rule?.severity === 'extreme' && phenology.regionGuardRemainingSlots > 0) {
      addSkip('phenology', entry.name, `大区极端现象保护冷却（剩余${phenology.regionGuardRemainingSlots}时段）`);
    } else if (entry.siteMatches === false) addSkip('phenology', entry.name, '地区、时令或场景条件不匹配');
  }
  for (const row of material?.rows || []) {
    if (row.entry?.disabled || row.entry?.admission?.channel === 'codex_only' || (row.siteMatched && row.seasonMatched)) continue;
    addSkip(row.subkind === 'plant' ? 'plant' : 'material', row.name, '地区或时令不匹配');
  }
  for (const row of creature?.view?.companion?.rows || []) {
    if (row.reason === 'disabled' && turnCtx.wakeConfig?.companionMaxPerTurn === 0) addSkip('companion', row.entry.name, '达到分域上限');
    else if (row.reason === 'cooldown') addSkip('companion', row.entry.name, `冷却中（剩余${row.cooldownRemaining}轮）`);
    else if (['geography', 'site', 'physical'].includes(row.reason)) addSkip('companion', row.entry.name, '地区或生境不匹配');
  }
  for (const row of creature?.view?.rows || []) {
    if (row.weight > 0 || row.entry.disabled || row.entry.admission?.channel === 'codex_only' || row.entry.admission?.channel === 'companion') continue;
    const gates = row.gates?.filter(gate => !gate.ok);
    if (row.poolBlock) addSkip('creature', row.entry.name, row.poolBlock);
    else if (gates?.length) addSkip('creature', row.entry.name, `生境或活动门槛不匹配：${gates.map(gate => gate.reason || gate.label || gate.key).filter(Boolean).join('；')}`);
  }
  const wildCooldown = creature?.auditDraws?.find(draw => draw.channel === 'wild_encounter')?.cooldownRemaining;
  if (wildCooldown) addSkip('creature', '野生遭遇池', `冷却中（剩余${wildCooldown}轮，防重抽）`);
  const coord = { msgId: turnCtx.msgId, regionId: location.regionId ?? null, region: current?.name ?? null,
    subRegionId: location.subRegionId ?? null, subRegion: micro?.name ?? location.subRegion?.name ?? null,
    landmark: location.landmark?.name ?? entryOnSite.landmarkName ?? null, place: location.raw || location.landmark?.name || micro?.name || current?.name || '未知地点',
    biomes: entryOnSite.biomes || [], month: time.month ?? null, season: time.season ?? null,
    period: time.periodId ?? null, periodLabel: time.periodLabel ?? null,
    macroWeather: { base: current?.base?.label ?? null, special: current?.special?.name ?? null },
    microWeather: { base: micro?.base?.label ?? snapshot.environment?.weather?.label ?? null, special: snapshot.localSurprise?.name ?? micro?.special?.name ?? null },
    occultEnabled, wakeQuota: turnCtx.wakeConfig ?? null };
  const diagnostics = [...scanWarnings];
  for (const entries of Object.values(catalogs)) for (const entry of entries) {
    const source = getLoreAuthorSource(entry);
    for (const issue of entry.diagnostics || []) diagnostics.push({
      code: issue.code, severity: issue.severity ?? 'warning', line: issue.line ?? null,
      fieldPath: issue.fieldPath ?? issue.field ?? null, message: issue.message ?? issue.code,
      name: entry.name, uid: entry.sourceUid ?? source?.uid ?? null, source: entry.sourceWorld ?? source?._world ?? ''
    });
  }
  const greenLightHits = virtual?.greenLightHits || [];
  const poolDraws = [...(snapshot.auditDraws || []), phenology?.auditDraw, ...(creature?.auditDraws || []),
    ...Object.values(evaluated.outputs).flatMap(output => output?.auditCustomDraw ? [output.auditCustomDraw] : [])].filter(Boolean);
  const poolCandidates = [...poolDraws.filter(draw => draw.domain !== 'companion').flatMap(draw =>
    draw.candidates.map(row => ({ domain: draw.domain, channel: draw.channel, regionId: draw.regionId ?? null,
      subRegionId: draw.subRegionId ?? null, ...(draw.draw != null && { draw: draw.draw }), ...row }))),
    ...(creature?.auditCandidates || [])];
  for (const draw of poolDraws) for (const row of draw.excluded || []) addSkip(draw.domain, row.name, row.reason);
  const totals = { delivered: delivered.length, skipped: skipped.length, greenLightHits: greenLightHits.length, scanWarnings: diagnostics.length,
    poolCandidates: poolCandidates.length, poolDraws: poolDraws.length,
    injectedPayloads: injectedPayloads.length,
    estimatedChars: injectedPayloads.reduce((sum, slot) => sum + slot.estimatedChars, 0),
    estimatedTokens: injectedPayloads.reduce((sum, slot) => sum + slot.estimatedTokens, 0) };
  return domainFrozenDto({ revision, timestamp: new Date().toISOString(), floor: turnCtx.msgId, coord,
    delivered, skipped, greenLightHits, scanWarnings: diagnostics, poolCandidates, poolDraws, injectedPayloads, totals });
}

function turnAuditFormatterFoldCandidates(candidates) {
  const groups = new Map();
  for (const row of candidates) {
    if (row.domain !== 'weather' || row.channel !== 'macro' || row.picked || !row.subRegionId) {
      groups.set(Symbol(), row);
      continue;
    }
    const { domain, channel, id, name, reason, probabilityBasis, regionId, subRegionId, probability, weight, start, end } = row;
    const key = JSON.stringify([domain, channel, id ?? name, reason, probabilityBasis]);
    let group = groups.get(key);
    if (!group) groups.set(key, group = { ...row, scopes: [] });
    group.scopes.push({ regionId, subRegionId, probability, weight, start, end });
  }
  return [...groups.values()].map(row => {
    if (!row.scopes || row.scopes.length < 2) {
      const { scopes, ...single } = row;
      return single;
    }
    const { regionId, subRegionId, probability, weight, start, end, ...shared } = row;
    return { ...shared, scopeCount: shared.scopes.length };
  });
}

function turnAuditFormatterLog(report, logger = globalThis.console) {
  const { coord, totals } = report;
  // Keep the public DTO detailed; console views avoid listing each candidate again in every subregion draw.
  const candidates = turnAuditFormatterFoldCandidates(report.poolCandidates);
  const draws = report.poolDraws.map(({ candidates, ...draw }) => ({ ...draw, candidateCount: candidates.length }));
  const title = `[Astaria Debug] 本轮注入审计 | ${coord.place}·${coord.month ?? '?'}月·${coord.periodLabel || coord.period || '未知时段'} | 注入 ${totals.delivered} 条 (约 ${totals.estimatedTokens} Tokens)`;
  const print = (logger?.info || logger?.log)?.bind(logger);
  const grouped = typeof logger?.groupCollapsed === 'function' && typeof logger?.groupEnd === 'function';
  try {
    if (grouped) logger.groupCollapsed(title, coord);
    else print?.(title, coord);
    for (const [label, rows] of [['实际注入及触发原因', report.delivered], ['虚拟蓝灯命中线索', report.greenLightHits],
      ['被拦截/跳过及原因', report.skipped], ['随机池/伴生微池候选及结果', candidates],
      ['逐次抽签与落选原因', draws], ['世界书解析告警', report.scanWarnings]]) {
      if (rows.length || label === '实际注入及触发原因') print?.(`[${label}]`, rows);
    }
    print?.('[实际注入正文]');
    for (const slot of report.injectedPayloads) {
      print?.(`[${slot.slotId}] ${slot.varKey}`);
      for (const block of slot.blocks) {
        print?.(`[${[block.section, block.channel, block.name].filter(Boolean).join(' · ')}]`);
        print?.('%s', block.text);
      }
    }
  } finally {
    if (grouped) logger.groupEnd();
  }
}

module.exports = { turnAuditFormatterReport, turnAuditFormatterLog };
