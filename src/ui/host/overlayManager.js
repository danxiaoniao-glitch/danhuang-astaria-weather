// Standalone HD image lightbox, codex illustration peek/zoom primitive & scoped modal confirm overlay primitives.

const { esc, Z_LAYER } = require('./domUtils');
const { findTavernChatInput, writeTavernChatInput, resolveTopLevelMountHost, mountOverlayPortal } = require('./docBridge');

let awOverlayActiveCodexCache = null;

function awOverlayWithCodexCache(cache, fn) {
  const previous = awOverlayActiveCodexCache;
  awOverlayActiveCodexCache = cache || null;
  try { return fn(); } finally { awOverlayActiveCodexCache = previous; }
}

function awOverlayCachedNextTurnCues(opts) {
  const cache = awOverlayActiveCodexCache;
  if (cache?.nextTurnCues) return cache.nextTurnCues;
  const rows = opts?.api?.injection?.getNextTurnCues?.() || [];
  if (cache) cache.nextTurnCues = rows;
  return rows;
}

function awOverlayCueIndex(opts) {
  const cache = awOverlayActiveCodexCache;
  if (cache?.cueIndex) return cache.cueIndex;
  const index = new Map();
  const rows = awOverlayCachedNextTurnCues(opts);
  rows.forEach(row => {
    if (!row || !row.domain || row.entryId == null) return;
    const key = `${row.domain}|${String(row.subkind || '')}|${String(row.entryId)}`;
    index.set(key, row);
  });
  if (cache) cache.cueIndex = index;
  return index;
}

const THEME_VAR_NAMES = [
  '--theme-window-bg',
  '--theme-card-bg',
  '--theme-card-border',
  '--theme-primary-bg',
  '--theme-primary-text',
  '--theme-surface-muted',
  '--theme-text-primary',
  '--theme-text-secondary',
  '--theme-text-muted',
  '--aw-chat-font'
];

const ZOOM_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10 2 14 2 14 6"></polyline><polyline points="6 14 2 14 2 10"></polyline><line x1="14" y1="2" x2="9.5" y2="6.5"></line><line x1="2" y1="14" x2="6.5" y2="9.5"></line></svg>';

function preferCodexOwnerDoc(doc) {
  try {
    const local = doc && doc.getElementById ? doc.getElementById('__aw_codex_modal__') : null;
    if (local && local.ownerDocument) return local.ownerDocument;
    const topDoc = doc && doc.defaultView && doc.defaultView.top && doc.defaultView.top.document;
    const topModal = topDoc && topDoc.getElementById ? topDoc.getElementById('__aw_codex_modal__') : null;
    if (topModal && topModal.ownerDocument) return topModal.ownerDocument;
  } catch (e) { /* cross-origin */ }
  return doc || null;
}

function ensureLightboxStyles(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  const existing = doc.getElementById ? doc.getElementById('__aw_lightbox_css__') : null;
  if (existing) return;
  const st = doc.createElement('style');
  st.id = '__aw_lightbox_css__';
  st.textContent = `
    #__aw_lightbox__, #__aw_lightbox__ * {
      text-shadow: none;
    }
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: ${Z_LAYER.LIGHTBOX};
      display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px;
      padding: max(14px, env(safe-area-inset-top, 14px)) max(14px, env(safe-area-inset-right, 14px)) max(14px, env(safe-area-inset-bottom, 14px)) max(14px, env(safe-area-inset-left, 14px));
      box-sizing: border-box;
      background: rgba(8, 10, 18, 0.84);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      pointer-events: auto;
      overscroll-behavior: contain;
    }
    #__aw_lightbox__ .aw-lb-card {
      position: relative;
      width: auto;
      max-width: min(94vw, 920px);
      max-height: min(90vh, 90dvh);
      box-sizing: border-box;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      padding: 10px 12px; border-radius: 12px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.48));
      background: var(--theme-window-bg, var(--theme-card-bg, rgba(24, 22, 20, 0.96)));
      color: var(--theme-text-primary, #f5efe4);
      box-shadow: 0 20px 56px rgba(0, 0, 0, 0.62);
    }
    #__aw_lightbox__ .aw-lb-stage {
      display: flex; align-items: center; justify-content: center;
      max-width: 100%; max-height: min(78vh, 78dvh);
      min-width: 120px; min-height: 80px;
      overflow: hidden;
    }
    #__aw_lightbox__ .aw-lb-img {
      max-width: min(90vw, 896px);
      max-height: min(76vh, 76dvh);
      width: auto; height: auto;
      object-fit: contain;
      border-radius: 8px;
      display: block;
      user-select: none;
    }
    #__aw_lightbox__ .aw-lb-err {
      padding: 20px 24px; border-radius: 8px; font-size: 12px; text-align: center;
      color: var(--theme-text-muted, rgba(245, 239, 228, 0.72));
      border: 1px dashed var(--theme-card-border, rgba(214, 178, 114, 0.35));
    }
    #__aw_lightbox__ .aw-lb-cap {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
      box-sizing: border-box;
      font-size: 12px; font-weight: 700; padding: 2px 4px;
    }
    #__aw_lightbox__ .aw-lb-title {
      min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #__aw_lightbox__ .aw-lb-close {
      flex-shrink: 0;
      padding: 4px 10px; border-radius: 6px; cursor: pointer; font-size:calc(11.5px * var(--aw-font-scale, 1)); font-weight: 600;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.48));
      background: color-mix(in srgb, var(--theme-surface-muted, rgba(255,255,255,0.08)) 80%, transparent);
      color: var(--theme-text-primary, #f5efe4);
    }
    #__aw_lightbox__ .aw-lb-close:hover {
      filter: brightness(1.1);
    }
    @media (max-width: 640px) {
      #__aw_lightbox__ { padding: 10px; }
      #__aw_lightbox__ .aw-lb-card { max-width: 96vw; max-height: 92dvh; padding: 8px; }
      #__aw_lightbox__ .aw-lb-img { max-width: calc(96vw - 16px); max-height: 74dvh; }
      #__aw_lightbox__ .aw-lb-cap { font-size:calc(11.5px * var(--aw-font-scale, 1)); gap: 8px; }
    }
  `;
  const styleHost = doc.head || doc.documentElement || doc.body;
  if (styleHost && typeof styleHost.appendChild === 'function') {
    styleHost.appendChild(st);
  }
}

function resolveLightboxMountHost(doc) {
  return resolveTopLevelMountHost(doc);
}

function syncLightboxThemeVars(doc, lb, sourceEl) {
  if (!doc || !lb || !lb.style || typeof lb.style.setProperty !== 'function') return;
  const donor = sourceEl
    || (doc.getElementById && (doc.getElementById('__aw_codex_modal__') || doc.getElementById('__aw_mini_codex__')))
    || null;
  if (!donor || !donor.style || typeof donor.style.getPropertyValue !== 'function') return;
  THEME_VAR_NAMES.forEach(name => {
    const val = donor.style.getPropertyValue(name);
    if (val) lb.style.setProperty(name, val);
  });
}

function closeAwImageLightbox(doc) {
  const lb = doc && doc.getElementById ? doc.getElementById('__aw_lightbox__') : null;
  if (!lb) return;
  if (typeof lb._awCleanupKeydown === 'function') {
    lb._awCleanupKeydown();
    lb._awCleanupKeydown = null;
  }
  lb.style.display = 'none';
  lb.innerHTML = '';
  if (typeof lb.removeAttribute === 'function') {
    lb.removeAttribute('data-aw-creature-lightbox');
    lb.removeAttribute('data-aw-codex-lightbox');
  }
}

