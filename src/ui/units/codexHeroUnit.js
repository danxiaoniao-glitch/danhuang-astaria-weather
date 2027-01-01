const { DEFAULT_NATIVE_OPENING_HERO, DEFAULT_GLOBAL_HERO_HASH } = require('../../catalog/worldbookTitleCatalog');
const { renderUiIcon } = require('../../icons');
const { esc, getUiStorage } = require('../host/domUtils');
const { CODEX_HERO_SEEN_KEY } = require('./codexViewportUnit');
const { formatCodexSectionTitle, getWorldPackRegistry, getNavigableWorldPacks } = require('./codexPackSwitcherUnit');

const CODEX_PACK_HERO_SEEN_KEY = 'aw_codex_pack_hero_seen_v1';
const CODEX_DOMAIN_HERO_SEEN_KEY = 'aw_codex_domain_hero_seen_v1';

function codexHeroCollectStores(ctx, codexModal) {
  const stores = [];
  try {
    const uiSt = getUiStorage(ctx?.host);
    if (uiSt) stores.push(uiSt);
  } catch { /* ignore */ }
  try {
    const modalWin = codexModal?.ownerDocument?.defaultView || ctx?.UI?.codexModal?.ownerDocument?.defaultView;
    if (modalWin?.localStorage && !stores.includes(modalWin.localStorage)) stores.push(modalWin.localStorage);
  } catch { /* ignore */ }
  try {
    const docWin = ctx?.UI?.doc?.defaultView;
    if (docWin?.localStorage && !stores.includes(docWin.localStorage)) stores.push(docWin.localStorage);
  } catch { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && localStorage && !stores.includes(localStorage)) stores.push(localStorage);
  } catch { /* ignore */ }
  return stores;
}

