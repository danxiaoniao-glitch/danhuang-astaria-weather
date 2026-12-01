const { esc } = require('../host/domUtils');

function sfUnit_getByPath(obj, path) {
  if (!obj || !path) return undefined;
  const parts = String(path).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

function sfUnit_setByPath(obj, path, value) {
  if (!obj || !path) return;
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function sfUnit_hasByPath(obj, path) {
  if (!obj || !path) return false;
  const parts = String(path).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) return false;
    cur = cur[p];
  }
  return true;
}

function sfUnit_flattenLeafFields(schemaFields, out = []) {
  if (!Array.isArray(schemaFields)) return out;
  for (const f of schemaFields) {
    if (!f) continue;
    const t = String(f.type || 'text').toLowerCase();
    if (t === 'grid' || t === 'details-group' || t === 'rule-box') {
      sfUnit_flattenLeafFields(f.fields || [], out);
    } else {
      out.push(f);
    }
  }
  return out;
}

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

function sfUnit_setChipState(btn, isOn) {
  if (!btn) return;
  const cls = isOn ? 'aw-chip aw-chip--on' : 'aw-chip';
  btn.className = cls;
  if (typeof btn.setAttribute === 'function') {
    btn.setAttribute('class', cls);
    btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
  }
}

function sfUnit_renderField(field, values) {
  if (!field) return '';
  const type = String(field.type || 'text').toLowerCase();

  if (type === 'grid') {
    const cols = field.columns || `repeat(${(field.fields || []).length || 2}, 1fr)`;
    const inner = (field.fields || []).map(sub => sfUnit_renderField(sub, values)).join('');
    return `<div style="display:grid;grid-template-columns:${esc(cols)};gap:6px">${inner}</div>`;
  }

  if (type === 'details-group' || type === 'rule-box') {
    const inner = (field.fields || []).map(sub => sfUnit_renderField(sub, values)).join('');
    const bodyCls = field.bodyClass ? ` ${esc(field.bodyClass)}` : '';
    if (type === 'rule-box' || field.collapsible === false) {
      return `<div class="aw-dev-rule-box">
        ${field.summary ? `<div class="aw-sec-label">${esc(field.summary)}</div>` : ''}
        <div class="${bodyCls ? bodyCls.trim() : 'aw-dev-rule-body'}">${inner}</div>
      </div>`;
    }
    return `<details class="aw-dev-rule-box"${field.open ? ' open' : ''}>
      <summary>${esc(field.summary || field.label || '')}</summary>
      <div class="aw-dev-rule-body${bodyCls}">${inner}</div>
    </details>`;
  }

  if (type === 'checkbox-group') {
    const items = Array.isArray(field.items) ? field.items : [];
    const boxesHtml = items.map(it => {
      const checked = Boolean(sfUnit_getByPath(values, it.key));
      const extra = it.extraAttrs ? ` ${it.extraAttrs}` : '';
      return `<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" data-aw-sf-chkitem="${esc(it.key)}"${checked ? ' checked' : ''}${extra}> ${esc(it.label || it.key)}</label>`;
    }).join('');
    return `<div class="aw-chip-row" style="margin-top:4px;gap:10px">${boxesHtml}</div>`;
  }

  if (type === 'slider-range') {
    const lo = Number(sfUnit_getByPath(values, field.minKey));
    const hi = Number(sfUnit_getByPath(values, field.maxKey));
    const defMin = field.min != null ? Number(field.min) : 0;
    const defMax = field.max != null ? Number(field.max) : 100;
    const vMin = Number.isFinite(lo) ? lo : defMin;
    const vMax = Number.isFinite(hi) ? hi : defMax;
    const unit = field.unit || '';
    const minExtra = field.minAttrs ? ` ${field.minAttrs}` : '';
    const maxExtra = field.maxAttrs ? ` ${field.maxAttrs}` : '';
    const rangeKey = String(field.key || `${field.minKey}_${field.maxKey}`);
    let labelCell = `<span data-aw-sf-srlbl="${esc(rangeKey)}">${esc(field.label)} [${vMin}${esc(unit)}–${vMax}${esc(unit)}]</span>`;
    if (field.flagKey) {
      const flagOn = Boolean(sfUnit_getByPath(values, field.flagKey));
      const flagExtra = field.flagAttrs ? ` ${field.flagAttrs}` : '';
      labelCell = `<label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;cursor:pointer">
        <input type="checkbox" data-aw-sf-srflag="${esc(rangeKey)}"${flagOn ? ' checked' : ''}${flagExtra}>
        <span data-aw-sf-srlbl="${esc(rangeKey)}">${esc(field.label)} [${vMin}${esc(unit)}–${vMax}${esc(unit)}]</span>
      </label>`;
    }
    return `<div class="aw-dev-range-row" data-aw-sf-sr="${esc(rangeKey)}">
      ${labelCell}
      <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${vMin}" data-aw-sf-srmin="${esc(rangeKey)}"${minExtra}>
      <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${vMax}" data-aw-sf-srmax="${esc(rangeKey)}"${maxExtra}>
    </div>`;
  }

  if (!field.key) return '';
  const key = String(field.key);
  const label = String(field.label || key);
  const rawVal = sfUnit_hasByPath(values, key) ? sfUnit_getByPath(values, key) : field.default;
  const reqMark = field.required ? '<span class="aw-sf-req" aria-hidden="true">*</span>' : '';
  const hintHtml = field.hint || field.description
    ? `<div class="aw-note-muted aw-sf-hint">${esc(field.hint || field.description)}</div>`
    : '';
  const phAttr = field.placeholder ? ` placeholder="${esc(field.placeholder)}"` : '';
  const reqAttr = field.required ? ' required' : '';
  const minAttr = field.min != null ? ` min="${esc(field.min)}"` : '';
  const maxAttr = field.max != null ? ` max="${esc(field.max)}"` : '';
  const stepAttr = field.step != null ? ` step="${esc(field.step)}"` : '';
  const extraAttrs = field.extraAttrs ? ` ${field.extraAttrs}` : '';
  const rowCls = field.rowClass || 'aw-sf-row';

  if (type === 'toggle' || type === 'boolean') {
    const checked = Boolean(rawVal);
    return `<div class="${esc(rowCls)} aw-sf-row--toggle" data-aw-sf-row="${esc(key)}">
      <label class="aw-dev-check"><input type="checkbox" data-aw-sf-field="${esc(key)}"${checked ? ' checked' : ''}${extraAttrs}/> ${esc(label)}${reqMark}</label>
      ${hintHtml}
    </div>`;
  }

  if (type === 'kv-list') {
    const rows = Array.isArray(rawVal) ? rawVal : [];
    const addAttrs = field.addAttrs ? ` ${field.addAttrs}` : '';
    const rowsHtml = rows.map((item, idx) => {
      const nm = (item && item.name) || '';
      const ds = (item && item.desc) || '';
      const nmExtra = field.nameAttrPrefix ? ` ${field.nameAttrPrefix}="${idx}"` : '';
      const dsExtra = field.descAttrPrefix ? ` ${field.descAttrPrefix}="${idx}"` : '';
      const delExtra = field.delAttrPrefix ? ` ${field.delAttrPrefix}="${idx}"` : '';
      return `<div class="aw-dev-kv-row">
        <input type="text" class="aw-dev-inp" placeholder="${esc(field.namePlaceholder || '名称')}" value="${esc(nm)}" data-aw-sf-kv-name="${esc(key)}" data-aw-sf-kv-idx="${idx}"${nmExtra}>
        <input type="text" class="aw-dev-inp" placeholder="${esc(field.descPlaceholder || '描述')}" value="${esc(ds)}" data-aw-sf-kv-desc="${esc(key)}" data-aw-sf-kv-idx="${idx}"${dsExtra}>
        <button type="button" class="aw-chip" data-aw-sf-kv-del="${esc(key)}" data-aw-sf-kv-idx="${idx}"${delExtra}>✕</button>
      </div>`;
    }).join('');
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label style="display:flex;justify-content:space-between;align-items:center"><span>${esc(label)}${reqMark}</span><button type="button" class="aw-chip" data-aw-sf-kv-add="${esc(key)}"${addAttrs}>${esc(field.addLabel || '+ 新增')}</button></label>
      ${rowsHtml}
      ${hintHtml}
    </div>`;
  }

  if (type === 'region-select') {
    const opts = sfUnit_normOptions(field.options);
    const allOn = field.allKey ? Boolean(sfUnit_getByPath(values, field.allKey)) : false;
    const selectedSet = new Set(sfUnit_normArray(rawVal));
    const allBtnHtml = field.allKey
      ? `<button type="button" class="aw-chip${allOn ? ' aw-chip--on' : ''}" data-aw-sf-regall="${esc(key)}" aria-pressed="${allOn ? 'true' : 'false'}"${field.allAttrs ? ` ${field.allAttrs}` : ''}>${esc(field.allLabel || '全大陆')}</button>`
      : '';
    const chipsHtml = opts.map(o => {
      const active = !allOn && selectedSet.has(o.value);
      const cAttr1 = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      const cAttr2 = field.extraChipAttr ? ` ${field.extraChipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-regchip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr1}${cAttr2}>${esc(o.label)}</button>`;
    }).join('');
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label>${esc(label)}${reqMark}</label>
      <div class="aw-chip-row">${allBtnHtml}${chipsHtml}</div>
      ${hintHtml}
    </div>`;
  }

  if (type === 'chip-select') {
    const opts = sfUnit_normOptions(field.options);
    const cur = rawVal != null ? String(rawVal) : '';
    const chipsHtml = opts.map(o => {
      const active = o.value === cur;
      const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-onechip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr}>${esc(o.label)}</button>`;
    }).join('');
    if (field.bareChips) {
      return `<div class="aw-chip-row"${field.rowStyle ? ` style="${esc(field.rowStyle)}"` : ''}>${chipsHtml}</div>`;
    }
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label>${esc(label)}${reqMark}</label>
      <div class="aw-chip-row">${chipsHtml}</div>
      ${hintHtml}
    </div>`;
  }

  let controlHtml = '';
  if (type === 'textarea') {
    const rows = Number.isFinite(Number(field.rows)) ? Math.max(1, Number(field.rows)) : 2;
    const styleAttr = field.controlStyle ? ` style="${esc(field.controlStyle)}"` : '';
    controlHtml = `<textarea class="${esc(field.controlClass || 'aw-dev-textarea')}" data-aw-sf-field="${esc(key)}" rows="${rows}"${styleAttr}${phAttr}${reqAttr}${extraAttrs}>${esc(rawVal != null ? String(rawVal) : '')}</textarea>`;
  } else if (type === 'number') {
    const numStr = rawVal != null && rawVal !== '' && Number.isFinite(Number(rawVal)) ? String(rawVal) : '';
    controlHtml = `<input type="number" class="${esc(field.controlClass || 'aw-dev-input')}" data-aw-sf-field="${esc(key)}" value="${esc(numStr)}"${minAttr}${maxAttr}${stepAttr}${phAttr}${reqAttr}${extraAttrs}/>`;
  } else if (type === 'select') {
    const opts = sfUnit_normOptions(field.options);
    const cur = rawVal != null ? String(rawVal) : '';
    const optsHtml = opts.map(o =>
      `<option value="${esc(o.value)}"${o.value === cur ? ' selected' : ''}>${esc(o.label)}</option>`
    ).join('');
    controlHtml = `<select class="${esc(field.controlClass || 'aw-dev-select')}" data-aw-sf-field="${esc(key)}"${reqAttr}${extraAttrs}>${optsHtml}</select>`;
  } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags') {
    const opts = sfUnit_normOptions(field.options);
    const selectedSet = new Set(sfUnit_normArray(rawVal));
    if (opts.length) {
      const chipsHtml = opts.map(o => {
        const active = selectedSet.has(o.value);
        const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
        return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-chip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr}>${esc(o.label)}</button>`;
      }).join('');
      controlHtml = `<div class="aw-sf-chips aw-chip-row" data-aw-sf-chips="${esc(key)}">${chipsHtml}</div>`;
    } else {
      controlHtml = `<input type="text" class="aw-dev-input" data-aw-sf-field="${esc(key)}" data-aw-sf-tags="1" value="${esc(Array.from(selectedSet).join(', '))}"${phAttr || ' placeholder="以逗号分隔多个标签"'}${reqAttr}${extraAttrs}/>`;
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
    controlHtml = `<input type="text" class="${esc(field.controlClass || 'aw-dev-input')}" data-aw-sf-field="${esc(key)}"${urlAttr} value="${esc(rawVal != null ? String(rawVal) : '')}"${phAttr}${reqAttr}${extraAttrs}/>`;
  }

  return `<div class="${esc(rowCls)}" data-aw-sf-row="${esc(key)}">
    ${field.hideLabel ? '' : `<label class="aw-sf-label">${esc(label)}${reqMark}</label>`}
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

function sfUnit_findFieldEl(containerEl, field, primaryAttr = 'data-aw-sf-field') {
  if (!containerEl || typeof containerEl.querySelector !== 'function' || !field) return null;
  if (field.key) {
    const primary = containerEl.querySelector(`[${primaryAttr}="${field.key}"]`);
    if (primary) return primary;
  }
  if (field.extraAttrs) {
    const re = /\b(data-aw-[a-z0-9-]+)="([^"]+)"/gi;
    let m;
    while ((m = re.exec(field.extraAttrs)) !== null) {
      const found = containerEl.querySelector(`[${m[1]}="${m[2]}"]`);
      if (found) return found;
    }
  }
  return null;
}

function extractSchemaFormValues(containerEl, schemaFields, baseValues = {}) {
  const out = Object.assign({}, baseValues && typeof baseValues === 'object' ? baseValues : {});
  const fields = sfUnit_flattenLeafFields(schemaFields);
  if (!containerEl || typeof containerEl.querySelector !== 'function') return out;

  for (const field of fields) {
    const type = String(field.type || 'text').toLowerCase();
    if (type === 'checkbox-group') {
      (field.items || []).forEach(it => {
        const cb = sfUnit_findFieldEl(containerEl, it, 'data-aw-sf-chkitem');
        if (cb) sfUnit_setByPath(out, it.key, Boolean(cb.checked));
      });
      continue;
    }
    if (type === 'slider-range' || type === 'kv-list') continue;
    if (!field.key) continue;
    const key = String(field.key);

    if (type === 'toggle' || type === 'boolean') {
      const cb = sfUnit_findFieldEl(containerEl, field);
      if (cb) sfUnit_setByPath(out, key, Boolean(cb.checked));
    } else if (type === 'number') {
      const inp = sfUnit_findFieldEl(containerEl, field);
      if (inp) {
        const raw = String(inp.value != null ? inp.value : '').trim();
        sfUnit_setByPath(out, key, raw === '' ? '' : Number(raw));
      }
    } else if (type === 'chip-select') {
      const chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-onechip="${key}"]`) : [];
      chips.forEach(btn => {
        const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
          || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
        if (isOn) sfUnit_setByPath(out, key, btn.getAttribute('data-aw-sf-val') || '');
      });
    } else if (type === 'region-select') {
      const allBtn = field.allKey
        ? (containerEl.querySelector(`[data-aw-sf-regall="${key}"]`) || (field.allAttrs ? sfUnit_findFieldEl(containerEl, { extraAttrs: field.allAttrs }) : null))
        : null;
      const allOn = allBtn
        ? ((allBtn.classList && allBtn.classList.contains('aw-chip--on')) || allBtn.getAttribute('aria-pressed') === 'true')
        : false;
      let chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`) : [];
      if ((!chips || !chips.length) && field.chipAttr && containerEl.querySelectorAll) {
        chips = containerEl.querySelectorAll(`[${field.chipAttr}]`);
      }
      const picked = [];
      if (!allOn) {
        chips.forEach(btn => {
          const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
            || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
          if (isOn) {
            const v = btn.getAttribute('data-aw-sf-val') || (field.chipAttr ? btn.getAttribute(field.chipAttr) : '');
            if (v) picked.push(v);
          }
        });
      }
      if (field.allKey) sfUnit_setByPath(out, field.allKey, allOn || picked.length === 0);
      sfUnit_setByPath(out, key, allOn ? [] : picked);
    } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags') {
      let chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`) : [];
      if ((!chips || !chips.length) && field.chipAttr && containerEl.querySelectorAll) {
        chips = containerEl.querySelectorAll(`[${field.chipAttr}]`);
      }
      if (chips && chips.length) {
        const picked = [];
        chips.forEach(btn => {
          const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
            || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
          if (isOn) {
            const v = btn.getAttribute('data-aw-sf-val') || (field.chipAttr ? btn.getAttribute(field.chipAttr) : '');
            if (v != null && v !== '') picked.push(v);
          }
        });
        sfUnit_setByPath(out, key, picked);
      } else {
        const inp = sfUnit_findFieldEl(containerEl, field);
        if (inp) sfUnit_setByPath(out, key, sfUnit_normArray(inp.value));
      }
    } else if (type === 'range-pair') {
      const minEl = containerEl.querySelector(`[data-aw-sf-range-min="${key}"]`);
      const maxEl = containerEl.querySelector(`[data-aw-sf-range-max="${key}"]`);
      const prev = sfUnit_normRangePair(sfUnit_getByPath(out, key), field);
      const lo = minEl ? (String(minEl.value).trim() === '' ? '' : Number(minEl.value)) : prev[0];
      const hi = maxEl ? (String(maxEl.value).trim() === '' ? '' : Number(maxEl.value)) : prev[1];
      sfUnit_setByPath(out, key, [lo, hi]);
    } else {
      const el = sfUnit_findFieldEl(containerEl, field);
      if (el) sfUnit_setByPath(out, key, el.value != null ? String(el.value) : '');
    }
  }
  return out;
}

function bindSchemaFormEvents(containerEl, schemaFields, values, onChange) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;
  const leafFields = sfUnit_flattenLeafFields(schemaFields);
  const fieldByKey = new Map();
  const srByKey = new Map();
  for (const f of leafFields) {
    if (String(f.type || '').toLowerCase() === 'slider-range') {
      srByKey.set(String(f.key || `${f.minKey}_${f.maxKey}`), f);
    } else if (f.key) {
      fieldByKey.set(String(f.key), f);
    }
  }
  const target = values && typeof values === 'object' ? values : {};
  const notify = (changedKey, meta) => {
    if (typeof onChange === 'function') onChange(target, changedKey, meta || { structural: false });
  };
  const emit = changedKey => {
    const next = extractSchemaFormValues(containerEl, schemaFields, target);
    Object.assign(target, next);
    notify(changedKey, { structural: false });
  };

  const bindStandardControl = (el, key) => {
    if (!el || !key) return;
    const isCheckOrSelect = String(el.tagName || '').toUpperCase() === 'SELECT' || el.type === 'checkbox';
    if (isCheckOrSelect) {
      el.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        emit(key);
      };
    } else {
      const handleInput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        emit(key);
      };
      el.oninput = handleInput;
      el.onchange = handleInput;
    }
  };

  containerEl.querySelectorAll('[data-aw-sf-field]').forEach(el => {
    bindStandardControl(el, el.getAttribute('data-aw-sf-field') || '');
  });
  for (const f of leafFields) {
    if (f && f.key && f.extraAttrs) {
      const el = sfUnit_findFieldEl(containerEl, f);
      if (el && !el.oninput && !el.onchange) bindStandardControl(el, String(f.key));
    }
  }

  containerEl.querySelectorAll('[data-aw-sf-range-min], [data-aw-sf-range-max]').forEach(el => {
    const key = el.getAttribute('data-aw-sf-range-min') || el.getAttribute('data-aw-sf-range-max') || '';
    el.oninput = () => emit(key);
    el.onchange = () => emit(key);
  });

  containerEl.querySelectorAll('[data-aw-sf-chip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-chip') || '';
      const wasOn = (btn.classList && btn.classList.contains('aw-chip--on'))
        || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
      sfUnit_setChipState(btn, !wasOn);
      emit(key);
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-onechip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-onechip') || '';
      const val = btn.getAttribute('data-aw-sf-val') || '';
      containerEl.querySelectorAll(`[data-aw-sf-onechip="${key}"]`).forEach(b => {
        sfUnit_setChipState(b, b === btn);
      });
      sfUnit_setByPath(target, key, val);
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-regall]').forEach(allBtn => {
    allBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = allBtn.getAttribute('data-aw-sf-regall') || '';
      const f = fieldByKey.get(key);
      sfUnit_setChipState(allBtn, true);
      containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`).forEach(rb => sfUnit_setChipState(rb, false));
      if (f && f.allKey) sfUnit_setByPath(target, f.allKey, true);
      sfUnit_setByPath(target, key, []);
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-regchip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-regchip') || '';
      const val = btn.getAttribute('data-aw-sf-val') || '';
      const f = fieldByKey.get(key);
      const curArr = sfUnit_normArray(sfUnit_getByPath(target, key));
      const ix = curArr.indexOf(val);
      if (ix >= 0) curArr.splice(ix, 1);
      else curArr.push(val);
      const allOn = Boolean(f && f.allKey && curArr.length === 0);
      if (f && f.allKey) sfUnit_setByPath(target, f.allKey, allOn);
      sfUnit_setByPath(target, key, curArr);
      const allBtn = f && f.allKey ? containerEl.querySelector(`[data-aw-sf-regall="${key}"]`) : null;
      if (allBtn) sfUnit_setChipState(allBtn, allOn);
      containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`).forEach(rb => {
        const id = rb.getAttribute('data-aw-sf-val') || '';
        sfUnit_setChipState(rb, !allOn && curArr.includes(id));
      });
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-srmin], [data-aw-sf-srmax]').forEach(inp => {
    const isMin = Boolean(inp.getAttribute('data-aw-sf-srmin'));
    const srKey = inp.getAttribute(isMin ? 'data-aw-sf-srmin' : 'data-aw-sf-srmax') || '';
    const f = srByKey.get(srKey);
    if (!f) return;
    const handleSlider = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const defMin = f.min != null ? Number(f.min) : 0;
      const defMax = f.max != null ? Number(f.max) : 100;
      const raw = Number(inp.value);
      const v = Number.isFinite(raw) ? Math.max(defMin, Math.min(defMax, raw)) : defMin;
      const curLo = Number(sfUnit_getByPath(target, f.minKey));
      const curHi = Number(sfUnit_getByPath(target, f.maxKey));
      let nextLo = Number.isFinite(curLo) ? curLo : defMin;
      let nextHi = Number.isFinite(curHi) ? curHi : defMax;
      if (f.flagKey && f.autoEnableFlagOnSlide) {
        sfUnit_setByPath(target, f.flagKey, true);
        const flagChk = containerEl.querySelector(`[data-aw-sf-srflag="${srKey}"]`);
        if (flagChk) flagChk.checked = true;
      }
      if (isMin) {
        nextLo = Math.min(v, nextHi);
        sfUnit_setByPath(target, f.minKey, nextLo);
      } else {
        nextHi = Math.max(v, nextLo);
        sfUnit_setByPath(target, f.maxKey, nextHi);
      }
      const lbl = containerEl.querySelector(`[data-aw-sf-srlbl="${srKey}"]`);
      if (lbl) lbl.textContent = `${f.label} [${nextLo}${f.unit || ''}–${nextHi}${f.unit || ''}]`;
      notify(srKey, { structural: false });
    };
    inp.oninput = handleSlider;
    inp.onchange = handleSlider;
  });

  containerEl.querySelectorAll('[data-aw-sf-srflag]').forEach(chk => {
    const srKey = chk.getAttribute('data-aw-sf-srflag') || '';
    const f = srByKey.get(srKey);
    if (!f || !f.flagKey) return;
    chk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      sfUnit_setByPath(target, f.flagKey, Boolean(chk.checked));
      notify(f.flagKey, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-chkitem]').forEach(chk => {
    const itemKey = chk.getAttribute('data-aw-sf-chkitem') || '';
    chk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      sfUnit_setByPath(target, itemKey, Boolean(chk.checked));
      notify(itemKey, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-name], [data-aw-sf-kv-desc]').forEach(inp => {
    const isName = Boolean(inp.getAttribute('data-aw-sf-kv-name'));
    const key = inp.getAttribute(isName ? 'data-aw-sf-kv-name' : 'data-aw-sf-kv-desc') || '';
    const idx = Number(inp.getAttribute('data-aw-sf-kv-idx'));
    const handleKv = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const arr = sfUnit_getByPath(target, key);
      if (Array.isArray(arr) && arr[idx]) {
        arr[idx][isName ? 'name' : 'desc'] = inp.value || '';
        notify(key, { structural: false });
      }
    };
    inp.oninput = handleKv;
    inp.onchange = handleKv;
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-add]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-kv-add') || '';
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      let arr = sfUnit_getByPath(target, key);
      if (!Array.isArray(arr)) {
        arr = [];
        sfUnit_setByPath(target, key, arr);
      }
      arr.push({ name: '', desc: '' });
      notify(key, { structural: true });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-del]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-kv-del') || '';
    const idx = Number(btn.getAttribute('data-aw-sf-kv-idx'));
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const arr = sfUnit_getByPath(target, key);
      if (Array.isArray(arr) && idx >= 0 && idx < arr.length) {
        arr.splice(idx, 1);
        notify(key, { structural: true });
      }
    };
  });
}

function validateSchemaForm(schemaFields, values) {
  const fields = sfUnit_flattenLeafFields(schemaFields);
  const vals = values && typeof values === 'object' ? values : {};
  const issues = [];

  for (const field of fields) {
    if (!field || !field.key) continue;
    const key = String(field.key);
    const label = String(field.label || key);
    const type = String(field.type || 'text').toLowerCase();
    const val = sfUnit_getByPath(vals, key);

    if (field.required) {
      const empty = type === 'toggle' || type === 'boolean' || type === 'slider-range'
        ? false
        : (type === 'multiselect' || type === 'multi-chips' || type === 'tags' || type === 'region-select'
          ? (field.allKey && sfUnit_getByPath(vals, field.allKey) ? false : sfUnit_normArray(val).length === 0)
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
