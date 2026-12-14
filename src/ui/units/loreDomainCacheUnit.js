const { esc } = require('../host/domUtils');
const { cleanIllustrationUrl, renderCodexIllustrationHtml, awOverlayWithCodexCache } = require('../host/overlayManager');

let awLoreActiveCodexCache = null;
const awLoreCodexCacheBuckets = new WeakMap();

function awLoreGetActiveCodexCache() {
  return awLoreActiveCodexCache;
}

function awLoreCodexCacheSignature(UI) {
  const manualWeather = Object.keys(UI?.weatherManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.weatherRevokedManual || {}).sort().join(',');
  const manualPheno = Object.keys(UI?.phenologyManualLights || {}).sort().join(',') + '|' + Object.keys(UI?.phenologyUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.phenologyRevokedManual || {}).sort().join(',');
  const manualPlant = Object.keys(UI?.plantManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.plantManualLights || {}).sort().join(',');
  const manualMaterial = Object.keys(UI?.materialManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.materialManualLights || {}).sort().join(',');
  return JSON.stringify([
    UI?.msgId ?? null, UI?.selectedRegionId ?? null, UI?.snapshot?.chatId ?? null, UI?.snapshot?.sessionKey ?? null,
    UI?.snapshot?.msgId ?? null, UI?._codexDataRevision || 0, manualWeather, manualPheno, manualPlant, manualMaterial
  ]);
}

function awLoreGetCodexCache(UI, domain, signature) {
  if (!UI || (typeof UI !== 'object' && typeof UI !== 'function')) return awLoreCreateCodexCache(signature);
  let buckets = awLoreCodexCacheBuckets.get(UI);
  if (!buckets) { buckets = new Map(); awLoreCodexCacheBuckets.set(UI, buckets); }
  const key = String(domain || '');
  let cache = buckets.get(key);
  if (!cache || cache.signature !== signature) {
    cache = awLoreCreateCodexCache(signature);
    buckets.set(key, cache);
  }
  return cache;
}

function awLoreScheduleCodexCacheWarm(UI, api, signature, fallbacks = {}) {
  if (!UI || !api || UI._codexWarmSignature === signature) return;
  UI._codexWarmSignature = signature;
  if (UI._codexWarmTimer) clearTimeout(UI._codexWarmTimer);
  UI._codexWarmTimer = setTimeout(() => {
    UI._codexWarmTimer = null;
    if (!UI.codexOpen || UI.destroyed || awLoreCodexCacheSignature(UI) !== signature) { UI._codexWarmSignature = ''; return; }
    const warmDomains = (api.domains?.list?.() || []).filter(domain => domain.capabilities?.includes('inspect')).map(domain => domain.id);
    for (const domain of warmDomains) {
      try {
        const bucket = awLoreGetCodexCache(UI, domain, signature);
        awLoreWithCodexCache(bucket, () => {
          awLoreCachedDomainState(api, domain, fallbacks[domain] || null);
          const catalog = api.domains?.getCatalog?.(domain);
          for (const entry of catalog?.all || []) {
            const subkind = domain === 'creature' ? (entry.subkind === 'plant' ? 'plant' : 'monster') : '';
            resolveCodexEntryPresentation(api, domain, entry, subkind);
          }
        });
      } catch (e) { /* warm caches are best-effort; the target page can retry on demand */ }
    }
  }, 0);
}

function awLoreCancelCodexCacheWarm(UI) {
  if (!UI) return;
  if (UI._codexWarmTimer) clearTimeout(UI._codexWarmTimer);
  UI._codexWarmTimer = null;
  UI._codexWarmSignature = '';
}

function awLoreCreateCodexCache(signature) {
  return { signature, domainCodex: new Map(), evaluated: new Map(), presentations: new Map() };
}

function awLoreWithCodexCache(cache, fn) {
  const previous = awLoreActiveCodexCache;
  awLoreActiveCodexCache = cache || null;
  try { return awOverlayWithCodexCache(cache, fn); } finally { awLoreActiveCodexCache = previous; }
}

function awLoreCachedDomainCodex(api, domain, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.domainCodex?.has(key)) return cache.domainCodex.get(key);
  const value = api?.codex?.getDomainCodex?.(key) || fallback || null;
  cache?.domainCodex?.set(key, value);
  return value;
}

function awLoreCachedEvaluatedState(api, domain, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.evaluated?.has(key)) return cache.evaluated.get(key);
  const value = api?.domains?.getEvaluatedState?.(key) || fallback || null;
  cache?.evaluated?.set(key, value);
  return value;
}

function awLoreCachedPoolPolicy(api, domain, entryId, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = `${String(domain || '')}|${String(entryId || '')}`;
  if (cache?.poolPolicies?.has(key)) return cache.poolPolicies.get(key);
  const value = api?.pool?.getItemPolicy?.(domain, entryId) || fallback || null;
  if (cache) {
    if (!cache.poolPolicies) cache.poolPolicies = new Map();
    cache.poolPolicies.set(key, value);
  }
  return value;
}

