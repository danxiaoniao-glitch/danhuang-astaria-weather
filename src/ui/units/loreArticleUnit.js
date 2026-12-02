const { esc } = require('../host/domUtils');

function loreParseSections(raw, entryName) {
  const lines = raw.split(/\r?\n/);
  const sections = [];
  let cur = null;

  lines.forEach((orig, idx) => {
    const line = orig.trim();
    if (!line) return;
    if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
    if (idx === 0 && entryName && line.replace(/[：:]\s*$/, '').endsWith(entryName)) return;

    const kv = line.match(/^([^\s：:]{2,12})[：:]\s*(.*)$/);
    if (kv) {
      cur = { key: kv[1].trim(), lines: kv[2] ? [kv[2]] : [] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      cur = { key: '', lines: [line] };
      sections.push(cur);
    }
  });

  return sections;
}

function loreDistillFallbackBrief(entry) {
  if (!entry) return '';
  const content = String(entry.content || '');
  const mScene = /(?:^|\n)\s*景象\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const sceneText = mScene && mScene[1] ? mScene[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (sceneText) return sceneText;
  const mQuote = /(?:^|\n)\s*(?:旅人手记|星象纪要|灾厄纪要|预报简介|地图简介)\s*[:：]\s*([\s\S]*?)(?=\n\s*[^\s：:]{2,12}\s*[:：]|$)/m.exec(content);
  const quoteText = mQuote && mQuote[1] ? mQuote[1].trim().replace(/^["“]|["”]$/g, '') : '';
  if (quoteText) return quoteText;
  if (entry.summary && !String(entry.summary).endsWith('…')) return String(entry.summary).trim();
  return content.trim() || String(entry.summary || `${entry.name}已显现。`);
}

function formatCreatureSections(entry, themeId, { mode = 'peek', canReveal = false, manual = {}, encounter = {}, peek = new Set(), browseAll = false } = {}) {
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const treatments = {
    核心定义: ['aw-lore-quote aw-creature-definition', '✦'],
    生态与习性: ['aw-lore-sec aw-creature-ecology', '◈'],
    能力: ['aw-creature-abilities', '✧'],
    驯养与用途: ['aw-creature-taming', '⚒'],
    互动与用途: ['aw-creature-taming', '⚒'],
    材料价值: ['aw-lore-hook aw-creature-materials', '⚑']
  };
  const groups = new Map();
  for (const fragment of entry?.fragments || []) {
    const { key, label, group, name, text } = fragment;
    const heading = group === 'ability' ? '能力' : group === 'drop' ? '材料价值' : label;
    if (!groups.has(heading)) groups.set(heading, []);
    const items = groups.get(heading);
    const isEncounter = Object.hasOwn(encounter, key);
    const isManual = Object.hasOwn(manual, key);
    const isPeek = !isEncounter && !isManual && mode === 'peek' && peek.has(key);
    const isBrowse = !isEncounter && !isManual && !isPeek && browseAll;
    const itemLabel = group === 'field' ? label : `${heading} ${items.length + 1}`;
    const state = isEncounter ? 'encounter' : isManual ? 'manual' : (isPeek || isBrowse) ? 'peek' : 'hidden';
    const attrs = `data-aw-creature-fragment="${esc(key)}" data-aw-creature-fragment-state="${state}"`;
    const clickable = canReveal && !isEncounter && (!isManual || mode === 'story') && !isBrowse;
    if (state === 'hidden') {
      const length = Array.from(`${name || ''}${text || ''}`.replace(/\s/g, '')).length;
      const width = Math.max(6, Math.min(28, 4 + Math.ceil(length / 4) * 2));
      const lines = Math.max(1, Math.min(4, Math.ceil(length / 45)));
      const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
      const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
      items.push(clickable
        ? `<button type="button" class="aw-creature-fragment" ${attrs} aria-pressed="false" aria-label="${esc(itemLabel)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
        : `<div class="aw-creature-fragment" ${attrs}>${mask}</div>`);
      continue;
    }
    const content = `<div class="aw-creature-child">${group !== 'field' && name ? `<strong class="aw-lore-chip aw-creature-child-name">${esc(name)}</strong>` : ''}<div class="aw-lore-txt">${esc(text)}</div></div>`;
    const titleHint = isPeek ? '仅临时偷看 · 点击盖回遮罩' : isManual ? '已告诉故事正文 · 点击盖回遮罩' : '';
    items.push(clickable
      ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs} aria-pressed="true" aria-label="${esc(itemLabel)}：${isPeek ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${content}</button>`
      : `<div class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${content}</div>`);
  }
  const sections = [];
  if (theme === 'parchment') sections.push('<div class="aw-lore-scroll-div" aria-hidden="true">══ ✦ ══</div>');
  for (const [label, items] of groups) {
    const [style, icon] = Object.hasOwn(treatments, label) ? treatments[label] : ['aw-lore-sec', ''];
    sections.push(`<section class="${style}" data-aw-creature-section="${esc(label)}">
      <h3 class="aw-lore-lbl aw-creature-heading">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${esc(label)}</h3>
      <div class="aw-creature-items">${items.join('')}</div>
    </section>`);
  }
  if (!groups.size) sections.push('<div class="aw-lore-para">暂无可点亮的档案字段。</div>');
  return `<div class="aw-creature-dossier" data-aw-creature-theme="${theme}">${sections.join('')}</div>`;
}

function formatLoreSections(rawContent, entryName, fallbackSummary, themeId) {
  const theme = themeId || 'journal';
  const raw = String(rawContent || '').replace(/<%#[\s\S]*?%>/g, '').trim();
  if (!raw) return `<div class="aw-lore-para">${esc(fallbackSummary || '暂无详细记述。')}</div>`;
  if (theme === 'minimal') {
    return `<div class="aw-lore-para">${esc(raw)}</div>`;
  }

  const sections = loreParseSections(raw, entryName);
  if (!sections.length) {
    return `<div class="aw-lore-para">${esc(fallbackSummary || raw)}</div>`;
  }

  const quoteKeys = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
  const metaKeys = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|现象分类|现象性质|显现时机|现象烈度|关联趋势|适用大区|适用子区|常见地带|显现地带|时令倾向|时令|适用月份|触发时段|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
  const hookKeys = /^(?:叙事钩子|旅途钩子|观测影响|余韵|交互提示)$/;

  let out = theme === 'parchment' ? '<div class="aw-lore-scroll-div">══ ✦ ══</div>' : '';
  const metaRows = [];
  const flushMeta = () => {
    if (!metaRows.length) return;
    if (theme === 'archive') {
      out += '<table class="aw-lore-table">';
      metaRows.forEach(m => {
        out += `<tr><th>${esc(m.key)}</th><td>${esc(m.text)}</td></tr>`;
      });
      out += '</table>';
    } else {
      out += '<div class="aw-lore-meta">';
      metaRows.forEach(m => {
        out += `<div><span class="aw-lore-chip">${esc(m.key)}</span><span>${esc(m.text)}</span></div>`;
      });
      out += '</div>';
    }
    metaRows.length = 0;
  };

  sections.forEach(sec => {
    if (/^(?:图鉴配图|配图|插图|图片)$/.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (metaKeys.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    flushMeta();
    if (quoteKeys.test(sec.key)) {
      out += `<div class="aw-lore-quote"><div class="aw-lore-lbl">✦ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
    } else if (hookKeys.test(sec.key)) {
      out += `<div class="aw-lore-hook"><div class="aw-lore-lbl">⚑ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
    } else if (sec.key) {
      const icon = sec.key === '景象' ? '☀ ' : '◈ ';
      out += `<div class="aw-lore-sec"><div class="aw-lore-lbl">${icon}${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
    } else {
      out += `<div class="aw-lore-para">${esc(text)}</div>`;
    }
  });
  flushMeta();
  return out;
}

function formatLoreJournalHtml(entry, themeId, fallbackBriefFn) {
  if (!entry) return '';
  const theme = themeId || 'journal';
  const briefOf = typeof fallbackBriefFn === 'function' ? fallbackBriefFn : loreDistillFallbackBrief;
  const raw = String(entry.content || '').replace(/<%#[\s\S]*?%>/g, '').trim();
  if (theme === 'minimal') {
    return `<div class="aw-mj-para">${esc(raw || briefOf(entry) || '暂无详细记述。')}</div>`;
  }

  const sections = loreParseSections(raw, entry.name);
  if (!sections.length) {
    return `<div class="aw-mj-sec"><div class="aw-mj-lbl">☀ 景象</div><div style="white-space:pre-wrap">${esc(briefOf(entry) || '暂无详细记述。')}</div></div>`;
  }

  const quoteKeys = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
  const metaKeys = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|现象分类|现象性质|显现时机|现象烈度|关联趋势|适用大区|适用子区|常见地带|显现地带|时令倾向|时令|适用月份|触发时段|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
  const hookKeys = /^(?:叙事钩子|旅途钩子|观测影响|余韵|交互提示)$/;

  let h = theme === 'parchment' ? '<div class="aw-mj-scroll-div">══ ✦ ══</div>' : '';
  const metaRows = [];
  const flushMeta = () => {
    if (!metaRows.length) return;
    if (theme === 'archive') {
      h += '<table class="aw-mj-table">';
      metaRows.forEach(m => {
        h += `<tr><th>${esc(m.key)}</th><td style="white-space:pre-wrap">${esc(m.text)}</td></tr>`;
      });
      h += '</table>';
    } else {
      h += '<div class="aw-mj-meta">';
      metaRows.forEach(m => {
        h += `<div><span class="aw-mj-chip">${esc(m.key)}</span><span style="white-space:pre-wrap">${esc(m.text)}</span></div>`;
      });
      h += '</div>';
    }
    metaRows.length = 0;
  };

  sections.forEach(sec => {
    if (/^(?:图鉴配图|配图|插图|图片|气象图标|图标)$/.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (metaKeys.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    flushMeta();
    if (quoteKeys.test(sec.key)) {
      h += `<div class="aw-mj-quote"><div class="aw-mj-lbl">✦ ${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
    } else if (hookKeys.test(sec.key)) {
      h += `<div class="aw-mj-hook"><div class="aw-mj-lbl">⚑ ${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
    } else if (sec.key) {
      const icon = sec.key === '景象' ? '☀ ' : '◈ ';
      h += `<div class="aw-mj-sec"><div class="aw-mj-lbl">${icon}${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
    } else {
      h += `<div class="aw-mj-sec" style="white-space:pre-wrap">${esc(text)}</div>`;
    }
  });
  flushMeta();
  return h;
}

module.exports = {
  formatCreatureSections,
  formatLoreSections,
  formatLoreJournalHtml
};
