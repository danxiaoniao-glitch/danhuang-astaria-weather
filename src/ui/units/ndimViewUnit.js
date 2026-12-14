const { esc } = require('../host/domUtils');

function ndimClamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function computePolygonRadarGeometry(dimensions, opts = {}) {
  const dims = Array.isArray(dimensions) ? dimensions : [];
  const n = dims.length;
  const cx = Number.isFinite(opts.cx) ? opts.cx : 62;
  const cy = Number.isFinite(opts.cy) ? opts.cy : 62;
  const radius = Number.isFinite(opts.radius) ? opts.radius : 42;
  const minRatio = Number.isFinite(opts.minRatio) ? opts.minRatio : 0.08;
  const rings = Array.isArray(opts.rings) && opts.rings.length ? opts.rings : [25, 50, 75, 100];

  if (n < 3) {
    return {
      n,
      cx,
      cy,
      radius,
      vertices: [],
      ringPolygons: [],
      targetMidPolygon: '',
      valuePolygon: '',
      labelPositions: []
    };
  }

  const orderedDims = Array.isArray(opts.vertexOrder) && opts.vertexOrder.length === n
    ? opts.vertexOrder.map(idx => dims[idx] || dims[0])
    : dims;

  const angles = Array.isArray(opts.angles) && opts.angles.length === n
    ? opts.angles
    : Array.from({ length: n }, (_, i) => -Math.PI / 2 + (2 * Math.PI * i) / n);

  const pointAt = (index, pct) => {
    const ratio = ndimClamp(Number(pct || 0) / 100, minRatio, 1);
    const r = radius * ratio;
    const x = Number((cx + Math.cos(angles[index]) * r).toFixed(1));
    const y = Number((cy + Math.sin(angles[index]) * r).toFixed(1));
    return { x, y, str: `${x.toFixed(1)},${y.toFixed(1)}` };
  };

  const vertices = orderedDims.map((dim, i) => {
    const rawCurrent = dim && (dim.plotValue != null ? dim.plotValue : dim.current != null ? dim.current : dim.value);
    const current = ndimClamp(rawCurrent == null ? 50 : rawCurrent, 0, 100);
    const targetMid = dim && dim.reference != null
      ? ndimClamp(dim.reference, 0, 100)
      : (dim && dim.min != null && dim.max != null ? ndimClamp((Number(dim.min) + Number(dim.max)) / 2, 0, 100) : 50);
    const outer = pointAt(i, 100);
    const valPt = pointAt(i, current);
    const midPt = pointAt(i, targetMid);
    return {
      index: i,
      dim,
      angle: angles[i],
      current,
      targetMid,
      outerX: outer.x,
      outerY: outer.y,
      valueX: valPt.x,
      valueY: valPt.y,
      targetMidX: midPt.x,
      targetMidY: midPt.y,
      valueStr: valPt.str,
      targetMidStr: midPt.str
    };
  });

  const ringPolygons = rings.map(pct => ({
    pct,
    dashed: pct < 100,
    points: angles.map((_, i) => pointAt(i, pct).str).join(' ')
  }));

  const targetMidPolygon = vertices.map(v => v.targetMidStr).join(' ');
  const valuePolygon = vertices.map(v => v.valueStr).join(' ');

  let labelPositions;
  if (n === 3 && opts.classicTriLabels !== false) {
    if (Array.isArray(opts.labelCoords) && opts.labelCoords.length === 3) {
      labelPositions = opts.labelCoords.map(c => ({ x: c.x, y: c.y, anchor: c.anchor || 'middle' }));
    } else {
      labelPositions = [
        { x: 62, y: 13, anchor: 'middle' },
        { x: 108, y: 96, anchor: 'middle' },
        { x: 16, y: 96, anchor: 'middle' }
      ];
    }
  } else {
    const labelRadius = Number.isFinite(opts.labelRadius) ? opts.labelRadius : 52;
    labelPositions = angles.map(angle => {
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const x = Number((cx + cosA * labelRadius).toFixed(1));
      const y = Number((cy + sinA * labelRadius + (sinA > 0.35 ? 4 : sinA < -0.35 ? -2 : 2)).toFixed(1));
      const anchor = Math.abs(cosA) < 0.22 ? 'middle' : (cosA > 0 ? 'start' : 'end');
      return { x, y, anchor };
    });
  }

  return {
    n,
    cx,
    cy,
    radius,
    vertices,
    ringPolygons,
    targetMidPolygon,
    valuePolygon,
    labelPositions
  };
}

