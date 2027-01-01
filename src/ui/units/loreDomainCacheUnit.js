const { esc } = require('../host/domUtils');
const { renderUiIcon } = require('../../icons');
const { renderCodexIllustrationHtml, awOverlayWithCodexCache } = require('../host/overlayManager');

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




const VALID_CUSTOM_SLOTS = new Set(['pill', 'illustration', 'quote', 'meta-grid', 'section', 'hook', 'prompt-only']);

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
  const definitions = new Map();
  const forbidden = /^(?:raw[-_]?html|style(?:[-_]?css)?|__proto__|constructor|prototype)$/i;
  for (const fd of Array.isArray(m.fields) ? m.fields : []) {
    const key = typeof fd?.key === 'string' ? fd.key.trim() : '';
    if (!key || forbidden.test(key)) continue;
    // Ambiguous duplicates must not downgrade a locked or prompt-only definition.
    definitions.set(key, definitions.has(key) || forbidden.test(fd.slot) ? null : { ...fd, key });
  }
  const rawFields = Array.from(definitions.values()).filter(Boolean);
  const rawLayout = (m.layout && typeof m.layout === 'object' && !Array.isArray(m.layout)) ? m.layout : {};

  const presetAlias = {
    'parchment-journal': 'parchment-journal',
    'dossier-split': 'parchment-journal',
    'left-tree-right-article': 'parchment-journal',
    'field-archive': 'field-archive',
    'compact-cards': 'compact-cards',
    'card-grid': 'compact-cards'
  };
  const preset = Object.hasOwn(presetAlias, rawLayout.preset) ? presetAlias[rawLayout.preset] : 'parchment-journal';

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

  const fields = rawFields.map((fd, idx) => ({
    key: fd.key, label: String(fd.label || fd.key), type: fd.type,
    slot: inferCustomFieldSlot(fd, idx, rawFields),
    options: Array.isArray(fd.options) ? fd.options : [],
    visibility: fd.visibility === 'public' || (fd.visibility == null && !hideWhenLocked) ? 'public' : 'locked',
    peekKey: `cd:${fd.key}`
  }));
  const directoryKeys = new Set(fields.filter(fd => !['prompt-only', 'illustration'].includes(fd.slot)).map(fd => fd.key));
  const filterFields = Array.isArray(rawLayout.filterFields)
    ? [...new Set(rawLayout.filterFields.filter(key => directoryKeys.has(key)))].slice(0, 2) : [];
  return {
    preset, filterFields, showNDimRadar, hideWhenLocked, fields,
    groupByField: directoryKeys.has(groupByField) ? groupByField : '',
    subtitleField: directoryKeys.has(subtitleField) ? subtitleField : ''
  };
}

