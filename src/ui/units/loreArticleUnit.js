const { esc } = require('../host/domUtils');
const {
  cleanIllustrationUrl, renderCodexIllustrationHtml, bindCodexIllustrationEvents,
  unlockAndShareCodexEntry, toggleStoryShareForUnlockedEntry,
  askCodexInStory, openCodexConfirmDialog, readPureChassisGuard, awOverlayWithCodexCache
} = require('../host/overlayManager');
let awLoreAuthoringApi = null;

const LORE_ILLUSTRATION_KEYS = /^(?:图鉴配图|配图|插图|图片)$/;
const LORE_JOURNAL_SKIP_KEYS = /^(?:图鉴配图|配图|插图|图片|气象图标|图标|编号|状态|刷新模式|入池策略|调度模式)$/;
const LORE_RULE_SECTION_KEYS = /^(?:环境条件|触发条件|出现门限|生态偏好|抽选调度|环境修正|伴生修正|跨槽余波|体型档位|食性角色|社会习性|生态位阶|全局显现|三维约束|三维偏好|五槽与触发条件|寒暑|水汽|魔力|温度|湿度|烈度)$/;
const LORE_META_KEYS = /^(?:外号|俗称|别名|触发词|天象分类|天象层级|气象层级|灾厄等级|环境推力|气象图标|图标|预报简介|地图简介|现象分类|现象性质|显现时机|现象烈度|关联趋势|适用大区|适用子区|出现大区|出现子区|出现城市\/区域|出现地貌|影响大区|专属子区|精细子区|常见地带|显现地带|时令倾向|时令|季节|适用月份|触发时段|天色前提|天气前提|出现条件|安全度|持续上限|触发倾向|源头|交融源头|源头与门槛|触发与门槛|灾厄门槛|门槛|稀有权重|刷新模式)$/;
const LORE_HOOK_KEYS = /^(?:叙事钩子|旅途钩子|观测影响|余韵|交互提示)$/;
const LORE_BODY_KEYS = /^(?:景象|跨槽改写|现象归卷|材料引路)$/;

let awLoreActiveCodexCache = null;
const awLoreCodexCacheBuckets = new WeakMap();

function awLoreCodexCacheSignature(UI) {
  const manualWeather = Object.keys(UI?.weatherManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.weatherRevokedManual || {}).sort().join(',');
  const manualPheno = Object.keys(UI?.phenologyManualLights || {}).sort().join(',') + '|' + Object.keys(UI?.phenologyUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.phenologyRevokedManual || {}).sort().join(',');
  const manualPlant = Object.keys(UI?.plantManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.plantManualLights || {}).sort().join(',');
  const manualMaterial = Object.keys(UI?.materialManualUnlocked || {}).sort().join(',') + '|' + Object.keys(UI?.materialManualLights || {}).sort().join(',');
  return JSON.stringify([
    UI?.msgId ?? null, UI?.selectedRegionId ?? null, UI?.snapshot?.chatId ?? null, UI?.snapshot?.sessionKey ?? null,
    UI?.snapshot?.msgId ?? null, UI?._codexDataRevision || 0, manualWeather, manualPheno, manualPlant, manualMaterial
  ]);
}

function awLoreGetCodexCache(UI, domain, signature) {
  if (!UI || (typeof UI !== 'object' && typeof UI !== 'function')) return awLoreCreateCodexCache(signature);
  let buckets = awLoreCodexCacheBuckets.get(UI);
  if (!buckets) { buckets = new Map(); awLoreCodexCacheBuckets.set(UI, buckets); }
  const key = String(domain || '');
  let cache = buckets.get(key);
  if (!cache || cache.signature !== signature) {
    cache = awLoreCreateCodexCache(signature);
    buckets.set(key, cache);
  }
  return cache;
}

function awLoreScheduleCodexCacheWarm(UI, api, signature, fallbacks = {}) {
  if (!UI || !api || UI._codexWarmSignature === signature) return;
  UI._codexWarmSignature = signature;
  if (UI._codexWarmTimer) clearTimeout(UI._codexWarmTimer);
  UI._codexWarmTimer = setTimeout(() => {
    UI._codexWarmTimer = null;
    if (!UI.codexOpen || UI.destroyed || awLoreCodexCacheSignature(UI) !== signature) { UI._codexWarmSignature = ''; return; }
    const warmDomains = (api.domains?.list?.() || []).filter(domain => domain.capabilities?.includes('inspect')).map(domain => domain.id);
    for (const domain of warmDomains) {
      try {
        const bucket = awLoreGetCodexCache(UI, domain, signature);
        awLoreWithCodexCache(bucket, () => {
          awLoreCachedDomainState(api, domain, fallbacks[domain] || null);
          const catalog = api.domains?.getCatalog?.(domain);
          for (const entry of catalog?.all || []) {
            const subkind = domain === 'creature' ? (entry.subkind === 'plant' ? 'plant' : 'monster') : '';
            resolveCodexEntryPresentation(api, domain, entry, subkind);
          }
        });
      } catch (e) { /* warm caches are best-effort; the target page can retry on demand */ }
    }
  }, 0);
}

function awLoreCancelCodexCacheWarm(UI) {
  if (!UI) return;
  if (UI._codexWarmTimer) clearTimeout(UI._codexWarmTimer);
  UI._codexWarmTimer = null;
  UI._codexWarmSignature = '';
}

function awLoreCreateCodexCache(signature) {
  return { signature, domainCodex: new Map(), evaluated: new Map(), presentations: new Map() };
}

function awLoreWithCodexCache(cache, fn) {
  const previous = awLoreActiveCodexCache;
  awLoreActiveCodexCache = cache || null;
  try { return awOverlayWithCodexCache(cache, fn); } finally { awLoreActiveCodexCache = previous; }
}

function awLoreCachedDomainCodex(api, domain, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.domainCodex?.has(key)) return cache.domainCodex.get(key);
  const value = api?.codex?.getDomainCodex?.(key) || fallback || null;
  cache?.domainCodex?.set(key, value);
  return value;
}

function awLoreCachedEvaluatedState(api, domain, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.evaluated?.has(key)) return cache.evaluated.get(key);
  const value = api?.domains?.getEvaluatedState?.(key) || fallback || null;
  cache?.evaluated?.set(key, value);
  return value;
}

function awLoreCachedPoolPolicy(api, domain, entryId, fallback) {
  const cache = awLoreActiveCodexCache;
  const key = `${String(domain || '')}|${String(entryId || '')}`;
  if (cache?.poolPolicies?.has(key)) return cache.poolPolicies.get(key);
  const value = api?.pool?.getItemPolicy?.(domain, entryId) || fallback || null;
  if (cache) {
    if (!cache.poolPolicies) cache.poolPolicies = new Map();
    cache.poolPolicies.set(key, value);
  }
  return value;
}