function destroyAwImageLightboxes(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return;
  for (const id of ['__aw_lightbox__', '__aw_img_lightbox__']) {
    const lb = doc.getElementById(id);
    if (!lb) continue;
    try { lb._awCleanupKeydown?.(); } catch (e) { /* best-effort keydown cleanup */ }
    lb._awCleanupKeydown = null;
    try { lb.remove?.(); } catch (e) { /* ignore */ }
  }
}

function openAwImageLightbox(doc, src, title, subtitle, opts) {
  doc = preferCodexOwnerDoc(doc);
  const cleanSrc = String(src || '').trim();
  if (!doc || !cleanSrc) return null;
  ensureLightboxStyles(doc);
  const mountHost = resolveLightboxMountHost(doc);
  if (!mountHost) return null;

  let lb = doc.getElementById ? doc.getElementById('__aw_lightbox__') : null;
  if (!lb) {
    lb = doc.createElement('div');
    lb.id = '__aw_lightbox__';
    lb.setAttribute?.('role', 'dialog');
    lb.setAttribute?.('aria-modal', 'true');
    ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'].forEach(evt => {
      if (typeof lb.addEventListener === 'function') {
        lb.addEventListener(evt, ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
        });
      }
    });
    mountHost.appendChild(lb);
  } else if (lb.parentElement !== mountHost && typeof mountHost.appendChild === 'function') {
    mountHost.appendChild(lb);
  }

  if (typeof lb._awCleanupKeydown === 'function') {
    lb._awCleanupKeydown();
    lb._awCleanupKeydown = null;
  }

  syncLightboxThemeVars(doc, lb, opts && opts.themeSourceEl);
  lb.removeAttribute?.('data-aw-creature-lightbox');
  lb.setAttribute?.('data-aw-codex-lightbox', '1');

  const safeAlt = title != null ? String(title) : '图鉴配图';
  lb.innerHTML = `<div class="aw-lb-card" data-aw-lb-card="1">
    <div class="aw-lb-stage">
      <img class="aw-lb-img" src="${esc(cleanSrc)}" alt="${esc(safeAlt)}">
      <div class="aw-lb-err" data-aw-lb-err="1" style="display:none">配图暂时无法加载，请检查图片地址或网络连接</div>
    </div>
    <div class="aw-lb-cap">
      <span class="aw-lb-title">${esc(title || '')}${subtitle ? ` · <span style="opacity:0.75;font-weight:500">${esc(subtitle)}</span>` : ''}</span>
      <button type="button" class="aw-lb-close" data-aw-lb-close="1">关闭 ×</button>
    </div>
  </div>`;
  lb.style.display = 'flex';

  const close = () => {
    closeAwImageLightbox(doc);
    if (opts && typeof opts.onClose === 'function') opts.onClose();
  };

  const onKeyDown = ev => {
    if (!ev || ev.key !== 'Escape') return;
    if (lb.style.display === 'none') return;
    if (ev.preventDefault) ev.preventDefault();
    if (ev.stopPropagation) ev.stopPropagation();
    close();
  };
  const win = doc.defaultView || null;
  if (typeof doc.addEventListener === 'function') {
    doc.addEventListener('keydown', onKeyDown, true);
  }
  if (win && win !== doc && typeof win.addEventListener === 'function') {
    win.addEventListener('keydown', onKeyDown, true);
  }
  lb._awCleanupKeydown = () => {
    if (typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('keydown', onKeyDown, true);
    }
    if (win && win !== doc && typeof win.removeEventListener === 'function') {
      win.removeEventListener('keydown', onKeyDown, true);
    }
  };

  lb.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (!tgt || tgt === lb || (tgt.getAttribute && tgt.getAttribute('data-aw-lb-close'))) {
      close();
    }
  };

  const img = lb.querySelector ? lb.querySelector('.aw-lb-img') : null;
  const errBox = lb.querySelector ? lb.querySelector('[data-aw-lb-err]') : null;
  if (img) {
    img.onerror = () => {
      img.style.display = 'none';
      if (errBox) errBox.style.display = 'block';
    };
  }

  const btn = lb.querySelector ? lb.querySelector('[data-aw-lb-close]') : null;
  if (btn) {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      close();
    };
  }
  const card = lb.querySelector ? lb.querySelector('[data-aw-lb-card]') : null;
  if (card) {
    card.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
  }
  return lb;
}

function cleanIllustrationUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
  if (!s) return '';
  if (/^(?:https?:\/\/|data:image\/|blob:|\/)/i.test(s)) return s;
  return '';
}

function extractIllustrationHostLabel(rawUrl) {
  try {
    const h = new URL(String(rawUrl || '')).hostname;
    return h ? String(h).replace(/^www\./i, '') : '';
  } catch (e) {
    return '';
  }
}

// The image box owns its selection. No gallery payload is serialized into the DOM.
function awOverlayGalleryHtml(images) {
  if (!images?.length) return '';
  const caption = images[0].title || '';
  if (images.length === 1 && !caption) return '';
  const buttons = images.length > 1 ? images.map((item, index) => {
    const label = item.title || `${index + 1} / ${images.length}`;
    return `<button type="button" class="aw-img-choice" data-aw-img-index="${index}" aria-pressed="${index === 0}">${esc(label)}</button>`;
  }).join('') : '';
  return `<div class="aw-img-gallery" data-aw-img-gallery="1">${buttons ? `<div class="aw-img-choices" role="group" aria-label="选择配图">${buttons}</div>` : ''}
    <div class="aw-img-caption" data-aw-img-caption="1" aria-live="polite">${esc(caption)}</div></div>`;
}