function awLoreManifestImageUrl(raw) {
  if (typeof raw !== 'string' || !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(raw)
      || /[\s\p{Cc}\p{Cf}\\<>"']|%(?:0[\da-f]|1[\da-f]|20|7f)/iu.test(raw)) return '';
  try {
    const url = new URL(raw);
    return url.hostname && !url.username && !url.password && /^https?:$/.test(url.protocol) ? url.href : '';
  } catch (_) { return ''; }
}

function awLoreManifestFieldLocked(entry, fd, open) {
  if (open) return false;
  if (entry?.defaultMasked === true) return true;
  if (Array.isArray(entry?.lockedFields) && entry.lockedFields.includes(fd.key)) return true;
  return fd.visibility === 'locked';
}

// Only this projection may feed filters, group labels, sorting or search. A single
// fragment peek is reader-local; it never widens the directory's disclosure scope.
function awLoreManifestView(layout, entry, unlocked, browseAll, peek = {}) {
  const open = Boolean(unlocked || browseAll || peek.full);
  const titleMasked = Boolean(layout.hideWhenLocked || entry?.defaultMasked === true);
  const named = !titleMasked || open || Boolean(peek.title);
  const fields = Object.create(null);
  const source = entry?.fields || {};
  for (const fd of layout.fields) {
    if (fd.slot === 'prompt-only' || fd.slot === 'illustration' || awLoreManifestFieldLocked(entry, fd, open)) continue;
    if (Object.hasOwn(source, fd.key)) fields[fd.key] = String(source[fd.key] ?? '').trim();
  }
  return { open, named, fields, peek };
}

function awLoreManifestMask(fd, value, peeked) {
  const image = fd.slot === 'illustration';
  const action = peeked ? '盖回遮罩' : '临时偷看';
  // Never send a locked URL to the DOM or the network, not even as a silhouette src.
  const cover = image
    ? `<span class="aw-codex-img--silhouette" aria-hidden="true">${renderUiIcon('peek_eye_off', 40)}</span>`
    : '<span class="aw-creature-mask" aria-hidden="true"></span>';
  const note = '<span class="aw-peek-corner-note">临时偷看 · 点击盖回</span>';
  const body = peeked ? `<span class="aw-lore-txt">${esc(value)}</span>${note}` : cover;
  const imageAttrs = image ? ' data-aw-cd-image-mask="1" data-aw-silhouette-peek="1"' : '';
  return `<button type="button" class="aw-book-mask-block aw-book-mask-block--${peeked ? 'peeked' : 'masked'}" data-aw-codex-fragment="${esc(fd.peekKey)}"${imageAttrs} aria-label="${esc(fd.label)}：${action}" aria-pressed="${peeked}">${body}</button>`;
}

function awLoreManifestArticleParts(layout, entry, view) {
  const pills = [], illustrations = [], quotes = [], metaCells = [], sections = [], hooks = [];
  const source = entry?.fields || {};
  for (const fd of layout.fields) {
    if (fd.slot === 'prompt-only' || !Object.hasOwn(source, fd.key)) continue;
    const image = fd.slot === 'illustration';
    const validImgs = image && Array.isArray(entry?.imageMap?.[fd.key])
      ? entry.imageMap[fd.key]
          .map(item => (item && typeof item === 'object' ? { ...item, url: awLoreManifestImageUrl(item.url) } : null))
          .filter(item => item && item.url)
      : [];
    const value = image ? (validImgs[0]?.url || awLoreManifestImageUrl(source[fd.key])) : String(source[fd.key] ?? '').trim();
    if (!value) continue;
    const locked = awLoreManifestFieldLocked(entry, fd, view.open);
    const peeked = Boolean(locked && view.peek.fields?.has(fd.peekKey));
    const field = `data-aw-cd-field="${esc(fd.key)}"`;
    const label = esc(fd.label);
    const slot = fd.slot === 'pill' && pills.length >= 4 ? 'meta-grid' : fd.slot;
    if (locked && !(image && peeked)) {
      const target = image ? illustrations : slot === 'hook' ? hooks : sections;
      const maskSlot = slot === 'pill' ? 'section' : slot;
      target.push(`<div class="aw-lore-sec" data-aw-cd-slot="${maskSlot}" ${field}><div class="aw-lore-lbl">${label}</div>${awLoreManifestMask(fd, value, peeked)}</div>`);
    } else if (image) {
      illustrations.push(renderCodexIllustrationHtml({
        imageUrl: value,
        images: validImgs.length ? validImgs : undefined,
        title: view.named ? entry.name : fd.label,
        concealed: locked, isPeekedImage: peeked, nameRevealed: view.named,
        maskedTitle: '未知词条 · 临时偷看原图',
        boxAttrs: `data-aw-cd-image="${esc(fd.peekKey)}"`,
        wrapAttrs: `data-aw-cd-slot="illustration" ${field}`
      }));
    } else if (slot === 'pill') {
      pills.push(`<span class="aw-tag-pill" data-aw-cd-slot="pill" ${field}>${esc(value)}</span>`);
    } else if (slot === 'meta-grid') {
      metaCells.push(`<div class="aw-cd-meta-cell" ${field}><span class="aw-lore-chip">${label}</span><span>${esc(value)}</span></div>`);
    } else {
      const [target, cls, mark] = slot === 'quote' ? [quotes, 'quote', '✦']
        : slot === 'hook' ? [hooks, 'hook', '⚑'] : [sections, 'sec', '◈'];
      target.push(`<div class="aw-lore-${cls}" data-aw-cd-slot="${slot}" ${field}><div class="aw-lore-lbl">${mark} ${label}</div><div class="aw-lore-txt">${esc(value)}</div></div>`);
    }
  }
  const grid = metaCells.length ? `<div class="aw-lore-meta aw-cd-meta-grid" data-aw-cd-slot="meta-grid">${metaCells.join('')}</div>` : '';
  const body = [...quotes, grid, ...sections, ...hooks].join('');
  const empty = !body && !pills.length && !illustrations.length;
  const lockedAttr = view.named ? '' : ' data-aw-cd-locked="1"';
  const preset = esc(layout.preset);
  const html = body || empty ? `<div class="aw-cd-article aw-cd-article--${preset}" data-aw-cd-preset="${preset}"${lockedAttr}>${body || '<div class="aw-note-muted">暂无可展示的字段内容。</div>'}</div>` : '';
  return { tagPillsHtml: pills.join(''), illustrationHtml: illustrations.join(''), html };
}

function renderCustomDomainArticleHtml(manifest, entry, opts = {}) {
  const layout = resolveCustomManifestLayout(manifest);
  const view = awLoreManifestView(layout, entry, opts.unlocked, opts.browseAll, opts.peek);
  const parts = awLoreManifestArticleParts(layout, entry, view);
  const pills = parts.tagPillsHtml && opts.includePillsRow !== false
    ? `<div class="aw-chip-row aw-cd-pills-row" data-aw-cd-pills="1">${parts.tagPillsHtml}</div>` : '';
  return pills + parts.illustrationHtml + parts.html;
}


module.exports = {
  awLoreManifestImageUrl,
  awLoreManifestFieldLocked,
  awLoreManifestView,
  awLoreManifestArticleParts,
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
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml
};
