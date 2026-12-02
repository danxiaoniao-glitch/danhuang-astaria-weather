const { esc } = require('../host/domUtils');

const STUDIO_CODEX_THEMES = [
  ['journal', '手札'],
  ['parchment', '卷轴'],
  ['archive', '星穹'],
  ['minimal', '纯文']
];

function studioClampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function parseStudioYamlFields(text) {
  const out = {};
  const lines = String(text || '').replace(/<%#[\s\S]*?%>/g, '').split(/\r?\n/);
  let curSection = '';
  let curFieldKey = '';
  const nested = {};
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const m4 = /^    ([^:\s：][^:：]*)\s*[:：]\s*(.*)$/.exec(raw);
    if (m4 && curSection) {
      nested[curSection].push({ name: m4[1].trim(), desc: m4[2].trim() });
      continue;
    }
    const m2 = /^(?:  )?([^:\s：][^:：]{0,24})\s*[:：]\s*(.*)$/.exec(raw);
    if (m2) {
      const isIndented = raw.startsWith('  ');
      const k = m2[1].trim();
      const v = m2[2].trim();
      if (v) {
        out[k] = v.replace(/^["“]|["”]$/g, '');
        curFieldKey = k;
        curSection = '';
      } else if (isIndented || k === '能力' || k === '材料价值') {
        curSection = k;
        curFieldKey = '';
        nested[curSection] = [];
      } else {
        curSection = '';
        curFieldKey = '';
      }
      continue;
    }
    if (curFieldKey && !curSection) {
      const cont = raw.trim().replace(/^["“]|["”]$/g, '');
      out[curFieldKey] = out[curFieldKey] ? `${out[curFieldKey]}\n${cont}` : cont;
    }
  }
  return { fields: out, nested };
}

function triggerStudioJsonDownload(UI, host, filename, jsonStr) {
  const doc = (UI && UI.doc) || (typeof document !== 'undefined' ? document : null);
  const win = (doc && doc.defaultView) || host || (typeof globalThis !== 'undefined' ? globalThis : null);
  try {
    if (!doc || !win || typeof Blob === 'undefined' || !win.URL || typeof win.URL.createObjectURL !== 'function') return false;
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = win.URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
    if (doc.body && typeof doc.body.appendChild === 'function') {
      doc.body.appendChild(a);
      if (typeof a.click === 'function') a.click();
      if (typeof a.remove === 'function') a.remove();
    }
    setTimeout(() => {
      try { win.URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }, 1000);
    return true;
  } catch (e) {
    return false;
  }
}

function renderStudioExportedJsonBlock(UI) {
  if (!UI || !UI.devLastExportedJson) return '';
  return `<div class="aw-dev-export-box">
    <div class="aw-sec-label">最近导出的标准世界书 JSON</div>
    <textarea class="aw-dev-ta aw-dev-json-ta" readonly data-aw-dev-exported-json="1">${esc(UI.devLastExportedJson)}</textarea>
  </div>`;
}

function renderStudioWorldbookSection(form, rawBooks) {
  const books = (Array.isArray(rawBooks) ? rawBooks : []).filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));
  let fh = `<div class="aw-dev-row"><label>目标世界书（自由选择已有或新建，不绑定角色/对话）</label>
    <div class="aw-chip-row">
      <button type="button" class="aw-chip ${form.bookMode === 'existing' ? 'aw-chip--on' : ''}" data-aw-dev="mode-existing" data-aw-dev-book-mode="existing">选择已有世界书</button>
      <button type="button" class="aw-chip ${form.bookMode === 'new' ? 'aw-chip--on' : ''}" data-aw-dev="mode-new" data-aw-dev-book-mode="new">+ 新建世界书</button>
    </div>`;
  if (form.bookMode === 'new') {
    fh += `<input type="text" class="aw-dev-inp" placeholder="输入新世界书名称…" value="${esc(form.newBookName || '')}" data-aw-dev-inp="newBookName">`;
  } else {
    fh += '<select class="aw-dev-sel" data-aw-dev-sel="targetBook">';
    if (!books.length) fh += '<option value="">(暂未发现已有世界书，可切到新建)</option>';
    books.forEach(b => { fh += `<option value="${esc(b)}" ${form.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
    fh += '</select>';
  }
  fh += `<label style="display:flex;align-items:center;gap:5px;font-weight:500;cursor:pointer"><input type="checkbox" ${form.bindGlobal ? 'checked' : ''} data-aw-dev="bind-global"> 保存后顺便挂载为全局启用（不勾则仅静默写入书库）</label></div>`;
  return fh;
}

function bindStudioWorldbookEvents(formDiv, form, onModeChange) {
  if (!formDiv || !form) return;
  formDiv.querySelectorAll('[data-aw-dev="mode-existing"],[data-aw-dev="mode-new"]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      form.bookMode = btn.getAttribute('data-aw-dev') === 'mode-new' ? 'new' : 'existing';
      if (typeof onModeChange === 'function') onModeChange();
    };
  });
  const bgChk = formDiv.querySelector('[data-aw-dev="bind-global"]');
  if (bgChk) {
    bgChk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      form.bindGlobal = Boolean(bgChk.checked);
    };
  }
  const nbInp = formDiv.querySelector('[data-aw-dev-inp="newBookName"]');
  if (nbInp) {
    nbInp.oninput = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      form.newBookName = nbInp.value || '';
    };
  }
  const tbSel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
  if (tbSel) {
    tbSel.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      form.targetBook = tbSel.value || '';
    };
  }
}

module.exports = {
  STUDIO_CODEX_THEMES,
  studioClampNum,
  parseStudioYamlFields,
  triggerStudioJsonDownload,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents
};
