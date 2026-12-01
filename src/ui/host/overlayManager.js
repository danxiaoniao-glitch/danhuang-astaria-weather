// Standalone HD image lightbox & scoped modal confirm overlay primitives.

const { esc } = require('./domUtils');

function ensureLightboxFallbackStyles(doc) {
  if (!doc) return;
  if (doc.getElementById('__astaria_text_float_css__') || doc.getElementById('__aw_lightbox_css__')) return;
  const st = doc.createElement('style');
  st.id = '__aw_lightbox_css__';
  st.textContent = `
    #__aw_lightbox__ {
      position: fixed; inset: 0; z-index: 99998;
      display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px;
      padding: 18px;
      background: rgba(8, 10, 18, 0.80);
      backdrop-filter: blur(5px);
      font-family: var(--aw-chat-font, var(--mainFontFamily, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif));
      pointer-events: auto;
    }
    .aw-lb-card {
      position: relative; max-width: min(92vw, 880px); max-height: 88vh;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      padding: 10px; border-radius: 12px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: var(--theme-window-bg, var(--theme-card-bg, rgba(24, 22, 20, 0.94)));
      color: var(--theme-text-primary, #f5efe4);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    }
    .aw-lb-img {
      max-width: 100%; max-height: 76vh; object-fit: contain; border-radius: 8px; display: block;
    }
    .aw-lb-cap {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
      font-size: 12px; font-weight: 700; padding: 2px 4px;
    }
    .aw-lb-close {
      padding: 3px 9px; border-radius: 6px; cursor: pointer; font-size: 11.5px;
      border: 1px solid var(--theme-card-border, rgba(214, 178, 114, 0.45));
      background: transparent; color: var(--theme-text-primary, #f5efe4);
    }
  `;
  (doc.head || doc.documentElement).appendChild(st);
}

function openAwImageLightbox(doc, src, title, subtitle) {
  if (!doc || !src) return null;
  ensureLightboxFallbackStyles(doc);
  let lb = doc.getElementById('__aw_lightbox__');
  if (!lb) {
    lb = doc.createElement('div');
    lb.id = '__aw_lightbox__';
    (doc.body || doc.documentElement).appendChild(lb);
  }
  lb.removeAttribute?.('data-aw-creature-lightbox');
  lb.innerHTML = `<div class="aw-lb-card" data-aw-lb-card="1">
    <img class="aw-lb-img" src="${esc(src)}" alt="${esc(title || '天象配图')}">
    <div class="aw-lb-cap">
      <span>${esc(title || '')}${subtitle ? ` · <span style="opacity:0.75;font-weight:500">${esc(subtitle)}</span>` : ''}</span>
      <button type="button" class="aw-lb-close" data-aw-lb-close="1">关闭 ✕</button>
    </div>
  </div>`;
  lb.style.display = 'flex';

  const close = () => {
    lb.style.display = 'none';
    lb.innerHTML = '';
  };
  lb.onclick = ev => {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const tgt = ev && ev.target;
    if (tgt === lb || (tgt && tgt.getAttribute && tgt.getAttribute('data-aw-lb-close'))) {
      close();
    }
  };
  const img = lb.querySelector('.aw-lb-img');
  if (img) {
    img.onerror = () => {
      close();
    };
  }
  const btn = lb.querySelector('[data-aw-lb-close]');
  if (btn) {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      close();
    };
  }
  const card = lb.querySelector('[data-aw-lb-card]');
  if (card) {
    card.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
    };
  }
  return lb;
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

module.exports = {
  openAwImageLightbox,
  renderScopedConfirmHtml,
  bindScopedConfirmEvents
};
