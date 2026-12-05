// Astaria Weather Creator Workbench (included in both Official & Dev editions)
// Official edition gates entry behind the Co-Creation Covenant & Curtain Dedication ritual.
// Lets authors create/edit phenomena with instant beautified preview & save to any existing or brand-new worldbook
// without forcing character/chat binding.

const { REGIONS } = require('./regions');

const COVENANT_CLAUSES = [
  {
    title: '尊重原著与双创作者署名',
    desc: '尊重【命定之诗与黄昏之歌】与【阿斯塔利亚·世界】联合创作者「蛋黄鸟派」与「鼠鼠剧终」的设定与架构心血；公开分享二创世界书、扩展条目或自建地标时，清晰并列保留原作者出处与二创衍生说明。'
  },
  {
    title: '恪守纯粹同人创作与热爱初心',
    desc: '本工作台仅用于人工灵感书写、世界观共创与同好交流，绝不用于恶意拆包洗稿、冒名套壳或任何形式的商业倒卖牟利。'
  },
  {
    title: '遵循世界准则与框架共容',
    desc: '新设天象、现象、生物与风物仅用于丰富阿斯塔利亚的生态风貌与旅途叙事（遵守图鉴与生态约定），不借扩展条目擅改核心数值协议、或强行锁死角色命运与游玩自由。'
  },
  {
    title: '共护创作者边界与社区温度',
    desc: '尊重每位作者笔下的角色、审美边界与设定初衷，拒绝违背作者意愿的恶意猎奇消费，以善意和敬意共同守护同人创作者的舞台。'
  }
];

const AUTHOR_DEDICATION = {
  line1: '你已经可以在我们的世界留下足迹，这里是你的第一个舞台。',
  line2: '请带着爱去创作吧。',
  author: '蛋黄鸟派 & 鼠鼠剧终'
};

const COVENANT_AUTHOR_TIP = 'Tip：要是让我发现任何侮辱或未授权盗用、商用类似事件，本《阿斯塔利亚 · 世界》相关内容及后续更新将不再更新，并视严重情况直接删除所有内容跑路。请为你的游玩体验以及他人还有创作者着想，需要授权请来问我。';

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
  set.delete('阿斯塔利亚天象同步');
  return Array.from(set);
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
  const draftPrefix = /^\[DLC\]\[(植物|材料|现象)\]/.exec(String(probeEntry.comment || probeEntry.name || ''));
  const shortName = String(probeEntry.name || probeEntry.comment || '').match(/\[([^\]]+)\]$/)?.[1] || cleanName;
  const idx = existing.findIndex(e => {
    if (!e) return false;
    if (draftPrefix) {
      const existingPrefix = /^\[DLC\]\[(植物|材料|现象)\]/.exec(String(e.comment || e.name || ''));
      return Boolean(existingPrefix && existingPrefix[1] === draftPrefix[1]
        && (String(e.name || e.comment || '').match(/\[([^\]]+)\]$/)?.[1] || '') === shortName);
    }
    return e.name === probeEntry.name || e.comment === probeEntry.name;
  });
  let replaced = false;
  if (idx >= 0) {
    const keepUid = existing[idx].uid != null ? existing[idx].uid : idx;
    existing[idx] = devMergeWorldbookEntry(existing[idx], { ...probeEntry, uid: keepUid }, form);
    replaced = true;
  } else {
    const maxUid = existing.reduce((mx, e) => Math.max(mx, Number(e && e.uid) || 0), -1);
    existing.push(devMergeWorldbookEntry({}, { ...probeEntry, uid: maxUid + 1 }, form));
  }

  await h.createOrReplaceWorldbook(targetBook, existing);

  if (form.bindGlobal && typeof h.getGlobalWorldbookNames === 'function' && typeof h.rebindGlobalWorldbooks === 'function') {
    const globals = await h.getGlobalWorldbookNames() || [];
    if (!globals.includes(targetBook)) {
      await h.rebindGlobalWorldbooks(globals.concat(targetBook));
    }
  }

  const uid = existing.find(entry => entry.name === probeEntry.name)?.uid;
  return { ok: true, book: targetBook, uid, entryName: probeEntry.name, replaced, count: existing.length };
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

function createWeatherAuthoringFacade(host, refresh) {
  function requireWeather(domainId) {
    if (domainId !== 'weather') throw new TypeError(`No authoring adapter for ${domainId}`);
  }
  return {
    getDomainMeta(domainId) {
      requireWeather(domainId);
      return { DEV_TIER_META, COVENANT_CLAUSES, createDefaultDevForm, buildAuthoringGuideText };
    },
    async listWritableBooks() { return listAvailableWorldbooks(host); },
    previewEntry(domainId, form) {
      requireWeather(domainId);
      const entry = buildTavernWorldbookEntry(form, 0);
      return { title: entry.name, content: entry.content, entry };
    },
    async saveEntry(domainId, form) {
      requireWeather(domainId);
      const result = await savePhenomenonToWorldbook(host, form);
      if (result.ok) await refresh();
      return { ...result, bookName: result.book };
    }
  };
}

module.exports = {
  createWeatherAuthoringFacade,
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