function renderCodexIllustrationHtml(spec) {
  const s = spec || {};
  const url = cleanIllustrationUrl(s.images?.[0]?.url || s.imageUrl);
  if (!url) return '';

  const concealed = Boolean(s.concealed);
  const isPeekedImage = Boolean(concealed && s.isPeekedImage);
  const showColor = !concealed || isPeekedImage;
  const contain = Boolean(s.containMode);
  const wrapExtraCls = `${contain ? ' aw-codex-img-wrap--creature' : ''}${s.wrapClass ? ` ${s.wrapClass}` : ''}`;
  const imgExtraCls = `${contain ? ' aw-codex-img--contain' : ''}${s.imgClass ? ` ${s.imgClass}` : ''}`;
  const wrapAttrs = s.wrapAttrs ? ` ${s.wrapAttrs}` : '';
  const imgAttrs = s.imgAttrs ? ` ${s.imgAttrs}` : '';
  const boxAttrs = s.boxAttrs ? ` ${s.boxAttrs}` : '';

  if (!showColor) {
    return `<div class="aw-codex-img-box aw-codex-img-box--silhouette" data-aw-img-box="silhouette" role="button" tabindex="0" aria-label="临时翻看原图" title="点击临时翻看，切走自动盖回"${boxAttrs}>
      <div class="aw-codex-img-wrap${wrapExtraCls} aw-codex-img-wrap--silhouette aw-codex-img-wrap--peekable" data-aw-silhouette-peek="1"${wrapAttrs}>
        <img class="aw-codex-img${imgExtraCls} aw-codex-img--silhouette" src="${esc(url)}" alt="" aria-hidden="true" loading="lazy"${imgAttrs}>
        <div class="aw-codex-img-err aw-codex-img-err--silhouette" data-aw-img-err="1" data-aw-img-err-msg="未收录剪影加载失败（宿主网络或图床受限）" style="display:none">
          <span class="aw-codex-img-err-msg">未收录剪影加载失败（宿主网络或图床受限）</span>
          <button type="button" class="aw-codex-img-retry-btn" data-aw-img-retry="1">重试</button>
        </div>
      </div>
    </div>`;
  }

  const altText = (!concealed || s.nameRevealed) ? String(s.title || '') : String(s.maskedTitle || '未知图鉴原图');
  const titleAttr = (!concealed || s.nameRevealed) ? ' title="点击放大查看高清原图"' : '';
  const zoomAttr = `${s.legacyZoomAttr ? ` ${s.legacyZoomAttr}="1"` : ''} data-aw-img-zoom="1"`;
  const peekedCls = isPeekedImage ? ' aw-codex-img--peek-revealed' : '';
  const hostLabel = (!concealed || s.nameRevealed || isPeekedImage) ? extractIllustrationHostLabel(url) : '';
  const hostNoteHtml = hostLabel ? `<span class="aw-codex-img-err-host">图床：${esc(hostLabel)}</span>` : '';

  const peekStatusBar = isPeekedImage
    ? `<button type="button" class="aw-peek-rehide-note aw-codex-peek-rehide-note" data-aw-silhouette-peek-status="1" data-aw-silhouette-rehide="1" title="点击恢复黑影">临时偷看 · 点击盖回</button>`
    : '';

  return `<div class="aw-codex-img-box${isPeekedImage ? ' aw-codex-img-box--peeked' : ''}" data-aw-img-box="${isPeekedImage ? 'peeked' : 'revealed'}"${boxAttrs}>
    <div class="aw-codex-img-wrap${wrapExtraCls}"${zoomAttr}${titleAttr}${wrapAttrs}>
      <img class="aw-codex-img${imgExtraCls}${peekedCls}" src="${esc(url)}" alt="${esc(altText)}" loading="lazy"${imgAttrs}>
      <button type="button" class="aw-codex-zoom-btn" data-aw-img-zoom-btn="1" aria-label="放大查看原图">${ZOOM_ICON_SVG}</button>
      <div class="aw-codex-img-err" data-aw-img-err="1" data-aw-img-err-msg="配图加载失败（宿主网络或图床受限）" style="display:none">
        <span class="aw-codex-img-err-msg">配图加载失败（宿主网络或图床受限）</span>
        ${hostNoteHtml}
        <button type="button" class="aw-codex-img-retry-btn" data-aw-img-retry="1">重试加载</button>
      </div>
    </div>
    ${awOverlayGalleryHtml(s.images)}
    ${peekStatusBar}
  </div>`;
}

function bindCodexIllustrationEvents(containerEl, spec) {
  if (!containerEl || typeof containerEl.querySelector !== 'function') return;
  const s = spec || {};
  const doc = preferCodexOwnerDoc(s.doc || containerEl.ownerDocument);
  let url = cleanIllustrationUrl(s.images?.[0]?.url || s.imageUrl);
  if (!url || !doc) return;

  const box = s.boxSelector
    ? containerEl.querySelector(s.boxSelector)
    : (containerEl.getAttribute && containerEl.getAttribute('data-aw-img-box') != null
      ? containerEl
      : containerEl.querySelector('[data-aw-img-box]'));
  const findEl = sel => (box && typeof box.querySelector === 'function' && box.querySelector(sel)) || containerEl.querySelector(sel);

  const wrap = findEl('.aw-codex-img-wrap');
  const img = (wrap && typeof wrap.querySelector === 'function' && wrap.querySelector('.aw-codex-img'))
    || findEl('.aw-codex-img');
  const errPanel = (wrap && typeof wrap.querySelector === 'function' && wrap.querySelector('[data-aw-img-err="1"]'))
    || findEl('[data-aw-img-err="1"]');
  const retryBtn = (errPanel && typeof errPanel.querySelector === 'function' && errPanel.querySelector('[data-aw-img-retry="1"]'))
    || findEl('[data-aw-img-retry="1"]');
  const zoomBtn = findEl('[data-aw-img-zoom-btn="1"]');
  const isSilBox = Boolean(box && box.getAttribute && box.getAttribute('data-aw-img-box') === 'silhouette');

  const markErrorState = hasErr => {
    if (box && typeof box.setAttribute === 'function') {
      if (hasErr) box.setAttribute('data-aw-img-error', '1');
      else if (typeof box.removeAttribute === 'function') box.removeAttribute('data-aw-img-error');
    }
    if (wrap && typeof wrap.setAttribute === 'function') {
      if (hasErr) wrap.setAttribute('data-aw-img-error', '1');
      else if (typeof wrap.removeAttribute === 'function') wrap.removeAttribute('data-aw-img-error');
    }
    if (img && img.style) img.style.display = hasErr ? 'none' : '';
    if (zoomBtn && zoomBtn.style) zoomBtn.style.display = hasErr ? 'none' : '';
    if (errPanel && errPanel.style) errPanel.style.display = hasErr ? 'flex' : 'none';
  };

  if (img) {
    img.onload = () => {
      markErrorState(false);
    };
    img.onerror = () => {
      markErrorState(true);
      if (isSilBox) {
        if (typeof img.removeAttribute === 'function') img.removeAttribute('src');
        else img.src = '';
      }
    };
  }

  if (retryBtn) {
    retryBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      markErrorState(false);
      if (img) {
        const retrySeq = (Number(img._awRetrySeq) || 0) + 1;
        img._awRetrySeq = retrySeq;
        const sep = url.includes('?') ? '&' : '?';
        const retryUrl = /^https?:\/\//i.test(url) ? `${url}${sep}_aw_retry=${retrySeq}` : url;
        if (typeof img.setAttribute === 'function') img.setAttribute('src', retryUrl);
        img.src = retryUrl;
      }
    };
  }

  const peekBtn = findEl('[data-aw-silhouette-peek-btn="1"]');
  const handlePeekFlip = ev => {
    const tgt = ev && ev.target;
    if (tgt && ((tgt.getAttribute && tgt.getAttribute('data-aw-img-retry') === '1')
      || (typeof tgt.closest === 'function' && tgt.closest('[data-aw-img-retry="1"]')))) return;
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (typeof s.onToggleImagePeek === 'function') {
      s.onToggleImagePeek(true);
    }
  };
  if (isSilBox && box) {
    box.onclick = handlePeekFlip;
    box.onkeydown = ev => {
      if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
        if (ev.preventDefault) ev.preventDefault();
        handlePeekFlip(ev);
      }
    };
  }
  if (peekBtn) peekBtn.onclick = handlePeekFlip;

  const rehideBtn = findEl('[data-aw-silhouette-rehide="1"]');
  if (rehideBtn) {
    rehideBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (typeof s.onToggleImagePeek === 'function') {
        s.onToggleImagePeek(false);
      }
    };
  }

  if (isSilBox) return;
  const images = Array.isArray(s.images) ? s.images : [];
  const buttons = Array.from(box?.querySelectorAll?.('[data-aw-img-index]') || []);
  // The 850ms refresh may rebind handlers without replacing the current figure.
  const current = images[buttons.findIndex(button => button.getAttribute('aria-pressed') === 'true')] || images[0];
  if (current) url = cleanIllustrationUrl(current.url);
  let imageTitle = current?.title || '';
  const caption = findEl('[data-aw-img-caption]');
  const host = findEl('.aw-codex-img-err-host');
  buttons.forEach((button, index) => {
    button.onclick = ev => {
      ev?.stopPropagation?.();
      const next = cleanIllustrationUrl(images[index]?.url);
      if (!img || !next || next === url) return;
      url = next;
      imageTitle = images[index].title || '';
      buttons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
      if (caption) caption.textContent = imageTitle;
      if (host) host.textContent = `图床：${extractIllustrationHostLabel(url)}`;
      markErrorState(false);
      img.setAttribute('src', url);
    };
  });

  const zoomWrap = findEl('[data-aw-img-zoom="1"]');
  const handleOpenLightbox = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (tgt && tgt.getAttribute && tgt.getAttribute('data-aw-img-retry') === '1') return;
    if (wrap && wrap.getAttribute && wrap.getAttribute('data-aw-img-error') === '1') return;
    const displayTitle = (!s.concealed || s.nameRevealed)
      ? String(s.title || '')
      : String(s.maskedTitle || '未知图鉴原图');
    const lb = openAwImageLightbox(doc, url, displayTitle, imageTitle || s.subtitle || '', {
      themeSourceEl: s.themeSourceEl || null,
      onClose: s.onCloseLightbox
    });
    if (lb && typeof s.onOpenLightbox === 'function') {
      s.onOpenLightbox(lb);
    }
  };
  if (zoomWrap) zoomWrap.onclick = handleOpenLightbox;
  if (zoomBtn) zoomBtn.onclick = handleOpenLightbox;
}

