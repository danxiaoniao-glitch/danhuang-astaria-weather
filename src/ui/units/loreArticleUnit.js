const { esc } = require('../host/domUtils');
const { cleanIllustrationUrl, renderCodexIllustrationHtml } = require('../host/overlayManager');
const { readLoreDossier } = require('../../loreScanner');
const { stripXsmRuleSectionsForProse } = require('../../xsmYamlCompiler');

const LORE_ILLUSTRATION_KEYS = /^(?:图鉴配图|配图|插图|图片)$/;
const LORE_JOURNAL_SKIP_KEYS = /^(?:图鉴配图|配图|插图|图片|气象图标|图标)$/;
const LORE_RULE_SECTION_KEYS = /^(?:环境条件|触发条件|出现门限|生态偏好|抽选调度|环境修正|伴生修正|跨槽余波|体型档位|食性角色|社会习性|生态位阶|全局显现)$/;
const LORE_META_KEYS = /^(?:天象分类|天象层级|气象层级|灾厄等级|环境推力|气象图标|图标|预报简介|地图简介|现象分类|现象性质|显现时机|现象烈度|关联趋势|适用大区|适用子区|影响大区|专属子区|精细子区|常见地带|显现地带|时令倾向|时令|季节|适用月份|触发时段|出现条件|安全度|触发倾向|源头|交融源头|源头与门槛|触发与门槛|灾厄门槛|门槛|稀有权重)$/;
const LORE_HOOK_KEYS = /^(?:叙事钩子|旅途钩子|观测影响|余韵|交互提示)$/;
const LORE_BODY_KEYS = /^(?:景象|跨槽改写|现象归卷|材料引路)$/;

function loreIsKnownSystemKey(key) {
  if (!key) return true;
  return LORE_ILLUSTRATION_KEYS.test(key)
    || LORE_RULE_SECTION_KEYS.test(key)
    || LORE_META_KEYS.test(key)
    || LORE_HOOK_KEYS.test(key)
    || LORE_BODY_KEYS.test(key);
}

function loreResolveBuiltinDomain(rawContent, entryOrOpts) {
  const entry = entryOrOpts && typeof entryOrOpts === 'object' ? entryOrOpts : null;
  if (entry && (entry._manifest || String(entry.domain || '').startsWith('custom_'))) return null;
  if (typeof entryOrOpts === 'string' && entryOrOpts.startsWith('custom_')) return null;
  if (typeof entryOrOpts === 'string' && ['weather', 'phenology', 'creature', 'phenomena'].includes(entryOrOpts)) {
    return entryOrOpts === 'phenomena' ? 'phenology' : entryOrOpts;
  }
  if (entry) {
    const dom = entry.domain === 'phenomena' ? 'phenology' : entry.domain;
    if (dom === 'weather' || dom === 'phenology' || dom === 'creature') return dom;
    if (String(entry.id || '').startsWith('phenology:') || entry.valence || entry.severityLabel) return 'phenology';
    if (entry.classification || entry.lifeLevel || String(entry.codexId || '').startsWith('creature:')) return 'creature';
    if (entry.tier) return 'weather';
  }
  const firstLine = (String(rawContent || '').split(/\r?\n/)[0] || '').trim();
  if (/^.+天象[-－—][^：:]+[：:]\s*$/.test(firstLine)) return 'weather';
  return 'weather';
}

