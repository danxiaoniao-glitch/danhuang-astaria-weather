// Astaria Weather Creator Workbench (included in both Official & Dev editions)
// Official edition gates entry behind the Co-Creation Covenant & Curtain Dedication ritual.
// Lets authors create/edit phenomena with instant beautified preview & save to any existing or brand-new worldbook
// without forcing character/chat binding.

const { REGIONS } = require('./regions');
const { expandWorldbookPackRows } = require('./lorePack');
const { worldbookDlcTitle, readWorldbookRowTitle, readWorldbookPackFirstLineHeader, BRIDGE_BOOK_NAME, LEGACY_BRIDGE_BOOK_NAME } = require('./catalog/worldbookTitleCatalog');
const { COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('./catalog/authoringCatalog');

const DEV_TIER_META = {
  region: { prefix: '自然天象', label: '大区奇观', cat: '天气', tierName: '大区', quote: '旅人手记', area: '常见地带', season: '时令倾向' },
  celestial: { prefix: '星穹天象', label: '星穹', cat: '天气', tierName: '星穹', quote: '星象纪要', area: '显现地带', season: '出现条件' },
  micro: { prefix: '奇幻天象', label: '微观瞬间', cat: '天气', tierName: '微观', quote: '旅人手记', area: '显现地带', season: '触发倾向' },
  mana: { prefix: '魔力天象', label: '魔力', cat: '天气', tierName: '魔力', quote: '星象纪要', area: '显现地带', season: '触发倾向' },
  grace: { prefix: '神恩天象', label: '神恩', cat: '天气', tierName: '神恩', quote: '旅人手记', area: '显现地带', season: '触发倾向' },
  sovereign: { prefix: '奇幻天象', label: '尊位余波', cat: '天气', tierName: '尊位', quote: '旅人手记', area: '显现地带', season: '出现条件' },
  disaster: { prefix: '灾厄天象', label: '灾厄', cat: '灾厄', tierName: '灾厄', quote: '灾厄纪要', area: '常见地带', season: '灾厄门槛' }
};

const AUTHORING_PERSISTENCE_PROFILES = Object.freeze(['stateless','picked','seen','echo']);
function authoringPersistenceProfile(value, fallback = 'stateless') {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value.profile : value;
  const profile = raw == null ? fallback : String(raw);
  if (!AUTHORING_PERSISTENCE_PROFILES.includes(profile)) throw new TypeError(`Unsupported persistence profile: ${profile}`);
  return profile;
}
function createW3ResourcePersistence(domain, profile = 'seen') {
  if (!['material','plant'].includes(domain)) throw new TypeError('Resource persistence domain must be material or plant');
  profile = authoringPersistenceProfile(profile, 'seen');
  if (profile === 'stateless') return undefined;
  const key = profile === 'picked' ? 'picked' : profile === 'echo' ? 'echo' : 'seen';
  return {
    storageMode: 'namespaced', profile,
    initialState: { domain, [key]: [], records: [] },
    journalReducer(state, event) {
      const originFloor = Number.isSafeInteger(event?.originFloor) ? event.originFloor : event?.floor;
      if (!event || event.domain !== domain || !event.entryId || !Number.isSafeInteger(originFloor)) return state;
      const records = Array.isArray(state?.records) ? state.records : [];
      const row = { entryId:String(event.entryId), slot:Number.isSafeInteger(event.slot)?event.slot:null,
        siteKey:typeof event.siteKey==='string'?event.siteKey:null, originFloor };
      if (records.some(item => item.entryId === row.entryId && item.originFloor === row.originFloor)) return state;
      const current = Array.isArray(state?.[key]) ? state[key].map(item => typeof item === 'string' ? item : item?.entryId).filter(Boolean) : [];
      return { ...state, [key]: [...new Set([...current, row.entryId])], records: [...records, row] };
    }
  };
}

function createDefaultDevForm() {
  return {
    bookMode: 'existing', // 'existing' | 'new'
    targetBook: '',
    newBookName: '《世界天象自定义拓展》',
    bindGlobal: false,
    name: '',
    tier: 'region',
    icon: 'auto',
    allRegions: true,
    regionIds: [],
    monthsText: '全年皆可',
    periodId: 'all', // 'all' | 'morning' | 'noon' | 'dusk' | 'night'
    weatherPremise: '晴朗',
    icon: 'auto',
    imageUrl: '',
    summary: '',
    quote: '',
    source: '',
    scene: '',
    hook: '',
    statusMsg: ''
  };
}

function resolveRegionPhrase(form) {
  if (form.allRegions || !Array.isArray(form.regionIds) || form.regionIds.length === 0) {
    return '全大陆广域皆可见';
  }
  const names = form.regionIds
    .map(id => REGIONS.find(r => r.id === id))
    .filter(Boolean)
    .map(r => r.shortName);
  return names.join('、') || '全大陆广域皆可见';
}

function buildLoreEntryContent(form) {
  const f = form || {};
  const cleanName = String(f.name || '').trim() || '未命名天象';
  const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
  const periodLabel = f.periodId === 'morning' ? '清晨' : (f.periodId === 'noon' ? '正午白昼' : (f.periodId === 'dusk' ? '黄昏日落' : (f.periodId === 'night' ? '夜晚深夜' : '昼夜皆可')));
  const condParts = [
    String(f.monthsText || '全年皆可').trim(),
    periodLabel !== '昼夜皆可' ? periodLabel : '',
    f.weatherPremise && f.weatherPremise !== '任意' ? `${f.weatherPremise}条件下显现` : ''
  ].filter(Boolean);

  const lines = [];
  lines.push(`${meta.prefix}-${cleanName}:`);
  lines.push(`  天象层级: ${meta.tierName}`);
  if (f.icon && f.icon !== 'auto') lines.push(`  气象图标: ${f.icon}`);
  const cleanImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  if (/^https?:\/\/[^\s"'<>]+$/i.test(cleanImg)) lines.push(`  图鉴配图: ${cleanImg}`);
  if (String(f.summary || '').trim()) lines.push(`  预报简介: ${String(f.summary).trim()}`);
  if (String(f.quote || '').trim()) {
    const q = String(f.quote).trim().replace(/^["“]|["”]$/g, '');
    lines.push(`  ${meta.quote}: "${q}"`);
  }
  if (String(f.source || '').trim()) lines.push(`  源头: ${String(f.source).trim()}`);
  lines.push(`  ${meta.area}: ${resolveRegionPhrase(f)}`);
  lines.push(`  ${meta.season}: ${condParts.join('，') || '全年皆可'}`);
  if (String(f.scene || '').trim()) lines.push(`  景象: ${String(f.scene).trim()}`);
  if (String(f.hook || '').trim()) lines.push(`  旅途钩子: ${String(f.hook).trim()}`);
  return lines.join('\n');
}

function buildTavernWorldbookEntry(form, uid) {
  const f = form || {};
  const cleanName = String(f.name || '').trim() || '未命名天象';
  const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
  const entryTitle = `[DLC][${meta.cat}][${cleanName}]`;
  const content = buildLoreEntryContent(f);
  return { ...devWorldbookDefaults(f), uid: typeof uid === 'number' && isFinite(uid) ? uid : 0,
    name: entryTitle, comment: entryTitle, content };
}

function devWorldbookDefaults(form) {
  const supplied = Array.isArray(form.key) ? form.key : [form.key];
  const keys = supplied.filter(k => typeof k === 'string').map(k => k.trim()).filter(Boolean);
  if (!keys.length) keys.push(String(form.name || '').trim() || '未命名天象', '蛋黄鸟派脚本托管中');
  return {
    key: keys,
    constant: false,
    enabled: true,
    disable: false,
    strategy: {
      type: 'selective',
      keys: [...keys],
      keys_secondary: { logic: 'and_any', keys: [] },
      scan_depth: 'same_as_global'
    },
    position: {
      type: 'at_depth',
      role: 'system',
      depth: 4,
      order: 506
    },
    probability: 100,
    recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
    effect: { sticky: null, cooldown: null, delay: null },
    extra: { source: 'astaria-weather-dev', createdAt: new Date().toISOString() }
  };
}

// The studio normally owns only the name and body. A content edit must not reset host policy.
function devMergeWorldbookEntry(old, draft, form) {
  const next = { ...draft, ...old, uid: old.uid ?? draft.uid, name: draft.name, comment: draft.comment, content: draft.content };
  for (const field of ['position','depth','order','role','probability','recursion','effect','extra','displayIndex',
    'keysecondary','selectiveLogic','scanDepth','vectorized','enabled','disable','constant']) {
    if (!Object.hasOwn(form, field)) continue;
    const value = form[field];
    next[field] = value && typeof value === 'object' && !Array.isArray(value)
      ? { ...next[field], ...value } : value;
  }
  if (Object.hasOwn(form, 'enabled')) next.disable = !form.enabled;
  else if (Object.hasOwn(form, 'disable') || old.enabled == null && old.disable != null) next.enabled = !next.disable;
  else if (old.enabled != null && old.disable == null) next.disable = !old.enabled;
  const strategy = form.strategy || (Object.hasOwn(form, 'constant') ? { ...(old.strategy || draft.strategy),
    type: form.constant ? 'constant' : 'selective' } : old.strategy);
  const explicitKeys = Object.hasOwn(form, 'key');
  const legacyKeys = Array.isArray(old.key) ? old.key.filter(k => typeof k === 'string' && k.trim()) : [];
  const keys = explicitKeys ? draft.key : legacyKeys.length ? legacyKeys : draft.key;
  if (!strategy?.type) {
    next.strategy = { ...draft.strategy, type: next.constant ? 'constant' : draft.strategy?.type || 'selective', keys };
  } else if (strategy.type === 'selective' && (explicitKeys || !Array.isArray(strategy.keys) || !strategy.keys.some(k => typeof k !== 'string' || k.trim()))) {
    next.strategy = { ...strategy, keys };
  } else next.strategy = strategy;
  next.key = explicitKeys ? draft.key : (next.strategy.type === 'selective' && !legacyKeys.length)
    ? next.strategy.keys : old.key ?? next.strategy.keys ?? draft.key;
  next.constant = next.strategy.type === 'constant';
  return next;
}

function listAvailableWorldbooks(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const set = new Set();
  try {
    if (typeof h.getWorldbookNames === 'function') {
      const list = h.getWorldbookNames();
      if (Array.isArray(list)) list.forEach(n => n && set.add(String(n)));
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getCharWorldbookNames === 'function') {
      const cb = h.getCharWorldbookNames('current');
      if (cb) {
        if (cb.primary) set.add(String(cb.primary));
        if (Array.isArray(cb.additional)) cb.additional.forEach(n => n && set.add(String(n)));
      }
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getChatWorldbookName === 'function') {
      const chatB = h.getChatWorldbookName('current');
      if (chatB) set.add(String(chatB));
    }
  } catch (e) { /* ignore */ }
  try {
    if (typeof h.getGlobalWorldbookNames === 'function') {
      const gb = h.getGlobalWorldbookNames();
      if (Array.isArray(gb)) gb.forEach(n => n && set.add(String(n)));
    }
  } catch (e) { /* ignore */ }
  set.delete(BRIDGE_BOOK_NAME);
  set.delete(LEGACY_BRIDGE_BOOK_NAME);
  return Array.from(set);
}

function devPackedReplacement(container, block, draft) {
  const { _packHeaderEnd: start, _packBodyEnd: end, _packBlockEnd: blockEnd, _packMetadata: metadata } = block;
  if (draft === block.content) return container;
  const text = container.content;
  const body = text.slice(start, end);
  const delimiter = text.slice(block._packBlockStart, start);
  const firstLineHeader = readWorldbookPackFirstLineHeader(text);
  const headerPrefix = firstLineHeader ? `${firstLineHeader}\n` : '';
  const proposed = expandWorldbookPackRows([{
    comment: container.comment ?? block._packContainerComment,
    name: container.name,
    key: container.key,
    keys: container.keys,
    keysecondary: container.keysecondary,
    strategy: container.strategy,
    content: `${headerPrefix}${delimiter}${/[\r\n]$/.test(delimiter) ? '' : '\n'}${draft}`
  }]);
  if (proposed.length !== 1 || !proposed[0]._isPackedBlock) return null;

  const sidecar = container._wbPackRoundtrip;
  const siblingCount = expandWorldbookPackRows([container]).filter(row =>
    row._packBlockIndex < block._packBlockIndex && row.comment === block.comment).length;
  const metaIndex = sidecar?.v === 1 && Array.isArray(sidecar.items)
    ? sidecar.items.map((item, index) => item?.title === block.comment ? index : -1).filter(index => index >= 0)[siblingCount] : undefined;
  const meta = sidecar?.items?.[metaIndex];
  const exact = typeof meta?.after === 'string' && body.startsWith(meta.after)
    && metadata.every(line => line.end - start <= meta.after.length)
    && block.content === (meta.before || '') + body.slice(meta.after.length);
  let nextBody, nextSidecar = sidecar;
  if (exact && draft.startsWith(meta.before || '') && draft.slice((meta.before || '').length).trim()) {
    // Reuse the converter's exact overlay when the restored prefix was not edited.
    const suffix = draft.slice((meta.before || '').length);
    const prefixEndsInLine = !meta.after || /[\r\n]$/.test(meta.after);
    if (prefixEndsInLine) nextBody = meta.after + suffix;
  }
  if (nextBody === undefined) {
    // Rebuild just the edited overlay, carrying the original metadata bytes verbatim.
    const newBlock = proposed[0];
    const prefixEnd = (newBlock._packMetadata.at(-1)?.end ?? newBlock._packHeaderEnd) - newBlock._packHeaderEnd;
    let prefix = '', offset = 0;
    for (const line of newBlock._packMetadata) {
      prefix += draft.slice(offset, line.start - newBlock._packHeaderEnd);
      offset = line.end - newBlock._packHeaderEnd;
    }
    prefix += draft.slice(offset, prefixEnd);
    const eol = /\r\n|\n|\r/.exec(body)?.[0] || '\n';
    let overlay = metadata.map(line => line.line).join('');
    if (overlay && !/[\r\n]$/.test(overlay) && (prefix || draft.slice(prefixEnd))) overlay += eol;
    nextBody = overlay + prefix + draft.slice(prefixEnd);
    if (meta) {
      const { before: _oldBefore, after: _oldAfter, ...settings } = meta;
      const updated = exact ? { ...settings, before: draft.slice(0, prefixEnd), after: overlay + prefix } : settings;
      nextSidecar = { ...sidecar, items: sidecar.items.map((item, index) => index === metaIndex ? updated : item) };
    }
  }
  // Hand-written packs have no separate join LF; keep the following delimiter on its own line.
  if (blockEnd < text.length && end === blockEnd && !/[\r\n]$/.test(nextBody)) {
    nextBody += /(?:\r\n|\n|\r)$/.exec(body)?.[0] || '\n';
  }
  const boundary = /[\r\n]$/.test(delimiter) ? '' : '\n';
  return { ...container, ...(nextSidecar !== sidecar ? { _wbPackRoundtrip: nextSidecar } : {}),
    content: text.slice(0, start) + boundary + nextBody + text.slice(end) };
}

async function savePhenomenonToWorldbook(host, form, buildEntry = buildTavernWorldbookEntry) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.getWorldbook !== 'function' || typeof h.createOrReplaceWorldbook !== 'function') {
    return { ok: false, error: '当前环境缺少酒馆助手世界书写入接口 (createOrReplaceWorldbook)' };
  }
  const cleanName = String(form && form.name || '').trim();
  if (!cleanName) return { ok: false, error: '请填写天象名称' };
  const targetBook = form.bookMode === 'new'
    ? String(form.newBookName || '').trim()
    : String(form.targetBook || '').trim();
  if (!targetBook) return { ok: false, error: '请选择或输入目标世界书名称' };

  let existing = [];
  try {
    const got = await h.getWorldbook(targetBook);
    if (Array.isArray(got)) existing = got.slice();
  } catch (e) {
    // Only a genuinely new book may start empty; never replace an unreadable existing book.
    if (form.bookMode !== 'new') return { ok: false, error: '无法读取目标世界书，已取消覆盖' };
  }

  const probeEntry = buildEntry(form, 0);
  const source = form.sourceEntry || form.rawEntry;
  const sourceWorld = source?._world || source?.world || source?.book;
  const sameBook = !sourceWorld || sourceWorld === targetBook;
  const rawDraftTitle = readWorldbookRowTitle(probeEntry);
  const draftTitle = worldbookDlcTitle(rawDraftTitle);
  const resourcePrefix = /^\[DLC\]\[(植物|材料|现象)\]/;
  const draftPrefix = resourcePrefix.exec(draftTitle);
  const resourceName = title => title.replace(/\s*v?\d+\.\d+\.\d+$/i, '').match(/\[([^\]]+)\]$/)?.[1];
  const shortName = resourceName(draftTitle) || cleanName;
  const matches = row => {
    const title = worldbookDlcTitle(readWorldbookRowTitle(row));
    if (title && title === draftTitle) return true;
    return Boolean(draftPrefix && resourcePrefix.exec(title)?.[1] === draftPrefix[1] && resourceName(title) === shortName);
  };
  const packedSource = source?._isPackedBlock && sameBook && matches(source);
  let idx = -1;
  if (!packedSource) {
    const candidates = existing.flatMap((row, index) => matches(row) ? [index] : []);
    const exactMatches = candidates.filter(i => readWorldbookRowTitle(existing[i]) === rawDraftTitle);
    let selected = exactMatches.length ? exactMatches : candidates;
    if (candidates.length > 1 && sameBook && !source?._isPackedBlock && source?.uid != null) {
      const byUid = candidates.filter(i => existing[i]?.uid === source.uid);
      selected = byUid.length ? byUid : candidates;
    }
    if (selected.length > 1) return { ok: false, error: '找到多个同名世界书条目，已取消覆盖' };
    idx = selected[0] ?? -1;
  }
  let uid, entryName = rawDraftTitle, replaced = false;
  if (idx >= 0) {
    const old = existing[idx];
    uid = old.uid ?? idx;
    const preserveTitle = (field, fallback) => {
      const draft = probeEntry[field];
      if (draft === undefined) return old[field];
      const previous = String(old[field] ?? '').trim() ? old[field] : old[fallback];
      const before = worldbookDlcTitle(previous), after = worldbookDlcTitle(draft);
      if (!before || !after.startsWith('[DLC]')) return draft;
      // A short host name or note is not a second copy of the DLC title.
      if (!before.startsWith('[DLC]')) return old[field] ?? draft;
      return before === after ? previous : String(previous).trim().slice(0, -before.length) + after;
    };
    existing[idx] = devMergeWorldbookEntry(old, { ...probeEntry, uid,
      name: preserveTitle('name', 'comment'), comment: preserveTitle('comment', 'name') }, form);
    entryName = readWorldbookRowTitle(existing[idx]);
    replaced = true;
  } else {
    const sameContainer = (row, sourceBlock) => {
      const title = readWorldbookRowTitle(row);
      return title === sourceBlock._packContainerComment && (row?.uid ?? title) === sourceBlock._packContainerUid;
    };
    const packed = expandWorldbookPackRows(existing).filter(row => row?._isPackedBlock && matches(row));
    let candidates = packed;
    if (packedSource) {
      const sameTitle = packed.filter(row => row._packContainerUid === source._packContainerUid
        && row._packContainerComment === source._packContainerComment && row.comment === source.comment);
      const exact = sameTitle.filter(row => row.content === source.content);
      candidates = exact.length ? exact : sameTitle;
      if (!candidates.length && (sourceWorld === targetBook || existing.some(row => sameContainer(row, source)))) {
        return { ok: false, error: '找不到原总集子条目，已取消覆盖' };
      }
      if (!candidates.length) candidates = packed;
    }
    if (candidates.length > 1) return { ok: false, error: '找到多个同名总集子条目，已取消覆盖' };
    const block = candidates[0];
    if (block) {
      const containers = existing.map((row, index) => ({ row, index })).filter(({ row }) => sameContainer(row, block));
      if (containers.length !== 1) return { ok: false, error: '无法唯一定位总集容器，已取消覆盖' };
      const { row, index } = containers[0];
      const updated = devPackedReplacement(row, block, String(probeEntry.content ?? ''));
      if (!updated) return { ok: false, error: '条目正文含总集分隔符，已取消覆盖' };
      existing[index] = updated;
      uid = block.uid;
      entryName = readWorldbookRowTitle(block);
      replaced = true;
    } else {
      const maxUid = existing.reduce((mx, e) => Math.max(mx, Number(e && e.uid) || 0), -1);
      uid = maxUid + 1;
      existing.push(devMergeWorldbookEntry({}, { ...probeEntry, uid }, form));
    }
  }

  await h.createOrReplaceWorldbook(targetBook, existing);

  if (form.bindGlobal && typeof h.getGlobalWorldbookNames === 'function' && typeof h.rebindGlobalWorldbooks === 'function') {
    const globals = await h.getGlobalWorldbookNames() || [];
    if (!globals.includes(targetBook)) {
      await h.rebindGlobalWorldbooks(globals.concat(targetBook));
    }
  }

  return { ok: true, book: targetBook, uid, entryName, replaced, count: existing.length };
}