function ndimRenderPolygonRadar(model) {
  const dims = Array.isArray(model.dimensions) ? model.dimensions : [];
  const theme = esc(model.theme || 'journal');
  let toggleHtml = '';
  if (model.toggle) {
    const t = model.toggle;
    const toggleAttr = t.attr || 'data-aw-radar-toggle="1"';
    const ariaExp = t.expanded != null ? ` aria-expanded="${Boolean(t.expanded)}"` : '';
    const titleAttr = t.title ? ` title="${esc(t.title)}"` : '';
    toggleHtml = `<button type="button" class="aw-radar-toggle" ${toggleAttr}${ariaExp}${titleAttr}><span>${t.labelHtml || ''}</span><span class="aw-note-muted">${esc(t.hintText || (t.expanded ? '收起雷达 ▾' : '展开三维演算 ▸'))}</span></button>`;
    if (!t.expanded) return toggleHtml;
  }

  const geom = computePolygonRadarGeometry(dims, {
    cx: model.cx,
    cy: model.cy,
    radius: model.radius,
    rings: model.rings,
    angles: model.angles,
    vertexOrder: model.vertexOrder,
    classicTriLabels: model.classicTriLabels,
    labelCoords: model.labelCoords,
    labelRadius: model.labelRadius
  });

  const statusColor = ok => (ok === false ? '#b45309' : ok === true ? '#2f6f4e' : '#6b7280');
  const ringsSvg = geom.ringPolygons.map(r =>
    `<polygon points="${r.points}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-dasharray="${r.dashed ? '2,2' : ''}" stroke-width="1"/>`
  ).join('');
  const raysSvg = geom.vertices.map(v =>
    `<line x1="${geom.cx}" y1="${geom.cy}" x2="${v.outerX.toFixed(1)}" y2="${v.outerY.toFixed(1)}" stroke="currentColor" stroke-opacity="0.22" stroke-width="1"/>`
  ).join('');
  const tgtSvg = geom.targetMidPolygon
    ? `<polygon points="${geom.targetMidPolygon}" fill="none" stroke="#2f6f4e" stroke-dasharray="3,2" stroke-width="1.2"/>`
    : '';
  const curSvg = geom.valuePolygon
    ? `<polygon points="${geom.valuePolygon}" fill="var(--aw-book-brass, #b8924a)" fill-opacity="0.22" stroke="var(--aw-book-brass, #b8924a)" stroke-width="1.6"/>`
    : '';
  const dotsSvg = geom.vertices.map(v =>
    `<circle cx="${v.valueX.toFixed(1)}" cy="${v.valueY.toFixed(1)}" r="2.7" fill="${statusColor(v.dim && v.dim.ok)}"/>`
  ).join('');
  const captionsSvg = geom.vertices.map((v, i) => {
    const pos = geom.labelPositions[i] || { x: geom.cx, y: geom.cy, anchor: 'middle' };
    const lbl = v.dim && v.dim.label ? v.dim.label : '';
    const currentText = v.dim && v.dim.displayValue != null ? v.dim.displayValue : v.current;
    return `<text x="${pos.x}" y="${pos.y}" text-anchor="${pos.anchor}" font-size="9" fill="currentColor">${esc(lbl)} ${esc(currentText)}</text>`;
  }).join('');

  const viewSize = Number.isFinite(model.viewSize) ? model.viewSize : 124;
  const svgSize = Number.isFinite(model.svgSize) ? model.svgSize : 120;
  const ariaLabel = geom.vertices.map(v => (v.dim && v.dim.label) || '').filter(Boolean).join('、');
  const legendText = model.legendText || '实线=当前 · 虚线=目标中值';

  const rowIndices = Array.isArray(model.rowOrder) && model.rowOrder.length === dims.length
    ? model.rowOrder
    : dims.map((_, i) => i);
  const rowsHtml = rowIndices.map(idx => {
    const d = dims[idx];
    if (!d) return '';
    const rawVal = d.plotValue != null ? d.plotValue : d.current != null ? d.current : d.value;
    const val = ndimClamp(rawVal == null ? 50 : rawVal, 0, 100);
    const valueText = d.displayValue != null ? d.displayValue : val;
    const hasRange = d.min != null && d.max != null;
    const statusText = d.status != null
      ? d.status
      : (d.targetText != null ? `${d.targetText} ${d.ok === false ? '△' : d.ok === null ? '待定' : '✓'}` : `${hasRange ? `${d.min}–${d.max}` : '不限'} ${d.ok === false ? '△' : d.ok === null ? '待定' : '✓'}`);
    return `<div class="aw-radar-ax"><span>${esc(d.label)}</span><div class="aw-axis-track"><div class="aw-axis-fill" style="width:${val}%;background:${statusColor(d.ok)}"></div></div><span class="aw-note-muted">${esc(valueText)} / ${esc(statusText)}</span></div>`;
  }).join('');

  const gates = Array.isArray(model.gates) ? model.gates : [];
  const gatesHtml = gates.length
    ? `<div>${gates.map(g => {
      const state = g.ok === true ? 'pass' : g.ok === false ? 'fail' : 'pending';
      const mark = g.ok === true ? '✓' : g.ok === false ? '✕' : '—';
      const opacity = g.ok === false ? '0.55' : g.ok === null ? '0.68' : '1';
      const detailAttr = g.detail ? ` title="${esc(g.detail)}" aria-label="${esc(`${g.label}：${g.detail}`)}"` : '';
      return `<span class="aw-lore-chip" data-aw-gate-state="${state}" style="opacity:${opacity}${model.colorGates ? `;color:${statusColor(g.ok)}` : ''}"${detailAttr}>${mark} ${esc(g.label)}</span>`;
    }).join('')}</div>`
    : '';

  const formulaBlock = model.formulaHtml
    ? `<div class="aw-radar-formula">${model.formulaHtml}</div>`
    : (model.formula ? `<div class="aw-radar-formula">${esc(model.formula)}</div>` : '');

  const tips = Array.isArray(model.tips) ? model.tips : [];
  const tipsBlock = tips.length
    ? `<div style="border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);padding-top:5px"><div class="aw-lore-lbl" style="margin-bottom:2px">${esc(model.tipsTitle || '如何提高触发概率')}</div><ul class="aw-radar-tips">${tips.map(tp => `<li>${esc(tp)}</li>`).join('')}</ul></div>`
    : '';

  const panelAttrs = model.panelAttrs ? ` ${model.panelAttrs}` : '';
  return `${toggleHtml}<div class="aw-radar-panel aw-radar-panel--${theme}"${panelAttrs}>
    ${formulaBlock}
    <div class="aw-radar-grid">
      <div class="aw-radar-svg-wrap" style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:0;padding:0 22px;box-sizing:border-box;overflow:visible">
        <svg viewBox="0 0 ${viewSize} ${viewSize}" width="${svgSize}" height="${svgSize}" role="img" aria-label="${esc(ariaLabel)}" style="display:block;overflow:visible;color:var(--theme-text-primary,#2b2015)">
          ${ringsSvg}${raysSvg}${tgtSvg}${curSvg}${dotsSvg}${captionsSvg}
        </svg>
        <span class="aw-note-muted" style="font-size:calc(9.5px * var(--aw-font-scale, 1));white-space:nowrap">${esc(legendText)}</span>
      </div>
      <div class="aw-radar-axes" style="display:flex;flex-direction:column;gap:5px;min-width:0">${gatesHtml}${rowsHtml}</div>
    </div>
    ${tipsBlock}
  </div>`;
}