function renderScopedConfirmHtml(dialog, opts) {
  const d = dialog || {};
  const o = opts || {};
  const overlayAttr = o.overlayAttr || 'data-aw-creature-confirm-overlay';
  const id = o.id || '__aw_creature_confirm__';
  const messageId = o.messageId || `${id}_message__`;
  const actionAttr = o.actionAttr || 'data-aw-creature-confirm';
  const okValue = o.okValue || 'ok';
  const cancelValue = o.cancelValue || 'cancel';
  const cancelLabel = d.cancelLabel || '取消';
  const acceptLabel = d.acceptLabel || '确认';
  const titleHtml = d.title ? `<div class="aw-card-title" style="margin-bottom:6px">${esc(d.title)}</div>` : '';
  const peekLabel = d.peekLabel || o.peekLabel || '';

  return `<div class="aw-creature-confirm-overlay" ${overlayAttr}="1">
    <div id="${esc(id)}" class="aw-creature-confirm" role="dialog" aria-modal="true" aria-labelledby="${esc(messageId)}" tabindex="-1">
      ${titleHtml}
      <p id="${esc(messageId)}">${esc(d.message || '')}</p>
      <div class="aw-creature-confirm-actions">
        <button type="button" class="aw-chip" ${actionAttr}="${esc(cancelValue)}">${esc(cancelLabel)}</button>
        ${peekLabel ? `<button type="button" class="aw-chip" ${actionAttr}-peek="1">${esc(peekLabel)}</button>` : ''}
        <button type="button" class="aw-chip aw-chip--on" ${actionAttr}="${esc(okValue)}">${esc(acceptLabel)}</button>
      </div>
    </div>
  </div>`;
}

function bindScopedConfirmEvents(containerEl, dialog, handlers) {
  if (!containerEl) return;
  const h = handlers || {};
  const actionAttr = h.actionAttr || 'data-aw-creature-confirm';
  const okValue = h.okValue || 'ok';
  const cancelValue = h.cancelValue || 'cancel';
  const onCancel = typeof h.onCancel === 'function' ? h.onCancel : (() => {});
  const onAccept = typeof h.onAccept === 'function'
    ? h.onAccept
    : (dialog && typeof dialog.onAccept === 'function' ? dialog.onAccept : (() => {}));
  const onPeek = typeof h.onPeek === 'function'
    ? h.onPeek
    : (dialog && typeof dialog.onPeek === 'function' ? dialog.onPeek : null);

  ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(evt => {
    containerEl.addEventListener(evt, ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    });
  });

  containerEl.addEventListener('keydown', ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (ev && ev.key === 'Escape') {
      if (ev.preventDefault) ev.preventDefault();
      onCancel();
    }
  });

  const cancelBtn = containerEl.querySelector(`[${actionAttr}="${cancelValue}"]`)
    || containerEl.querySelector('[data-aw-creature-fragment-confirm="cancel"]');
  const acceptBtn = containerEl.querySelector(`[${actionAttr}="${okValue}"]`)
    || containerEl.querySelector('[data-aw-creature-fragment-confirm="accept"]');

  if (cancelBtn) {
    cancelBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onCancel();
    };
  }
  if (acceptBtn) {
    acceptBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onAccept();
    };
  }
  const peekBtn = containerEl.querySelector(`[${actionAttr}-peek="1"]`);
  if (peekBtn && onPeek) {
    peekBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      onPeek();
    };
  }
  cancelBtn?.focus?.({ preventScroll: true });
}

function confirmCodexReset(UI, message) {
  const win = UI && (UI.codexModal?.ownerDocument?.defaultView || UI.hostDoc?.defaultView || UI.doc?.defaultView) || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.confirm === 'function') return Boolean(win.confirm(message));
  return true;
}

function readPureChassisGuard(opts) {
  if (!opts) return false;
  try {
    if (typeof opts.getPureChassisMode === 'function') return Boolean(opts.getPureChassisMode());
    const prefs = opts.api?.store?.getPrefs ? opts.api.store.getPrefs() : null;
    if (prefs && prefs.pureChassis !== undefined) return Boolean(prefs.pureChassis);
  } catch (e) { /* ignore */ }
  return false;
}

function readActiveMemoShareName(opts) {
  if (!opts) return '';
  try {
    const share = opts.api?.memo?.loadMemoShare ? opts.api.memo.loadMemoShare() : null;
    if (share && share.active && share.name) return String(share.name);
  } catch (e) { /* ignore */ }
  return '';
}

const CODEX_STORY_DIRECTIVE = '仅当当前场景与在场角色身份条件允许时才可以自然披露，严禁因为玩家直接打听就把设定或未解锁情报全盘倒出.';

function showCodexDomNotice(UI, message, isError = false) {
  const text = String(message || '').trim();
  if (!UI || !text) return;
  const doc = preferCodexOwnerDoc(UI && (UI.codexModal?.ownerDocument || UI.hostDoc || UI.doc));
  const candidateModal = UI.codexModal || (doc && typeof doc.querySelector === 'function' ? doc.querySelector('.aw-codex-modal, #__aw_codex_modal__') : null);
  const modalOpen = Boolean(
    candidateModal
    && UI.codexOpen !== false
    && candidateModal.style?.display !== 'none'
    && candidateModal.getAttribute?.('data-aw-closed') !== '1'
  );
  const host = modalOpen ? candidateModal : (doc && (doc.body || doc.documentElement));
  if (!host || typeof host.appendChild !== 'function' || !doc || typeof doc.createElement !== 'function') return;
  try {
    for (const scope of [candidateModal, host, doc?.body].filter(Boolean)) {
      if (typeof scope.querySelectorAll === 'function') {
        scope.querySelectorAll('[data-aw-codex-notice]').forEach(el => {
          if (typeof el.remove === 'function') el.remove();
        });
      }
    }
  } catch (e) { /* ignore */ }
  const notice = doc.createElement('div');
  notice.setAttribute?.('role', isError ? 'alert' : 'status');
  notice.setAttribute?.('data-aw-codex-notice', isError ? 'error' : 'info');
  notice.setAttribute?.('data-aw-codex-notice-anchor', modalOpen ? 'modal' : 'viewport');
  notice.textContent = text;
  const posCss = modalOpen
    ? `position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:${Z_LAYER.CODEX_NOTICE};max-width:min(92%,560px);`
    : `position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:${Z_LAYER.CODEX_NOTICE};max-width:min(92vw,560px);`;
  notice.style.cssText = `${posCss}padding:9px 13px;border-radius:8px;border:1px solid rgba(214,178,114,.55);background:rgba(24,22,20,.96);color:#f5efe4;font:13px/1.5 var(--aw-chat-font,sans-serif);box-shadow:0 8px 28px rgba(0,0,0,.35);white-space:pre-wrap;pointer-events:none;text-shadow:none;`;
  host.appendChild(notice);
  setTimeout(() => { if (typeof notice.remove === 'function') notice.remove(); }, isError ? 6000 : 4500);
}

