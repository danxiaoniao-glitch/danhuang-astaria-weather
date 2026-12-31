const { esc } = require('../host/domUtils');

const xsmInspectorStages = [
  ['In', '宿主输入与世界书'],
  ['Decide', '环境修正与候选抽选'],
  ['Out', '注入槽与蓝灯回执']
];
const xsmInspectorViews = new WeakMap();

// The inspector is already a public projection. Never fall back to a raw audit,
// catalog, host snapshot or error message, even when the floor is invalidated.
function xsmInspectorText(value) {
  return typeof value === 'string' && value.trim() && !/[<>\x00-\x1f]|:\/\/|\b(?:data|javascript):/i.test(value);
}

function xsmInspectorMarkup(dto) {
  if (!Array.isArray(dto?.sections)) return '';
  return xsmInspectorStages.map(([stage, caption]) => {
    const parts = [];
    for (const section of dto.sections) {
      if (section?.stage !== stage || !xsmInspectorText(section.title) || !Array.isArray(section.rows)) continue;
      const rows = section.rows.map(row => {
        if (!xsmInspectorText(row?.label) || !xsmInspectorText(row.value)) return '';
        return `<div><dt>${esc(row.label)}</dt><dd>${esc(row.value)}</dd></div>`;
      }).join('');
      if (!rows) continue;
      const open = stage === 'In' && !parts.length ? ' open' : '';
      parts.push(`<details data-aw-xsm-section="1"${open}><summary>${esc(section.title)}</summary><dl>${rows}</dl></details>`);
    }
    if (!parts.length) return '';
    return `<details data-aw-xsm-stage="${stage}"${stage === 'In' ? ' open' : ''}>
      <summary><b>${stage}</b><span>${caption}</span><small>${parts.length} 节</small></summary>
      ${parts.join('')}
    </details>`;
  }).join('');
}

// Sections can disappear or move when a domain goes silent. Key by stage and
// public heading, not position; keep the keys out of attributes and storage.
function xsmInspectorFoldKey(fold) {
  return fold.getAttribute('data-aw-xsm-stage') ||
    `${fold.parentElement.getAttribute('data-aw-xsm-stage')}:${fold.querySelector('summary').textContent}`;
}

function renderXsmInspector(ctx, shell) {
  const body = shell?.bodyDiv;
  if (!body) return false;
  let dto = null;
  try {
    const view = ctx.opts?.api?.debug?.getSystemInspector?.();
    if (view && Object.isFrozen(view)) dto = view;
  } catch { /* No public projection available. */ }

  let root = body.firstElementChild;
  const previous = root && xsmInspectorViews.get(root);
  if (previous && previous.dto === dto) return true;
  const markup = xsmInspectorMarkup(dto);
  const expanded = previous?.expanded || new Map();
  if (!previous) {
    root = body.ownerDocument.createElement('section');
    root.className = 'aw-xsm-inspector';
    root.setAttribute('data-aw-xsm-inspector', '1');
    root.setAttribute('aria-label', 'XSM 系统展示');
    root.tabIndex = 0;
  }
  if (previous?.markup === markup) {
    previous.dto = dto;
    return true;
  }

  const top = previous?.appliedTop === root.scrollTop ? previous.top : root.scrollTop;
  const active = body.ownerDocument.activeElement;
  let focused;
  for (const fold of root.querySelectorAll('details')) {
    const key = xsmInspectorFoldKey(fold);
    expanded.set(key, fold.open);
    if (active === fold.querySelector('summary')) focused = key;
  }
  root.innerHTML = `<div class="aw-xsm-heading"><strong>XSM 系统</strong><span>本轮数据 · 只读</span></div>
    ${markup || '<div role="status">本轮系统数据暂不可用。</div>'}`;
  for (const fold of root.querySelectorAll('details')) {
    const key = xsmInspectorFoldKey(fold);
    if (expanded.has(key)) fold.open = expanded.get(key);
    if (key === focused) fold.querySelector('summary').focus({ preventScroll: true });
  }
  if (!previous) {
    body.replaceChildren(root);
    body.removeAttribute('data-aw-rendered-domain');
  }
  root.scrollTop = top;
  xsmInspectorViews.set(root, { dto, markup, expanded, top, appliedTop: root.scrollTop });
  return true;
}

module.exports = { renderXsmInspector };