function awLoreCachedDomainState(api, domain, fallback) {
  if (!api?.domains?.getEvaluatedState && !api?.codex?.getDomainCodex) return fallback || null;
  const cache = awLoreActiveCodexCache;
  const key = String(domain || '');
  if (cache?.evaluated?.has(`__merged__${key}`)) return cache.evaluated.get(`__merged__${key}`);
  const evaluated = awLoreCachedEvaluatedState(api, key, null);
  const codex = awLoreCachedDomainCodex(api, key, null);
  const value = evaluated || codex ? Object.assign({}, evaluated || {}, codex || {}) : (fallback || null);
  if (value) {
    value.unlocked = Object.assign({}, evaluated?.unlocked || {}, codex?.unlocked || {});
    value.fragmentLights = Object.assign({}, evaluated?.fragmentLights || {}, codex?.fragmentLights || {});
  }
  cache?.evaluated?.set(`__merged__${key}`, value);
  return value;
}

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
  if (domain && typeof awLoreAuthoringApi?.authoring?.stripRuleSections === 'function') {
    try { return awLoreAuthoringApi.authoring.stripRuleSections(domain, str).trim(); } catch (e) { /* conservative prose */ }
  }
  return str.replace(/<%#[\s\S]*?%>/g, '').trim();
}

function loreDetectDossier(rawContent, entryName, entryOrOpts) {
  const raw = loreSanitizeBuiltinProse(rawContent, entryOrOpts);
  const entry = entryOrOpts && typeof entryOrOpts === 'object' ? entryOrOpts : null;
  const domain = loreResolveBuiltinDomain(raw, entryOrOpts);
  let dossier = null;
  if (domain && typeof awLoreAuthoringApi?.authoring?.getEntryDossier === 'function') {
    try { dossier = awLoreAuthoringApi.authoring.getEntryDossier(domain, entry || { name: entryName, content: raw }); } catch (e) { dossier = null; }
  }
  dossier = dossier || { fields: {}, travelerNoteLabel: '', travelerNote: '', publicBody: raw };
  const cleanNoteLabel = /^.+天象[-－—]/.test(String(dossier.travelerNoteLabel || '').trim())
    ? ''
    : String((entry && entry.travelerNoteLabel) || dossier.travelerNoteLabel || '').trim();
  const cleanNoteText = cleanNoteLabel ? String((entry && entry.travelerNote) || dossier.travelerNote || '').trim() : '';
  const cleanPublicBody = dossier.publicBody != null ? loreSanitizeBuiltinProse(dossier.publicBody, entryOrOpts) : raw;
  return { fields: dossier.fields || {}, travelerNoteLabel: cleanNoteLabel, travelerNote: cleanNoteText, publicBody: cleanPublicBody };
}