function codexCueCatalogRows(opts, domain) {
  const api = opts && opts.api;
  if (!api || !api.domains || typeof api.domains.getCatalog !== 'function') {
    throw new Error('图鉴目录 API 不可用，无法排入正文');
  }
  const catalog = api.domains.getCatalog(domain);
  let rows = Array.isArray(catalog) ? catalog : (catalog && (catalog.all || catalog.entries || catalog.enabled)) || [];
  if (!Array.isArray(catalog) && domain === 'material' && Array.isArray(catalog?.plants)) rows = [...rows, ...catalog.plants];
  return Array.isArray(rows) ? rows : [];
}

function resolveCodexCueRef(opts, domain, idOrName, subkind) {
  const dom = String(domain || '').trim();
  if (!['weather', 'phenology', 'creature', 'material'].includes(dom) && !dom.startsWith('custom_')) {
    throw new Error(`域「${dom}」暂不支持排入故事正文`);
  }
  const request = idOrName && typeof idOrName === 'object'
    ? idOrName
    : { id: idOrName, name: idOrName, subkind };
  const candidateIds = [request.entryId, request.codexId, request.id, request.w3Id, request.name]
    .filter(v => v != null && String(v).trim())
    .map(v => String(v).trim());
  if (!candidateIds.length) throw new Error('缺少图鉴条目 ID，无法排入正文');
  const wantedSubkind = String(request.subkind || request.subdomain || subkind || (dom === 'creature' ? 'monster' : '')).trim();
  let rows = codexCueCatalogRows(opts, dom);
  if (dom === 'creature' && wantedSubkind === 'plant') {
    rows = [...rows, ...codexCueCatalogRows(opts, 'material').filter(row => row && (row.subkind === 'plant' || row.domain === 'plant'))];
  }
  const entry = rows.find(row => {
    if (!row || typeof row !== 'object') return false;
    const rowSubkind = String(row.subkind || row.subdomain || (dom === 'creature' ? 'monster' : '')).trim();
    if (dom === 'creature' && wantedSubkind && rowSubkind !== wantedSubkind) return false;
    return [row.entryId, row.codexId, row.id, row.w3Id, row.name].some(value => candidateIds.includes(String(value ?? '').trim()));
  });
  if (!entry) throw new Error(`图鉴目录中找不到条目「${candidateIds[0]}」，无法排入正文`);
  const entrySubkind = String(entry.subkind || entry.subdomain || wantedSubkind || (dom === 'creature' ? 'monster' : '')).trim();
  const entryId = String(
    entry.entryId
    ?? (dom === 'creature' && entrySubkind === 'monster' ? entry.codexId : undefined)
    ?? entry.id
    ?? entry.codexId
    ?? entry.w3Id
    ?? entry.name
    ?? ''
  ).trim();
  if (!entryId) throw new Error('该图鉴条目没有可用 ID，无法排入正文');
  const allMatchIds = [...new Set([entryId, entry.entryId, entry.codexId, entry.id, entry.w3Id, entry.name].filter(v => v != null && String(v).trim()).map(v => String(v).trim()))];
  return { domain: dom, ...(dom === 'creature' ? { subkind: entrySubkind } : {}), entryId, _matchIds: allMatchIds };
}

function readCodexFloor(UI, opts) {
  const candidates = [UI && UI.msgId, opts && opts.latestMsgId,
    opts && typeof opts.getLatestMessageId === 'function' ? opts.getLatestMessageId() : undefined,
    UI && UI.snapshot && UI.snapshot.msgId,
    opts && opts.api?.store?.getSnapshot ? opts.api.store.getSnapshot().msgId : undefined];
  const floor = candidates.find(value => value != null && Number.isSafeInteger(Number(value)) && Number(value) >= 0);
  return floor == null ? undefined : Number(floor);
}

function isCodexCueActive(opts, domain, idOrName, subkind) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const dom = String(domain || '').trim();
    const sk = String((idOrName && idOrName.subkind) || subkind || (dom === 'creature' ? 'monster' : '')).trim();
    const candidateId = idOrName && typeof idOrName === 'object'
      ? (idOrName.entryId ?? idOrName.codexId ?? idOrName.id ?? idOrName.w3Id ?? idOrName.name)
      : idOrName;
    const cueIndex = awOverlayCueIndex(opts);
    if (candidateId != null && String(candidateId).trim()) {
      return cueIndex.has(`${dom}|${sk}|${String(candidateId).trim()}`);
    }
    const ref = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const matchSet = new Set(ref._matchIds || [ref.entryId]);
    const rows = awOverlayCachedNextTurnCues(opts);
    return Array.isArray(rows) && rows.some(row => row && row.domain === ref.domain
      && String(row.subkind || '') === String(ref.subkind || '')
      && matchSet.has(String(row.entryId)));
  } catch (e) {
    return false;
  }
}

function clearCodexCue(UI, opts, domain, idOrName, subkind) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const ref = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const matchSet = new Set(ref._matchIds || [ref.entryId]);
    const injection = opts.api.injection;
    const prepared = injection.prepareNextTurnCues();
    const target = Array.isArray(prepared) && prepared.find(row => row && row.domain === ref.domain
      && String(row.subkind || '') === String(ref.subkind || '')
      && matchSet.has(String(row.entryId)));
    if (!target || !target.deliveryId) throw new Error('没有找到可撤回的正文线索');
    const result = injection.ackNextTurnCues([target.deliveryId], readCodexFloor(UI, opts));
    if (!result) throw new Error('正文线索撤回保存失败');
    return true;
  } catch (e) {
    showCodexDomNotice(UI, `撤回失败：${e && e.message ? e.message : String(e)}`, true);
    return false;
  }
}

function queueCodexCue(UI, opts, domain, idOrName, subkind, extras = {}) {
  try {
    if (readPureChassisGuard(opts)) return false;
    const resolved = resolveCodexCueRef(opts, domain, idOrName, subkind);
    const ref = { domain: resolved.domain, ...(resolved.subkind ? { subkind: resolved.subkind } : {}), entryId: resolved.entryId };
    const result = opts.api.injection.queueNextTurnCue({ ...ref, ...extras });
    if (!result || result.ok !== true) {
      throw new Error(result && result.reason ? `backend:${result.reason}` : 'backend 未确认入队');
    }
    return true;
  } catch (e) {
    showCodexDomNotice(UI, `排入正文失败：${e && e.message ? e.message : String(e)}`, true);
    return false;
  }
}