function codexHeroReadJsonMap(stores, key) {
  for (const st of stores) {
    try {
      const raw = st?.getItem?.(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch { /* ignore */ }
  }
  return {};
}

function codexHeroWriteJsonMap(stores, key, patchKey, hashVal) {
  if (!patchKey || !hashVal) return;
  const base = codexHeroReadJsonMap(stores, key);
  base[patchKey] = String(hashVal);
  const serialized = JSON.stringify(base);
  for (const st of stores) {
    try { st?.setItem?.(key, serialized); } catch { /* ignore */ }
  }
}

function codexLegacyHeroSeen(ctx, stores) {
  if (ctx?.UI?.codexHeroSeen) return true;
  for (const st of stores) {
    try {
      if (st?.getItem?.(CODEX_HERO_SEEN_KEY) === '1') {
        if (ctx?.UI) ctx.UI.codexHeroSeen = true;
        return true;
      }
    } catch { /* ignore */ }
  }
  return Boolean(ctx?.UI?.codexHeroSeen);
}

function persistLegacyOpeningSeen(ctx, stores, packId, hashVal) {
  const UI = ctx?.UI;
  if (UI) {
    UI.codexHeroStage = -1;
    if (packId === 'world') UI.codexHeroSeen = true;
  }
  if (packId === 'world') {
    for (const st of stores) {
      try { st?.setItem?.(CODEX_HERO_SEEN_KEY, '1'); } catch { /* ignore */ }
    }
  }
  codexHeroWriteJsonMap(stores, CODEX_PACK_HERO_SEEN_KEY, packId, hashVal);
  try { ctx?.savePrefs?.(); } catch { /* ignore */ }
}

function persistDomainHeroSeen(UI, stores, packId, domainKey, hashVal) {
  if (!packId || !domainKey || !hashVal) return;
  const compoundKey = `${packId}:${domainKey}`;
  if (UI) {
    if (!UI._domainHeroSeenMem) UI._domainHeroSeenMem = Object.create(null);
    UI._domainHeroSeenMem[compoundKey] = String(hashVal);
  }
  codexHeroWriteJsonMap(stores, CODEX_DOMAIN_HERO_SEEN_KEY, compoundKey, hashVal);
}

function resolveActiveHeroDomainKey(ctx, activePack) {
  const UI = ctx?.UI;
  if (!UI) return '';
  if (ctx?.pageRegistry?.getActiveSubview?.() === 'xsm') return '';
  const dom = String(UI.codexDomain || 'weather');
  if (!dom || dom === 'master') return '';
  if (dom === 'creature' && UI.creatureCodex?.subkind === 'plant') {
    if (activePack?.heroes?.['creature:plant']) return 'creature:plant';
    return 'creature:plant';
  }
  return dom;
}

function codexHeroClearOverlays(codexModal, keepTier) {
  if (!codexModal?.querySelector) return;
  if (keepTier !== 'large') {
    const oldLarge = codexModal.querySelector('[data-aw-codex-hero]');
    if (oldLarge) {
      try { oldLarge._awCleanupEsc?.(); } catch { /* ignore */ }
      oldLarge._awCleanupEsc = null;
      oldLarge.remove?.();
    }
  }
  if (keepTier !== 'medium') codexModal.querySelector('[data-aw-codex-hero-medium]')?.remove?.();
  if (keepTier !== 'small') codexModal.querySelector('[data-aw-codex-hero-small]')?.remove?.();
}

function codexHeroFormatDetailHtml(detail, note, highlights) {
  const linesHtml = esc(detail || '').replace(/\r?\n/g, '<br>');
  const noteHtml = note ? `<div class="aw-hero-heart-note">${esc(note)}</div>` : '';
  const hlList = Array.isArray(highlights) ? highlights.filter(Boolean) : [];
  const hlHtml = hlList.length
    ? `<div class="aw-hero-highlights">${hlList.map(item => `<span class="aw-tag-pill">${esc(item)}</span>`).join('')}</div>`
    : '';
  return `${linesHtml}${hlHtml}${noteHtml}`;
}

function codexHeroBuildStages(hero, defaultTitle) {
  if (Array.isArray(hero?.stages) && hero.stages.length) return hero.stages;
  return [{
    title: hero?.title || defaultTitle || '',
    subtitle: hero?.subtitle || '',
    detail: hero?.detail || '',
    note: hero?.note || '',
    cta: hero?.cta || (hero?.tier === 'medium' ? '知悉' : '步入图鉴')
  }];
}

function codexHeroDomainLabel(ctx, domainKey) {
  if (domainKey === 'creature:plant') return '植物图鉴';
  const page = ctx?.pageRegistry?.getPage?.(domainKey);
  if (page?.label) return formatCodexSectionTitle(page.label);
  const map = { weather: '天象图鉴', creature: '生物图鉴', phenology: '现象图鉴', material: '材料图鉴', book: '书籍图鉴' };
  return map[domainKey] || formatCodexSectionTitle(domainKey);
}

function dismissActiveCodexHero(codexModal, ctx) {
  const UI = ctx?.UI;
  if (!UI?._activeHeroTask) return false;
  const task = UI._activeHeroTask;
  const stores = codexHeroCollectStores(ctx, codexModal);
  if (task.kind === 'opening') {
    persistLegacyOpeningSeen(ctx, stores, task.packId, task.hero?.hash || DEFAULT_GLOBAL_HERO_HASH);
    const curDom = resolveActiveHeroDomainKey(ctx, null);
    if (curDom) UI._skipDomainHeroForTurn = curDom;
  } else if (task.kind === 'domain') {
    persistDomainHeroSeen(UI, stores, task.packId, task.domainKey, task.hero?.hash);
  }
  UI._activeHeroTask = null;
  UI.codexHeroStage = -1;
  codexHeroClearOverlays(codexModal, '');
  return true;
}

function renderLargeHeroModal(codexModal, ctx, task, activePack, stores) {
  const UI = ctx.UI;
  const doc = codexModal.ownerDocument || UI.doc;
  if (!doc?.createElement) return;
  codexHeroClearOverlays(codexModal, 'large');
  const heroSpec = task.hero;
  const defaultTitle = task.kind === 'opening'
    ? (activePack?.isNative ? '项目创作者' : (activePack?.label || '世界序幕'))
    : codexHeroDomainLabel(ctx, task.domainKey);
  const stages = codexHeroBuildStages(heroSpec, defaultTitle);
  const stageIdx = Math.max(0, Math.min(stages.length - 1, Number.isInteger(task.stage) ? task.stage : 0));
  task.stage = stageIdx;
  UI.codexHeroStage = stageIdx;

  const curStage = stages[stageIdx];
  const isLast = stageIdx >= stages.length - 1;
  const eyebrow = heroSpec?.isDefaultNative
    ? '阿斯塔利亚世界'
    : (curStage.subtitle || heroSpec?.subtitle || (activePack?.isNative ? '阿斯塔利亚世界' : `阿斯塔利亚 · ${activePack?.label || '拓展'}`));
  const title = curStage.title || defaultTitle;
  const detailHtml = codexHeroFormatDetailHtml(curStage.detail, curStage.note, stageIdx === 0 ? heroSpec?.highlights : null);
  const btnText = curStage.cta || (isLast ? '步入图鉴' : '继续');
  const isSkipAction = !isLast && stages.length > 1;
  const closeLabel = isSkipAction ? '跳过 ×' : '关闭 ×';
  const closeAria = isSkipAction ? '跳过扉页' : '关闭扉页';

  const old = codexModal.querySelector('[data-aw-codex-hero]');
  const heroEl = old || doc.createElement('div');
  if (typeof heroEl._awCleanupEsc === 'function') {
    heroEl._awCleanupEsc();
    heroEl._awCleanupEsc = null;
  }
  heroEl.className = 'aw-codex-hero';
  heroEl.setAttribute('data-aw-codex-hero', String(stageIdx + 1));
  heroEl.setAttribute('data-aw-hero-tier', 'large');
  heroEl.setAttribute('role', 'dialog');
  heroEl.setAttribute('aria-label', title);
  heroEl.removeAttribute?.('style');

  const previousStage = heroEl.querySelector?.('.aw-hero-stage:not(.aw-hero-stage--out)');
  if (stageIdx > 0 && previousStage && old) {
    previousStage.classList.add('aw-hero-stage--out');
    previousStage.setAttribute('aria-hidden', 'true');
    const staleNext = previousStage.querySelector?.('[data-aw-codex-hero-next]');
    staleNext?.removeAttribute?.('data-aw-codex-hero-next');
    if (staleNext) { staleNext.disabled = true; staleNext.setAttribute('tabindex', '-1'); }
    const win = doc.defaultView;
    if (typeof win?.setTimeout === 'function') win.setTimeout(() => previousStage.remove?.(), 220);
  }

  const stageClass = stageIdx === 0 ? 'aw-hero-stage--initial' : 'aw-hero-stage--in';
  const dotsHtml = stages.length > 1
    ? `<div class="aw-hero-dots">${stages.map((_, i) => `<span class="aw-hero-dot ${i === stageIdx ? 'is-active' : ''}"></span>`).join('')}</div>`
    : '';
  const replayOpeningBtn = task.kind === 'domain' && task.isReplay
    ? '<button type="button" class="aw-hero-sub-link" data-aw-hero-replay-opening="1">重温开屏致谢</button>'
    : '';
  const closeBtnHtml = `<button type="button" class="aw-hero-close-btn" data-aw-codex-hero-close="1" aria-label="${closeAria}">${closeLabel}</button>`;
  const stageHtml = `<div class="aw-hero-stage ${stageClass}">
    <div class="aw-hero-eyebrow">${esc(eyebrow)}</div>
    <div class="aw-hero-title">${esc(title)}</div>
    <div class="aw-hero-rule"></div>
    <div class="aw-hero-detail">${detailHtml}</div>
    <div class="aw-hero-footer">${dotsHtml}<button type="button" class="aw-hero-btn" data-aw-codex-hero-next="1">${esc(btnText)}</button>${replayOpeningBtn}</div>
  </div>`;

  if (stageIdx > 0 && previousStage && old) {
    heroEl.innerHTML = `${closeBtnHtml}<div class="aw-hero-stage-wrap">${previousStage.outerHTML}${stageHtml}</div>`;
  } else {
    heroEl.innerHTML = `${closeBtnHtml}<div class="aw-hero-stage-wrap">${stageHtml}</div>`;
  }
  if (!old) codexModal.appendChild(heroEl);

  const finishHero = animateExit => {
    if (typeof heroEl._awCleanupEsc === 'function') {
      heroEl._awCleanupEsc();
      heroEl._awCleanupEsc = null;
    }
    if (task.kind === 'opening') {
      persistLegacyOpeningSeen(ctx, stores, task.packId, heroSpec?.hash || DEFAULT_GLOBAL_HERO_HASH);
      const curDom = resolveActiveHeroDomainKey(ctx, activePack);
      if (curDom) UI._skipDomainHeroForTurn = curDom;
    } else {
      persistDomainHeroSeen(UI, stores, task.packId, task.domainKey, heroSpec?.hash);
    }
    UI._activeHeroTask = null;
    UI.codexHeroStage = -1;
    const win = doc.defaultView;
    const canAnimate = Boolean(animateExit)
      && typeof win?.matchMedia === 'function'
      && !win.matchMedia('(prefers-reduced-motion: reduce)').matches
      && typeof win.setTimeout === 'function';
    const exitGhost = canAnimate && typeof heroEl.cloneNode === 'function' ? heroEl.cloneNode(true) : null;
    if (exitGhost) {
      exitGhost.removeAttribute?.('data-aw-codex-hero');
      exitGhost.setAttribute('data-aw-codex-hero-exit', '1');
      exitGhost.setAttribute('aria-hidden', 'true');
      exitGhost.classList.add('aw-codex-hero--exit');
    }
    heroEl.remove();
    ctx.renderCodexModal?.(true);
    if (exitGhost) {
      codexModal.appendChild(exitGhost);
      win.setTimeout(() => exitGhost.remove?.(), 320);
    }
  };

  heroEl.onclick = ev => {
    if (ev?.target === heroEl) {
      ev.stopPropagation?.();
      finishHero(false);
    }
  };

  const closeBtn = heroEl.querySelector?.('[data-aw-codex-hero-close]');
  if (closeBtn) {
    closeBtn.onclick = ev => {
      ev?.stopPropagation?.();
      finishHero(false);
    };
  }

  if (!codexModal._awCleanupBookKeydown && typeof doc.addEventListener === 'function') {
    const onStandaloneEsc = ev => {
      if (!ev || ev.key !== 'Escape' || UI._activeHeroTask !== task) return;
      const lb = doc.getElementById?.('__aw_lightbox__');
      if (lb && lb.style?.display !== 'none') return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      finishHero(false);
    };
    doc.addEventListener('keydown', onStandaloneEsc, true);
    heroEl._awCleanupEsc = () => doc.removeEventListener?.('keydown', onStandaloneEsc, true);
  }

  const replayOp = heroEl.querySelector?.('[data-aw-hero-replay-opening]');
  if (replayOp) {
    replayOp.onclick = ev => {
      ev?.stopPropagation?.();
      renderCodexHero(codexModal, ctx, 'opening');
    };
  }

  const next = heroEl.querySelector?.('[data-aw-codex-hero-next]');
  if (!next) return;
  next.onclick = ev => {
    ev?.stopPropagation?.();
    if (!isLast) {
      task.stage = stageIdx + 1;
      UI.codexHeroStage = task.stage;
      renderCodexHero(codexModal, ctx);
      return;
    }
    finishHero(true);
  };
}

function renderMediumHeroCard(codexModal, ctx, task, activePack, stores) {
  const UI = ctx.UI;
  const doc = codexModal.ownerDocument || UI.doc;
  if (!doc?.createElement) return;
  codexHeroClearOverlays(codexModal, 'medium');
  const hostSpread = codexModal.querySelector?.('.aw-book-spread') || codexModal;
  const heroSpec = task.hero;
  const defaultTitle = task.kind === 'opening'
    ? (activePack?.label || '卷首导读')
    : codexHeroDomainLabel(ctx, task.domainKey);
  const stages = codexHeroBuildStages(heroSpec, defaultTitle);
  const stageIdx = Math.max(0, Math.min(stages.length - 1, Number.isInteger(task.stage) ? task.stage : 0));
  task.stage = stageIdx;
  const curStage = stages[stageIdx];
  const isLast = stageIdx >= stages.length - 1;
  const subtitle = curStage.subtitle || heroSpec?.subtitle || (activePack?.isNative ? '阿斯塔利亚 · 卷笺' : `阿斯塔利亚 · ${activePack?.label || ''}`);
  const title = curStage.title || defaultTitle;
  const btnText = curStage.cta || (isLast ? '知悉' : '继续');
  const sig = `${task.packId}:${task.domainKey || 'opening'}:${heroSpec?.hash}:${stageIdx}:${task.isReplay ? 1 : 0}`;

  let wrap = hostSpread.querySelector?.('[data-aw-codex-hero-medium]');
  if (wrap && wrap.getAttribute('data-aw-hero-sig') === sig) return;
  if (!wrap) {
    wrap = doc.createElement('div');
    wrap.className = 'aw-codex-hero-medium';
    wrap.setAttribute('data-aw-codex-hero-medium', '1');
    wrap.setAttribute('data-aw-hero-tier', 'medium');
    wrap.setAttribute('role', 'dialog');
    hostSpread.appendChild(wrap);
  }
  wrap.setAttribute('aria-label', title);
  wrap.setAttribute('data-aw-hero-sig', sig);
  const replayCreditsBtn = task.kind === 'domain' && task.isReplay
    ? '<button type="button" class="aw-hero-sub-link" data-aw-hero-replay-opening="1">重温开屏致谢</button>'
    : '';
  wrap.innerHTML = `<div class="aw-hero-medium-card">
    <button type="button" class="aw-hero-medium-close" data-aw-hero-medium-close="1" aria-label="关闭扉页">${renderUiIcon('close_x', 13)}</button>
    <div class="aw-hero-medium-crest">${renderUiIcon('stk_scroll', 16)}</div>
    ${subtitle ? `<div class="aw-hero-medium-sub">${esc(subtitle)}</div>` : ''}
    <div class="aw-hero-medium-title">${esc(title)}</div>
    <div class="aw-hero-rule"></div>
    <div class="aw-hero-medium-body">${codexHeroFormatDetailHtml(curStage.detail, curStage.note, heroSpec?.highlights)}</div>
    <button type="button" class="aw-hero-btn" data-aw-hero-medium-ack="1">${esc(btnText)}</button>
    ${replayCreditsBtn}
  </div>`;

  const finish = () => {
    if (task.kind === 'opening') {
      persistLegacyOpeningSeen(ctx, stores, task.packId, heroSpec?.hash || DEFAULT_GLOBAL_HERO_HASH);
      const curDom = resolveActiveHeroDomainKey(ctx, activePack);
      if (curDom) UI._skipDomainHeroForTurn = curDom;
    } else {
      persistDomainHeroSeen(UI, stores, task.packId, task.domainKey, heroSpec?.hash);
    }
    UI._activeHeroTask = null;
    UI.codexHeroStage = -1;
    wrap.remove?.();
  };

  wrap.onclick = ev => {
    if (ev?.target === wrap) {
      ev.stopPropagation?.();
      finish();
    }
  };
  const closeBtn = wrap.querySelector?.('[data-aw-hero-medium-close]');
  if (closeBtn) closeBtn.onclick = ev => { ev?.stopPropagation?.(); finish(); };
  const ackBtn = wrap.querySelector?.('[data-aw-hero-medium-ack]');
  if (ackBtn) {
    ackBtn.onclick = ev => {
      ev?.stopPropagation?.();
      if (!isLast) {
        task.stage = stageIdx + 1;
        renderCodexHero(codexModal, ctx);
        return;
      }
      finish();
    };
  }
  const replayOp = wrap.querySelector?.('[data-aw-hero-replay-opening]');
  if (replayOp) {
    replayOp.onclick = ev => {
      ev?.stopPropagation?.();
      renderCodexHero(codexModal, ctx, 'opening');
    };
  }
}

function renderSmallHeroBanner(codexModal, ctx, task, activePack, stores) {
  const UI = ctx.UI;
  const doc = codexModal.ownerDocument || UI.doc;
  if (!doc?.createElement) return;
  codexHeroClearOverlays(codexModal, 'small');
  const reader = codexModal._awShell?.detailDiv || codexModal.querySelector?.('.aw-codex-reader');
  if (!reader) return;
  const heroSpec = task.hero;
  const title = heroSpec?.title || heroSpec?.subtitle || codexHeroDomainLabel(ctx, task.domainKey);
  const text = heroSpec?.detail || heroSpec?.note || '';
  const sig = `${task.packId}:${task.domainKey || 'domain'}:${heroSpec?.hash}`;

  let bar = reader.querySelector?.('[data-aw-codex-hero-small]');
  if (bar && bar.getAttribute('data-aw-hero-sig') === sig && reader.firstElementChild === bar) return;
  if (!bar) {
    bar = doc.createElement('div');
    bar.className = 'aw-codex-hero-small';
    bar.setAttribute('data-aw-codex-hero-small', '1');
    bar.setAttribute('data-aw-hero-tier', 'small');
    bar.setAttribute('role', 'region');
  }
  bar.setAttribute('aria-label', `${title}导读`);
  bar.setAttribute('data-aw-hero-sig', sig);
  bar.innerHTML = `<div class="aw-hero-small-main"><span class="aw-hero-small-icon">${renderUiIcon('stk_quill', 13)}</span><span class="aw-hero-small-title">${esc(title)}</span><span class="aw-hero-small-text">${esc(text)}</span></div><button type="button" class="aw-hero-small-close" data-aw-hero-small-close="1" aria-label="收起导读"><span>收起</span>${renderUiIcon('close_x', 11)}</button>`;

  if (reader.firstElementChild !== bar) {
    if (typeof reader.prepend === 'function') reader.prepend(bar);
    else if (reader.firstChild) reader.insertBefore?.(bar, reader.firstChild);
    else reader.appendChild?.(bar);
  }
  if (task.isReplay && typeof reader.scrollTo === 'function') {
    try { reader.scrollTo({ top: 0 }); } catch { reader.scrollTop = 0; }
  }

  const closeBtn = bar.querySelector?.('[data-aw-hero-small-close]');
  if (closeBtn) {
    closeBtn.onclick = ev => {
      ev?.stopPropagation?.();
      persistDomainHeroSeen(UI, stores, task.packId, task.domainKey, heroSpec?.hash);
      UI._activeHeroTask = null;
      bar.style.opacity = '0';
      const win = doc.defaultView;
      if (typeof win?.setTimeout === 'function') win.setTimeout(() => bar.remove?.(), 160);
      else bar.remove?.();
    };
  }
}

function renderCodexHero(codexModal, ctx, replay) {
  if (!codexModal || !ctx?.UI) return;
  const UI = ctx.UI;
  const stores = codexHeroCollectStores(ctx, codexModal);
  const reg = getWorldPackRegistry(ctx);
  const navPacks = getNavigableWorldPacks(ctx, reg);
  const activePack = navPacks.find(p => p.id === (UI.activePackId || 'world'))
    || reg.packs?.find(p => p.isNative)
    || reg.packs?.[0];
  const domainKey = resolveActiveHeroDomainKey(ctx, activePack);

  if (replay) {
    UI._codexHeroDeferred = false;
    UI._skipDomainHeroForTurn = '';
    const domainHero = replay === 'domain_or_opening' && domainKey
      ? (activePack?.heroes?.[domainKey] || (domainKey === 'creature:plant' ? null : null))
      : null;
    if (domainHero) {
      UI._activeHeroTask = {
        kind: 'domain',
        packId: activePack.id,
        domainKey,
        hero: domainHero,
        stage: 0,
        isReplay: true
      };
      UI.codexHeroStage = 0;
    } else {
      const openingHero = activePack?.heroes?.opening || DEFAULT_NATIVE_OPENING_HERO;
      UI._activeHeroTask = {
        kind: 'opening',
        packId: activePack?.id || 'world',
        hero: openingHero,
        stage: 0,
        isReplay: true
      };
      UI.codexHeroStage = 0;
    }
  } else if (UI._codexHeroDeferred) {
    UI._activeHeroTask = null;
    codexHeroClearOverlays(codexModal, '');
    return;
  }

  if (!replay && UI._skipDomainHeroForTurn && domainKey && domainKey !== UI._skipDomainHeroForTurn) {
    UI._skipDomainHeroForTurn = '';
  }

  if (!replay && UI._activeHeroTask) {
    const t = UI._activeHeroTask;
    if (t.packId !== (activePack?.id || 'world') || (t.kind === 'domain' && t.domainKey !== domainKey)) {
      if (t.kind === 'domain' && (t.hero?.tier === 'medium' || t.hero?.tier === 'large')) {
        persistDomainHeroSeen(UI, stores, t.packId, t.domainKey, t.hero.hash);
      }
      UI._activeHeroTask = null;
      UI.codexHeroStage = -1;
    }
  }

  if (!UI._activeHeroTask) {
    const packSeenMap = codexHeroReadJsonMap(stores, CODEX_PACK_HERO_SEEN_KEY);
    const domainSeenMap = {
      ...codexHeroReadJsonMap(stores, CODEX_DOMAIN_HERO_SEEN_KEY),
      ...(UI._domainHeroSeenMem || {})
    };

    // 1. Native `'world'` opening hero (100% compatible with `aw_codex_hero_seen_v2_0_0` & pre-set `UI.codexHeroStage`)
    if (activePack?.isNative) {
      const opHero = activePack.heroes?.opening || DEFAULT_NATIVE_OPENING_HERO;
      const explicitStage = Number.isInteger(UI.codexHeroStage) && UI.codexHeroStage >= 0;
      const seenByHash = packSeenMap.world === opHero.hash;
      const seenByLegacy = opHero.hash === DEFAULT_GLOBAL_HERO_HASH && codexLegacyHeroSeen(ctx, stores);
      if (explicitStage || (!seenByHash && !seenByLegacy && UI.codexHeroStage !== -1)) {
        UI._activeHeroTask = {
          kind: 'opening',
          packId: 'world',
          hero: opHero,
          stage: explicitStage ? UI.codexHeroStage : 0
        };
      } else if (!Number.isInteger(UI.codexHeroStage)) {
        UI.codexHeroStage = -1;
      }
    }

    // 2. Third-party world pack `开屏:` hero: ONLY once on first switch via top-bar pack switcher button!
    if (!UI._activeHeroTask && activePack && !activePack.isNative && UI._pendingPackSwitchOpening === activePack.id) {
      UI._pendingPackSwitchOpening = '';
      if (activePack.hasExplicitOpening && activePack.heroes?.opening && !packSeenMap[activePack.id]) {
        persistLegacyOpeningSeen(ctx, stores, activePack.id, activePack.heroes.opening.hash);
        UI._activeHeroTask = {
          kind: 'opening',
          packId: activePack.id,
          hero: activePack.heroes.opening,
          stage: 0
        };
      }
    }

    // 3. Domain hero (`large` / `medium` / `small`) with incremental FNV-1a hash check
    if (!UI._activeHeroTask && activePack && domainKey && UI._skipDomainHeroForTurn !== domainKey) {
      const dHero = activePack.heroes?.[domainKey];
      const compoundKey = `${activePack.id}:${domainKey}`;
      if (dHero && domainSeenMap[compoundKey] !== dHero.hash) {
        UI._activeHeroTask = {
          kind: 'domain',
          packId: activePack.id,
          domainKey,
          hero: dHero,
          stage: 0
        };
      }
    }
  }

  if (!UI._activeHeroTask) {
    codexHeroClearOverlays(codexModal, '');
    return;
  }

  const activeTask = UI._activeHeroTask;
  const tier = activeTask.hero?.tier || (activeTask.kind === 'opening' ? 'large' : 'small');
  if (tier === 'large') {
    renderLargeHeroModal(codexModal, ctx, activeTask, activePack, stores);
  } else if (tier === 'medium') {
    renderMediumHeroCard(codexModal, ctx, activeTask, activePack, stores);
  } else {
    renderSmallHeroBanner(codexModal, ctx, activeTask, activePack, stores);
  }
}

module.exports = {
  CODEX_PACK_HERO_SEEN_KEY,
  CODEX_DOMAIN_HERO_SEEN_KEY,
  resolveActiveHeroDomainKey,
  dismissActiveCodexHero,
  renderCodexHero
};