function loreParseSections(raw, entryName) {
  const lines = raw.split(/\r?\n/);
  const sections = [];
  let cur = null;

  lines.forEach(orig => {
    const line = orig.trim();
    if (!line) return;
    if (/^[^：:]{1,24}[-－—][^：:]{1,32}[：:]\s*$/.test(line)) return;
    if (entryName && /[：:]\s*$/.test(line) && line.replace(/[：:]\s*$/, '').endsWith(entryName)) return;

    const kv = line.match(/^([^\s：:][^：:]{0,24})[：:]\s*(.*)$/);
    if (kv) {
      const k = kv[1].trim();
      const v = kv[2].trim();
      if (LORE_RULE_SECTION_KEYS.test(k)) {
        cur = null;
        return;
      }
      if (!v && (k.includes('-') || k.includes('—') || (entryName && k.includes(entryName)))) {
        cur = null;
        return;
      }
      cur = { key: k, lines: v ? [v] : [] };
      sections.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    } else {
      cur = { key: '', lines: [line] };
      sections.push(cur);
    }
  });

  return sections.filter(sec => sec && sec.lines && sec.lines.join('\n').trim().length > 0);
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
  const sceneText = String(dossier.fields['景象'] || dossier.fields['外观特征'] || dossier.fields['核心定义'] || '').trim().replace(/^["“]|["”]$/g, '');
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

function resolveCreatureTravelerNote(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const fields = (entry.fields && typeof entry.fields === 'object') ? entry.fields : {};
  let text = String(entry.travelerNote || '').trim();
  let label = String(entry.travelerNoteLabel || '').trim();
  if (!text) {
    for (const [k, v] of Object.entries(fields)) {
      if (/(?:手记|背后的故事|传闻|目击记)$/.test(String(k || '').trim()) && String(v || '').trim()) {
        label = label || String(k || '').trim();
        text = String(v || '').trim();
        break;
      }
    }
  }
  if (!text) return null;
  const cleanLabel = (!label || /^.+天象[-－—]/.test(label) || /^[A-Za-z0-9_:-]+$/.test(label)) ? '旅人手记' : label;
  return { label: cleanLabel, text };
}

function formatCreatureSections(entry, themeId, { mode = 'peek', canReveal = false, unlocked = false, manual = {}, encounter = {}, peek = new Set(), browseAll = false, occultEnabled = true, occultProperty = undefined } = {}) {
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const treatments = {
    核心定义: ['aw-lore-quote aw-creature-definition', '✦'],
    生命本质: ['aw-lore-sec aw-creature-nature', '◈'],
    生态与习性: ['aw-lore-sec aw-creature-ecology', '◈'],
    性质与神秘学定性: ['aw-lore-sec aw-creature-occult', '◈'],
    能力: ['aw-creature-abilities', '✧'],
    驯养与用途: ['aw-creature-taming', '⚒'],
    互动与用途: ['aw-creature-taming', '⚒'],
    材料价值: ['aw-lore-hook aw-creature-materials', '⚑']
  };
  const peekSet = peek instanceof Set ? peek : new Set(Array.isArray(peek) ? peek : []);
  const note = resolveCreatureTravelerNote(entry);
  let noteSectionHtml = '';
  if (note) {
    const allFrags = Array.isArray(entry?.fragments) ? entry.fragments : [];
    const allFragsPeeked = allFrags.length > 0 && allFrags.every(f => f && peekSet.has(f.key));
    const isNoteEncounter = Boolean(unlocked) || Object.hasOwn(encounter, 'travelerNote') || Object.hasOwn(encounter, 'story');
    const isNoteManual = Object.hasOwn(manual, 'travelerNote') || Object.hasOwn(manual, 'story');
    const isNotePeek = !isNoteEncounter && !isNoteManual && mode === 'peek' && (peekSet.has('travelerNote') || peekSet.has('story') || peekSet.has('__all__') || allFragsPeeked);
    const isNoteBrowse = !isNoteEncounter && !isNoteManual && !isNotePeek && Boolean(browseAll);
    const noteState = isNoteEncounter ? 'encounter' : isNoteManual ? 'manual' : (isNotePeek || isNoteBrowse) ? 'peek' : 'hidden';
    const noteAttrs = `data-aw-codex-fragment="travelerNote" data-aw-codex-fragment-state="${noteState}"`;
    const noteClickable = canReveal && !isNoteEncounter && (!isNoteManual || mode === 'story') && !isNoteBrowse;
    let noteItemHtml = '';
    if (noteState === 'hidden') {
      const length = Array.from(note.text.replace(/\s/g, '')).length;
      const width = Math.max(8, Math.min(28, 4 + Math.ceil(length / 4) * 2));
      const lines = Math.max(1, Math.min(4, Math.ceil(length / 45)));
      const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
      const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
      noteItemHtml = noteClickable
        ? `<button type="button" class="aw-creature-fragment" ${noteAttrs} aria-pressed="false" aria-label="${esc(note.label)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
        : `<div class="aw-creature-fragment" ${noteAttrs}>${mask}</div>`;
    } else {
      const content = `<div class="aw-creature-child"><div class="aw-lore-txt">${esc(note.text)}</div></div>`;
      const titleHint = isNotePeek ? '仅临时偷看 · 点击盖回遮罩' : isNoteManual ? '已告诉故事正文 · 点击盖回遮罩' : '';
      noteItemHtml = noteClickable
        ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${noteState}" ${noteAttrs} aria-pressed="true" aria-label="${esc(note.label)}：${isNotePeek ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${content}</button>`
        : `<div class="aw-creature-fragment aw-creature-fragment--${noteState}" ${noteAttrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${content}</div>`;
    }
    noteSectionHtml = `<section class="aw-lore-quote aw-creature-note" data-aw-creature-section="${esc(note.label)}" data-aw-creature-note="1">
      <h3 class="aw-lore-lbl aw-creature-heading"><span aria-hidden="true">✦</span> ${esc(note.label)}</h3>
      <div class="aw-creature-items">${noteItemHtml}</div>
    </section>`;
  }
  const groups = new Map();
  for (const fragment of entry?.fragments || []) {
    const { key, label, group, name } = fragment;
    let text = fragment.text;
    const isOccultFrag = key === 'occultProperty' || label === '性质与神秘学定性';
    if (isOccultFrag && occultEnabled === false) continue;
    const heading = group === 'ability' ? '能力' : group === 'drop' ? '材料价值' : label;
    if (!groups.has(heading)) groups.set(heading, []);
    const items = groups.get(heading);
    const isEncounter = Object.hasOwn(encounter, key);
    const isManual = Object.hasOwn(manual, key);
    const isPeek = !isEncounter && !isManual && mode === 'peek' && peek.has(key);
    const isBrowse = !isEncounter && !isManual && !isPeek && browseAll;
    const itemLabel = group === 'field' ? label : `${heading} ${items.length + 1}`;
    let state = isEncounter ? 'encounter' : isManual ? 'manual' : (isPeek || isBrowse) ? 'peek' : 'hidden';
    if (isOccultFrag) {
      if (occultProperty !== undefined && !isPeek && !isBrowse) {
        if (!occultProperty) {
          state = 'hidden';
        } else {
          text = occultProperty;
        }
      }
    }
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
  if (noteSectionHtml) sections.push(noteSectionHtml);
  for (const [label, items] of groups) {
    const [style, icon] = Object.hasOwn(treatments, label) ? treatments[label] : ['aw-lore-sec', ''];
    sections.push(`<section class="${style}" data-aw-creature-section="${esc(label)}">
      <h3 class="aw-lore-lbl aw-creature-heading">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${esc(label)}</h3>
      <div class="aw-creature-items">${items.join('')}</div>
    </section>`);
  }
  if (!groups.size && !noteSectionHtml) sections.push('<div class="aw-lore-para">暂无可点亮的档案字段。</div>');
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

function extractShortGradeLabel(entry, domainHint, raw = false) {
  if (!entry || typeof entry !== 'object') return '';
  const rawGrade = String(
    entry.grade
    || (entry.fields && (entry.fields['品质与层级'] || entry.fields['生命层级'] || entry.fields['现象烈度'] || entry.fields['天象层级'] || entry.fields['气象层级']))
    || entry.lifeLevel
    || entry.severityLabel
    || entry.tierLabel
    || ''
  ).trim();
  if (!rawGrade) {
    if (domainHint === 'plant' || entry.subkind === 'plant') return '植物生态';
    if (domainHint === 'material' || entry.domain === 'material') return '物产素材';
    return '';
  }
  if (raw) return rawGrade;
  const cnNum = value => {
    const text = String(value).replace(/[０-９]/g, ch => String(ch.charCodeAt(0) - 0xff10));
    if (/^\d+$/.test(text)) return String(Number(text));
    const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (text === '十') return '10';
    if (text.includes('十')) {
      const [tens, ones] = text.split('十');
      return String((tens ? digits[tens] : 1) * 10 + (ones ? digits[ones] : 0));
    }
    return digits[text] != null ? String(digits[text]) : text;
  };
  const normalized = rawGrade.replace(/第\s*([一二三四五六七八九十两0-9０-９]+)\s*层级/g, (_, n) => `第${cnNum(n)}层级`);
  const match = normalized.match(/^(.*?)[（(]([^）)]*)[）)]/);
  if (!match) return normalized;
  const prefix = match[1].trim();
  const detail = match[2];
  const levels = [...new Set([...detail.matchAll(/第\s*(\d+)\s*层级/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
  if (levels.length >= 2) return `${prefix}（第${levels[0]}-${levels[levels.length - 1]}层级）`;
  if (levels.length === 1) return `${prefix}（第${levels[0]}层级）`;
  if (normalized.length > 16) return prefix;
  return normalized;
}

function formatCodexEntryIdentity(entry, domain, revealed = false) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const subkind = String(e.subkind || e.subdomain || '').trim();
  const dom = String(domain || e.domain || '').trim();
  const isPlant = subkind === 'plant' || dom === 'plant';
  const isMaterial = dom === 'material' || subkind === 'material';
  const fallbackLabel = isPlant
    ? '奇异植物'
    : (isMaterial ? '超凡材料' : (dom === 'creature' ? '未知生物' : (dom === 'phenology' ? '世界现象' : '特殊天象')));
  const rawCategory = String(
    e.category
    || e.classification
    || (e.fields && (e.fields['植物分类'] || e.fields['材料分类'] || e.fields['生物分类'] || e.fields['现象分类'] || e.fields['天象分类']))
    || ''
  ).trim();
  const entryName = String(e.name || e.displayName || e.title || '').trim();
  const EN_CATEGORY_MAP = {
    monster: '魔物', creature: '生物', plant: '奇异植物', material: '超凡材料',
    weather: '特殊天象', celestial: '星穹天象', phenology: '世界现象',
    natural: '自然', beast: '野兽', construct: '魔造', elemental: '元素',
    undead: '亡灵', aberration: '异怪', dragon: '龙裔', legendary: '传说级',
    herb: '草本', mineral: '矿物', ore: '矿石', crystal: '晶石'
  };
  const sanitizeCategoryToken = (token, fb) => {
    const clean = String(token || '').trim();
    if (!clean) return fb;
    const lower = clean.toLowerCase();
    if (EN_CATEGORY_MAP[lower]) return EN_CATEGORY_MAP[lower];
    if (/^(?:all|any|none|null|undefined|unknown|default|macrocategory|category|classification)$/i.test(clean)) return fb;
    if (/^[A-Za-z0-9_:-]+$/.test(clean)) return fb;
    return clean;
  };
  const creatureMacro = dom === 'creature' && /^(?:魔造使魔|魔造生物|人造造物)[-－—]/.test(rawCategory) ? '魔造' : null;
  const rawMacro = creatureMacro || rawCategory.replace(/[（(][^）)]*[）)]/g, '').split(/\s*[-－—~～·/／|｜]\s*/)[0].trim() || fallbackLabel;
  const parsedMacro = String(rawMacro || fallbackLabel)
    .replace(/[（(][^）)]*[）)]/g, '')
    .split(/\s*[-－—~～·/／|｜]\s*/)[0]
    .trim() || fallbackLabel;
  const macroCategory = sanitizeCategoryToken(parsedMacro, fallbackLabel);
  const rawFullCandidate = String(
    e.classification
    || (e.fields && (e.fields['植物分类'] || e.fields['材料分类'] || e.fields['生物分类']))
    || rawCategory
    || macroCategory
  ).trim() || macroCategory;
  const rawFull = /^[A-Za-z0-9_:-]+$/.test(rawFullCandidate) ? sanitizeCategoryToken(rawFullCandidate, macroCategory) : rawFullCandidate;
  const shortGrade = extractShortGradeLabel(e, isPlant ? 'plant' : dom);
  const isRev = Boolean(revealed);
  return {
    macroCategory,
    fullClassification: isRev ? rawFull : macroCategory,
    shortGrade,
    fullGrade: extractShortGradeLabel(e, isPlant ? 'plant' : dom, true),
    displayTitle: isRev ? (entryName || macroCategory) : `??? · 未知${macroCategory}`,
    maskedTitle: `未知${macroCategory} · 临时偷看原图`,
    tagCategoryLabel: isRev ? rawFull : macroCategory,
    buildSubtitle(subOpts = {}) {
      const prefix = subOpts.kindPrefix ? `${subOpts.kindPrefix} · ${macroCategory}` : macroCategory;
      const tail = subOpts.tailLabel || shortGrade || subOpts.fallbackTail || '';
      return tail ? `[${prefix}] · ${tail}` : `[${prefix}]`;
    }
  };
}

function resolveCodexEntryPresentation(api, domain, entry, subkind) {
  if (api?.authoring) awLoreAuthoringApi = api;
  if (!entry || typeof entry !== 'object') return null;
  const dom = String(domain || entry.domain || '').trim();
  const sk = String(subkind || entry.subkind || entry.subdomain || (dom === 'creature' ? 'monster' : '')).trim();
  const entryId = String(
    entry.entryId
    ?? (dom === 'creature' && sk === 'monster' ? entry.codexId : undefined)
    ?? entry.id
    ?? entry.codexId
    ?? entry.w3Id
    ?? entry.name
    ?? ''
  ).trim();
  const cacheKey = `${dom}|${sk}|${entryId}`;
  if (awLoreActiveCodexCache?.presentations?.has(cacheKey)) return awLoreActiveCodexCache.presentations.get(cacheKey);
  if (api?.codex && typeof api.codex.getEntryPresentation === 'function' && entryId) {
    try {
      const pres = api.codex.getEntryPresentation({
        domain: dom,
        ...(dom === 'creature' && sk ? { subkind: sk } : {}),
        entryId
      });
      if (pres && typeof pres === 'object') {
        awLoreActiveCodexCache?.presentations?.set(cacheKey, pres);
        return pres;
      }
    } catch (e) { /* fallback to entry properties */ }
  }
  return {
    ref: { domain: dom, ...(dom === 'creature' && sk ? { subkind: sk } : {}), entryId },
    isRevealed: false,
    displayName: '???',
    category: formatCodexEntryIdentity(entry, dom, false).macroCategory,
    admission: entry.admission || null,
    scheduleKind: entry.scheduleKind || (entry.admission && entry.admission.scheduleKind) || 'random',
    probFrac: entry.admission && entry.admission.poolEligible === false ? null : null,
    activeHere: false,
    guaranteedHere: false,
    occultProperty: null,
    allowedMonths: Array.isArray(entry.allowedMonths) ? entry.allowedMonths : (Array.isArray(entry.months) ? entry.months : (Array.isArray(entry.rule?.time?.months) ? entry.rule.time.months : [])),
    excludedMonths: Array.isArray(entry.excludedMonths) ? entry.excludedMonths : (Array.isArray(entry.rule?.excludedMonths) ? entry.rule.excludedMonths : []),
    allowedPeriods: Array.isArray(entry.allowedPeriods) ? entry.allowedPeriods : (Array.isArray(entry.rule?.time?.allowedPeriods) ? entry.rule.time.allowedPeriods : (Array.isArray(entry.rule?.time?.periods) ? entry.rule.time.periods : [])),
    biomeIds: Array.isArray(entry.biomeIds) ? entry.biomeIds : []
  };
}

function formatMonthListCompact(months) {
  const nums = [...new Set((Array.isArray(months) ? months : []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12))];
  if (!nums.length || nums.length === 12) return '';
  if (nums.length >= 2 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1)) {
    return `${nums[0]}–${nums[nums.length - 1]}月`;
  }
  return nums.map(n => `${n}月`).join('、');
}

function formatCodexMonthsDisplay(allowedMonths, excludedMonths, rawFallback = '') {
  const allowedStr = formatMonthListCompact(allowedMonths);
  const excludedStr = formatMonthListCompact(excludedMonths);
  if (allowedStr && excludedStr) return `${allowedStr}（不含 ${excludedStr}）`;
  if (allowedStr) return allowedStr;
  if (excludedStr) return `全年（不含 ${excludedStr}）`;
  const text = String(rawFallback || '').trim();
  if (!text || text === '全年皆可' || text === '全年' || text === '无' || /^(?:all|any|every|\*|none|null|undefined|default|always|full)$/i.test(text)) return '全年皆可';
  const isExplicitExclude = /^(?:排除|不含|除)/.test(text);
  const posMatches = [...text.matchAll(/(?:^|[、,，;；\s])[-−]?(\d{1,2})\s*月/g)].map(m => Number(m[1])).filter(n => n >= 1 && n <= 12);
  if (posMatches.length > 0 && !isExplicitExclude) {
    return formatMonthListCompact(posMatches) || '全年皆可';
  }
  if (posMatches.length > 0 && isExplicitExclude) {
    return `全年（不含 ${formatMonthListCompact(posMatches)}）`;
  }
  if (/^[A-Za-z0-9_:-]+$/.test(text)) return '全年皆可';
  return text;
}

function formatCodexPeriodsDisplay(allowedPeriods, rawFallback = '') {
  const PERIOD_CN = {
    dawn: '破晓', morning: '清晨', day: '白昼', daytime: '白昼',
    noon: '正午', afternoon: '午后', dusk: '黄昏', evening: '傍晚',
    night: '夜晚', midnight: '午夜',
    all: '全天', any: '全天', every: '全天', always: '全天'
  };
  const rawList = Array.isArray(allowedPeriods) ? allowedPeriods : (allowedPeriods ? [allowedPeriods] : []);
  if (rawList.some(p => /^(?:all|any|every|\*|always|全天|昼夜皆可)$/i.test(String(p || '').trim()))) {
    return '昼夜皆可';
  }
  const list = rawList
    .map(p => {
      const k = String(p || '').trim();
      return PERIOD_CN[k.toLowerCase()] || (/^[A-Za-z0-9_:-]+$/.test(k) ? '' : k);
    })
    .filter(Boolean);
  if (list.length > 0 && list.length < 4) return list.join('、');
  if (list.length >= 4) return '昼夜皆可';
  const raw = String(rawFallback || '').trim();
  if (!raw || raw === '无' || /^(?:all|any|every|\*|none|null|undefined|default|always)$/i.test(raw) || /^[A-Za-z0-9_:-]+$/.test(raw)) {
    return '昼夜皆可';
  }
  return raw;
}

const CODEX_BIOME_CN_FALLBACK = {
  forest: '森林', woodland: '林地', woods: '森林', jungle: '雨林',
  mountain: '山地', mountains: '山地', alpine: '高山', peak: '山峰', cliff: '崖壁',
  highland: '高原', plateau: '高原', hill: '丘陵', hills: '丘陵',
  plain: '平原', plains: '平原', grassland: '草原', meadow: '草甸', steppe: '荒原',
  desert: '荒漠', sand: '沙地', wasteland: '荒原', badlands: '恶地',
  swamp: '沼泽', marsh: '湿地', wetland: '湿地', bog: '泥沼',
  river: '河湖', lake: '河湖', water: '水域', stream: '溪流',
  coast: '海岸', coastal: '海岸', sea: '海洋', ocean: '海洋', island: '海岛', beach: '滩涂',
  cave: '洞穴', cavern: '洞穴', underground: '地下', subterranean: '地下', mine: '矿道',
  snow: '雪原', ice: '冰川', glacier: '冰川', tundra: '冻土', frost: '霜原',
  volcano: '火山', volcanic: '火山', lava: '熔岩', ash: '灰烬地',
  ruin: '遗迹', ruins: '遗迹', ancient_ruins: '古迹', battlefield: '古战场',
  urban: '聚落', city: '城镇', town: '村镇', village: '村落', farmland: '农田',
  canyon: '峡谷', valley: '山谷', gorge: '峡谷', oasis: '绿洲',
  all: '全地貌', any: '全地貌', every: '全地貌'
};

function formatCodexBiomesDisplay(biomeIds, api, rawFallback = '') {
  const ids = Array.isArray(biomeIds) ? biomeIds.filter(Boolean) : [];
  if (ids.length > 0) {
    const lex = api?.environment && typeof api.environment.getBiomeLexicon === 'function'
      ? api.environment.getBiomeLexicon()
      : null;
    const byId = new Map(Array.isArray(lex) ? lex.map(r => [r.id, r.label]) : []);
    const labels = [...new Set(ids.map(id => {
      const k = String(id || '').trim();
      const mapped = byId.get(k) || CODEX_BIOME_CN_FALLBACK[k.toLowerCase()];
      if (mapped) return mapped;
      return /^[A-Za-z0-9_:-]+$/.test(k) ? '' : k;
    }).filter(Boolean))];
    if (labels.length > 0) return labels.join('、');
  }
  const fb = String(rawFallback || '').trim();
  if (!fb || /^(?:none|null|undefined)$/i.test(fb)) return '';
  if (/^(?:all|any|every|\*)$/i.test(fb)) return '全地貌';
  if (CODEX_BIOME_CN_FALLBACK[fb.toLowerCase()]) return CODEX_BIOME_CN_FALLBACK[fb.toLowerCase()];
  if (/^[A-Za-z0-9_:-]+$/.test(fb)) return '';
  return fb;
}

function stripOccultClause(text, occultEnabled = true) {
  const raw = String(text || '').trim();
  if (!raw || occultEnabled !== false) return raw;
  return raw
    .replace(/[（(][^）)]*(?:星曜|命途|占星|黄道|神秘学|相位|曜)[^）)]*[）)]/g, '')
    .replace(/(?:^|[，,；;。])\s*[^，,；;。]*(?:星曜|命途|占星|神秘学象征)[^，,；;。]*/g, '')
    .replace(/^[，,；;。\s]+/, '')
    .trim();
}

