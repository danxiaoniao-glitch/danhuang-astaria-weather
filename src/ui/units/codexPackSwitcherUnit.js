const { renderUiIcon } = require('../../icons');
const { esc, getUiStorage } = require('../host/domUtils');
const {
  CODEX_SKIN_PRESET_LIST,
  codexManifestPresentation,
  codexManifestWatermarkSrc
} = require('../host/codexPageTheme');
const {
  mountAwFramelessLightbox,
  closeAwImageLightbox
} = require('../host/overlayManager');
const {
  resolveWorldPackFallbackEmblemSrc,
  resolveWorldPackCoverOrEmblemSrc
} = require('./codexPackEmblemsUnit');

const CODEX_PACK_VISITED_KEY = 'aw_codex_pack_visited_v1';
const CODEX_PACK_BUILTIN_FIVE = new Set(['weather', 'creature', 'phenology', 'material', 'book']);

function codexPackReadVisitedMap(ctx) {
  try {
    const st = getUiStorage(ctx?.host, ctx?.UI?.doc?.defaultView);
    const raw = st && st.getItem(CODEX_PACK_VISITED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function codexPackMarkVisited(ctx, packId) {
  if (!packId || packId === 'world') return;
  try {
    const st = getUiStorage(ctx?.host, ctx?.UI?.doc?.defaultView);
    if (!st) return;
    const cur = codexPackReadVisitedMap(ctx);
    if (cur[packId] === 1) return;
    cur[packId] = 1;
    st.setItem(CODEX_PACK_VISITED_KEY, JSON.stringify(cur));
  } catch { /* ignore storage errors */ }
}

function formatCodexSectionTitle(rawTitle) {
  const s = String(rawTitle || '').trim();
  if (!s) return '';
  return /(?:图鉴|志|录)$/u.test(s) ? s : `${s}图鉴`;
}

function getWorldPackRegistry(ctx) {
  const reg = ctx?.opts?.api?.codex?.getWorldPacks?.();
  if (reg && Array.isArray(reg.packs) && reg.packs.length) return reg;
  return {
    packs: [{
      id: 'world',
      label: '世界',
      isNative: true,
      isThemeOnly: false,
      summary: '',
      author: '',
      coverUrl: '',
      books: [],
      builtinDomains: [],
      customDomainIds: [],
      heroes: {},
      hasExplicitOpening: false,
      theme: null
    }],
    themes: [],
    worldToPackId: {},
    packLabelToId: { 世界: 'world' },
    domainToPackId: {}
  };
}

function codexPackDisabledSet(ctx) {
  const storeDisabled = ctx?.opts?.api?.store?.getPrefs?.()?.disabledWorldPacks;
  const list = Array.isArray(storeDisabled)
    ? storeDisabled
    : (Array.isArray(ctx?.UI?.disabledWorldPacks) ? ctx.UI.disabledWorldPacks : []);
  return new Set(list.filter(id => typeof id === 'string' && id !== 'world'));
}

function getNavigableWorldPacks(ctx, regOverride) {
  const reg = regOverride || getWorldPackRegistry(ctx);
  const disabled = codexPackDisabledSet(ctx);
  const packs = reg.packs.filter(p => p && !p.isThemeOnly && (p.isNative || !disabled.has(p.id)));
  if (!packs.length) {
    return reg.packs.filter(p => p?.isNative);
  }
  if (ctx?.UI && !packs.some(p => p.id === ctx.UI.activePackId)) {
    ctx.UI.activePackId = 'world';
  }
  return packs;
}

function resolveEntryPackId(entry, reg) {
  if (!entry || typeof entry !== 'object') return 'world';
  if (typeof entry.packId === 'string' && entry.packId.trim()) return entry.packId.trim();
  if (typeof entry.packLabel === 'string' && entry.packLabel.trim()) {
    const lbl = entry.packLabel.trim();
    if (lbl === '世界') return 'world';
    if (reg?.packLabelToId && Object.hasOwn(reg.packLabelToId, lbl)) return reg.packLabelToId[lbl];
  }
  const sw = String(entry.sourceWorld || entry.fallbackSourceWorld || '').trim();
  if (sw && reg?.worldToPackId && Object.hasOwn(reg.worldToPackId, sw)) {
    return reg.worldToPackId[sw];
  }
  return 'world';
}

function filterEntriesByActivePack(entries, _domainId, ctx) {
  const list = Array.isArray(entries) ? entries : [];
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  const disabled = codexPackDisabledSet(ctx);
  const activePackId = (ctx?.UI?.activePackId && navPacks.some(p => p.id === ctx.UI.activePackId))
    ? ctx.UI.activePackId
    : 'world';

  let hasThirdPartyEntries = false;
  for (const item of list) {
    const pid = resolveEntryPackId(item, reg);
    if (pid !== 'world' && !disabled.has(pid)) {
      hasThirdPartyEntries = true;
      break;
    }
  }

  if (navPacks.length <= 1 && !hasThirdPartyEntries) {
    return { entries: list, hasThirdPartyEntries: false, showMergeToggle: false, activePackId: 'world' };
  }

  if (activePackId === 'world') {
    // Native 'world' pack defaults strictly to isolated native entries; optional in-memory flag kept only for low-level tests.
    const mergeOn = Boolean(ctx?.UI?.codexMergePacks);
    const filtered = mergeOn
      ? list.filter(item => !disabled.has(resolveEntryPackId(item, reg)))
      : list.filter(item => resolveEntryPackId(item, reg) === 'world');
    return {
      entries: filtered,
      hasThirdPartyEntries,
      showMergeToggle: false,
      activePackId
    };
  }

  const filtered = list.filter(item => resolveEntryPackId(item, reg) === activePackId);
  return {
    entries: filtered,
    hasThirdPartyEntries,
    showMergeToggle: false,
    activePackId
  };
}

function filterVisiblePagesForActivePack(pages, ctx) {
  const list = Array.isArray(pages) ? pages : [];
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  if (navPacks.length <= 1) return list;
  const activePack = navPacks.find(p => p.id === (ctx?.UI?.activePackId || 'world')) || navPacks[0];
  return list.filter(page => {
    if (!page) return false;
    if (page.id === 'master') return true;
    if (CODEX_PACK_BUILTIN_FIVE.has(page.id)) {
      if (activePack.isNative) return true;
      if (activePack.builtinDomains?.includes(page.id)) return true;
      if (page.id === 'creature' && activePack.builtinDomains?.includes('plant')) return true;
      return false;
    }
    const ownerPack = (reg.domainToPackId && Object.hasOwn(reg.domainToPackId, page.id))
      ? reg.domainToPackId[page.id]
      : (page.packId || 'world');
    return ownerPack === activePack.id;
  });
}

function renderCodexBrandBreadcrumbHtml(ctx) {
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  if (navPacks.length <= 1) {
    return '阿斯塔利亚 · 世界';
  }
  const UI = ctx?.UI || {};
  const activePack = navPacks.find(p => p.id === (UI.activePackId || 'world')) || navPacks[0];
  const visited = codexPackReadVisitedMap(ctx);
  const hasNewPack = navPacks.some(p => !p.isNative && !visited[p.id]);
  const open = Boolean(UI.codexPackMenuOpen);
  return `<span class="aw-pack-breadcrumb"><span>阿斯塔利亚 ·</span><button type="button" class="aw-pack-switch-btn" data-aw-pack-switch-btn="1" aria-haspopup="dialog" aria-expanded="${open ? 'true' : 'false'}" aria-label="切换世界包（当前：${esc(activePack.label)}）"><span>${esc(activePack.label)}</span>${hasNewPack ? '<span class="aw-pack-switch-dot" aria-hidden="true"></span>' : ''}${renderUiIcon('chevron_down', 11)}</button></span>`;
}

function openCodexWorldPackLightbox(ctx, opts = {}) {
  const UI = ctx?.UI || {};
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  if (navPacks.length <= 1) return null;
  const doc = opts.doc || UI.codexModal?.ownerDocument || UI.hostDoc || UI.doc;
  if (!doc) return null;

  const activePack = navPacks.find(p => p.id === (UI.activePackId || 'world')) || navPacks[0];
  const visited = codexPackReadVisitedMap(ctx);
  const cardsHtml = navPacks.map(p => {
    const isCurrent = p.id === activePack.id;
    const isUnvisited = !p.isNative && !visited[p.id];
    const sub = p.summary || (p.isNative ? '原版大陆主世界图鉴' : (p.author ? `作者：${p.author}` : '世界拓展图鉴包'));
    const badgeSrc = resolveWorldPackCoverOrEmblemSrc(p);
    const fallbackSrc = resolveWorldPackFallbackEmblemSrc(p);
    return `<button type="button" class="aw-lb-pack-card${isCurrent ? ' is-active' : ''}" data-aw-pack-pick="${esc(p.id)}" aria-current="${isCurrent ? 'true' : 'false'}" aria-label="切换至世界包：${esc(p.label)}">
      <span class="aw-lb-pack-badge-wrap">
        <img class="aw-lb-pack-badge" src="${esc(badgeSrc)}" data-aw-pack-fallback="${esc(fallbackSrc)}" alt="" loading="eager" referrerpolicy="no-referrer">
        ${isUnvisited && !isCurrent ? '<span class="aw-lb-pack-dot" data-aw-pack-unread="1" aria-hidden="true"></span>' : ''}
      </span>
      <span class="aw-lb-pack-title-row">
        <span class="aw-lb-item-title">${esc(p.label)}</span>
        ${isCurrent ? '<span class="aw-lb-pack-pill">当前</span>' : ''}
      </span>
      <span class="aw-lb-pack-desc">${esc(sub)}</span>
    </button>`;
  }).join('');

  const syncHeaderBtnExpanded = expanded => {
    const btn = UI.codexModal?.querySelector?.('[data-aw-pack-switch-btn="1"]');
    if (btn && typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
  };

  UI.codexPackMenuOpen = true;
  syncHeaderBtnExpanded(true);

  const footerHtml = `<div class="aw-lb-footer"><span class="aw-lb-meta-line"><span class="aw-lb-title">阿斯塔利亚 · 世界包</span> · <span class="aw-lb-sub">当前：${esc(activePack.label)}</span> · <span class="aw-lb-idx">共 ${navPacks.length} 卷</span></span></div>`;

  return mountAwFramelessLightbox(doc, {
    themeSourceEl: opts.themeSourceEl || UI.codexModal || null,
    hideCloseBtn: true,
    attrs: {
      'data-aw-pack-lightbox': '1',
      'data-aw-lb-mode': 'packs',
      'aria-label': '选择世界包'
    },
    protectedSelector: '.aw-lb-pack-badge-wrap, .aw-lb-pack-title-row, .aw-lb-pack-desc',
    bodyHtml: `<div class="aw-lb-pack-grid" data-aw-lb-pack-grid="1">${cardsHtml}</div>`,
    footerHtml,
    onClose: () => {
      UI.codexPackMenuOpen = false;
      syncHeaderBtnExpanded(false);
      if (typeof opts.onClose === 'function') opts.onClose();
    },
    afterRender: (lb, _close, resolvedDoc) => {
      const qa = sel => (typeof lb.querySelectorAll === 'function' ? Array.from(lb.querySelectorAll(sel)) : []);
      qa('.aw-lb-pack-badge').forEach(img => {
        img.onerror = () => {
          const fb = img.getAttribute?.('data-aw-pack-fallback') || '';
          if (fb && img.src !== fb) {
            img.setAttribute?.('src', fb);
            img.src = fb;
          }
        };
      });
      qa('[data-aw-pack-pick]').forEach(card => {
        card.onclick = ev => {
          const tgt = ev && ev.target;
          if (tgt === card && Number(ev.detail) > 0 && typeof card.querySelector === 'function') {
            const badgeWrap = card.querySelector('.aw-lb-pack-badge-wrap');
            const br = badgeWrap && typeof badgeWrap.getBoundingClientRect === 'function'
              ? badgeWrap.getBoundingClientRect()
              : null;
            if (br && br.width > 0 && (ev.clientX < br.left || ev.clientX > br.right)) {
              return;
            }
          }
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const nextPackId = card.getAttribute?.('data-aw-pack-pick');
          closeAwImageLightbox(resolvedDoc);
          if (nextPackId) {
            switchActiveWorldPack(ctx, nextPackId, { fromTopSwitcher: true });
          }
        };
      });
    }
  });
}

function resolvePackForTerm(termName, preferredDomain, ctx) {
  const clean = String(termName || '').trim();
  if (!clean) return null;
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  if (navPacks.length <= 1) return null;
  const api = ctx?.opts?.api;
  if (!api?.domains?.getCatalog) return null;
  const customIds = Object.keys(reg.domainToPackId || {});
  const order = [];
  if (preferredDomain) order.push(preferredDomain === 'plant' ? 'material' : preferredDomain);
  for (const d of ['weather', 'creature', 'phenology', 'material', 'book', ...customIds]) {
    if (!order.includes(d)) order.push(d);
  }
  for (const domId of order) {
    const cat = api.domains.getCatalog(domId);
    const list = Array.isArray(cat?.all) ? cat.all : (Array.isArray(cat?.books) ? cat.books : []);
    const hit = list.find(e => e && (e.name === clean || e.id === clean || e.codexId === clean
      || (Array.isArray(e.aliases) && e.aliases.includes(clean))));
    if (!hit) continue;
    const targetDom = domId === 'material' && hit.subkind === 'plant' ? 'creature' : domId;
    const packId = CODEX_PACK_BUILTIN_FIVE.has(domId)
      ? resolveEntryPackId(hit, reg)
      : (reg.domainToPackId?.[domId] || 'world');
    if (navPacks.some(p => p.id === packId)) {
      return { packId, domainId: targetDom };
    }
  }
  return null;
}

function switchActiveWorldPack(ctx, nextPackId, opts = {}) {
  const UI = ctx?.UI;
  if (!UI) return false;
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  const target = navPacks.find(p => p.id === nextPackId) || navPacks[0];
  if (!target) return false;
  const changed = UI.activePackId !== target.id;
  UI.activePackId = target.id;
  UI.codexPackMenuOpen = false;
  codexPackMarkVisited(ctx, target.id);
  if (opts.fromTopSwitcher && !target.isNative) {
    UI._pendingPackSwitchOpening = target.id;
  }
  const vis = ctx?.pageRegistry?.getVisiblePages?.(ctx) || [];
  if (vis.length && (!vis.some(p => p.id === UI.codexDomain) || (changed && UI.codexDomain === 'master'))) {
    const firstContent = vis.find(p => p.id !== 'master') || vis[0];
    if (firstContent && firstContent.id !== UI.codexDomain) {
      UI.codexDomain = firstContent.id;
      ctx?.pageRegistry?.clearSubviews?.();
    }
  }
  ctx?.savePrefs?.();
  if (opts.render !== false) ctx?.renderCodexModal?.(true);
  return changed;
}

const codexSkinPresentationCache = new Map();
function codexCachedPresentation(key, rawSpec) {
  if (!rawSpec) return null;
  if (codexSkinPresentationCache.has(key)) return codexSkinPresentationCache.get(key);
  const built = codexManifestPresentation(rawSpec);
  const valid = built && (built.colorScheme || Object.keys(built.themeTokens || {}).length) ? built : null;
  if (codexSkinPresentationCache.size > 48) codexSkinPresentationCache.clear();
  codexSkinPresentationCache.set(key, valid);
  return valid;
}

function resolveActiveCodexSkin(ctx, activePage) {
  const UI = ctx?.UI || {};
  const reg = getWorldPackRegistry(ctx);
  const pref = String(UI.codexSkinPref || 'follow_pack').trim();

  if (pref === 'native_host') {
    return { presentation: null, watermarkSrc: '', skinKey: 'native_host', skinHash: 'native' };
  }
  if (pref.startsWith('preset:')) {
    const presetId = pref.slice('preset:'.length);
    const presentation = codexCachedPresentation(`preset:${presetId}`, { themePreset: presetId });
    if (presentation) {
      return { presentation, watermarkSrc: '', skinKey: pref, skinHash: presetId };
    }
  }
  if (pref.startsWith('pack:')) {
    const packId = pref.slice('pack:'.length);
    const foundTheme = reg.themes?.find(t => t.id === pref || t.packId === packId)
      || reg.packs?.find(p => p.id === packId)?.theme;
    if (foundTheme) {
      const cacheKey = `pack:${packId}:${foundTheme.hash || ''}`;
      const presentation = codexCachedPresentation(cacheKey, foundTheme);
      return {
        presentation,
        watermarkSrc: codexManifestWatermarkSrc(foundTheme),
        skinKey: pref,
        skinHash: foundTheme.hash || packId
      };
    }
  }

  // Default `follow_pack`: (2) per-page manifest presentation -> (3) active world pack theme -> (4) host default
  if (activePage && (activePage.colorScheme || Object.keys(activePage.themeTokens || {}).length)) {
    return {
      presentation: activePage,
      watermarkSrc: codexManifestWatermarkSrc(activePage),
      skinKey: `page:${activePage.id}`,
      skinHash: JSON.stringify([activePage.colorScheme || '', activePage.themeTokens || {}])
    };
  }
  const activePackId = UI.activePackId || 'world';
  const activePack = reg.packs?.find(p => p.id === activePackId);
  if (activePack?.theme) {
    const cacheKey = `follow:${activePack.id}:${activePack.theme.hash || ''}`;
    const presentation = codexCachedPresentation(cacheKey, activePack.theme);
    if (presentation) {
      return {
        presentation,
        watermarkSrc: codexManifestWatermarkSrc(activePack.theme),
        skinKey: `follow:${activePack.id}`,
        skinHash: activePack.theme.hash || activePack.id
      };
    }
  }
  return { presentation: null, watermarkSrc: '', skinKey: 'host_default', skinHash: 'host' };
}

function listAvailableCodexSkinChoices(ctx) {
  const reg = getWorldPackRegistry(ctx);
  const choices = [
    { id: 'follow_pack', label: '跟随世界包', kind: 'mode' },
    { id: 'native_host', label: '原生默认', kind: 'mode' }
  ];
  for (const t of reg.themes || []) {
    if (!t?.id) continue;
    const p = codexCachedPresentation(`preview:${t.id}:${t.hash || ''}`, t);
    choices.push({
      id: t.id,
      label: t.name || `${t.packLabel || t.packId} · 主题`,
      kind: 'pack',
      paper: p?.themeTokens?.['--aw-book-page-bg'] || '',
      accent: p?.themeTokens?.['--aw-book-active-bg'] || p?.themeTokens?.['--aw-book-brass'] || ''
    });
  }
  for (const preset of CODEX_SKIN_PRESET_LIST) {
    choices.push({
      id: `preset:${preset.id}`,
      label: preset.label,
      kind: 'preset',
      paper: preset.paper,
      accent: preset.accent
    });
  }
  return choices;
}

function renderMasterSkinRowHtml(ctx) {
  const curSkinPref = ctx?.UI?.codexSkinPref || 'follow_pack';
  const chips = listAvailableCodexSkinChoices(ctx).map(ch => {
    const swatch = ch.paper && ch.accent
      ? `<span class="aw-skin-swatch-dot" style="background:linear-gradient(135deg, ${esc(ch.paper)} 50%, ${esc(ch.accent)} 50%)"></span>`
      : '';
    return `<button type="button" class="aw-chip ${curSkinPref === ch.id ? 'aw-chip--on' : ''}" data-aw-master-skin="${esc(ch.id)}" aria-pressed="${curSkinPref === ch.id ? 'true' : 'false'}">${swatch}${esc(ch.label)}</button>`;
  }).join('');
  return `<div class="aw-chip-row" style="margin-bottom:6px" data-aw-master-skin-row="1"><span class="aw-mod-name">主题美化包</span>${chips}</div>`;
}

function renderMasterWorldPacksHtml(ctx, customPages, disabledPages) {
  const reg = getWorldPackRegistry(ctx);
  const disabledPacks = codexPackDisabledSet(ctx);
  const contentPacks = (reg.packs || []).filter(p => p && !p.isThemeOnly);
  const pagesList = Array.isArray(customPages) ? customPages : [];

  if (contentPacks.length <= 1) {
    if (!pagesList.length) return '';
    const buttons = pagesList.map(page => {
      const on = !disabledPages.has(page.id);
      return `<button type="button" class="aw-chip ${on ? 'aw-chip--on' : ''}" data-aw-custom-page="${esc(page.id)}" aria-pressed="${on}">${esc(page.label || page.title || page.id)}</button>`;
    }).join(' ');
    return `<div class="aw-mod-row"><span class="aw-mod-name">附属扩展页签</span><span>${buttons}</span></div>`;
  }

  const activePackId = ctx?.UI?.activePackId || 'world';
  const pagesByPack = new Map();
  for (const page of pagesList) {
    const pid = (reg.domainToPackId && Object.hasOwn(reg.domainToPackId, page.id))
      ? reg.domainToPackId[page.id]
      : (page.packId || 'world');
    if (!pagesByPack.has(pid)) pagesByPack.set(pid, []);
    pagesByPack.get(pid).push(page);
  }

  const sortedPacks = [...contentPacks].sort((a, b) => {
    const aCur = a.id === activePackId ? 0 : 1;
    const bCur = b.id === activePackId ? 0 : 1;
    if (aCur !== bCur) return aCur - bCur;
    if (a.isNative !== b.isNative) return a.isNative ? -1 : 1;
    return 0;
  });

  const groupsHtml = sortedPacks.map(p => {
    const isCurrent = p.id === activePackId;
    const packOn = p.isNative || !disabledPacks.has(p.id);
    const packPages = pagesByPack.get(p.id) || [];
    const metaDesc = p.summary || (p.isNative ? '内置五域主图鉴与通用附属页' : '第三方世界拓展图鉴');
    const enterBtn = !isCurrent && packOn
      ? `<button type="button" class="aw-chip" data-aw-pack-enter="${esc(p.id)}">切入</button>`
      : '';
    const toggleBtn = !p.isNative
      ? `<button type="button" class="aw-mod-toggle ${packOn ? 'aw-mod-toggle--on' : ''}" data-aw-world-pack-toggle="${esc(p.id)}">${packOn ? '入口开启' : '入口隐藏'}</button>`
      : '';
    const tabsHtml = packPages.length
      ? `<div class="aw-master-pack-tabs"><span class="aw-chip-row"><span class="aw-note-muted">附属页签：</span>${packPages.map(page => {
          const on = !disabledPages.has(page.id);
          return `<button type="button" class="aw-chip ${on ? 'aw-chip--on' : ''}" data-aw-custom-page="${esc(page.id)}" aria-pressed="${on}">${esc(page.label || page.title || page.id)}</button>`;
        }).join(' ')}</span></div>`
      : '';
    return `<div class="aw-master-pack-group" data-aw-master-pack="${esc(p.id)}"><div class="aw-master-pack-head"><span class="aw-mod-info"><span class="aw-mod-name">${esc(p.label)}${isCurrent ? ' <span class="aw-tag-pill">当前包</span>' : ''}</span><span class="aw-mod-desc">${esc(metaDesc)}</span></span><span class="aw-chip-row">${enterBtn}${toggleBtn}</span></div>${tabsHtml}</div>`;
  }).join('');

  return `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:6px" data-aw-master-pack-groups="1"><span class="aw-mod-name">已装载世界拓展包</span><div>${groupsHtml}</div></div>`;
}

module.exports = {
  formatCodexSectionTitle,
  getWorldPackRegistry,
  getNavigableWorldPacks,
  resolveEntryPackId,
  filterEntriesByActivePack,
  filterVisiblePagesForActivePack,
  renderCodexBrandBreadcrumbHtml,
  openCodexWorldPackLightbox,
  resolvePackForTerm,
  switchActiveWorldPack,
  resolveActiveCodexSkin,
  listAvailableCodexSkinChoices,
  renderMasterSkinRowHtml,
  renderMasterWorldPacksHtml
};