function loreSanitizeBuiltinProse(rawContent, entryOrOpts) {
  const str = String(rawContent || '');
  const domain = loreResolveBuiltinDomain(str, entryOrOpts);
  if (!domain) return str.replace(/<%#[\s\S]*?%>/g, '').trim();
  if (typeof stripXsmRuleSectionsForProse === 'function') {
    return stripXsmRuleSectionsForProse(str, domain).trim();
  }
  return str.replace(/<%#[\s\S]*?%>/g, '').trim();
}

function loreDetectDossier(rawContent, entryName, entryOrOpts) {
  const raw = loreSanitizeBuiltinProse(rawContent, entryOrOpts);
  const entry = entryOrOpts && typeof entryOrOpts === 'object' ? entryOrOpts : null;
  const firstLine = (raw.split(/\r?\n/)[0] || '').trim();
  const hasWeatherHeader = /^.+天象[-－—][^：:]+[：:]\s*$/.test(firstLine);
  const domainHint = entry
    ? ((entry.domain === 'phenomena' ? 'phenology' : entry.domain) || (String(entry.id || '').startsWith('phenology:') ? 'phenology' : ((entry.tier || hasWeatherHeader) ? 'weather' : '')))
    : (typeof entryOrOpts === 'string' ? (entryOrOpts === 'phenomena' ? 'phenology' : entryOrOpts) : (hasWeatherHeader ? 'weather' : ''));

  let dossier = null;
  if (domainHint === 'weather' || domainHint === 'phenology') {
    dossier = readLoreDossier(raw, domainHint, entryName);
  }
  if (!dossier) {
    const w = readLoreDossier(raw, 'weather', entryName);
    if (w.travelerNote || hasWeatherHeader) dossier = w;
  }
  if (!dossier) {
    const p = readLoreDossier(raw, 'phenology', entryName);
    if (p.travelerNote) dossier = p;
  }
  if (!dossier) {
    dossier = readLoreDossier(raw, domainHint || 'weather', entryName);
  }
  const cleanNoteLabel = /^.+天象[-－—]/.test(String(dossier.travelerNoteLabel || '').trim())
    ? ''
    : String((entry && entry.travelerNoteLabel) || dossier.travelerNoteLabel || '').trim();
  const cleanNoteText = cleanNoteLabel
    ? String((entry && entry.travelerNote) || dossier.travelerNote || '').trim()
    : '';
  const cleanPublicBody = dossier.publicBody != null
    ? loreSanitizeBuiltinProse(dossier.publicBody, entryOrOpts)
    : raw;
  return {
    fields: dossier.fields || {},
    travelerNoteLabel: cleanNoteLabel,
    travelerNote: cleanNoteText,
    publicBody: cleanPublicBody
  };
}

function loreParseSections(raw, entryName) {
  const lines = raw.split(/\r?\n/);
  const sections = [];
  let cur = null;

  lines.forEach((orig, idx) => {
    const line = orig.trim();
    if (!line) return;
    if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
    if (idx === 0 && entryName && line.replace(/[：:]\s*$/, '').endsWith(entryName)) return;

    const kv = line.match(/^([^\s：:][^：:]{0,24})[：:]\s*(.*)$/);
    if (kv) {
      const k = kv[1].trim();
      if (LORE_RULE_SECTION_KEYS.test(k)) {
        cur = null;
        return;
      }
      cur = { key: k, lines: kv[2] ? [kv[2]] : [] };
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

function loreResolveNoteLabel(sections, detectedLabel) {
  if (detectedLabel) return detectedLabel;
  const firstCustom = (sections || []).find(sec => sec && sec.key && !loreIsKnownSystemKey(sec.key));
  return firstCustom ? firstCustom.key : '';
}

function loreDistillFallbackBrief(entry) {
  if (!entry) return '';
  const content = loreSanitizeBuiltinProse(entry.content || entry.body || '', entry);
  const dossier = loreDetectDossier(content, entry.name, entry);
  const sceneText = String(dossier.fields['景象'] || '').trim().replace(/^["“]|["”]$/g, '');
  if (sceneText) return sceneText;
  const briefText = String(
    dossier.fields['预报简介']
    || dossier.fields['地图简介']
    || dossier.travelerNote
    || ''
  ).trim().replace(/^["“]|["”]$/g, '');
  if (briefText) return briefText;
  const cleanSummary = entry.summary ? loreSanitizeBuiltinProse(String(entry.summary), entry) : '';
  if (cleanSummary && !cleanSummary.endsWith('…')) return cleanSummary;
  const pub = String(dossier.publicBody != null ? dossier.publicBody : content).trim();
  return pub || cleanSummary || `${entry.name || '词条'}已显现。`;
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

function renderLoreCrossLinks(text) {
  const lines = String(text || '').split(/\r?\n/);
  return lines.map(line => {
    const parts = line.split(/[、,，;；]/).map(part => part.trim()).filter(Boolean);
    return parts.map(part => {
      const name = part.replace(/[↑↓]{1,3}\s*\(?[\d.]+x?\)?/gi, '').replace(/\[必现\]/g, '').trim();
      return name ? `<button type="button" class="aw-chip" data-aw-lore-link="${esc(name)}">${esc(part)}</button>` : '';
    }).join(' ');
  }).join('<br>');
}

function formatLoreSections(rawContent, entryName, fallbackSummary, themeId, entryOrOpts) {
  const theme = themeId || 'journal';
  const raw = loreSanitizeBuiltinProse(rawContent, entryOrOpts);
  const cleanFallback = fallbackSummary ? loreSanitizeBuiltinProse(fallbackSummary, entryOrOpts) : '';
  const dossier = loreDetectDossier(raw, entryName, entryOrOpts);
  const sections = loreParseSections(raw, entryName);
  const hasRealContent = sections.length > 0 || Boolean(dossier.travelerNote);
  if (!hasRealContent) {
    return `<div class="aw-lore-para">${esc(cleanFallback || '暂无详细记述。')}</div>`;
  }
  if (theme === 'minimal') {
    const minText = sections.map(s => (s.key ? `${s.key}：${s.lines.join('\n').trim()}` : s.lines.join('\n').trim())).filter(Boolean).join('\n') || dossier.travelerNote || cleanFallback || '暂无详细记述。';
    return `<div class="aw-lore-para">${esc(minText)}</div>`;
  }

  const noteLabel = loreResolveNoteLabel(sections, dossier.travelerNoteLabel);

  let out = theme === 'parchment' ? '<div class="aw-lore-scroll-div">══ ✦ ══</div>' : '';
  let renderedQuote = false;
  const metaRows = [];
  const flushMeta = () => {
    if (!metaRows.length) return;
    if (theme === 'archive') {
      out += '<table class="aw-lore-table">';
      metaRows.forEach(m => {
        out += `<tr><th>${esc(m.key)}</th><td>${/^(?:影响|来源生物|来源植物|伴生材料)$/.test(m.key) ? renderLoreCrossLinks(m.text) : esc(m.text)}</td></tr>`;
      });
      out += '</table>';
    } else {
      out += '<div class="aw-lore-meta">';
      metaRows.forEach(m => {
        out += `<div><span class="aw-lore-chip">${esc(m.key)}</span><span>${/^(?:影响|来源生物|来源植物|伴生材料)$/.test(m.key) ? renderLoreCrossLinks(m.text) : esc(m.text)}</span></div>`;
      });
      out += '</div>';
    }
    metaRows.length = 0;
  };

  const hasInlineNoteSection = Boolean(noteLabel && sections.some(s => s.key === noteLabel));
  if (!hasInlineNoteSection && dossier.travelerNote) {
    out += `<div class="aw-lore-quote"><div class="aw-lore-lbl">✦ ${esc(noteLabel || '手记')}</div><div class="aw-lore-txt">${esc(dossier.travelerNote)}</div></div>`;
    renderedQuote = true;
  }

  sections.forEach(sec => {
    if (LORE_ILLUSTRATION_KEYS.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (LORE_META_KEYS.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    if (!renderedQuote && noteLabel && sec.key === noteLabel) {
      out += `<div class="aw-lore-quote"><div class="aw-lore-lbl">✦ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      renderedQuote = true;
      return;
    }
    flushMeta();
    if (LORE_HOOK_KEYS.test(sec.key)) {
      out += `<div class="aw-lore-hook"><div class="aw-lore-lbl">⚑ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
    } else if (sec.key) {
      out += `<div class="aw-lore-sec"><div class="aw-lore-lbl">◈ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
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
  const briefOf = typeof fallbackBriefFn === 'function'
    ? e => loreSanitizeBuiltinProse(fallbackBriefFn(e), e)
    : loreDistillFallbackBrief;
  const raw = loreSanitizeBuiltinProse(entry.content || entry.body || '', entry);
  const dossier = loreDetectDossier(raw, entry.name, entry);
  const sections = loreParseSections(raw, entry.name);
  if (theme === 'minimal') {
    const minText = (sections.length || dossier.travelerNote)
      ? (sections.map(s => (s.key ? `${s.key}：${s.lines.join('\n').trim()}` : s.lines.join('\n').trim())).filter(Boolean).join('\n') || dossier.travelerNote)
      : '';
    return `<div class="aw-mj-para">${esc(minText || briefOf(entry) || '暂无详细记述。')}</div>`;
  }

  if (!sections.length && !dossier.travelerNote) {
    return `<div class="aw-mj-sec"><div class="aw-mj-lbl">◈ 景象</div><div style="white-space:pre-wrap">${esc(briefOf(entry) || '暂无详细记述。')}</div></div>`;
  }

  const noteLabel = loreResolveNoteLabel(sections, dossier.travelerNoteLabel);

  let h = theme === 'parchment' ? '<div class="aw-mj-scroll-div">══ ✦ ══</div>' : '';
  let renderedQuote = false;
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

  const hasInlineNoteSection = Boolean(noteLabel && sections.some(s => s.key === noteLabel));
  if (!hasInlineNoteSection && dossier.travelerNote) {
    h += `<div class="aw-mj-quote"><div class="aw-mj-lbl">✦ ${esc(noteLabel || '手记')}</div><div style="white-space:pre-wrap">${esc(dossier.travelerNote)}</div></div>`;
    renderedQuote = true;
  }

  sections.forEach(sec => {
    if (LORE_JOURNAL_SKIP_KEYS.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (LORE_META_KEYS.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    if (!renderedQuote && noteLabel && sec.key === noteLabel) {
      h += `<div class="aw-mj-quote"><div class="aw-mj-lbl">✦ ${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
      renderedQuote = true;
      return;
    }
    flushMeta();
    if (LORE_HOOK_KEYS.test(sec.key)) {
      h += `<div class="aw-mj-hook"><div class="aw-mj-lbl">⚑ ${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
    } else if (sec.key) {
      h += `<div class="aw-mj-sec"><div class="aw-mj-lbl">◈ ${esc(sec.key)}</div><div style="white-space:pre-wrap">${esc(text)}</div></div>`;
    } else {
      h += `<div class="aw-mj-sec" style="white-space:pre-wrap">${esc(text)}</div>`;
    }
  });
  flushMeta();
  return h;
}

const CUSTOM_DOMAIN_FIELD_SLOTS = [
  ['pill', '抬头胶囊'],
  ['illustration', '插图/纹章'],
  ['quote', '斜体手记引言'],
  ['meta-grid', '双列属性格'],
  ['section', '正文叙事段落'],
  ['hook', '底部钩子强调框'],
  ['prompt-only', '仅入提示词']
];

const CUSTOM_DOMAIN_LAYOUT_PRESETS = [
  ['parchment-journal', '羊皮纸双栏手账'],
  ['field-archive', '紧凑田野图鉴'],
  ['compact-cards', '简洁条列']
];

const VALID_CUSTOM_SLOTS = new Set(CUSTOM_DOMAIN_FIELD_SLOTS.map(([id]) => id));

function inferCustomFieldSlot(fd, idx, allFields) {
  if (fd && typeof fd.slot === 'string') {
    if (VALID_CUSTOM_SLOTS.has(fd.slot)) return fd.slot;
    return 'section';
  }
  const key = String((fd && (fd.key || fd.label)) || '');
  const type = String((fd && fd.type) || 'text');
  if (/配图|插图|图片|图标|纹章|image|img|icon/i.test(key)) return 'illustration';
  if (/手记|引言|纪要|留名|传单|批注|quote|note/i.test(key)) return 'quote';
  if (/钩子|用途|采摘|配方|交互|余韵|hook/i.test(key)) return 'hook';
  if (type === 'select') return 'pill';
  if (type === 'text' || type === 'number') return 'meta-grid';
  if (type === 'textarea') {
    const taIndices = (allFields || [])
      .map((item, i) => (item && item.type === 'textarea' ? i : -1))
      .filter(i => i >= 0);
    if (taIndices.length > 1 && idx === taIndices[taIndices.length - 1]) {
      return 'hook';
    }
    return 'section';
  }
  return 'section';
}

function resolveCustomManifestLayout(manifest) {
  const m = (manifest && typeof manifest === 'object') ? manifest : {};
  const rawFields = Array.isArray(m.fields) ? m.fields.filter(f => f && String(f.key || '').trim()) : [];
  const rawLayout = (m.layout && typeof m.layout === 'object' && !Array.isArray(m.layout)) ? m.layout : {};

  const presetAlias = {
    'parchment-journal': 'parchment-journal',
    'dossier-split': 'parchment-journal',
    'left-tree-right-article': 'parchment-journal',
    'field-archive': 'field-archive',
    'compact-cards': 'compact-cards',
    'card-grid': 'compact-cards'
  };
  const preset = presetAlias[rawLayout.preset] || 'parchment-journal';

  const firstSelectField = rawFields.find(f => f.type === 'select');
  const groupByField = Object.hasOwn(rawLayout, 'groupByField')
    ? String(rawLayout.groupByField || '').trim()
    : (firstSelectField ? String(firstSelectField.key).trim() : '');

  const firstSubCandidate = rawFields.find(f => f.key !== groupByField && (f.type === 'text' || f.type === 'select' || f.type === 'number'));
  const subtitleField = Object.hasOwn(rawLayout, 'subtitleField')
    ? String(rawLayout.subtitleField || '').trim()
    : (firstSubCandidate ? String(firstSubCandidate.key).trim() : '');

  const showNDimRadar = ['auto', 'always', 'none'].includes(rawLayout.showNDimRadar)
    ? rawLayout.showNDimRadar
    : 'auto';

  const hideWhenLocked = Boolean(
    rawLayout.hideWhenLocked ||
    rawLayout.maskMode === 'encounter-silhouette' ||
    rawLayout.maskMode === 'locked'
  );

  const fields = rawFields.map((fd, idx) => Object.assign({}, fd, {
    slot: inferCustomFieldSlot(fd, idx, rawFields)
  }));

  return {
    preset,
    groupByField,
    subtitleField,
    showNDimRadar,
    hideWhenLocked,
    fields
  };
}

function renderCustomDomainArticleHtml(manifest, entry, opts) {
  const options = opts || {};
  const layout = resolveCustomManifestLayout(manifest);
  const preset = options.preset || layout.preset || 'parchment-journal';
  const entryFields = (entry && entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  const isLocked = Boolean(options.isLocked && layout.hideWhenLocked);

  if (isLocked) {
    let lockedImgHtml = '';
    for (const fd of layout.fields) {
      if (fd.slot !== 'illustration') continue;
      const rawUrl = cleanIllustrationUrl(entryFields[fd.key]);
      if (rawUrl) {
        lockedImgHtml = renderCodexIllustrationHtml({
          imageUrl: rawUrl,
          title: (entry && entry.name) || '自定义词条',
          maskedTitle: '未知词条 · 临时偷看原图',
          concealed: true,
          isPeekedImage: Boolean(options.isPeekedImage),
          nameRevealed: false,
          wrapAttrs: 'data-aw-cd-slot="illustration"'
        });
        break;
      }
    }
    return `<div class="aw-cd-article aw-cd-article--${esc(preset)} aw-cd-article--locked" data-aw-cd-preset="${esc(preset)}" data-aw-cd-locked="1">${lockedImgHtml}<div class="aw-lore-sec"><div class="aw-lore-lbl">未解锁词条</div><div class="aw-note-muted">尚未在当前楼层命中或解锁该词条档案（???）。</div></div></div>`;
  }

  const pills = [];
  const illustrations = [];
  const quotes = [];
  const metaCells = [];
  const sections = [];
  const hooks = [];

  layout.fields.forEach(fd => {
    const slot = fd.slot || 'section';
    if (slot === 'prompt-only') return;
    const rawVal = entryFields[fd.key];
    const val = rawVal != null ? String(rawVal).trim() : '';
    const label = String(fd.label || fd.key || '');
    if (!val) return;

    if (slot === 'pill') {
      pills.push(`<span class="aw-tag-pill" data-aw-cd-slot="pill" data-aw-cd-field="${esc(fd.key)}">${esc(val)}</span>`);
    } else if (slot === 'illustration') {
      const cleanUrl = cleanIllustrationUrl(val);
      if (cleanUrl) {
        illustrations.push(renderCodexIllustrationHtml({
          imageUrl: cleanUrl,
          title: (entry && entry.name) || label,
          concealed: false,
          isPeekedImage: false,
          nameRevealed: true,
          wrapAttrs: `data-aw-cd-slot="illustration" data-aw-cd-field="${esc(fd.key)}"`
        }));
      } else {
        illustrations.push(`<div class="aw-lore-meta aw-cd-emblem-frame" data-aw-cd-slot="illustration" data-aw-cd-field="${esc(fd.key)}"><span class="aw-lore-chip">${esc(label)}</span><span>${esc(val)}</span></div>`);
      }
    } else if (slot === 'quote') {
      quotes.push(`<div class="aw-lore-quote" data-aw-cd-slot="quote" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">✦ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    } else if (slot === 'meta-grid') {
      metaCells.push(`<div class="aw-cd-meta-cell" data-aw-cd-field="${esc(fd.key)}"><span class="aw-lore-chip">${esc(label)}</span><span>${esc(val)}</span></div>`);
    } else if (slot === 'hook') {
      hooks.push(`<div class="aw-lore-hook" data-aw-cd-slot="hook" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">⚑ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    } else {
      sections.push(`<div class="aw-lore-sec" data-aw-cd-slot="section" data-aw-cd-field="${esc(fd.key)}"><div class="aw-lore-lbl">◈ ${esc(label)}</div><div class="aw-lore-txt">${esc(val)}</div></div>`);
    }
  });

  const parts = [];
  if (options.includePillsRow !== false && pills.length > 0) {
    parts.push(`<div class="aw-chip-row aw-cd-pills-row" data-aw-cd-pills="1">${pills.join('')}</div>`);
  }
  if (illustrations.length > 0) parts.push(illustrations.join(''));
  if (quotes.length > 0) parts.push(quotes.join(''));
  if (metaCells.length > 0) {
    parts.push(`<div class="aw-lore-meta aw-cd-meta-grid" data-aw-cd-slot="meta-grid">${metaCells.join('')}</div>`);
  }
  if (sections.length > 0) parts.push(sections.join(''));
  if (hooks.length > 0) parts.push(hooks.join(''));

  if (!parts.length) {
    parts.push('<div class="aw-note-muted">暂无可展示的字段内容。</div>');
  }

  return `<div class="aw-cd-article aw-cd-article--${esc(preset)}" data-aw-cd-preset="${esc(preset)}">${parts.join('')}</div>`;
}

function extractLoreFragmentList(rawContent, entryName, fallbackSummary, entryOrOpts) {
  const raw = loreSanitizeBuiltinProse(rawContent, entryOrOpts);
  const cleanFallback = fallbackSummary ? loreSanitizeBuiltinProse(fallbackSummary, entryOrOpts) : '';
  const dossier = loreDetectDossier(raw, entryName, entryOrOpts);
  const sections = loreParseSections(raw, entryName);
  const noteLabel = loreResolveNoteLabel(sections, dossier.travelerNoteLabel);

  const list = [];
  let renderedQuote = false;
  const metaRows = [];

  const hasInlineNoteSection = Boolean(noteLabel && sections.some(s => s.key === noteLabel));
  if (!hasInlineNoteSection && dossier.travelerNote) {
    list.push({
      key: 'note',
      label: noteLabel || '旅人手记',
      style: 'aw-lore-quote',
      icon: '✦',
      text: dossier.travelerNote
    });
    renderedQuote = true;
  }

  sections.forEach((sec, idx) => {
    if (LORE_ILLUSTRATION_KEYS.test(sec.key)) return;
    const text = sec.lines.join('\n').trim();
    if (!text && !sec.key) return;
    if (!renderedQuote && noteLabel && sec.key === noteLabel) {
      list.push({
        key: 'note',
        label: sec.key,
        style: 'aw-lore-quote',
        icon: '✦',
        text
      });
      renderedQuote = true;
      return;
    }
    if (/^(?:预报简介|地图简介|核心定义)$/.test(sec.key)) {
      list.push({
        key: 'summary',
        label: sec.key,
        style: 'aw-lore-sec',
        icon: '◈',
        text
      });
      return;
    }
    if (/^(?:源头|交融源头|源头与门槛)$/.test(sec.key)) {
      list.push({
        key: 'source',
        label: sec.key,
        style: 'aw-lore-sec',
        icon: '◈',
        text
      });
      return;
    }
    if (LORE_META_KEYS.test(sec.key)) {
      metaRows.push({ key: sec.key, text });
      return;
    }
    if (LORE_HOOK_KEYS.test(sec.key)) {
      list.push({
        key: 'hook',
        label: sec.key,
        style: 'aw-lore-hook',
        icon: '⚑',
        text
      });
      return;
    }
    const secKey = sec.key === '景象' ? 'scene' : `sec_${idx}`;
    list.push({
      key: secKey,
      label: sec.key || '景象',
      style: 'aw-lore-sec',
      icon: '◈',
      text
    });
  });

  if (!list.some(it => it.key === 'summary') && cleanFallback && !raw.includes(cleanFallback)) {
    list.unshift({
      key: 'summary',
      label: '预报简介',
      style: 'aw-lore-sec',
      icon: '◈',
      text: String(cleanFallback).trim()
    });
  }

  if (metaRows.length > 0) {
    list.push({
      key: 'meta',
      label: '条件与特征',
      style: 'aw-lore-sec',
      icon: '◈',
      text: metaRows.map(m => `${m.key}：${m.text}`).join(' ｜ ')
    });
  }

  if (list.length === 0) {
    const cleanBody = sections.map(s => s.lines.join('\n').trim()).filter(Boolean).join('\n');
    list.push({
      key: 'scene',
      label: '景象',
      style: 'aw-lore-sec',
      icon: '◈',
      text: String(cleanFallback || cleanBody || '暂无详细记述。').trim()
    });
  }

  return list;
}

function formatLoreFragmentSections(rawContent, entryName, fallbackSummary, themeId, fragOpts) {
  const o = fragOpts || {};
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const mode = o.mode === 'story' ? 'story' : 'peek';
  const canReveal = Boolean(o.canReveal !== false);
  const manual = o.manual || {};
  const encounter = Boolean(o.encounter);
  const peekSet = o.peek instanceof Set ? o.peek : new Set(Array.isArray(o.peek) ? o.peek : []);
  const browseAll = Boolean(o.browseAll);
  const extraSections = Array.isArray(o.extraSections) ? o.extraSections : [];

  const fragments = extractLoreFragmentList(rawContent, entryName, fallbackSummary, o.entry || o.domain || 'weather')
    .concat(extraSections);

  const sectionsHtml = [];
  if (theme === 'parchment') {
    sectionsHtml.push('<div class="aw-lore-scroll-div" aria-hidden="true">══ ✦ ══</div>');
  }

  for (const frag of fragments) {
    const key = String(frag.key || frag.label);
    const label = String(frag.label || key);
    const text = String(frag.text || '');
    const isEnc = encounter;
    const isMan = !isEnc && Boolean(manual[key]);
    const isPk = !isEnc && !isMan && (peekSet.has(key) || peekSet.has('__all__'));
    const isBr = !isEnc && !isMan && !isPk && browseAll;
    const state = isEnc ? 'encounter' : (isMan ? 'manual' : ((isPk || isBr) ? 'peek' : 'hidden'));
    const attrs = `data-aw-codex-fragment="${esc(key)}" data-aw-creature-fragment="${esc(key)}" data-aw-creature-fragment-state="${state}"`;
    const clickable = canReveal && !isEnc && !isBr;
    const secStyle = frag.style || 'aw-lore-sec';
    const icon = frag.icon ? `<span aria-hidden="true">${frag.icon}</span> ` : '';

    if (state === 'hidden') {
      const len = Array.from(text.replace(/\s/g, '')).length;
      const width = Math.max(6, Math.min(28, 4 + Math.ceil(len / 4) * 2));
      const lines = Math.max(1, Math.min(4, Math.ceil(len / 45)));
      const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
      const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
      const itemHtml = clickable
        ? `<button type="button" class="aw-creature-fragment" ${attrs} aria-pressed="false" aria-label="${esc(label)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
        : `<div class="aw-creature-fragment" ${attrs}>${mask}</div>`;
      sectionsHtml.push(`<section class="${secStyle}" data-aw-codex-section="${esc(label)}" data-aw-creature-section="${esc(label)}">
        <h3 class="aw-lore-lbl aw-creature-heading">${icon}${esc(label)}</h3>
        <div class="aw-creature-items">${itemHtml}</div>
      </section>`);
    } else {
      const innerBody = frag.html != null ? frag.html : `<div class="aw-lore-txt">${esc(text)}</div>`;
      const content = `<div class="aw-creature-child">${innerBody}</div>`;
      const titleHint = isPk ? '仅临时偷看 · 点击盖回遮罩' : (isMan ? '已告诉故事正文 · 点击盖回遮罩' : '');
      const itemHtml = clickable
        ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs} aria-pressed="true" aria-label="${esc(label)}：${isPk ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${content}</button>`
        : `<div class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${content}</div>`;
      sectionsHtml.push(`<section class="${secStyle}" data-aw-codex-section="${esc(label)}" data-aw-creature-section="${esc(label)}">
        <h3 class="aw-lore-lbl aw-creature-heading">${icon}${esc(label)}</h3>
        <div class="aw-creature-items">${itemHtml}</div>
      </section>`);
    }
  }

  return `<div class="aw-creature-dossier aw-codex-fragment-dossier" data-aw-creature-theme="${theme}">${sectionsHtml.join('')}</div>`;
}

module.exports = {
  formatCreatureSections,
  renderLoreCrossLinks,
  formatLoreSections,
  formatLoreJournalHtml,
  extractLoreFragmentList,
  formatLoreFragmentSections,
  CUSTOM_DOMAIN_FIELD_SLOTS,
  CUSTOM_DOMAIN_LAYOUT_PRESETS,
  inferCustomFieldSlot,
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml
};