function toggleCodexCue(UI, opts, domain, idOrName, subkind, extras = {}) {
  if (isCodexCueActive(opts, domain, idOrName, subkind)) {
    clearCodexCue(UI, opts, domain, idOrName, subkind);
    return false;
  }
  return queueCodexCue(UI, opts, domain, idOrName, subkind, extras);
}

function dismissCodexAskDialog(UI) {
  if (!UI) return;
  if (UI.codexAskDialog && typeof UI.codexAskDialog.remove === 'function') {
    UI.codexAskDialog.remove();
  }
  UI.codexAskDialog = null;
}

function askCodexInStory(UI, opts, payload) {
  const p = payload || {};
  const domain = p.domain || 'weather';
  const targetId = p.entry || p.id || p.entryId || p.name;
  const displayTarget = String(p.displayLabel || p.name || p.id || '这个线索').trim();
  const defaultQuestion = `我想向当前场景中的角色了解「${displayTarget}」，请只叙说他们此刻有条件知道的内容。`;
  const question = String(p.question || defaultQuestion).trim();
  const fullQuestion = question.includes(CODEX_STORY_DIRECTIVE) ? question : `${question}\n${CODEX_STORY_DIRECTIVE}`;

  const submitSilentQueue = customQ => {
    const cleanQ = String(customQ || defaultQuestion).trim();
    const finalQ = cleanQ.includes(CODEX_STORY_DIRECTIVE) ? cleanQ : `${cleanQ}\n${CODEX_STORY_DIRECTIVE}`;
    if (isCodexCueActive(opts, domain, targetId, p.subkind)) {
      clearCodexCue(UI, opts, domain, targetId, p.subkind);
    }
    const ok = queueCodexCue(UI, opts, domain, targetId, p.subkind, {
      directive: CODEX_STORY_DIRECTIVE,
      question: finalQ
    });
    if (ok) {
      showCodexDomNotice(UI, '已静默排入下轮正文提问队列（未覆盖聊天输入框）。');
    }
    return ok;
  };

  const ok = submitSilentQueue(question);
  if (UI && UI.codexModal && !p.immediate && p.openDialog !== false) {
    dismissCodexAskDialog(UI);
    const doc = UI.codexModal.ownerDocument || UI.doc;
    if (doc && typeof doc.createElement === 'function') {
      const presets = [
        `我想向当前场景中的角色了解「${displayTarget}」，请只叙说他们此刻有条件知道的内容。`,
        `请让角色观察周遭环境或近期风闻中是否有关于「${displayTarget}」的迹象。`,
        `请向在场的向导或熟知风物的角色请教「${displayTarget}」的传闻与来历。`
      ];
      const hostDiv = doc.createElement('div');
      hostDiv.setAttribute('class', 'aw-creature-confirm-overlay');
      hostDiv.setAttribute('data-aw-codex-ask-dialog', '1');
      hostDiv.innerHTML = `<div class="aw-creature-confirm" role="dialog" aria-modal="true" aria-label="向正文提问" style="width:min(420px,calc(100% - 24px))">
        <div class="aw-card-title" style="margin-bottom:6px">向正文静默提问（不占用聊天输入框）</div>
        <div class="aw-note-muted" style="margin-bottom:6px;font-size:calc(10.5px * var(--aw-font-scale, 1))">已默认排入下轮后台线索队列；你可点选快捷问法或微调提问后确认，或随时撤回。</div>
        <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:7px">
          ${presets.map((pr, idx) => `<button type="button" class="aw-chip" style="justify-content:flex-start;height:auto;padding:4px 8px;white-space:normal;text-align:left;line-height:1.4" data-aw-codex-ask-preset="${idx}">${esc(pr)}</button>`).join('')}
        </div>
        <input type="text" class="aw-master-input" style="width:100%;box-sizing:border-box;height:28px;margin-bottom:9px" data-aw-codex-ask-input="1" value="${esc(question)}">
        <div class="aw-creature-confirm-actions">
          <button type="button" class="aw-chip" data-aw-codex-ask-revoke="1">撤回本次提问</button>
          <button type="button" class="aw-chip" data-aw-codex-ask-cancel="1">保持默认并关闭</button>
          <button type="button" class="aw-chip aw-chip--on" data-aw-codex-ask-submit="1">更新提问并排入</button>
        </div>
      </div>`;
      const inp = hostDiv.querySelector('[data-aw-codex-ask-input="1"]');
      hostDiv.querySelectorAll('[data-aw-codex-ask-preset]').forEach(btn => {
        btn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          const idx = Number(btn.getAttribute('data-aw-codex-ask-preset'));
          if (inp && presets[idx]) inp.value = presets[idx];
        };
      });
      const cancelBtn = hostDiv.querySelector('[data-aw-codex-ask-cancel="1"]');
      if (cancelBtn) {
        cancelBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          dismissCodexAskDialog(UI);
        };
      }
      const revokeBtn = hostDiv.querySelector('[data-aw-codex-ask-revoke="1"]');
      if (revokeBtn) {
        revokeBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          clearCodexCue(UI, opts, domain, targetId, p.subkind);
          dismissCodexAskDialog(UI);
          if (typeof p.onUpdated === 'function') p.onUpdated();
        };
      }
      const submitBtn = hostDiv.querySelector('[data-aw-codex-ask-submit="1"]');
      if (submitBtn) {
        submitBtn.onclick = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          submitSilentQueue(inp ? inp.value : question);
          dismissCodexAskDialog(UI);
          if (typeof p.onUpdated === 'function') p.onUpdated();
        };
      }
      if (inp) {
        inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); };
        inp.onkeydown = ev => {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (ev && ev.key === 'Enter') {
            if (ev.preventDefault) ev.preventDefault();
            submitSilentQueue(inp.value);
            dismissCodexAskDialog(UI);
            if (typeof p.onUpdated === 'function') p.onUpdated();
          } else if (ev && ev.key === 'Escape') {
            if (ev.preventDefault) ev.preventDefault();
            dismissCodexAskDialog(UI);
          }
        };
      }
      UI.codexAskDialog = hostDiv;
      UI.codexModal.appendChild(hostDiv);
    }
  }
  return ok;
}

function unlockAndShareCodexEntry(UI, opts, payload) {
  const p = payload || {};
  return queueCodexCue(UI, opts, p.domain || 'weather', p.id || p.entryId || p.name, p.subkind);
}

function toggleStoryShareForUnlockedEntry(UI, opts, payload) {
  const p = payload || {};
  return toggleCodexCue(UI, opts, p.domain || 'weather', p.id || p.entryId || p.name, p.subkind);
}

