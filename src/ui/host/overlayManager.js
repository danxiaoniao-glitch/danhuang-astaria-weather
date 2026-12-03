// Standalone HD image lightbox, codex illustration peek/zoom primitive & scoped modal confirm overlay primitives.

const { esc } = require('./domUtils');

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

function ensureLightboxStyles(doc) {
  if (!doc || typeof doc.createElement !== 'function') return;
  const existing = doc.getElementById ? doc.getElementById('__aw_lightbox_css__') : null;
  if (existing) return;
  const st = doc.createElement('style');
  st.id = '__aw_lightbox_css__';
  st.textContent = `
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: 2147483600;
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
      padding: 4px 10px; border-radius: 6px; cursor: pointer; font-size: 11.5px; font-weight: 600;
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
      #__aw_lightbox__ .aw-lb-cap { font-size: 11.5px; gap: 8px; }
    }
  `;
  const styleHost = doc.head || doc.documentElement || doc.body;
  if (styleHost && typeof styleHost.appendChild === 'function') {
    styleHost.appendChild(st);
  }
}

function resolveLightboxMountHost(doc) {
  if (!doc) return null;
  const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;
  if (fsEl && fsEl !== doc.documentElement && typeof fsEl.appendChild === 'function') {
    return fsEl;
  }
  return doc.body || doc.documentElement || null;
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

function openAwImageLightbox(doc, src, title, subtitle, opts) {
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

function renderCodexIllustrationHtml(spec) {
  const s = spec || {};
  const url = cleanIllustrationUrl(s.imageUrl);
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
    return `<div class="aw-codex-img-box aw-codex-img-box--silhouette" data-aw-img-box="silhouette"${boxAttrs}>
      <div class="aw-codex-img-wrap${wrapExtraCls} aw-codex-img-wrap--silhouette aw-codex-img-wrap--peekable" data-aw-silhouette-peek="1"${wrapAttrs}>
        <img class="aw-codex-img${imgExtraCls} aw-codex-img--silhouette" src="${esc(url)}" alt="" aria-hidden="true" loading="lazy"${imgAttrs}>
      </div>
      <button type="button" class="aw-codex-peek-bar" data-aw-silhouette-peek-btn="1">
        <span>点击黑影偷偷看一眼 · 切走自动盖回</span>
      </button>
    </div>`;
  }

  const altText = (!concealed || s.nameRevealed) ? String(s.title || '') : String(s.maskedTitle || '未知图鉴原图');
  const titleAttr = (!concealed || s.nameRevealed) ? ' title="点击放大查看高清原图"' : '';
  const zoomAttr = `${s.legacyZoomAttr ? ` ${s.legacyZoomAttr}="1"` : ''} data-aw-img-zoom="1"`;
  const peekedCls = isPeekedImage ? ' aw-codex-img--peek-revealed' : '';

  const peekStatusBar = isPeekedImage
    ? `<div class="aw-codex-peek-bar aw-codex-peek-bar--active" data-aw-silhouette-peek-status="1">
        <span>临时偷看中 · 切走自动恢复黑影（再点原图可放大）</span>
        <button type="button" class="aw-codex-peek-rehide" data-aw-silhouette-rehide="1">盖回黑影</button>
      </div>`
    : '';

  return `<div class="aw-codex-img-box${isPeekedImage ? ' aw-codex-img-box--peeked' : ''}" data-aw-img-box="${isPeekedImage ? 'peeked' : 'revealed'}"${boxAttrs}>
    <div class="aw-codex-img-wrap${wrapExtraCls}"${zoomAttr}${titleAttr}${wrapAttrs}>
      <img class="aw-codex-img${imgExtraCls}${peekedCls}" src="${esc(url)}" alt="${esc(altText)}" loading="lazy"${imgAttrs}>
      <button type="button" class="aw-codex-zoom-btn" data-aw-img-zoom-btn="1" aria-label="放大查看原图">${ZOOM_ICON_SVG}</button>
    </div>
    ${peekStatusBar}
  </div>`;
}

function bindCodexIllustrationEvents(containerEl, spec) {
  if (!containerEl || typeof containerEl.querySelector !== 'function') return;
  const s = spec || {};
  const doc = s.doc || containerEl.ownerDocument;
  const url = cleanIllustrationUrl(s.imageUrl);
  if (!url || !doc) return;

  const box = s.boxSelector ? containerEl.querySelector(s.boxSelector) : containerEl.querySelector('[data-aw-img-box]');
  const findEl = sel => (box && typeof box.querySelector === 'function' && box.querySelector(sel)) || containerEl.querySelector(sel);

  const wrap = findEl('.aw-codex-img-wrap');
  const img = (wrap && typeof wrap.querySelector === 'function' && wrap.querySelector('.aw-codex-img'))
    || findEl('.aw-codex-img');
  if (img) {
    img.onerror = () => {
      if (wrap && typeof wrap.remove === 'function') wrap.remove();
      if (box && typeof box.remove === 'function') box.remove();
      if (box && box.style) box.style.display = 'none';
      if (wrap && wrap.style) wrap.style.display = 'none';
    };
    if (img.complete && img.naturalWidth === 0) {
      img.onerror();
      return;
    }
  }

  const isSilBox = Boolean(box && box.getAttribute && box.getAttribute('data-aw-img-box') === 'silhouette');
  const peekBtn = findEl('[data-aw-silhouette-peek-btn="1"]');
  const handlePeekFlip = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (typeof s.onToggleImagePeek === 'function') {
      s.onToggleImagePeek(true);
    }
  };
  if (isSilBox && box) {
    box.onclick = handlePeekFlip;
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

  const zoomWrap = findEl('[data-aw-img-zoom="1"]');
  const zoomBtn = findEl('[data-aw-img-zoom-btn="1"]');
  const handleOpenLightbox = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const displayTitle = (!s.concealed || s.nameRevealed)
      ? String(s.title || '')
      : String(s.maskedTitle || '未知图鉴原图');
    const lb = openAwImageLightbox(doc, url, displayTitle, s.subtitle || '', {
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

  return `<div class="aw-creature-confirm-overlay" ${overlayAttr}="1">
    <div id="${esc(id)}" class="aw-creature-confirm" role="dialog" aria-modal="true" aria-labelledby="${esc(messageId)}" tabindex="-1">
      ${titleHtml}
      <p id="${esc(messageId)}">${esc(d.message || '')}</p>
      <div class="aw-creature-confirm-actions">
        <button type="button" class="aw-chip" ${actionAttr}="${esc(cancelValue)}">${esc(cancelLabel)}</button>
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
  cancelBtn?.focus?.({ preventScroll: true });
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

function unlockAndShareCodexEntry(UI, opts, payload) {
  const p = payload || {};
  const name = String(p.name || '').trim();
  if (!name) return false;
  if (readPureChassisGuard(opts)) return false;

  const domain = String(p.domain || 'weather');
  const entryId = String(p.id || name);
  const region = String(p.region || '阿斯塔利亚');
  const tier = String(p.tier || '');
  const groupName = String(p.groupName || (domain === 'phenology' ? '世界现象' : '世界天象'));
  const noteText = String(p.noteText || p.summary || '').trim().slice(0, 2400);

  if (UI) {
    if (domain === 'phenology') {
      if (!UI.phenologyUnlocked) UI.phenologyUnlocked = {};
      UI.phenologyUnlocked[entryId] = true;
      UI.phenologyUnlocked[name] = true;
      if (UI.phenologyRevokedManual) {
        delete UI.phenologyRevokedManual[entryId];
        delete UI.phenologyRevokedManual[name];
      }
      UI.phenologyPeekEntryId = '';
      UI.phenologyPeekImageId = '';
      if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
        UI.phenologyPeekFields.clear();
      }
    } else {
      if (!UI.weatherManualUnlocked) UI.weatherManualUnlocked = {};
      UI.weatherManualUnlocked[name] = { firstAt: '手动录入', region, count: 1 };
      if (UI.weatherRevokedManual) {
        delete UI.weatherRevokedManual[name];
      }
      UI.weatherPeekEntryName = '';
      UI.weatherPeekImageName = '';
      if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
        UI.weatherPeekFields.clear();
      }
    }
  }

  try {
    const memoApi = opts && opts.api && opts.api.memo;
    if (memoApi) {
      if (typeof memoApi.saveMemoNote === 'function') {
        const existingMemo = typeof memoApi.loadMemoBook === 'function' ? memoApi.loadMemoBook() : null;
        const prevNote = existingMemo && existingMemo.entries && existingMemo.entries[name]
          ? existingMemo.entries[name].note
          : '';
        memoApi.saveMemoNote(name, prevNote || '', {
          firstAt: '手动录入',
          region,
          tier
        });
      }
      if (typeof memoApi.applyMemoCodexSync === 'function') {
        memoApi.applyMemoCodexSync(true);
      }
      if (typeof memoApi.setMemoShare === 'function') {
        memoApi.setMemoShare({
          mode: 'text',
          name,
          firstAt: '手动录入',
          region,
          groupName,
          noteText
        });
      }
    }
  } catch (e) { /* ignore */ }

  return true;
}

function toggleStoryShareForUnlockedEntry(opts, payload) {
  const p = payload || {};
  const name = String(p.name || '').trim();
  if (!name || readPureChassisGuard(opts)) return false;
  try {
    const memoApi = opts && opts.api && opts.api.memo;
    if (!memoApi) return false;
    const curName = readActiveMemoShareName(opts);
    if (curName === name && typeof memoApi.clearMemoShare === 'function') {
      memoApi.clearMemoShare();
      return false;
    }
    if (typeof memoApi.setMemoShare === 'function') {
      memoApi.setMemoShare({
        mode: 'text',
        name,
        firstAt: String(p.firstAt || '图鉴收录'),
        region: String(p.region || '阿斯塔利亚'),
        groupName: String(p.groupName || '世界图鉴'),
        noteText: String(p.noteText || p.summary || '').trim().slice(0, 2400)
      });
      return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

function revokeCodexManualEntries(UI, opts, domain, targetIdOrName) {
  const dom = String(domain || 'weather');
  const target = targetIdOrName != null ? String(targetIdOrName).trim() : '';
  const revokedNames = new Set();

  if (UI) {
    if (dom === 'phenology') {
      if (!UI.phenologyRevokedManual) UI.phenologyRevokedManual = {};
      UI.phenologyPeekEntryId = '';
      UI.phenologyPeekImageId = '';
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
    } else {
      if (!UI.weatherRevokedManual) UI.weatherRevokedManual = {};
      UI.weatherPeekEntryName = '';
      UI.weatherPeekImageName = '';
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
  if (UI.codexConfirmDialog && typeof UI.codexConfirmDialog.remove === 'function') {
    UI.codexConfirmDialog.remove();
  }
  UI.codexConfirmDialog = null;
}

function openCodexConfirmDialog(UI, spec) {
  const s = spec || {};
  if (!UI || UI.codexConfirmDialog || !UI.codexModal || !UI.doc) return;
  const hostDiv = UI.doc.createElement('div');
  hostDiv.style.display = 'contents';
  hostDiv.innerHTML = renderScopedConfirmHtml(
    {
      message: s.message || '是否确认继续执行重置操作？',
      acceptLabel: s.acceptLabel || '确认重置',
      cancelLabel: s.cancelLabel || '取消'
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
  bindScopedConfirmEvents(overlay, { onAccept: s.onAccept }, {
    actionAttr: 'data-aw-creature-fragment-confirm',
    cancelValue: 'cancel',
    okValue: 'accept',
    onCancel: cancel,
    onAccept: () => {
      dismissCodexConfirmDialog(UI);
      if (typeof s.onAccept === 'function') s.onAccept();
    }
  });
  UI.codexConfirmDialog = overlay;
  UI.codexModal.appendChild(overlay);
  if (overlay.querySelector) {
    overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]')?.focus?.({ preventScroll: true });
  }
}

function renderEntryMaskDualActionsHtml(spec) {
  const s = spec || {};
  const pureChassis = Boolean(s.pureChassis);
  const extraBtnsHtml = s.extraBtnsHtml || '';
  const storyTitle = pureChassis
    ? '纯底盘模式开启中：仅可「偷偷看」，不可写入图鉴或告诉故事正文'
    : '永久记入已收录图鉴，并将本条目同步给当前回合故事正文';

  return `<div class="aw-codex-mask-actions" data-aw-codex-mask-actions="1">
    <button type="button" class="aw-chip" data-aw-codex-peek-entry="1" title="仅在当前窗口临时揭开本条目查看，不写入存档、不告诉故事正文；切走或关窗自动盖回">偷偷看（仅本次查看）</button>
    <button type="button" class="aw-chip aw-chip--story-unlock" data-aw-codex-story-unlock="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${esc(storyTitle)}">记入图鉴 / 告诉正文</button>
    ${extraBtnsHtml}
  </div>`;
}

function renderEntryPeekBannerHtml(spec) {
  const s = spec || {};
  const pureChassis = Boolean(s.pureChassis);
  const storyTitle = pureChassis
    ? '纯底盘模式开启中：仅可「偷偷看」，不可写入图鉴或告诉故事正文'
    : '转为永久解锁并把本条目告诉当前回合故事正文';

  return `<div class="aw-codex-peek-banner" data-aw-codex-peek-banner="1">
    <span><b>偷偷看模式</b> · 仅本次查看（不写记录/不发正文，切走或关窗自动恢复遮罩）</span>
    <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">
      <button type="button" class="aw-chip" data-aw-codex-rehide-entry="1" title="立即盖回本条目的探索遮罩">盖回遮罩</button>
      <button type="button" class="aw-chip aw-chip--story-unlock" data-aw-codex-story-unlock="1"${pureChassis ? ' disabled aria-disabled="true"' : ''} title="${esc(storyTitle)}">记入图鉴 / 告诉正文</button>
    </span>
  </div>`;
}

function resetAllCodexEphemeralPeeks(UI, pageStatesMap) {
  if (UI) {
    dismissCodexConfirmDialog(UI);
    UI.weatherPeekEntryName = '';
    UI.weatherPeekImageName = '';
    if (UI.weatherPeekFields && typeof UI.weatherPeekFields.clear === 'function') {
      UI.weatherPeekFields.clear();
    }
    UI.phenologyPeekEntryId = '';
    UI.phenologyPeekImageId = '';
    if (UI.phenologyPeekFields && typeof UI.phenologyPeekFields.clear === 'function') {
      UI.phenologyPeekFields.clear();
    }
    if (UI.creatureCodex) {
      UI.creatureCodex.peekEntry = '';
      UI.creatureCodex.peekImageId = '';
      if (UI.creatureCodex.peekFields && typeof UI.creatureCodex.peekFields.clear === 'function') {
        UI.creatureCodex.peekFields.clear();
      }
      UI.creatureCodex.lightbox = null;
    }
    if (UI.doc) {
      closeAwImageLightbox(UI.doc);
    }
  }
  if (pageStatesMap && typeof pageStatesMap.forEach === 'function') {
    pageStatesMap.forEach(st => {
      if (st && typeof st === 'object') {
        st.peekEntryId = '';
        st.peekImageEntryId = '';
        if (st.peekFields && typeof st.peekFields.clear === 'function') {
          st.peekFields.clear();
        }
      }
    });
  }
}

module.exports = {
  cleanIllustrationUrl,
  openAwImageLightbox,
  closeAwImageLightbox,
  renderCodexIllustrationHtml,
  bindCodexIllustrationEvents,
  readPureChassisGuard,
  readActiveMemoShareName,
  unlockAndShareCodexEntry,
  revokeCodexManualEntries,
  openCodexConfirmDialog,
  dismissCodexConfirmDialog,
  toggleStoryShareForUnlockedEntry,
  renderEntryMaskDualActionsHtml,
  renderEntryPeekBannerHtml,
  resetAllCodexEphemeralPeeks,
  renderScopedConfirmHtml,
  bindScopedConfirmEvents
};