function extractResourceUsageChildren(entry) {
  const rec = entry && entry.fieldRecords && entry.fieldRecords['特性与用途'];
  if (rec && Array.isArray(rec.children) && rec.children.length > 0) {
    return rec.children
      .map(c => ({
        name: String(c.key || '').trim(),
        text: String(c.text || c.value || '').trim()
      }))
      .filter(c => c.name || c.text);
  }
  const rawUsage = String((entry && entry.fields && entry.fields['特性与用途']) || (entry && entry.usage) || '').trim();
  if (!rawUsage) return [];
  const lines = rawUsage.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    const m = line.match(/^([^\s:：][^:：]{0,28})\s*[:：]\s*(.+)$/);
    if (m) {
      parsed.push({ name: m[1].trim(), text: m[2].trim() });
    } else if (parsed.length > 0) {
      parsed[parsed.length - 1].text += `\n${line}`;
    } else {
      parsed.push({ name: '', text: line });
    }
  }
  return parsed;
}

function formatResourceFragmentSections(entry, themeId, fragOpts) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const o = fragOpts || {};
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const mode = o.mode === 'story' ? 'story' : 'peek';
  const canReveal = Boolean(o.canReveal !== false);
  const manual = o.manual || {};
  const encounterRaw = o.encounter;
  const encounterBag = encounterRaw && typeof encounterRaw === 'object' ? encounterRaw : null;
  const encounter = encounterBag ? true : Boolean(encounterRaw);
  const encounterHasKey = key => {
    if (!encounterBag || !key) return false;
    if (typeof encounterBag.has === 'function') return Boolean(encounterBag.has(key));
    if (!Object.prototype.hasOwnProperty.call(encounterBag, key)) return false;
    const value = encounterBag[key];
    return value !== false && value != null;
  };
  const encounterUnlocks = key => {
    if (!encounterBag) return Boolean(encounter);
    if (encounterHasKey(key)) return true;
    const k = String(key || '');
    if (k === 'harvest') return encounterHasKey('growth') || encounterHasKey('获取与生长环境') || encounterHasKey('获取与保存方式');
    if (k.startsWith('use_')) return encounterHasKey('usage') || encounterHasKey('特性与用途');
    if (k === 'definition') return encounterHasKey('核心定义');
    if (k === 'appearance') return encounterHasKey('外观特征') || encounterHasKey('外形');
    if (k === 'story') return encounterHasKey('背后的故事') || encounterHasKey('旅人手记');
    if (k === 'occult') return encounterHasKey('性质与神秘学定性');
    if (k === 'links') return encounterHasKey('生态关联与来源');
    return false;
  };
  const peekSet = o.peek instanceof Set ? o.peek : new Set(Array.isArray(o.peek) ? o.peek : []);
  const browseAll = Boolean(o.browseAll);
  const occultEnabled = o.occultEnabled !== false;
  const renderLinkChip = typeof o.renderLinkChip === 'function' ? o.renderLinkChip : null;
  const fields = (e.fields && typeof e.fields === 'object') ? e.fields : {};

  const sectionDefs = [];
  const storyText = String(e.travelerNote || fields['背后的故事'] || fields['旅人手记'] || '').trim();
  if (storyText) {
    sectionDefs.push({
      heading: '背后的故事',
      style: 'aw-lore-quote',
      icon: '✦',
      items: [{ key: 'story', label: '背后的故事', name: '', text: storyText }]
    });
  }

  const defText = String(fields['核心定义'] || e.summary || '').trim();
  if (defText) {
    sectionDefs.push({
      heading: '核心定义',
      style: 'aw-lore-sec',
      icon: '◈',
      items: [{ key: 'definition', label: '核心定义', name: '', text: defText }]
    });
  }

  const appText = String(fields['外观特征'] || fields['外形'] || e.appearance || '').trim();
  if (appText) {
    sectionDefs.push({
      heading: '外观特征',
      style: 'aw-lore-sec',
      icon: '◈',
      items: [{ key: 'appearance', label: '外观特征', name: '', text: appText }]
    });
  }

  if (occultEnabled !== false) {
    const authOccult = o.occultProperty !== undefined ? o.occultProperty : undefined;
    const isOccultPeeked = peekSet.has('occult') || peekSet.has('__all__') || browseAll;
    const rawOccult = (authOccult !== undefined && !isOccultPeeked)
      ? String(authOccult || '').trim()
      : String(authOccult || e.occultProperty || fields['性质与神秘学定性'] || '').trim();
    const hasOccultInEntry = Boolean(authOccult || e.occultProperty || String(fields['性质与神秘学定性'] || '').trim());
    if (hasOccultInEntry) {
      sectionDefs.push({
        heading: '性质与神秘学定性',
        style: 'aw-lore-sec',
        icon: '◈',
        items: [{
          key: 'occult',
          label: '性质与神秘学定性',
          name: '',
          text: rawOccult || String(e.occultProperty || fields['性质与神秘学定性'] || '').trim(),
          forceMask: Boolean(authOccult !== undefined && !authOccult && !isOccultPeeked)
        }]
      });
    }
  }

  const harvestLabel = fields['获取与生长环境'] ? '获取与生长环境' : (fields['获取与保存方式'] ? '获取与保存方式' : '');
  const harvestText = harvestLabel ? String(fields[harvestLabel] || '').trim() : '';
  if (harvestText) {
    sectionDefs.push({
      heading: harvestLabel,
      style: 'aw-lore-sec',
      icon: '◈',
      items: [{ key: 'harvest', label: harvestLabel, name: '', text: harvestText }]
    });
  }

  const usageChildren = extractResourceUsageChildren(e);
  if (usageChildren.length > 0) {
    sectionDefs.push({
      heading: '特性与用途',
      style: 'aw-lore-sec aw-creature-abilities',
      icon: '✧',
      items: usageChildren.map((u, idx) => ({
        key: `use_${idx}`,
        label: `特性与用途 ${idx + 1}`,
        name: u.name,
        text: u.text
      }))
    });
  }

  const crossRows = [];
  for (const [k, linkDomain, linkSubkind] of [
    ['来源生物', 'creature', 'monster'],
    ['来源植物', 'creature', 'plant'],
    ['伴生材料', 'material', ''],
    ['影响', 'material', '']
  ]) {
    const val = String(fields[k] || (k === '来源生物' ? (e.sourceCreature || '') : '') || (k === '影响' ? (e.impactText || '') : '')).trim();
    if (!val || val === '无') continue;
    crossRows.push({ fieldKey: k, val, linkDomain, linkSubkind });
  }
  if (crossRows.length > 0) {
    const crossText = crossRows.map(r => `${r.fieldKey}：${r.val}`).join(' ｜ ');
    const crossHtml = crossRows.map(r => {
      const rendered = renderLinkChip
        ? renderLinkChip(r.fieldKey, r.val, r.linkDomain, r.linkSubkind)
        : (r.fieldKey === '影响' || r.fieldKey === '来源生物' || r.fieldKey === '来源植物' || r.fieldKey === '伴生材料'
          ? renderLoreCrossLinks(r.val)
          : esc(r.val));
      return `<div><span class="aw-lore-chip">${esc(r.fieldKey)}</span><span>${rendered}</span></div>`;
    }).join('');
    sectionDefs.push({
      heading: '生态关联与来源',
      style: 'aw-lore-sec',
      icon: '◈',
      items: [{ key: 'links', label: '生态关联与来源', name: '', text: crossText, html: `<div class="aw-lore-meta" style="margin-top:0">${crossHtml}</div>` }]
    });
  }

  const sectionsHtml = [];
  if (theme === 'parchment') {
    sectionsHtml.push('<div class="aw-lore-scroll-div" aria-hidden="true">══ ✦ ══</div>');
  }

  for (const sec of sectionDefs) {
    const itemHtmlList = [];
    for (const item of sec.items) {
      const key = String(item.key);
      const isEnc = encounterUnlocks(key) && !item.forceMask;
      const isMan = !isEnc && Boolean(manual[key]) && !item.forceMask;
      const isPk = !isEnc && !isMan && (peekSet.has(key) || peekSet.has('__all__'));
      const isBr = !isEnc && !isMan && !isPk && browseAll && !item.forceMask;
      const state = isEnc ? 'encounter' : (isMan ? 'manual' : ((isPk || isBr) ? 'peek' : 'hidden'));
      const attrs = `data-aw-codex-fragment="${esc(key)}" data-aw-creature-fragment="${esc(key)}" data-aw-creature-fragment-state="${state}"`;
      const clickable = canReveal && !isEnc && !isBr;

      if (state === 'hidden') {
        const len = Array.from(`${item.name || ''}${item.text || ''}`.replace(/\s/g, '')).length;
        const width = Math.max(6, Math.min(28, 4 + Math.ceil(len / 4) * 2));
        const lines = Math.max(1, Math.min(4, Math.ceil(len / 45)));
        const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
        const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
        itemHtmlList.push(clickable
          ? `<button type="button" class="aw-creature-fragment" ${attrs} aria-pressed="false" aria-label="${esc(item.label)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
          : `<div class="aw-creature-fragment" ${attrs}>${mask}</div>`);
      } else {
        const innerBody = item.html != null
          ? item.html
          : `<div class="aw-creature-child">${item.name ? `<strong class="aw-lore-chip aw-creature-child-name">${esc(item.name)}</strong>` : ''}<div class="aw-lore-txt">${esc(item.text)}</div></div>`;
        const titleHint = isPk ? '仅临时偷看 · 点击盖回遮罩' : (isMan ? '已告诉故事正文 · 点击盖回遮罩' : '');
        itemHtmlList.push(clickable
          ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs} aria-pressed="true" aria-label="${esc(item.label)}：${isPk ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${innerBody}</button>`
          : `<div class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${innerBody}</div>`);
      }
    }
    const iconHtml = sec.icon ? `<span aria-hidden="true">${sec.icon}</span> ` : '';
    sectionsHtml.push(`<section class="${sec.style || 'aw-lore-sec'}" data-aw-codex-section="${esc(sec.heading)}" data-aw-creature-section="${esc(sec.heading)}">
      <h3 class="aw-lore-lbl aw-creature-heading">${iconHtml}${esc(sec.heading)}</h3>
      <div class="aw-creature-items">${itemHtmlList.join('')}</div>
    </section>`);
  }

  if (!sectionsHtml.length) {
    sectionsHtml.push('<div class="aw-lore-para">暂无可点亮的档案字段。</div>');
  }
  return `<div class="aw-creature-dossier aw-codex-fragment-dossier" data-aw-creature-theme="${theme}">${sectionsHtml.join('')}</div>`;
}