function awLoreCachedDomainState(api, domain, fallback) {
  if (!api?.domains?.getEvaluatedState && !api?.codex?.getDomainCodex) return fallback || null;
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.evaluated?.has(`__merged__${key}`)) return cache.evaluated.get(`__merged__${key}`);
  const evaluated = awLoreCachedEvaluatedState(api, key, null);
  const codex = awLoreCachedDomainCodex(api, key, null);
  const value = evaluated || codex ? Object.assign({}, evaluated || {}, codex || {}) : (fallback || null);
  if (value) {
    value.unlocked = Object.assign({}, evaluated?.unlocked || {}, codex?.unlocked || {});
    value.fragmentLights = Object.assign({}, evaluated?.fragmentLights || {}, codex?.fragmentLights || {});
  }
  cache?.evaluated?.set(`__merged__${key}`, value);
  return value;
}




const CUSTOM_DOMAIN_FIELD_SLOTS = [
  ['pill', '抬头胶囊'],
  ['illustration', '插图/纹章'],
  ['quote', '斜体手记引言'],
  ['meta-grid', '双列属性格'],
  ['section', '正文叙事段落'],
  ['hook', '底部钩子强调框'],
  ['prompt-only', '仅入提示词']
];
const VALID_CUSTOM_SLOTS = new Set(CUSTOM_DOMAIN_FIELD_SLOTS.map(([id]) => id));

function inferCustomFieldSlot(fd, idx, allFields) {
  if (fd && typeof fd.slot === 'string') {
    if (VALID_CUSTOM_SLOTS.has(fd.slot)) return fd.slot;
    return 'section';
  }
  const key = String((fd && (fd.key || fd.label)) || '');
  const type = String((fd && fd.type) || 'text');
  if (/配图|插图|图片|图标|纹章|image|img|icon/i.test(key)) return 'illustration';
  if (/手记|引言|纪要|留名|传单|批注|quote|note/i.test(key)) return 'quote';
  if (/钩子|用途|采摘|配方|交互|余韵|hook/i.test(key)) return 'hook';
  if (type === 'select') return 'pill';
  if (type === 'text' || type === 'number') return 'meta-grid';
  if (type === 'textarea') {
    const taIndices = (allFields || [])
      .map((item, i) => (item && item.type === 'textarea' ? i : -1))
      .filter(i => i >= 0);
    if (taIndices.length > 1 && idx === taIndices[taIndices.length - 1]) {
      return 'hook';
    }
    return 'section';
  }
  return 'section';
}

function resolveCustomManifestLayout(manifest) {
  const m = (manifest && typeof manifest === 'object') ? manifest : {};
  const rawFields = Array.isArray(m.fields) ? m.fields.filter(f => f && String(f.key || '').trim()) : [];
  const rawLayout = (m.layout && typeof m.layout === 'object' && !Array.isArray(m.layout)) ? m.layout : {};

  const presetAlias = {
    'parchment-journal': 'parchment-journal',
    'dossier-split': 'parchment-journal',
    'left-tree-right-article': 'parchment-journal',
    'field-archive': 'field-archive',
    'compact-cards': 'compact-cards',
    'card-grid': 'compact-cards'
  };
  const preset = presetAlias[rawLayout.preset] || 'parchment-journal';

  const firstSelectField = rawFields.find(f => f.type === 'select');
  const groupByField = Object.hasOwn(rawLayout, 'groupByField')
    ? String(rawLayout.groupByField || '').trim()
    : (firstSelectField ? String(firstSelectField.key).trim() : '');

  const firstSubCandidate = rawFields.find(f => f.key !== groupByField && (f.type === 'text' || f.type === 'select' || f.type === 'number'));
  const subtitleField = Object.hasOwn(rawLayout, 'subtitleField')
    ? String(rawLayout.subtitleField || '').trim()
    : (firstSubCandidate ? String(firstSubCandidate.key).trim() : '');

  const showNDimRadar = ['auto', 'always', 'none'].includes(rawLayout.showNDimRadar)
    ? rawLayout.showNDimRadar
    : 'auto';

  const hideWhenLocked = Boolean(
    rawLayout.hideWhenLocked ||
    rawLayout.maskMode === 'encounter-silhouette' ||
    rawLayout.maskMode === 'locked'
  );

  const fields = rawFields.map((fd, idx) => Object.assign({}, fd, {
    slot: inferCustomFieldSlot(fd, idx, rawFields)
  }));

  return {
    preset,
    groupByField,
    subtitleField,
    showNDimRadar,
    hideWhenLocked,
    fields
  };
}

