const { esc } = require('../host/domUtils');
const { AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP } = require('../../devEditor');

function createStudioCovenantHelper(deps) {
  const { getUI, getCtx, getAuthoringMeta, triggerRender } = deps;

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
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派')}</div>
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
    shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    const clauses = Array.isArray(getAuthoringMeta().COVENANT_CLAUSES) ? getAuthoringMeta().COVENANT_CLAUSES : [];
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => Boolean(UI.covenantSigned));
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">📜 《阿斯塔利亚 · 天象共创公约》</div>
      <div class="aw-covenant-sub">原作者 / 共创发起：<b>蛋黄鸟派</b> ｜ 在推开通用制作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((clause, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:12px">${idx + 1}. ${esc(clause.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.55">${esc(clause.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${UI.covenantSigned ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    shell.bodyDiv.innerHTML = html;
    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          renderCovenantSubview(modalOrShell, maybeShell);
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

    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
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
    renderCovenantSubview
  };
}

module.exports = {
  createStudioCovenantHelper
};