function codexDetailStopEvent(ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
}

function bindCodexDetailActions(containerEl, spec) {
  if (!containerEl || !spec || typeof spec !== 'object') return;
  const s = spec;
  const render = () => { if (typeof s.onRender === 'function') s.onRender(true); };
  const bindOne = (selector, handler) => {
    if (!selector || !containerEl.querySelector) return null;
    let el = null;
    for (const part of String(selector).split(',').map(p => p.trim()).filter(Boolean)) {
      el = containerEl.querySelector(part);
      if (el) break;
    }
    if (!el) return null;
    el.onclick = ev => { codexDetailStopEvent(ev); handler(el, ev); };
    return el;
  };
  const bindAll = (selector, handler) => {
    if (!selector || typeof containerEl.querySelectorAll !== 'function') return;
    const seen = new Set();
    for (const part of String(selector).split(',').map(p => p.trim()).filter(Boolean)) {
      for (const el of Array.from(containerEl.querySelectorAll(part) || [])) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (el.getAttribute && (el.getAttribute('data-aw-codex-title-mask') != null || el.getAttribute('data-aw-creature-title-mask') != null || el.getAttribute('data-aw-weather-title-mask') != null || el.getAttribute('data-aw-pheno-title-mask') != null)) continue;
        el.onclick = ev => { codexDetailStopEvent(ev); handler(el, ev); };
      }
    }
  };

  bindAll('[data-aw-codex-peek-entry="1"]', () => {
    if (typeof s.onPeek === 'function') s.onPeek();
    else if (s.pageState) {
      if (s.pageState.peek && typeof s.pageState.peek === 'object') {
        s.pageState.peek.entryId = String(s.entryId || '');
        s.pageState.peek.full = true;
        s.pageState.peek.image = Boolean(s.entry && s.entry.imageUrl);
        if (!(s.pageState.peek.fields instanceof Set)) s.pageState.peek.fields = new Set();
        s.pageState.peek.fields.add('__all__');
        s.pageState.peek.fields.add('__title__');
        (Array.isArray(s.fragments) ? s.fragments : []).forEach(fragment => s.pageState.peek.fields.add(fragment.key));
      }
      s.pageState.peekEntryId = String(s.entryId || '');
      if (!(s.pageState.peekFields instanceof Set)) s.pageState.peekFields = new Set();
      s.pageState.peekFields.add('__all__');
      s.pageState.peekFields.add('__title__');
      (Array.isArray(s.fragments) ? s.fragments : []).forEach(fragment => s.pageState.peekFields.add(fragment.key));
    }
    render();
  });
  bindAll('[data-aw-codex-rehide-entry="1"]', () => {
    if (typeof s.onRehide === 'function') s.onRehide();
    else if (s.pageState) {
      if (s.pageState.peek && typeof s.pageState.peek === 'object') {
        s.pageState.peek.entryId = '';
        s.pageState.peek.full = false;
        s.pageState.peek.image = false;
        if (s.pageState.peek.fields instanceof Set) s.pageState.peek.fields.clear();
      }
      s.pageState.peekEntryId = '';
      if (s.pageState.peekFields instanceof Set) s.pageState.peekFields.clear();
    }
    render();
  });
  bindOne('[data-aw-codex-ask-story="1"]', () => {
    if (typeof s.onAsk === 'function') s.onAsk();
    else askCodexInStory(s.UI, s.opts || {}, s.cuePayload || { domain: s.domain, entryId: s.entryId, name: s.name });
    render();
  });
  bindOne('[data-aw-codex-share-story="1"], [data-aw-creature-cue="1"]', () => {
    if (typeof s.onShare === 'function') { s.onShare(); render(); return; }
    if (readPureChassisGuard(s.opts || {})) return;
    const payload = s.cuePayload || { domain: s.domain, entryId: s.entryId, name: s.name };
    if (!s.masked) {
      toggleStoryShareForUnlockedEntry(s.UI, s.opts || {}, payload);
      render();
      return;
    }
    openCodexConfirmDialog(s.UI, {
      message: '这条线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。',
      acceptLabel: '排入下一轮正文',
      cancelLabel: '取消',
      onAccept: () => {
        unlockAndShareCodexEntry(s.UI, s.opts || {}, payload);
        render();
      }
    });
  });

  bindAll(s.fragmentSelector || '[data-aw-codex-fragment]', (btn, ev) => {
    if (typeof s.onFragment === 'function') { s.onFragment(btn, ev); render(); return; }
    if (!s.pageState) return;
    if (!(s.pageState.peekFields instanceof Set)) s.pageState.peekFields = new Set();
    const key = btn.getAttribute('data-aw-codex-fragment') || btn.getAttribute('data-aw-creature-fragment');
    if (!key) return;
    if (s.pageState.peekFields.has(key)) s.pageState.peekFields.delete(key);
    else s.pageState.peekFields.add(key);
  });

  bindOne(s.titleMaskSelector || '[data-aw-codex-title-mask], [data-aw-weather-title-mask], [data-aw-pheno-title-mask], [data-aw-creature-title-mask], [data-aw-material-title-mask]', () => {
    if (typeof s.onTitleMask === 'function') s.onTitleMask();
    render();
  });
  bindOne(s.resetSelector || '[data-aw-codex-reset="entry"], [data-aw-codex-fragment-reset="entry"], [data-aw-weather-fragment-reset="entry"], [data-aw-pheno-fragment-reset="entry"], [data-aw-creature-fragment-reset="entry"], [data-aw-material-fragment-reset="entry"]', () => {
    if (typeof s.onReset === 'function') s.onReset();
    render();
  });
  bindOne(s.manualSelector || '[data-aw-codex-manual-record="1"], [data-aw-weather-manual-record="1"], [data-aw-pheno-manual-record="1"], [data-aw-creature-manual-record="1"], [data-aw-material-manual-record="1"]', () => {
    if (typeof s.onManualRecord === 'function') s.onManualRecord();
    render();
  });

  // Lightweight host/test DOMs often flatten generated HTML. Materialize the
  // illustration only when the markup is present but no real image node exists.
  if (s.entry && s.entry.imageUrl && typeof containerEl.innerHTML === 'string'
      && containerEl.innerHTML.includes('data-aw-creature-image')
      && !containerEl.querySelector('[data-aw-creature-image]')) {
    const fallbackDoc = containerEl.ownerDocument || (s.UI && s.UI.doc) || (s.UI && s.UI.codexModal && s.UI.codexModal.ownerDocument);
    if (fallbackDoc && typeof fallbackDoc.createElement === 'function') {
      const concealed = Boolean(s.masked);
      const box = fallbackDoc.createElement('div');
      box.setAttribute('data-aw-img-box', concealed ? 'silhouette' : 'revealed');
      box.setAttribute('class', `aw-codex-img-box${concealed ? ' aw-codex-img-box--silhouette' : ''}`);
      const wrap = fallbackDoc.createElement('div');
      wrap.setAttribute('data-aw-creature-image', '1');
      wrap.setAttribute('class', `aw-codex-img-wrap aw-codex-img-wrap--creature${concealed ? ' aw-codex-img-wrap--silhouette aw-codex-img-wrap--peekable' : ''}`);
      if (!concealed) {
        wrap.setAttribute('data-aw-creature-image-zoom', '1');
        wrap.setAttribute('data-aw-img-zoom', '1');
        wrap.setAttribute('title', '点击放大查看高清原图');
      }
      const img = fallbackDoc.createElement('img');
      img.setAttribute('class', `aw-codex-img aw-codex-img--contain${concealed ? ' aw-codex-img--silhouette' : ''}`);
      img.setAttribute('src', s.entry.imageUrl);
      img.setAttribute('alt', concealed ? '' : String(s.entry.name || ''));
      if (concealed) img.setAttribute('aria-hidden', 'true');
      wrap.appendChild(img);
      box.appendChild(wrap);
      containerEl.appendChild(box);
    }
  }

  if (s.illustration !== false) {
    const doc = containerEl.ownerDocument || (s.UI && s.UI.doc) || (s.UI && s.UI.codexModal && s.UI.codexModal.ownerDocument);
    const boxes = typeof containerEl.querySelectorAll === 'function'
      ? Array.from(containerEl.querySelectorAll('[data-aw-img-box]'))
      : [];
    boxes.forEach(box => {
      const img = (box.querySelector ? box.querySelector('.aw-codex-img') : null)
        || (containerEl.querySelector ? containerEl.querySelector('.aw-codex-img') : null);
      const imageUrl = img && img.getAttribute ? img.getAttribute('src') : '';
      if (!imageUrl) return;
      const isSil = box.getAttribute('data-aw-img-box') === 'silhouette' || box.getAttribute('data-aw-img-box') === 'peeked';
      const artSpec = typeof s.illustrationSpec === 'function' ? s.illustrationSpec(box, imageUrl, isSil) : s.illustrationSpec;
      bindCodexIllustrationEvents(containerEl, Object.assign({
        doc,
        imageUrl,
        title: s.name || s.title || '',
        maskedTitle: `未知${s.domainTitle || '词条'} · 临时偷看原图`,
        subtitle: s.domainTitle || '',
        concealed: isSil,
        nameRevealed: !isSil,
        themeSourceEl: s.UI && s.UI.codexModal,
        onToggleImagePeek: nextPeek => {
          if (typeof s.onImagePeek === 'function') s.onImagePeek(nextPeek);
          render();
        }
      }, artSpec || {}));
    });
  }

  if (s.crossLinks !== false) {
    bindAll('[data-aw-material-link], [data-aw-lore-link]', (btn, ev) => {
      if (typeof s.onCrossLink === 'function') s.onCrossLink(btn, ev);
    });
  }
  if (typeof s.extraBindings === 'function') s.extraBindings(containerEl, s);
}