function renderCustomDomainArticleHtml(manifest, entry, opts) {
  const options = opts || {};
  const layout = resolveCustomManifestLayout(manifest);
  const preset = options.preset || layout.preset || 'parchment-journal';
  const entryFields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const isLocked = Boolean(options.isLocked && layout.hideWhenLocked);

  if (isLocked) {
    let lockedImgHtml = '';
    for (const fd of layout.fields) {
      if (fd.slot !== 'illustration') continue;
      const rawUrl = cleanIllustrationUrl(entryFields[fd.key]);
      if (rawUrl) {
        lockedImgHtml = renderCodexIllustrationHtml({
          imageUrl: rawUrl,
          title: (entry && entry.name) || '自定义词条',
          maskedTitle: '未知词条 · 临时偷看原图',
          concealed: true,
          isPeekedImage: Boolean(options.isPeekedImage),
          nameRevealed: false,
          wrapAttrs: 'data-aw-cd-slot="illustration"'
        });
        break;
      }
    }
    return `<div class="aw-cd-article aw-cd-article--${esc(preset)} aw-cd-article--locked" data-aw-cd-preset="${esc(preset)}" data-aw-cd-locked="1">${lockedImgHtml}<div class="aw-lore-sec"><div class="aw-lore-lbl">未解锁词条</div><div class="aw-note-muted">尚未在当前楼层命中或解锁该词条档案（???）。</div></div></div>`;
  }

  const pills = [];
  const illustrations = [];
  const quotes = [];
  const metaCells = [];
  const sections = [];
  const hooks = [];

  layout.fields.forEach(fd => {
    const slot = fd.slot || 'section';
    if (slot === 'prompt-only') return;
    const rawVal = entryFields[fd.key];
    const val = rawVal != null ? String(rawVal).trim() : '';
    const label = String(fd.label || fd.key || '');
    if (!val) return;

    if (slot === 'pill') {
      pills.push(`<span class="aw-tag-pill" data-aw-cd-slot="pill" data-aw-cd-field="${esc(fd.key)}">${esc(val)}</span>`);
    } else if (slot === 'illustration') {
      const cleanUrl = cleanIllustrationUrl(val);
      if (cleanUrl) {
        illustrations.push(renderCodexIllustrationHtml({
          imageUrl: cleanUrl,
          title: (entry && entry.name) || label,
          concealed: false,
          isPeekedImage: false,
          nameRevealed: true,
          wrapAttrs: `data-aw-cd-slot="illustration" data-aw-cd-field="${esc(fd.key)}"`
        }));
      } else {
        illustrations.push(`<div class="aw-lore-meta aw-cd-emblem-frame" data-aw-cd-slot="illustration" data-aw-cd-field="${esc(fd.key)}"><span class="aw-lore-chip">${esc(label)}</span><span>${esc(val)}</span></div>`);
      }
    } else if (slot === 'quote') {
      quotes.push(`<div class="aw-lore-quote" data-aw-cd-slot="quote" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">✦ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    } else if (slot === 'meta-grid') {
      metaCells.push(`<div class="aw-cd-meta-cell" data-aw-cd-field="${esc(fd.key)}"><span class="aw-lore-chip">${esc(label)}</span><span>${esc(val)}</span></div>`);
    } else if (slot === 'hook') {
      hooks.push(`<div class="aw-lore-hook" data-aw-cd-slot="hook" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">⚑ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    } else {
      sections.push(`<div class="aw-lore-sec" data-aw-cd-slot="section" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">◈ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    }
  });

  const parts = [];
  if (options.includePillsRow !== false && pills.length > 0) {
    parts.push(`<div class="aw-chip-row aw-cd-pills-row" data-aw-cd-pills="1">${pills.join('')}</div>`);
  }
  if (illustrations.length > 0) parts.push(illustrations.join(''));
  if (quotes.length > 0) parts.push(quotes.join(''));
  if (metaCells.length > 0) {
    parts.push(`<div class="aw-lore-meta aw-cd-meta-grid" data-aw-cd-slot="meta-grid">${metaCells.join('')}</div>`);
  }
  if (sections.length > 0) parts.push(sections.join(''));
  if (hooks.length > 0) parts.push(hooks.join(''));

  if (!parts.length) {
    parts.push('<div class="aw-note-muted">暂无可展示的字段内容。</div>');
  }

  return `<div class="aw-cd-article aw-cd-article--${esc(preset)}" data-aw-cd-preset="${esc(preset)}">${parts.join('')}</div>`;
}


module.exports = {
  CUSTOM_DOMAIN_FIELD_SLOTS,
  awLoreGetActiveCodexCache,
  awLoreCodexCacheSignature,
  awLoreGetCodexCache,
  awLoreScheduleCodexCacheWarm,
  awLoreCancelCodexCacheWarm,
  awLoreCreateCodexCache,
  awLoreWithCodexCache,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy,
  awLoreCachedDomainState,
  inferCustomFieldSlot,
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml
};