function recordCodexManualEntry(UI, opts, domain, targetIdOrName, meta = {}) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  if (!target) return;
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    entryId: target
  };
  if (opts && opts.api && opts.api.codex && typeof opts.api.codex.manualRecord === 'function') {
    try { opts.api.codex.manualRecord(ref, meta); } catch (e) { /* ignore */ }
  }
  if (UI) {
    const firstAt = meta && meta.firstAt ? meta.firstAt : new Date().toISOString();
    const fragKeys = Array.isArray(meta && meta.fragmentKeys) ? meta.fragmentKeys : [];
    const applyBag = (unlockedKey, lightsKey, revokedKey, aliases = []) => {
      if (!UI[unlockedKey]) UI[unlockedKey] = {};
      if (!UI[lightsKey]) UI[lightsKey] = {};
      const keys = [target, ...aliases].filter(Boolean);
      keys.forEach(k => {
        UI[unlockedKey][k] = Object.assign({ manualUnlocked: true, firstAt }, meta);
        if (fragKeys.length) {
          const lights = Object.assign({}, UI[lightsKey][k]);
          fragKeys.forEach(fk => { if (fk) lights[fk] = true; });
          UI[lightsKey][k] = lights;
        }
        if (revokedKey && UI[revokedKey]) delete UI[revokedKey][k];
      });
    };
    if (isPlant) {
      applyBag('plantManualUnlocked', 'plantManualLights', 'plantRevokedManual', meta && meta.aliases);
    } else if (dom === 'material') {
      applyBag('materialManualUnlocked', 'materialManualLights', 'materialRevokedManual', meta && meta.aliases);
    } else if (dom === 'phenology') {
      const stripped = target.replace(/^phenology:/, '');
      applyBag('phenologyUnlocked', 'phenologyManualLights', 'phenologyRevokedManual', [stripped, ...(meta && meta.aliases || [])]);
    } else if (dom.startsWith('custom_')) {
      if (!UI.customManualUnlocked) UI.customManualUnlocked = {};
      if (!UI.customManualUnlocked[dom]) UI.customManualUnlocked[dom] = {};
      UI.customManualUnlocked[dom][target] = Object.assign({ manualUnlocked: true, firstAt }, meta);
    } else {
      applyBag('weatherManualUnlocked', 'weatherManualLights', 'weatherRevokedManual', meta && meta.aliases);
    }
    UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
  }
}

function resetCodexManualEntry(UI, opts, domain, targetIdOrName) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    ...(target ? { entryId: target } : {})
  };
  const hasResetApi = Boolean(opts && opts.api && opts.api.codex && typeof opts.api.codex.resetEntry === 'function');
  if (hasResetApi) {
    try { opts.api.codex.resetEntry(ref); } catch (e) { /* ignore */ }
  }
  revokeCodexManualEntries(UI, opts, dom, targetIdOrName, { skipApiCall: hasResetApi });
}

function revokeCodexManualEntries(UI, opts, domain, targetIdOrName, extraOpts) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  const isPlant = dom === 'plant' || dom === 'creature:plant';
  const ref = {
    domain: isPlant ? 'plant' : dom,
    ...(isPlant ? { subkind: 'plant' } : {}),
    ...(target ? { entryId: target } : {})
  };
  if (!(extraOpts && extraOpts.skipApiCall) && opts && opts.api && opts.api.codex && typeof opts.api.codex.revokeManualRecord === 'function') {
    try { opts.api.codex.revokeManualRecord(ref); } catch (e) { /* ignore */ }
  }
  const revokedNames = new Set();

  if (UI) {
    if (dom === 'plant' || dom === 'creature:plant') {
      if (!UI.plantRevokedManual) UI.plantRevokedManual = {};
      if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
        UI.plantPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.plantManualUnlocked && UI.plantManualUnlocked[target])
          || (UI.plantManualLights && UI.plantManualLights[target] && Object.keys(UI.plantManualLights[target]).length)
        );
        if (UI.plantManualUnlocked) delete UI.plantManualUnlocked[target];
        if (UI.plantManualLights) delete UI.plantManualLights[target];
        if (hadManual) {
          UI.plantRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.plantManualUnlocked || {}).forEach(k => {
          UI.plantRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.plantManualLights || {}).forEach(k => {
          UI.plantRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.plantManualUnlocked = {};
        UI.plantManualLights = {};
      }
    } else if (dom === 'material') {
      if (!UI.materialRevokedManual) UI.materialRevokedManual = {};
      if (UI.materialPeekFields && typeof UI.materialPeekFields.clear === 'function') {
        UI.materialPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.materialManualUnlocked && UI.materialManualUnlocked[target])
          || (UI.materialManualLights && UI.materialManualLights[target] && Object.keys(UI.materialManualLights[target]).length)
        );
        if (UI.materialManualUnlocked) delete UI.materialManualUnlocked[target];
        if (UI.materialManualLights) delete UI.materialManualLights[target];
        if (hadManual) {
          UI.materialRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.materialManualUnlocked || {}).forEach(k => {
          UI.materialRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.materialManualLights || {}).forEach(k => {
          UI.materialRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.materialManualUnlocked = {};
        UI.materialManualLights = {};
      }
    } else if (dom === 'phenology') {
      if (!UI.phenologyRevokedManual) UI.phenologyRevokedManual = {};
      if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
        UI.phenologyPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.phenologyUnlocked && UI.phenologyUnlocked[target])
          || (UI.phenologyManualLights && UI.phenologyManualLights[target] && Object.keys(UI.phenologyManualLights[target]).length)
        );
        if (UI.phenologyUnlocked) {
          delete UI.phenologyUnlocked[target];
          const stripped = target.replace(/^phenology:/, '');
          if (UI.phenologyUnlocked[stripped]) {
            delete UI.phenologyUnlocked[stripped];
            revokedNames.add(stripped);
            UI.phenologyRevokedManual[stripped] = true;
          }
        }
        if (UI.phenologyManualLights) {
          delete UI.phenologyManualLights[target];
        }
        if (hadManual) {
          UI.phenologyRevokedManual[target] = true;
          revokedNames.add(target.replace(/^phenology:/, ''));
        }
      } else {
        Object.keys(UI.phenologyUnlocked || {}).forEach(k => {
          UI.phenologyRevokedManual[k] = true;
          revokedNames.add(k.replace(/^phenology:/, ''));
        });
        Object.keys(UI.phenologyManualLights || {}).forEach(k => {
          UI.phenologyRevokedManual[k] = true;
          revokedNames.add(k.replace(/^phenology:/, ''));
        });
        UI.phenologyUnlocked = {};
        UI.phenologyManualLights = {};
      }
    } else if (dom.startsWith('custom_')) {
      const cBag = UI.customManualUnlocked && UI.customManualUnlocked[dom];
      if (cBag && typeof cBag === 'object') {
        if (target) delete cBag[target];
        else Object.keys(cBag).forEach(k => { delete cBag[k]; });
      }
    } else {
      if (!UI.weatherRevokedManual) UI.weatherRevokedManual = {};
      if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
        UI.weatherPeekFields.clear();
      }
      if (target) {
        const hadManual = Boolean(
          (UI.weatherManualUnlocked && UI.weatherManualUnlocked[target])
          || (UI.weatherManualLights && UI.weatherManualLights[target] && Object.keys(UI.weatherManualLights[target]).length)
        );
        if (UI.weatherManualUnlocked) delete UI.weatherManualUnlocked[target];
        if (UI.weatherManualLights) delete UI.weatherManualLights[target];
        if (hadManual) {
          UI.weatherRevokedManual[target] = true;
          revokedNames.add(target);
        }
      } else {
        Object.keys(UI.weatherManualUnlocked || {}).forEach(k => {
          UI.weatherRevokedManual[k] = true;
          revokedNames.add(k);
        });
        Object.keys(UI.weatherManualLights || {}).forEach(k => {
          UI.weatherRevokedManual[k] = true;
          revokedNames.add(k);
        });
        UI.weatherManualUnlocked = {};
        UI.weatherManualLights = {};
      }
    }
    UI._codexDataRevision = (UI._codexDataRevision || 0) + 1;
  }

  try {
    const memoApi = opts && opts.api && opts.api.memo;
    if (memoApi) {
      if (typeof memoApi.tearMemoPage === 'function') {
        revokedNames.forEach(nm => {
          if (nm) memoApi.tearMemoPage(nm);
        });
      }
      if (!target) {
        if (typeof memoApi.applyMemoCodexSync === 'function') {
          memoApi.applyMemoCodexSync(false);
        }
        if (typeof memoApi.clearMemoShare === 'function') {
          memoApi.clearMemoShare();
        }
      } else {
        if (typeof memoApi.applyMemoCodexSync === 'function') {
          memoApi.applyMemoCodexSync(false);
          memoApi.applyMemoCodexSync(true);
        }
        const curShare = readActiveMemoShareName(opts);
        if (curShare && revokedNames.has(curShare) && typeof memoApi.clearMemoShare === 'function') {
          memoApi.clearMemoShare();
        }
      }
    }
    if (opts && opts.api && opts.api.codex && typeof opts.api.codex.revoke === 'function') {
      revokedNames.forEach(nm => opts.api.codex.revoke(nm, dom));
    }
  } catch (e) { /* ignore */ }
}