function renderCodexDetailCard(spec) {
  if (spec?.api?.authoring) awLoreAuthoringApi = spec.api;
  const s = spec || {};
  const rootTag = s.rootTag || 'div';
  const rootClass = s.rootClass || 'aw-codex-detail-card';
  const rootAttrs = s.rootAttrs ? ` ${String(s.rootAttrs).trim()}` : '';
  const iconHtml = s.iconHtml || '';
  const titleHtml = s.titleHtml || '';
  const editBtnHtml = s.editBtnHtml || '';
  const tagPillsHtml = s.tagPillsHtml || '';
  const maskActionsHtml = s.maskActionsHtml || '';
  const cueBtnHtml = s.cueBtnHtml || '';
  const extraChipHtml = s.extraChipHtml || '';
  const policyBarHtml = s.policyBarHtml || '';
  const peekBannerHtml = s.peekBannerHtml || '';
  const firstAtHtml = s.firstAtHtml || '';
  const sourceNoticeHtml = s.sourceNoticeHtml || '';
  const illustrationHtml = s.illustrationHtml || '';
  const summaryHtml = s.summaryHtml || '';
  const dossierHtml = s.dossierHtml || '';
  const hookSpec = s.hookSpec || null;

  let hookHtml = '';
  if (hookSpec && hookSpec.mode !== 'hidden') {
    const hookTitle = hookSpec.title || (hookSpec.mode === 'manual_recorded' ? '收录提示' : '探索提示');
    const hookTextBody = hookSpec.textHtml != null ? hookSpec.textHtml : esc(hookSpec.text || '');
    const hookExtra = hookSpec.extraHtml || '';
    let manualActionsHtml = '';
    if (hookSpec.manualBtnHtml != null) {
      manualActionsHtml = hookSpec.manualBtnHtml
        ? `<div class="aw-lore-hook-actions" style="display:flex;justify-content:flex-end;margin-top:8px">${hookSpec.manualBtnHtml}</div>`
        : '';
    } else if (hookSpec.manualBtnLabel) {
      const btnAttrs = hookSpec.manualBtnAttrs ? ` ${String(hookSpec.manualBtnAttrs).trim()}` : '';
      const disabledAttr = hookSpec.manualBtnDisabled ? ' disabled aria-disabled="true"' : '';
      const titleAttr = hookSpec.manualBtnTitle ? ` title="${esc(hookSpec.manualBtnTitle)}"` : '';
      const activeCls = hookSpec.manualBtnActive ? ' aw-chip--on' : '';
      manualActionsHtml = `<div class="aw-lore-hook-actions" style="display:flex;justify-content:flex-end;margin-top:8px"><button type="button" class="aw-chip${activeCls}" data-aw-codex-manual-record="1"${btnAttrs}${disabledAttr}${titleAttr}>${esc(hookSpec.manualBtnLabel)}</button></div>`;
    }
    const hookAttrs = hookSpec.hookAttrs ? ` ${String(hookSpec.hookAttrs).trim()}` : '';
    hookHtml = `<div class="aw-lore-hook" data-aw-detail-slot="hook"${hookAttrs}><div class="aw-lore-lbl">${esc(hookTitle)}</div><div class="aw-lore-txt">${hookTextBody}</div>${hookExtra}${manualActionsHtml}</div>`;
  }

  return `<${rootTag} class="${esc(rootClass)}" data-aw-codex-detail-card="1"${rootAttrs}>`
    + `<div class="aw-card-head aw-codex-detail-head" data-aw-detail-slot="head">`
    + `<div class="aw-codex-detail-title-wrap" style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;flex-wrap:wrap">${iconHtml}${titleHtml}</div>`
    + (editBtnHtml ? `<div class="aw-codex-detail-head-tools" style="display:inline-flex;align-items:center;gap:4px">${editBtnHtml}</div>` : '')
    + `</div>`
    + `<div class="aw-chip-row aw-codex-detail-chips" data-aw-detail-slot="chips">`
    + `${tagPillsHtml}${maskActionsHtml}${cueBtnHtml}${extraChipHtml}${policyBarHtml}`
    + `</div>`
    + `${peekBannerHtml}${firstAtHtml}${sourceNoticeHtml}`
    + `${illustrationHtml}`
    + (summaryHtml ? `<div class="aw-codex-detail-summary" data-aw-detail-slot="summary">${summaryHtml}</div>` : '')
    + `<div class="aw-codex-detail-body" data-aw-detail-slot="body">${dossierHtml}</div>`
    + `${hookHtml}`
    + `</${rootTag}>`;
}

module.exports = {
  formatCreatureSections,
  renderLoreCrossLinks,
  formatLoreSections,
  formatLoreJournalHtml,
  extractLoreFragmentList,
  formatLoreFragmentSections,
  extractShortGradeLabel,
  formatCodexEntryIdentity,
  resolveCodexEntryPresentation,
  awLoreCodexCacheSignature,
  awLoreGetCodexCache,
  awLoreScheduleCodexCacheWarm,
  awLoreCancelCodexCacheWarm,
  awLoreCreateCodexCache,
  awLoreWithCodexCache,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedDomainState,
  awLoreCachedPoolPolicy,
  extractResourceUsageChildren,
  formatCodexMonthsDisplay,
  formatCodexPeriodsDisplay,
  formatCodexBiomesDisplay,
  formatResourceFragmentSections,
  renderCodexDetailCard,
  bindCodexDetailActions,
  CUSTOM_DOMAIN_FIELD_SLOTS,
  CUSTOM_DOMAIN_LAYOUT_PRESETS,
  inferCustomFieldSlot,
  resolveCustomManifestLayout,
  renderCustomDomainArticleHtml
};
