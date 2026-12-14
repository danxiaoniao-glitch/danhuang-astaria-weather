const { esc, isCovenantSignedForCurrentVersion } = require('../host/domUtils');
const { COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('../../catalog/authoringCatalog');

function createStudioCovenantHelper(deps) {
  const d = deps || {};
  const getUI = () => (typeof d.getUI === 'function' ? d.getUI() : d.UI) || {};
  const getCtx = () => (typeof d.getCtx === 'function' ? d.getCtx() : d) || {};
  const getAuthoringMeta = () => (typeof d.getAuthoringMeta === 'function' ? d.getAuthoringMeta() : { COVENANT_CLAUSES }) || {};
  const triggerRender = typeof d.triggerRender === 'function' ? d.triggerRender : () => {};

  const currentVersion = () => String(getCtx().opts?.api?.cdn?.getVersionInfo?.().scriptVersion || getCtx().opts?.scriptVersion || '');

  function playCurtainReveal(cm, onDone) {
    const UI = getUI();
    const doc = UI.doc || (cm && cm.ownerDocument);
    if (!cm || !doc) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const prev = cm.querySelector('.aw-curtain-stage');
    if (prev && typeof prev.remove === 'function') prev.remove();

    const stage = doc.createElement('div');
    stage.setAttribute('class', 'aw-curtain-stage');
    stage.innerHTML = `
      <div class="aw-curtain-panel aw-curtain-left"></div>
      <div class="aw-curtain-panel aw-curtain-right"></div>
      <div class="aw-curtain-msg">
        <div>“${esc(AUTHOR_DEDICATION.line1)}”<br>“${esc(AUTHOR_DEDICATION.line2)}”</div>
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派 & 鼠鼠剧终')}</div>
        <div class="aw-curtain-skip" data-aw-curtain-skip="1">轻点此处即可步入舞台 ✦</div>
      </div>
    `;
    cm.appendChild(stage);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stage.style.opacity = '0';
      setTimeout(() => {
        if (typeof stage.remove === 'function') stage.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    };

    setTimeout(() => {
      if (stage.classList && typeof stage.classList.add === 'function') {
        stage.classList.add('aw-curtain-stage--open');
      } else {
        stage.className = 'aw-curtain-stage aw-curtain-stage--open';
      }
    }, 30);

    stage.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      finish();
    };
  }

  function renderCovenantSubview(modalOrShell, maybeShell) {
    const modal = maybeShell ? modalOrShell : (getUI().codexModal || null);
    const shell = maybeShell || modalOrShell;
    if (!shell) return;
    const UI = getUI();
    const c = getCtx();
    if (shell.bodyDiv.getAttribute('class') !== 'aw-covenant-wrap') {
      shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    }
    const clauses = Array.isArray(getAuthoringMeta().COVENANT_CLAUSES) ? getAuthoringMeta().COVENANT_CLAUSES : [];
    const signedForVer = typeof isCovenantSignedForCurrentVersion === 'function'
      ? isCovenantSignedForCurrentVersion(UI)
      : Boolean(UI.covenantSigned && (!UI.covenantSignedVersion || UI.covenantSignedVersion === currentVersion()));
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => signedForVer);
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">《阿斯塔利亚 · 世界共创公约》</div>
      <div class="aw-covenant-sub">联合创作者：<b>蛋黄鸟派 &amp; 鼠鼠剧终</b> ｜ 在推开通用制作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我们的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((clause, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause${ck ? ' aw-cov-clause--on' : ''}" data-aw-cov-clause="${idx}">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:calc(11.5px * var(--aw-font-scale, 1))">${idx + 1}. ${esc(clause.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.45;font-size:calc(10.8px * var(--aw-font-scale, 1))">${esc(clause.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${signedForVer ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    if (shell.bodyDiv._awCovHtml === html && shell.bodyDiv.querySelector('.aw-covenant-scroll')) {
      return;
    }
    shell.bodyDiv._awCovHtml = html;
    shell.bodyDiv.innerHTML = html;

    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    const syncCovenantCheckStateInPlace = () => {
      const nextAllChecked = clauses.length > 0 && UI._covChecks.every(Boolean);
      shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(chkEl => {
        const idx = Number(chkEl.getAttribute('data-aw-cov-chk'));
        if (!isFinite(idx)) return;
        const isOn = Boolean(UI._covChecks[idx]);
        chkEl.checked = isOn;
        if (isOn) chkEl.setAttribute('checked', 'checked');
        else if (chkEl.removeAttribute) chkEl.removeAttribute('checked');
        const lbl = shell.bodyDiv.querySelector(`[data-aw-cov-clause="${idx}"]`);
        if (lbl) {
          lbl.setAttribute('class', `aw-cov-clause${isOn ? ' aw-cov-clause--on' : ''}`);
        }
      });
      if (signBtn) {
        signBtn.disabled = !nextAllChecked;
        if (nextAllChecked) {
          if (signBtn.removeAttribute) signBtn.removeAttribute('disabled');
        } else {
          signBtn.setAttribute('disabled', 'disabled');
        }
        signBtn.setAttribute('class', `aw-btn aw-btn--active ${nextAllChecked ? '' : 'aw-btn--disabled'}`);
      }
      shell.bodyDiv._awCovHtml = shell.bodyDiv.innerHTML;
    };

    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          syncCovenantCheckStateInPlace();
        }
      };
    });

    const cancelBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="cancel"]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        triggerRender(true);
      };
    }

    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
        UI.covenantSignedVersion = currentVersion();
        if (typeof c.savePrefs === 'function') c.savePrefs();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        playCurtainReveal(modal || UI.codexModal, () => {
          if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
            c.pageRegistry.pushSubview('devStudio');
          } else {
            UI.codexDevOpen = true;
          }
          triggerRender(true);
        });
      };
    }
  }

  return {
    playCurtainReveal,
    renderCovenantSubview,
    renderCovenantPane: renderCovenantSubview
  };
}

module.exports = {
  createStudioCovenantHelper
};