function dismissCodexConfirmDialog(UI) {
  if (!UI) return;
  if (typeof UI._codexConfirmEscCleanup === 'function') {
    try { UI._codexConfirmEscCleanup(); } catch (e) { /* ignore */ }
    UI._codexConfirmEscCleanup = null;
  }
  if (UI.codexConfirmDialog && typeof UI.codexConfirmDialog.remove === 'function') {
    UI.codexConfirmDialog.remove();
  }
  UI.codexConfirmDialog = null;
}

function openCodexConfirmDialog(UI, spec) {
  const s = spec || {};
  if (!UI || !UI.codexModal) return;
  if (UI.codexConfirmDialog && UI.codexConfirmDialog.isConnected === false) {
    dismissCodexConfirmDialog(UI);
  }
  if (UI.codexConfirmDialog) return;
  const doc = UI.codexModal.ownerDocument || UI.doc;
  if (!doc) return;
  const hostDiv = doc.createElement('div');
  hostDiv.style.display = 'contents';
  hostDiv.innerHTML = renderScopedConfirmHtml(
    {
      title: s.title || '',
      message: s.message || '是否确认继续执行重置操作？',
      acceptLabel: s.acceptLabel || '确认重置',
      cancelLabel: s.cancelLabel || '取消',
      peekLabel: s.peekLabel || ''
    },
    {
      id: '__aw_codex_confirm__',
      messageId: '__aw_codex_confirm_message__',
      overlayAttr: 'data-aw-creature-confirm-overlay',
      actionAttr: 'data-aw-creature-fragment-confirm',
      cancelValue: 'cancel',
      okValue: 'accept'
    }
  );
  const overlay = hostDiv.firstElementChild || hostDiv;
  overlay.setAttribute?.('data-aw-codex-confirm-overlay', '1');
  const cancel = () => {
    dismissCodexConfirmDialog(UI);
    if (s.focusSelector && UI.codexModal && UI.codexModal.querySelector) {
      UI.codexModal.querySelector(s.focusSelector)?.focus?.({ preventScroll: true });
    }
  };
  overlay.onclick = ev => {
    if (ev && ev.target === overlay) {
      if (ev.stopPropagation) ev.stopPropagation();
      cancel();
    }
  };
  if (typeof doc.addEventListener === 'function') {
    const onEsc = ev => {
      if (ev && ev.key === 'Escape' && UI.codexConfirmDialog === overlay) {
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.preventDefault) ev.preventDefault();
        cancel();
      }
    };
    doc.addEventListener('keydown', onEsc, true);
    UI._codexConfirmEscCleanup = () => doc.removeEventListener?.('keydown', onEsc, true);
  }
  bindScopedConfirmEvents(overlay, { onAccept: s.onAccept, onPeek: s.onPeek }, {
    actionAttr: 'data-aw-creature-fragment-confirm',
    cancelValue: 'cancel',
    okValue: 'accept',
    onCancel: cancel,
    onPeek: () => {
      dismissCodexConfirmDialog(UI);
      if (typeof s.onPeek === 'function') s.onPeek();
    },
    onAccept: () => {
      dismissCodexConfirmDialog(UI);
      if (typeof s.onAccept === 'function') s.onAccept();
    }
  });
  UI.codexConfirmDialog = overlay;
  const mountHost = (typeof UI.codexModal.querySelector === 'function' && UI.codexModal.querySelector('.aw-book-case'))
    || UI.codexModal;
  mountHost.appendChild(overlay);
  if (overlay.querySelector) {
    overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]')?.focus?.({ preventScroll: true });
  }
}

function renderEntryMaskDualActionsHtml(spec) {
  const s = spec || {};
  const pureChassis = Boolean(s.pureChassis);
  const extraBtnsHtml = s.extraBtnsHtml || '';
  const askExtraAttr = s.askExtraAttr ? ` ${String(s.askExtraAttr).trim()}` : '';

  return `<div class="aw-codex-mask-actions" data-aw-codex-mask-actions="1">
    <button type="button" class="aw-chip" data-aw-codex-ask-story="1"${askExtraAttr}${pureChassis ? ' disabled aria-disabled="true"' : ''} title="把询问填入聊天输入框，并只在本轮递交防剧透线索">问正文</button>
    ${extraBtnsHtml}
  </div>`;
}

function resetAllCodexEphemeralPeeks(UI, pageStatesMap) {
  if (pageStatesMap && typeof pageStatesMap.forEach === 'function') {
    pageStatesMap.forEach(st => {
      if (st && typeof st === 'object') {
        if (st.peek && typeof st.peek === 'object') {
          st.peek.entryId = '';
          st.peek.full = false;
          st.peek.image = false;
          if (st.peek.fields && typeof st.peek.fields.clear === 'function') {
            st.peek.fields.clear();
          }
        }
        st.peekEntryId = '';
        st.peekImageEntryId = '';
        if (st.peekFields && typeof st.peekFields.clear === 'function') {
          st.peekFields.clear();
        }
        if (st._ephemeralBrowseAll) {
          st.browseAll = false;
        }
      }
    });
  }
  if (UI) {
    dismissCodexConfirmDialog(UI);
    if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
      UI.weatherPeekFields.clear();
    }
    if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
      UI.phenologyPeekFields.clear();
    }
    if (UI.plantPeekFields && typeof UI.plantPeekFields.clear === 'function') {
      UI.plantPeekFields.clear();
    }
    if (UI.materialPeekFields && typeof UI.materialPeekFields.clear === 'function') {
      UI.materialPeekFields.clear();
    }
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
      UI.creatureCodex.lightbox = null;
    }
    const lightboxDoc = UI.codexModal?.ownerDocument || UI.hostDoc || UI.doc;
    if (lightboxDoc) closeAwImageLightbox(lightboxDoc);
  }
}

module.exports = {
  awOverlayWithCodexCache,
  cleanIllustrationUrl,
  openAwImageLightbox,
  closeAwImageLightbox,
  destroyAwImageLightboxes,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  confirmCodexReset,
  readPureChassisGuard,
  CODEX_STORY_DIRECTIVE,
  isCodexCueActive,
  toggleCodexCue,
  askCodexInStory,
  unlockAndShareCodexEntry,
  recordCodexManualEntry,
  revokeCodexManualEntries,
  resetCodexManualEntry,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  renderEntryMaskDualActionsHtml,
  showCodexDomNotice,
  resetAllCodexEphemeralPeeks
};