function buildAuthoringGuideText() {
  return [
    '【阿斯塔利亚天象拓展 · 二创条目兼容规范】',
    '1. 标题格式：[DLC][天气][你的天象名]（灾厄类用 [DLC][灾厄][你的灾厄名]）',
    '2. 正文推荐字段（任意增删均可，前端会自动排版美化）：',
    '自然天象-示例名:',
    '  天象层级: 大区 / 星穹 / 微观 / 魔力 / 神恩 / 尊位 / 灾厄',
    '  图鉴配图: https://i.ibb.co/...（可选外链图床直链，留空则不占排版空间）',
    '  预报简介: 地图提示用一句话简述（可选）',
    '  旅人手记: "第一人称见闻引号引言……"',
    '  源头: 形成原因或魔力来源（可选）',
    '  常见地带: 全大陆 / 精灵王庭 / 暴风沙漠……（决定大区匹配）',
    '  时令倾向: 全年 / 4月 / 春夏 / 黄昏 / 晴朗（决定季节时段与天气前提）',
    '  景象: 核心视觉描写',
    '  旅途钩子: 与旅人和角色互动的玩法提示'
  ].join('\n');
}

module.exports = {
  createW3ResourcePersistence,
  authoringPersistenceProfile,
  DEV_TIER_META,
  COVENANT_CLAUSES,
  AUTHOR_DEDICATION,
  COVENANT_AUTHOR_TIP,
  createDefaultDevForm,
  buildLoreEntryContent,
  buildTavernWorldbookEntry,
  devWorldbookDefaults,
  listAvailableWorldbooks,
  savePhenomenonToWorldbook,
  buildAuthoringGuideText
};