function ndimRenderVerticalGauges(model) {
  const dims = Array.isArray(model.dimensions) ? model.dimensions : [];
  const theme = esc(model.theme || 'journal');
  const panelAttrs = model.panelAttrs ? ` ${model.panelAttrs}` : '';
  let toggleHtml = '';
  if (model.toggle) {
    const t = model.toggle;
    const toggleAttr = t.attr || 'data-aw-pheno-gauges-toggle="1"';
    const ariaExp = t.expanded != null ? ` aria-expanded="${Boolean(t.expanded)}"` : '';
    const titleAttr = t.title ? ` title="${esc(t.title)}"` : '';
    toggleHtml = `<button type="button" class="aw-radar-toggle aw-pheno-gauges-toggle" ${toggleAttr}${ariaExp}${titleAttr}><span class="aw-pheno-gauges-summary">${t.labelHtml || ''}</span><span class="aw-note-muted" style="flex-shrink:0">${esc(t.hintText || (t.expanded ? '收起五槽 ▴' : '展开五槽详情 ▾'))}</span></button>`;
    if (!t.expanded) return toggleHtml;
  }
  const defaultColor = val => (val >= 75 ? '#8d2f2f' : val >= 45 ? '#ad7134' : '#2f6f4e');

  const colsHtml = dims.map(dim => {
    const rawVal = Number(dim.rawValue != null ? dim.rawValue : (dim.value != null ? dim.value : dim.current)) || 0;
    const fillPct = ndimClamp(rawVal, 0, 100);
    const dispVal = Math.round(ndimClamp(rawVal, 0, 155));
    const isSupercritical = dispVal > 100;
    const rawThreshold = dim.threshold != null && Number.isFinite(Number(dim.threshold))
      ? Math.round(ndimClamp(dim.threshold, 0, 155))
      : 88;
    const thresholdPos = ndimClamp(rawThreshold, 0, 100);
    const thresholdTitle = rawThreshold > 100 ? `临界阈值 ${rawThreshold}` : `临界阈值 ${thresholdPos}%`;
    const focused = Boolean(dim.focused);
    const color = dim.color || defaultColor(dispVal);
    const trend = dim.trend === 'rising' ? '↑' : (dim.trend === 'falling' ? '↓' : (dim.trend === 'steady' ? '→' : (dim.trend || '→')));
    const id = esc(dim.id || dim.label || '');
    const cls = `aw-phenology-column aw-phenology-slot${focused ? ' aw-phenology-column--focus is-focused' : ''}${isSupercritical ? ' is-supercritical' : ''}`;
    return `<div class="${cls}" data-aw-pressure-slot="${id}"><strong>${dispVal}%</strong><div class="aw-phenology-track aw-phenology-bar-track" data-aw-pressure-track="${id}" title="${thresholdTitle}"><i style="height:${fillPct}%;background:${color}"></i><b style="bottom:${thresholdPos}%" title="${thresholdTitle}"></b></div><span>${esc(dim.label)}</span><small aria-label="趋势">${esc(trend)}</small></div>`;
  }).join('');

  const titleHtml = model.title ? `<h3>${esc(model.title)}</h3>` : '';
  const cueHtml = model.cue ? `<div class="aw-note-muted aw-phenology-cue" data-aw-phenology-cue>${esc(model.cue)}</div>` : '';
  return `${toggleHtml}<section class="aw-radar-panel aw-phenology-panel aw-radar-panel--${theme}"${panelAttrs}>${titleHtml}<div class="aw-phenology-columns aw-ndim-gauges" style="--aw-gauge-count:${dims.length}">${colsHtml}</div>${cueHtml}</section>`;
}

