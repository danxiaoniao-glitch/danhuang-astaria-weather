const { esc } = require('../host/domUtils');

function sfUnit_normOptions(options) {
  if (!Array.isArray(options)) return [];
  return options.map(opt => {
    if (opt && typeof opt === 'object' && !Array.isArray(opt)) {
      const val = opt.value != null ? String(opt.value) : String(opt.id != null ? opt.id : '');
      return { value: val, label: String(opt.label != null ? opt.label : val) };
    }
    if (Array.isArray(opt)) {
      return { value: String(opt[0] != null ? opt[0] : ''), label: String(opt[1] != null ? opt[1] : opt[0] || '') };
    }
    const s = String(opt != null ? opt : '');
    return { value: s, label: s };
  });
}

function sfUnit_normArray(val) {
  if (Array.isArray(val)) return val.map(v => String(v)).filter(Boolean);
  if (typeof val === 'string' && val.trim()) {
    return val.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

function sfUnit_normRangePair(val, field) {
  if (Array.isArray(val) && val.length >= 2) {
    return [val[0] === '' || val[0] == null ? '' : Number(val[0]), val[1] === '' || val[1] == null ? '' : Number(val[1])];
  }
  if (val && typeof val === 'object') {
    const lo = val.min != null ? Number(val.min) : (field && field.min != null ? Number(field.min) : '');
    const hi = val.max != null ? Number(val.max) : (field && field.max != null ? Number(field.max) : '');
    return [lo, hi];
  }
  const defMin = field && field.min != null ? Number(field.min) : 0;
  const defMax = field && field.max != null ? Number(field.max) : 100;
  return [defMin, defMax];
}

function sfUnit_renderField(field, values) {
  if (!field || !field.key) return '';
  const key = String(field.key);
  const type = String(field.type || 'text').toLowerCase();
  const label = String(field.label || key);
  const rawVal = values && Object.prototype.hasOwnProperty.call(values, key) ? values[key] : field.default;
  const reqMark = field.required ? '<span class="aw-sf-req" aria-hidden="true">*</span>' : '';
  const hintHtml = field.hint || field.description
    ? `<div class="aw-note-muted aw-sf-hint">${esc(field.hint || field.description)}</div>`
    : '';
  const phAttr = field.placeholder ? ` placeholder="${esc(field.placeholder)}"` : '';
  const reqAttr = field.required ? ' required' : '';
  const minAttr = field.min != null ? ` min="${esc(field.min)}"` : '';
  const maxAttr = field.max != null ? ` max="${esc(field.max)}"` : '';
  const stepAttr = field.step != null ? ` step="${esc(field.step)}"` : '';

  if (type === 'toggle' || type === 'boolean') {
    const checked = Boolean(rawVal);
    return `<div class="aw-sf-row aw-sf-row--toggle" data-aw-sf-row="${esc(key)}">
      <label class="aw-dev-check"><input type="checkbox" data-aw-sf-field="${esc(key)}"${checked ? ' checked' : ''}/> ${esc(label)}${reqMark}</label>
      ${hintHtml}
    </div>`;
  }

  let controlHtml = '';
  if (type === 'textarea') {
    const rows = Number.isFinite(Number(field.rows)) ? Math.max(1, Number(field.rows)) : 2;
    controlHtml = `<textarea class="aw-dev-textarea" data-aw-sf-field="${esc(key)}" rows="${rows}"${phAttr}${reqAttr}>${esc(rawVal != null ? String(rawVal) : '')}</textarea>`;
  } else if (type === 'number') {
    const numStr = rawVal != null && rawVal !== '' && Number.isFinite(Number(rawVal)) ? String(rawVal) : '';
    controlHtml = `<input type="number" class="aw-dev-input" data-aw-sf-field="${esc(key)}" value="${esc(numStr)}"${minAttr}${maxAttr}${stepAttr}${phAttr}${reqAttr}/>`;
  } else if (type === 'select') {
    const opts = sfUnit_normOptions(field.options);
    const cur = rawVal != null ? String(rawVal) : '';
    const optsHtml = opts.map(o =>
      `<option value="${esc(o.value)}"${o.value === cur ? ' selected' : ''}>${esc(o.label)}</option>`
    ).join('');
    controlHtml = `<select class="aw-dev-select" data-aw-sf-field="${esc(key)}"${reqAttr}>${optsHtml}</select>`;
  } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags') {
    const opts = sfUnit_normOptions(field.options);
    const selectedSet = new Set(sfUnit_normArray(rawVal));
    if (opts.length) {
      const chipsHtml = opts.map(o => {
        const active = selectedSet.has(o.value);
        return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-chip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}">${esc(o.label)}</button>`;
      }).join('');
      controlHtml = `<div class="aw-sf-chips" data-aw-sf-chips="${esc(key)}">${chipsHtml}</div>`;
    } else {
      controlHtml = `<input type="text" class="aw-dev-input" data-aw-sf-field="${esc(key)}" data-aw-sf-tags="1" value="${esc(Array.from(selectedSet).join(', '))}"${phAttr || ' placeholder="以逗号分隔多个标签"'}${reqAttr}/>`;
    }
  } else if (type === 'range-pair') {
    const [lo, hi] = sfUnit_normRangePair(rawVal, field);
    controlHtml = `<div class="aw-sf-range-pair" data-aw-sf-range="${esc(key)}">
      <input type="number" class="aw-dev-input" data-aw-sf-range-min="${esc(key)}" value="${esc(lo === '' ? '' : String(lo))}"${minAttr}${maxAttr}${stepAttr} aria-label="${esc(label)} 最小值"/>
      <span class="aw-sf-range-sep">~</span>
      <input type="number" class="aw-dev-input" data-aw-sf-range-max="${esc(key)}" value="${esc(hi === '' ? '' : String(hi))}"${minAttr}${maxAttr}${stepAttr} aria-label="${esc(label)} 最大值"/>
    </div>`;
  } else {
    const urlAttr = type === 'image-url' ? ' data-aw-sf-kind="image-url"' : '';
    controlHtml = `<input type="text" class="aw-dev-input" data-aw-sf-field="${esc(key)}"${urlAttr} value="${esc(rawVal != null ? String(rawVal) : '')}"${phAttr}${reqAttr}/>`;
  }

  return `<div class="aw-sf-row" data-aw-sf-row="${esc(key)}">
    <label class="aw-sf-label">${esc(label)}${reqMark}</label>
    ${controlHtml}
    ${hintHtml}
  </div>`;
}