function ndimRenderHorizontalTracks(model) {
  const dims = Array.isArray(model.dimensions) ? model.dimensions : [];
  const variant = model.variant === 'subregion' ? 'subregion' : 'detail';

  if (variant === 'subregion') {
    const items = dims.map(dim => {
      const val = ndimClamp(dim.value != null ? dim.value : dim.current, 0, 100);
      const fillMod = dim.fillMod ? ` aw-subreg-bar-fill--${esc(dim.fillMod)}` : '';
      const bgStyle = dim.color ? `;background:${dim.color}` : '';
      const valText = dim.valueText != null ? dim.valueText : String(Math.round(val));
      return `<span class="aw-subreg-bar-item aw-subreg-bar-row"><span>${esc(dim.label)} ${esc(valText)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill${fillMod}" style="width:${val}%${bgStyle}"></span></span></span>`;
    }).join('');
    return `<div class="aw-subreg-bars aw-subreg-axes">${items}</div>`;
  }

  const rowsHtml = dims.map(dim => {
    const val = ndimClamp(dim.value != null ? dim.value : dim.current, 0, 100);
    const fillMod = dim.fillMod ? ` aw-axis-fill--${esc(dim.fillMod)}` : '';
    const bgStyle = dim.color ? `;background:${dim.color}` : '';
    const valText = dim.valueText != null ? dim.valueText : String(Math.round(val));
    const trendHtml = dim.trendHtml || (dim.trend ? `<span class="aw-trend">${esc(dim.trend)}</span>` : '');
    return `<div class="aw-axis-row"><span>${esc(dim.label)}</span><div class="aw-axis-track"><div class="aw-axis-fill${fillMod}" style="width:${val}%${bgStyle}"></div></div><span class="aw-note-muted">${esc(valText)}${trendHtml}</span></div>`;
  }).join('');

  let stepperHtml = '';
  if (model.stepper && model.stepper.visible) {
    const st = model.stepper;
    const attr = st.attrName || 'data-aw-mage';
    const step = Number.isFinite(st.step) ? st.step : 10;
    const fmtB = v => (v > 0 ? `+${v}` : `${v}`);
    const groupsHtml = (Array.isArray(st.axes) ? st.axes : dims).map(ax => {
      const biasVal = Number(ax.bias || 0);
      const key = esc(ax.id || ax.key || '');
      return `<span class="aw-mage-grp">${esc(ax.label)} ${fmtB(biasVal)} <button type="button" class="aw-mini-step" ${attr}="${key}:-${step}">-</button><button type="button" class="aw-mini-step" ${attr}="${key}:+${step}">+</button></span>`;
    }).join('');
    stepperHtml = `<div class="aw-mage-row aw-mage-stepper">${groupsHtml}<button type="button" class="aw-mini-step" ${attr}="reset:0">${esc(st.resetLabel || '复原')}</button></div>`;
  }

  return `<div class="aw-axes-box aw-axes">${rowsHtml}</div>${stepperHtml}`;
}