function renderSchemaFormHtml(schemaFields, values = {}, opts = {}) {
  const fields = Array.isArray(schemaFields) ? schemaFields.filter(Boolean) : [];
  const vals = values && typeof values === 'object' ? values : {};
  const extraClass = opts && opts.className ? ` ${esc(opts.className)}` : '';
  const extraAttrs = opts && opts.attrs ? ` ${opts.attrs}` : '';
  const inner = fields.length
    ? fields.map(f => sfUnit_renderField(f, vals)).join('')
    : `<div class="aw-note-muted">${esc((opts && opts.emptyText) || '暂无可编辑字段。')}</div>`;
  return `<div class="aw-schema-form${extraClass}" data-aw-schema-form="1"${extraAttrs}>${inner}</div>`;
}

function extractSchemaFormValues(containerEl, schemaFields, baseValues = {}) {
  const out = Object.assign({}, baseValues && typeof baseValues === 'object' ? baseValues : {});
  const fields = Array.isArray(schemaFields) ? schemaFields.filter(Boolean) : [];
  if (!containerEl || typeof containerEl.querySelector !== 'function') return out;

  for (const field of fields) {
    if (!field || !field.key) continue;
    const key = String(field.key);
    const type = String(field.type || 'text').toLowerCase();

    if (type === 'toggle' || type === 'boolean') {
      const cb = containerEl.querySelector(`[data-aw-sf-field="${key}"]`);
      if (cb) out[key] = Boolean(cb.checked);
    } else if (type === 'number') {
      const inp = containerEl.querySelector(`[data-aw-sf-field="${key}"]`);
      if (inp) {
        const raw = String(inp.value != null ? inp.value : '').trim();
        out[key] = raw === '' ? '' : Number(raw);
      }
    } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags') {
      const chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`) : [];
      if (chips && chips.length) {
        const picked = [];
        chips.forEach(btn => {
          const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
            || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
          if (isOn) {
            const v = btn.getAttribute('data-aw-sf-val');
            if (v != null && v !== '') picked.push(v);
          }
        });
        out[key] = picked;
      } else {
        const inp = containerEl.querySelector(`[data-aw-sf-field="${key}"]`);
        if (inp) out[key] = sfUnit_normArray(inp.value);
      }
    } else if (type === 'range-pair') {
      const minEl = containerEl.querySelector(`[data-aw-sf-range-min="${key}"]`);
      const maxEl = containerEl.querySelector(`[data-aw-sf-range-max="${key}"]`);
      const prev = sfUnit_normRangePair(out[key], field);
      const lo = minEl ? (String(minEl.value).trim() === '' ? '' : Number(minEl.value)) : prev[0];
      const hi = maxEl ? (String(maxEl.value).trim() === '' ? '' : Number(maxEl.value)) : prev[1];
      out[key] = [lo, hi];
    } else {
      const el = containerEl.querySelector(`[data-aw-sf-field="${key}"]`);
      if (el) out[key] = el.value != null ? String(el.value) : '';
    }
  }
  return out;
}

function bindSchemaFormEvents(containerEl, schemaFields, values, onChange) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;
  const fields = Array.isArray(schemaFields) ? schemaFields.filter(Boolean) : [];
  const target = values && typeof values === 'object' ? values : {};
  const emit = changedKey => {
    const next = extractSchemaFormValues(containerEl, fields, target);
    Object.assign(target, next);
    if (typeof onChange === 'function') onChange(target, changedKey);
  };

  containerEl.querySelectorAll('[data-aw-sf-field]').forEach(el => {
    const key = el.getAttribute('data-aw-sf-field') || '';
    const isCheckOrSelect = el.tagName === 'SELECT' || el.type === 'checkbox';
    if (isCheckOrSelect) {
      el.onchange = () => emit(key);
    } else {
      el.oninput = () => emit(key);
      el.onchange = () => emit(key);
    }
  });

  containerEl.querySelectorAll('[data-aw-sf-range-min], [data-aw-sf-range-max]').forEach(el => {
    const key = el.getAttribute('data-aw-sf-range-min') || el.getAttribute('data-aw-sf-range-max') || '';
    el.oninput = () => emit(key);
    el.onchange = () => emit(key);
  });

  containerEl.querySelectorAll('[data-aw-sf-chip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-chip') || '';
      const isOn = btn.classList
        ? btn.classList.toggle('aw-chip--on')
        : btn.getAttribute('aria-pressed') !== 'true';
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        if (!btn.classList) btn.setAttribute('class', isOn ? 'aw-chip aw-chip--on' : 'aw-chip');
      }
      emit(key);
    };
  });
}

function validateSchemaForm(schemaFields, values) {
  const fields = Array.isArray(schemaFields) ? schemaFields.filter(Boolean) : [];
  const vals = values && typeof values === 'object' ? values : {};
  const issues = [];

  for (const field of fields) {
    if (!field || !field.key) continue;
    const key = String(field.key);
    const label = String(field.label || key);
    const type = String(field.type || 'text').toLowerCase();
    const val = vals[key];

    if (field.required) {
      const empty = type === 'toggle' || type === 'boolean'
        ? false
        : (type === 'multiselect' || type === 'multi-chips' || type === 'tags'
          ? sfUnit_normArray(val).length === 0
          : (type === 'range-pair'
            ? (!Array.isArray(val) || val[0] === '' || val[0] == null || val[1] === '' || val[1] == null)
            : (val == null || String(val).trim() === '')));
      if (empty) {
        issues.push({ field: key, level: 'error', message: `「${label}」为必填项` });
        continue;
      }
    }

    if (type === 'number' && val !== '' && val != null) {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        issues.push({ field: key, level: 'error', message: `「${label}」必须是有效数字` });
      } else {
        if (field.min != null && n < Number(field.min)) {
          issues.push({ field: key, level: 'error', message: `「${label}」不能小于 ${field.min}` });
        }
        if (field.max != null && n > Number(field.max)) {
          issues.push({ field: key, level: 'error', message: `「${label}」不能大于 ${field.max}` });
        }
      }
    } else if (type === 'range-pair' && Array.isArray(val)) {
      const lo = val[0] === '' || val[0] == null ? null : Number(val[0]);
      const hi = val[1] === '' || val[1] == null ? null : Number(val[1]);
      if (lo != null && !Number.isFinite(lo)) {
        issues.push({ field: key, level: 'error', message: `「${label}」下限必须是有效数字` });
      }
      if (hi != null && !Number.isFinite(hi)) {
        issues.push({ field: key, level: 'error', message: `「${label}」上限必须是有效数字` });
      }
      if (lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi) && lo > hi) {
        issues.push({ field: key, level: 'error', message: `「${label}」下限不能大于上限` });
      }
      if (lo != null && field.min != null && lo < Number(field.min)) {
        issues.push({ field: key, level: 'warn', message: `「${label}」下限低于建议最小值 ${field.min}` });
      }
      if (hi != null && field.max != null && hi > Number(field.max)) {
        issues.push({ field: key, level: 'warn', message: `「${label}」上限高于建议最大值 ${field.max}` });
      }
    } else if (type === 'image-url' && val && !/^https?:\/\//i.test(String(val).trim())) {
      issues.push({ field: key, level: 'warn', message: `「${label}」建议使用 http:// 或 https:// 直链` });
    }
  }
  return issues;
}

const SchemaFormUnit = Object.freeze({
  renderSchemaFormHtml,
  extractSchemaFormValues,
  bindSchemaFormEvents,
  validateSchemaForm
});

module.exports = {
  renderSchemaFormHtml,
  extractSchemaFormValues,
  bindSchemaFormEvents,
  validateSchemaForm,
  SchemaFormUnit
};