function ndimRenderMatrixGrid(model) {
  const dims = Array.isArray(model.dimensions) ? model.dimensions : [];
  const theme = esc(model.theme || 'journal');
  const panelAttrs = model.panelAttrs ? ` ${model.panelAttrs}` : '';
  const cards = dims.map(dim => {
    const val = ndimClamp(dim.value != null ? dim.value : dim.current, 0, 100);
    const color = dim.color || (dim.ok === false ? '#b45309' : '#2f6f4e');
    const valText = dim.valueText != null ? dim.valueText : `${Math.round(val)}%`;
    return `<div class="aw-ndim-matrix-card${dim.ok === false ? ' is-warn' : ''}" data-aw-ndim-id="${esc(dim.id || dim.label || '')}"><div class="aw-ndim-matrix-head"><span>${esc(dim.label)}</span><b>${esc(valText)}</b></div><div class="aw-axis-track"><div class="aw-axis-fill" style="width:${val}%;background:${color}"></div></div>${dim.status ? `<div class="aw-note-muted">${esc(dim.status)}</div>` : ''}</div>`;
  }).join('');
  return `<div class="aw-ndim-matrix-grid aw-radar-panel--${theme}"${panelAttrs}>${cards}</div>`;
}

function renderNDimViewHtml(model) {
  if (!model) return '';
  const renderer = model.renderer || 'polygon-radar';
  if (renderer === 'vertical-gauges') return ndimRenderVerticalGauges(model);
  if (renderer === 'horizontal-tracks') return ndimRenderHorizontalTracks(model);
  if (renderer === 'matrix-grid') return ndimRenderMatrixGrid(model);
  return ndimRenderPolygonRadar(model);
}

function createNDimViewUnit(defaultOpts) {
  const base = defaultOpts || {};
  return {
    computeGeometry(dimensions, opts) {
      return computePolygonRadarGeometry(dimensions, Object.assign({}, base, opts || {}));
    },
    renderHtml(model) {
      return renderNDimViewHtml(Object.assign({}, base, model || {}));
    }
  };
}

module.exports = {
  computePolygonRadarGeometry,
  renderNDimViewHtml,
  createNDimViewUnit
};
