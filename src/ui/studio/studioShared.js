const { esc } = require('../host/domUtils');
const { GEO_BIOME_OPTIONS } = require('../../catalog/geoCatalog');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, isStructuredWorldbookTitle } = require('../../catalog/worldbookTitleCatalog');
const { xsmRuleDtoMerge, xsmRuleDtoGet, xsmRuleDtoSet, xsmRuleDtoEqual } = require('./xsmRuleDtoUnit');

function resolveStudioEffectiveGeo(opts) {
  try { return opts?.api?.environment?.getEffectiveGeo?.() || {}; } catch (e) { return {}; }
}

function resolveStudioGeoRevision(opts) {
  try { return Number(opts?.api?.environment?.getGeoRevision?.()) || 0; } catch (e) { return 0; }
}

function resolveStudioRegionOptions(opts) {
  try {
    const list = opts?.api?.authoring?.resolveSignalOptions?.('geo.regions');
    if (Array.isArray(list) && list.length) return list.map(o => [o.value, o.label]);
  } catch (e) { /* API unavailable */ }
  const geo = resolveStudioEffectiveGeo(opts);
  return (geo.regions || []).map(r => [r.id, r.shortName || r.name || r.id]);
}

function resolveStudioSubRegionOptions(opts) {
  try {
    const list = opts?.api?.authoring?.resolveSignalOptions?.('geo.subRegions');
    if (Array.isArray(list) && list.length) return list;
  } catch (e) { /* API unavailable */ }
  const geo = resolveStudioEffectiveGeo(opts);
  return (geo.regions || []).flatMap(r =>
    (r.subRegions || []).map(sr => ({
      value: sr.id,
      label: `${r.shortName || r.name || r.id} · ${sr.name}`,
      group: r.shortName || r.name || r.id,
      regionId: r.id,
      searchText: [sr.id, sr.name, r.shortName, ...(sr.keywords || [])].join(' ')
    }))
  );
}

function normalizeStudioSubRegionIds(rawIds, opts) {
  const geo = resolveStudioEffectiveGeo(opts);
  const redirects = (geo && geo.subRegionRedirects) || {};
  const subById = (geo && geo.subRegionById) || {};
  const out = [];
  const seen = new Set();
  for (const raw of (Array.isArray(rawIds) ? rawIds : [])) {
    const id = String(raw || '').trim();
    if (!id) continue;
    const canonical = subById[id] ? id : (redirects[id] && subById[redirects[id]] ? redirects[id] : id);
    if (!seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  return out;
}

function resolveSubRegionNamesList(subIds, opts) {
  const geo = resolveStudioEffectiveGeo(opts);
  const subById = (geo && geo.subRegionById) || {};
  const redirects = (geo && geo.subRegionRedirects) || {};
  const subTerms = (geo && geo.subTerms) || {};
  const names = [];
  for (const raw of (Array.isArray(subIds) ? subIds : [])) {
    const id = String(raw || '').trim();
    if (!id) continue;
    const sr = subById[id] || (redirects[id] && subById[redirects[id]]);
    if (sr && sr.name) {
      if (!names.includes(sr.name)) names.push(sr.name);
    } else if (Array.isArray(subTerms[id]) && subTerms[id][0]) {
      if (!names.includes(subTerms[id][0])) names.push(subTerms[id][0]);
    } else if (!names.includes(id)) {
      names.push(id);
    }
  }
  return names;
}

function parseSubRegionTextToIds(text, opts) {
  const raw = String(text || '').trim();
  if (!raw || raw === '适用大区全境') return [];
  const geo = resolveStudioEffectiveGeo(opts);
  const subById = (geo && geo.subRegionById) || {};
  const redirects = (geo && geo.subRegionRedirects) || {};
  const subTerms = (geo && geo.subTerms) || {};
  const tokens = raw.split(/[、,，/｜|\s]+/).map(s => s.trim()).filter(s => s && s !== '适用大区全境');
  const out = [];
  const pushId = id => {
    if (id && !out.includes(id)) out.push(id);
  };
  for (const tok of tokens) {
    if (subById[tok]) { pushId(tok); continue; }
    if (redirects[tok]) { pushId(redirects[tok]); continue; }
    let matched = false;
    for (const sr of Object.values(subById)) {
      if (sr.name === tok || raw.includes(sr.name) || (Array.isArray(sr.keywords) && sr.keywords.includes(tok))) {
        if (sr.name === tok || tok.includes(sr.name) || sr.name.includes(tok)) {
          pushId(sr.id);
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;
    for (const [oldId, terms] of Object.entries(subTerms)) {
      if (oldId === tok || (Array.isArray(terms) && terms.some(t => t === tok))) {
        pushId(redirects[oldId] || oldId);
        matched = true;
        break;
      }
    }
  }
  if (!out.length) {
    for (const sr of Object.values(subById)) {
      if (raw.includes(sr.name)) pushId(sr.id);
    }
  }
  return out;
}

const STUDIO_CODEX_THEMES = [
  ['journal', '手札'],
  ['parchment', '卷轴'],
  ['archive', '星穹'],
  ['minimal', '纯文']
];

const STUDIO_RULE_FORMATS = [
  ['preserve', '保留原格式（推荐）'],
  ['yaml', '中文自然 YAML'],
  ['ejs', '旧式 EJS 规则块']
];

const STUDIO_SOURCE_FORMAT_LABELS = {
  plain: '纯叙事文本',
  yaml: '中文自然 YAML',
  ejs: '旧式 EJS 规则块',
  mixed: '自然 YAML + 旧式 EJS 混合'
};

function studioNormalizeImageUrlInput(raw) {
  let value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  const markdown = /^!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))\s*\)$/.exec(value);
  if (markdown) value = String(markdown[1] || markdown[2] || '').trim();
  else {
    const angle = /^<([^>]+)>$/.exec(value);
    if (angle) value = angle[1].trim();
  }
  return value;
}

function studioValidateHttpImageUrl(raw) {
  const input = studioNormalizeImageUrlInput(raw);
  if (!input) return { empty: true, ok: true, url: '' };
  try {
    const parsed = new URL(input);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || /\s/.test(input)) {
      throw new TypeError('invalid image url');
    }
    return { empty: false, ok: true, url: input };
  } catch (e) {
    return { empty: false, ok: false, url: '', reason: '请填写以 http:// 或 https:// 开头的有效图片直链' };
  }
}

function studioRenderImagePreviewHtml(rawUrl) {
  const checked = studioValidateHttpImageUrl(rawUrl);
  if (checked.empty) return '';
  if (!checked.ok) {
    return `<div class="aw-note-muted" data-aw-studio-image-invalid="1" style="margin:5px 0;padding:6px 9px;border:1px solid rgba(139,115,85,0.28);border-radius:6px;background:rgba(139,115,85,0.05);line-height:1.5">${esc(checked.reason)}</div>`;
  }
  const url = esc(checked.url);
  return `<div class="aw-codex-img-box" data-aw-studio-image-preview="1">
    <div class="aw-codex-img-wrap">
      <img class="aw-codex-img" src="${url}" alt="图鉴配图预览" loading="lazy" onerror="this.style.display='none';var n=this.parentElement&&this.parentElement.querySelector('[data-aw-studio-image-error]');if(n)n.style.display='block'">
      <div data-aw-studio-image-error style="display:none;padding:10px;color:var(--aw-book-muted);font-size:calc(11px * var(--aw-font-scale, 1));line-height:1.5">外链图片暂无法加载，请核对直链或跨域权限</div>
    </div>
  </div>`;
}

function studioClampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function parseStudioYamlFields(text, domain = 'weather') {
  const dom = domain === 'phenomena' ? 'phenology' : (['weather', 'creature', 'phenology'].includes(domain) ? domain : 'weather');
  const cleanProse = String(text || '').replace(/<%#[\s\S]*?%>/g, '');
  const out = {};
  const lines = cleanProse.split(/\r?\n/);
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

function studioReadEntryFields(api, domain, text, name = '', options = {}) {
  const authoring = api && api.authoring;
  const fallback = parseStudioYamlFields(options.fallbackText ?? text, domain);
  if (typeof authoring?.getEntryDossier === 'function' && String(text || '').trim()) {
    try {
      const dossier = authoring.getEntryDossier(domain, { name, content: String(options.apiContent ?? text) });
      const fields = Object.assign({}, fallback.fields, dossier?.fields || {});
      const nested = Object.assign({}, fallback.nested);
      for (const section of ['能力', '材料价值']) {
        if (!Object.prototype.hasOwnProperty.call(dossier?.fields || {}, section)) continue;
        const raw = dossier.fields[section];
        delete fields[section];
        nested[section] = String(raw || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
          const match = /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(line);
          return match ? { name: match[1].trim(), desc: match[2].trim() } : { name: line, desc: '' };
        });
      }
      return { fields, nested, dossier: dossier || null };
    } catch (e) { /* isolated tests and older hosts may not expose dossier parsing */ }
  }
  return { fields: fallback.fields, nested: fallback.nested, dossier: null };
}

function resolveStudioBiomeOptions(opts) {
  const rows = opts?.api?.environment?.getBiomeLexicon?.();
  if (Array.isArray(rows) && rows.length) {
    return rows.map(row => [row.id, row.label || row.id]).filter(([id, label]) => id && label);
  }
  return GEO_BIOME_OPTIONS;
}

function studioWorldbookDlcTitle(title) {
  return worldbookDlcTitle(title);
}

function studioReadWorldbookRowTitle(row) {
  if (!row || typeof row !== 'object') return '';
  return readWorldbookRowTitle(row);
}

function studioIsStructuredWorldbookTitle(title) {
  return isStructuredWorldbookTitle(title);
}

function studioReadSourceWorldbookTitle(row, allowUntaggedComment = false) {
  if (!row || typeof row !== 'object') return '';
  const comment = String(row.comment ?? '').trim();
  const name = String(row.name ?? '').trim();
  if (comment && worldbookDlcTitle(comment).startsWith('[DLC]')) return comment;
  if (name && worldbookDlcTitle(name).startsWith('[DLC]')) return name;
  if (comment && isStructuredWorldbookTitle(comment)) return comment;
  if (name && isStructuredWorldbookTitle(name)) return name;
  return allowUntaggedComment ? comment : '';
}

function studioSplitWorkshopTitle(rawTitle, acceptedPrefixes = []) {
  const raw = String(rawTitle || '').trim();
  if (!raw) return { raw: '', workshopPrefix: '', coreTitle: '', coreWithoutVersion: '', versionSuffix: '' };
  let coreTitle = studioWorldbookDlcTitle(raw);
  if (!coreTitle.startsWith('[DLC]')) {
    const customPrefix = (Array.isArray(acceptedPrefixes) ? acceptedPrefixes : [])
      .map(p => String(p || '').trim())
      .find(p => p && p.startsWith('[') && !p.startsWith('[DLC]'));
    if (customPrefix) {
      const escaped = customPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      coreTitle = raw.replace(new RegExp(`^(?:\\[[^\\[\\]\\r\\n]+\\][^\\S\\r\\n]*)*?(?=${escaped})`, 'u'), '');
    }
    if (coreTitle === raw) {
      coreTitle = raw.replace(/^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?(?=\[(?:现象|物候|魔物)\])/u, '');
    }
  }
  const workshopPrefix = coreTitle.length <= raw.length ? raw.slice(0, raw.length - coreTitle.length) : '';
  const verMatch = /^(.*?\])(\s*v?\d+(?:\.\d+)+)$/i.exec(coreTitle)
    || /^(.*?\S)(\s+v\d+(?:\.\d+)+)$/i.exec(coreTitle);
  const coreWithoutVersion = verMatch ? verMatch[1] : coreTitle;
  const versionSuffix = verMatch ? verMatch[2] : '';
  return { raw, workshopPrefix, coreTitle, coreWithoutVersion, versionSuffix };
}

function studioExtractEntryBusinessName(rawTitle, entryPrefix = '') {
  const expansion = parseWorldExpansionTitle(rawTitle);
  if (expansion) return expansion.name;
  const { coreWithoutVersion } = studioSplitWorkshopTitle(rawTitle, entryPrefix ? [entryPrefix] : []);
  if (!coreWithoutVersion) return '';
  const cleanPrefix = String(entryPrefix || '').trim();
  if (cleanPrefix && coreWithoutVersion.startsWith(cleanPrefix)) {
    const rest = coreWithoutVersion.slice(cleanPrefix.length).trim();
    if (!rest) return '';
    const singleBracket = /^\[([^\[\]]+)\]$/.exec(rest);
    if (singleBracket) return singleBracket[1].trim();
    const tailBracket = /\[([^\[\]]+)\]$/.exec(rest);
    if (tailBracket) return tailBracket[1].trim();
    return rest;
  }
  if (coreWithoutVersion.startsWith('[DLC]')) {
    const expMatch = /^\[DLC\]\[(?:扩展|拓展)\]\[[^\[\]]+\](.+)$/.exec(coreWithoutVersion);
    if (expMatch) {
      const inner = expMatch[1].trim();
      const unwrapped = /^\[([^\[\]]+)\]$/.exec(inner);
      return (unwrapped ? unwrapped[1] : inner).trim();
    }
    const threeMatch = /^\[DLC\]\[[^\[\]]+\]\[([^\[\]]+)\]$/.exec(coreWithoutVersion);
    if (threeMatch) return threeMatch[1].trim();
    const tailMatch = /\[([^\[\]]+)\]$/.exec(coreWithoutVersion);
    if (tailMatch) return tailMatch[1].trim();
  }
  const legacyMatch = /^\[(?:现象|物候|魔物)\]\[([^\[\]]+)\]$/.exec(coreWithoutVersion);
  if (legacyMatch) return legacyMatch[1].trim();
  return '';
}

function studioResolveHydratedName(entry, effEntry, entryPrefix = '') {
  const rawEntryName = String(entry?.name ?? '').trim();
  const parsedName = String(effEntry?.name ?? '').trim();
  if (rawEntryName && !studioIsStructuredWorldbookTitle(rawEntryName)) return rawEntryName;
  if (parsedName && !studioIsStructuredWorldbookTitle(parsedName)) return parsedName;
  const titleSource = studioReadSourceWorldbookTitle(entry?.rawEntry || entry?.sourceEntry || entry, false)
    || String(entry?.title ?? '').trim()
    || rawEntryName;
  return studioExtractEntryBusinessName(titleSource, entryPrefix) || parsedName || rawEntryName || '';
}

function studioResolveSourceEntry(entry, rawBody) {
  if (!entry || typeof entry !== 'object') return undefined;
  if (entry.rawEntry && typeof entry.rawEntry === 'object') return entry.rawEntry;
  if (entry.sourceEntry && typeof entry.sourceEntry === 'object') return entry.sourceEntry;
  const isDto = Boolean(entry.rule || entry.rules || entry.fields || entry.ecologicalProfile || entry.fragments || entry.explicitRule || entry.codexId);
  if (!isDto && typeof entry.content === 'string') {
    const hasStructuredTitle = Boolean(studioReadSourceWorldbookTitle(entry, false));
    const hasExplicitComment = Boolean(String(entry.comment ?? '').trim());
    if (hasStructuredTitle || hasExplicitComment || entry.uid != null) return entry;
  }
  const dtoTitle = studioReadSourceWorldbookTitle(entry, false)
    || String(entry.title ?? '').trim()
    || String(entry.comment ?? '').trim();
  if (!dtoTitle && typeof rawBody !== 'string') return undefined;
  const out = {};
  if (entry.uid != null) out.uid = entry.uid;
  if (entry._world) out._world = entry._world;
  if (entry.world) out.world = entry.world;
  if (entry.book) out.book = entry.book;
  if (dtoTitle) out.comment = dtoTitle;
  if (typeof rawBody === 'string') out.content = rawBody;
  return out;
}

function studioBuildEntryTitle({
  sourceEntry,
  rawEntry,
  fallbackTitle = '',
  hydratedName = '',
  entryPrefix = '[DLC][词条]',
  allowedPrefixes = null,
  strictCategory = false,
  allowUntaggedComment = false,
  name = '',
  placeholder = '未命名'
} = {}) {
  const cleanName = String(name || '').trim();
  const targetName = cleanName || placeholder;
  const normalizedPrefix = String(entryPrefix || '').trim();
  const acceptedPrefixes = Array.isArray(allowedPrefixes) && allowedPrefixes.length
    ? allowedPrefixes.map(p => String(p || '').trim()).filter(Boolean)
    : [normalizedPrefix];

  const sourceRow = sourceEntry || rawEntry || null;
  const rawSourceTitle = studioReadSourceWorldbookTitle(sourceRow, allowUntaggedComment)
    || (studioIsStructuredWorldbookTitle(fallbackTitle)
      || (acceptedPrefixes.some(p => p && String(fallbackTitle || '').trim().includes(p)))
      ? String(fallbackTitle).trim()
      : '');

  if (!rawSourceTitle) {
    return `${normalizedPrefix}[${targetName}]`;
  }

  const { workshopPrefix, coreTitle, coreWithoutVersion, versionSuffix } = studioSplitWorkshopTitle(rawSourceTitle, acceptedPrefixes);
  const matchedPrefix = acceptedPrefixes.find(p => p && coreWithoutVersion.startsWith(p)) || '';
  const extractedSourceName = studioExtractEntryBusinessName(rawSourceTitle, matchedPrefix || normalizedPrefix);
  const baselineName = String(hydratedName || extractedSourceName || '').trim();
  const hasHydratedBaseline = Boolean(String(hydratedName || '').trim());

  const expansion = parseWorldExpansionTitle(rawSourceTitle);
  if (expansion) {
    if (!cleanName || cleanName === baselineName || !expansion.name) return rawSourceTitle;
    const at = rawSourceTitle.indexOf(expansion.prefix) + expansion.prefix.length;
    return rawSourceTitle.slice(0, at) + rawSourceTitle.slice(at).replace(expansion.name, () => targetName);
  }
  const categoryChanged = Boolean(strictCategory && coreTitle.startsWith('[DLC]') && !matchedPrefix);
  const nameChanged = hasHydratedBaseline
    ? cleanName !== baselineName
    : Boolean(cleanName && (!baselineName || cleanName !== baselineName));

  if (!nameChanged && !categoryChanged) {
    return rawSourceTitle;
  }

  const activePrefix = (!categoryChanged && matchedPrefix) ? matchedPrefix : normalizedPrefix;
  return `${workshopPrefix}${activePrefix}[${targetName}]${versionSuffix}`;
}

const STUDIO_RAW_SOURCE_CACHE = new Map();

function studioClearRawSourceCache() {
  STUDIO_RAW_SOURCE_CACHE.clear();
}

function studiocleanRawHostEntry(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const copy = { ...raw };
  delete copy._world;
  return copy;
}

function studioBindCatalogAuthorSources(opts) {
  const authoring = opts?.api?.authoring;
  const domainsApi = opts?.api?.domains;
  if (!authoring || typeof authoring.resolveRawEntry !== 'function' || !domainsApi) return;
  ['weather', 'creature', 'phenology', 'plant', 'material'].forEach(dom => {
    const cat = typeof domainsApi.getCatalog === 'function' ? domainsApi.getCatalog(dom) : null;
    const ev = typeof domainsApi.getEvaluatedState === 'function' ? domainsApi.getEvaluatedState(dom) : null;
    for (const entry of [...((cat && cat.all) || []), ...((cat && cat.enabled) || []), ...((cat && cat.entries) || []), ...((ev && ev.entries) || [])]) {
      if (!entry || typeof entry !== 'object' || entry.name == null) continue;
      try {
        const raw = authoring.resolveRawEntry(dom, entry);
        if (raw && typeof raw.content === 'string') {
          const clean = studiocleanRawHostEntry(raw);
          const title = studioReadWorldbookRowTitle(clean);
          const rawComment = String(clean.comment ?? '').trim();
          if (title) STUDIO_RAW_SOURCE_CACHE.set(`comment:${title}`, clean);
          if (rawComment && rawComment !== title) STUDIO_RAW_SOURCE_CACHE.set(`comment:${rawComment}`, clean);
          STUDIO_RAW_SOURCE_CACHE.set(`${dom}:${entry.name}`, clean);
          STUDIO_RAW_SOURCE_CACHE.set(`name:${entry.name}`, clean);
        }
      } catch (e) { /* unresolved author source */ }
    }
  });
}

function studioIndexRawWorldbookRows(rows, opts) {
  if (!Array.isArray(rows)) return;
  rows.forEach(raw => {
    if (!raw || typeof raw.content !== 'string') return;
    const cleanRaw = studiocleanRawHostEntry(raw);
    const comment = studioReadWorldbookRowTitle(cleanRaw);
    const rawComment = String(cleanRaw.comment ?? '').trim();
    if (rawComment && rawComment !== comment) STUDIO_RAW_SOURCE_CACHE.set(`comment:${rawComment}`, cleanRaw);
    if (comment) {
      STUDIO_RAW_SOURCE_CACHE.set(`comment:${comment}`, cleanRaw);
      const dlcTitle = studioWorldbookDlcTitle(comment);
      const mW = /^\[DLC\]\[(?:天气|灾厄|天象|星象|气象)\]\[([^\]]+)\]/.exec(dlcTitle);
      if (mW) {
        STUDIO_RAW_SOURCE_CACHE.set(`weather:${mW[1].trim()}`, cleanRaw);
        STUDIO_RAW_SOURCE_CACHE.set(`name:${mW[1].trim()}`, cleanRaw);
      }
      const mP = dlcTitle.startsWith('[DLC]')
        ? /^\[DLC\]\[(?:现象|物候)\]\[([^\]]+)\]/.exec(dlcTitle)
        : /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[现象\]\[([^\]]+)\]/u.exec(comment);
      if (mP) {
        STUDIO_RAW_SOURCE_CACHE.set(`phenology:${mP[1].trim()}`, cleanRaw);
        STUDIO_RAW_SOURCE_CACHE.set(`name:${mP[1].trim()}`, cleanRaw);
      }
      const mC = dlcTitle.startsWith('[DLC]')
        ? /^\[DLC\]\[魔物\]\[([^\]]+)\]/.exec(dlcTitle)
        : /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[魔物\]\[([^\]]+)\]/u.exec(comment);
      if (mC) {
        STUDIO_RAW_SOURCE_CACHE.set(`creature:${mC[1].trim()}`, cleanRaw);
        STUDIO_RAW_SOURCE_CACHE.set(`name:${mC[1].trim()}`, cleanRaw);
      }
    }
    const trueNameMatch = /^(?:  )?(?:真名|名称)\s*[:：]\s*([^\r\n]+)/m.exec(cleanRaw.content);
    if (trueNameMatch) {
      const cName = trueNameMatch[1].trim();
      if (cName) {
        STUDIO_RAW_SOURCE_CACHE.set(`creature:${cName}`, cleanRaw);
        if (!STUDIO_RAW_SOURCE_CACHE.has(`name:${cName}`)) STUDIO_RAW_SOURCE_CACHE.set(`name:${cName}`, cleanRaw);
      }
    }
  });
  studioBindCatalogAuthorSources(opts);
}

function studioWarmupAuthorSources(_host, opts, onDone) {
  try { studioBindCatalogAuthorSources(opts); } catch (e) { /* API unavailable */ }
  if (typeof onDone === 'function') onDone();
  return Promise.resolve();
}

function studioResolveRawAuthorEntry(domain, entryOrRaw, opts) {
  if (!entryOrRaw || typeof entryOrRaw !== 'object') return undefined;
  const id = domain === 'phenomena' ? 'phenology' : domain;
  if (entryOrRaw.sourceEntry && typeof entryOrRaw.sourceEntry.content === 'string' && !entryOrRaw.sourceEntry.rule) return entryOrRaw.sourceEntry;
  if (entryOrRaw.rawEntry && typeof entryOrRaw.rawEntry.content === 'string' && !entryOrRaw.rawEntry.rule) return entryOrRaw.rawEntry;
  const isParsedCatalogDto = Boolean(entryOrRaw.rule || entryOrRaw.ecologicalProfile || entryOrRaw.fragments || entryOrRaw.explicitRule || entryOrRaw.codexId || String(entryOrRaw.id || '').startsWith('phenology:'));
  if (!isParsedCatalogDto && typeof entryOrRaw.content === 'string') return entryOrRaw;
  const resolveRaw = opts?.api?.authoring?.resolveRawEntry;
  if (typeof resolveRaw === 'function') {
    try {
      const raw = resolveRaw(id, entryOrRaw);
      if (raw && raw !== entryOrRaw && !raw.rule && typeof raw.content === 'string') {
        return studiocleanRawHostEntry(raw);
      }
    } catch (e) { /* unresolved */ }
  }
  studioBindCatalogAuthorSources(opts);
  const rowTitle = studioReadSourceWorldbookTitle(entryOrRaw, false);
  const cached = (entryOrRaw.title && STUDIO_RAW_SOURCE_CACHE.get(`comment:${entryOrRaw.title}`))
    || (rowTitle && STUDIO_RAW_SOURCE_CACHE.get(`comment:${rowTitle}`))
    || (entryOrRaw.comment && STUDIO_RAW_SOURCE_CACHE.get(`comment:${entryOrRaw.comment}`))
    || (entryOrRaw.name && STUDIO_RAW_SOURCE_CACHE.get(`${id}:${entryOrRaw.name}`))
    || (entryOrRaw.name && STUDIO_RAW_SOURCE_CACHE.get(`name:${entryOrRaw.name}`));
  if (cached && typeof cached.content === 'string') return cached;
  return undefined;
}

function studioDefaultDomainEntryPrefix(domain) {
  if (domain === 'creature') return '[DLC][魔物]';
  if (domain === 'phenology') return '[DLC][现象]';
  if (domain === 'plant') return '[DLC][植物]';
  if (domain === 'material') return '[DLC][材料]';
  return '[DLC][天气]';
}

function studioNormalizeInspectTarget(domain, entryOrRaw, opts) {
  if (!entryOrRaw || typeof entryOrRaw !== 'object') return entryOrRaw;
  const rawAuthor = studioResolveRawAuthorEntry(domain, entryOrRaw, opts);
  if (rawAuthor) return rawAuthor;
  if (typeof entryOrRaw.sourceContent === 'string') {
    const prefix = studioDefaultDomainEntryPrefix(domain);
    const title = studioReadSourceWorldbookTitle(entryOrRaw, true) || String(entryOrRaw.title || '').trim();
    return {
      comment: title || `${prefix}[${entryOrRaw.name || ''}]`,
      name: entryOrRaw.name,
      content: entryOrRaw.sourceContent
    };
  }
  if (typeof entryOrRaw.content === 'string' && !entryOrRaw.rule) return entryOrRaw;
  if (typeof entryOrRaw.body === 'string' && !entryOrRaw.rule && !entryOrRaw.ecologicalProfile) {
    const prefix = studioDefaultDomainEntryPrefix(domain);
    const title = studioReadSourceWorldbookTitle(entryOrRaw, true) || String(entryOrRaw.title || '').trim();
    return {
      comment: title || `${prefix}[${entryOrRaw.name || ''}]`,
      name: entryOrRaw.name,
      content: entryOrRaw.body
    };
  }
  return entryOrRaw;
}

function studioInspectEntry(domain, entryOrRaw, opts) {
  const id = domain === 'phenomena' ? 'phenology' : domain;
  if (!entryOrRaw) return null;
  const rawAuthor = studioResolveRawAuthorEntry(id, entryOrRaw, opts);
  const normalized = rawAuthor || studioNormalizeInspectTarget(id, entryOrRaw, opts);
  if (typeof opts?.api?.authoring?.inspectEntry !== 'function') throw new Error('当前环境缺少 authoring.inspectEntry 接口');
  const inspected = opts.api.authoring.inspectEntry(id, normalized);
  if (!inspected) return null;
  const result = { ...inspected, sourceEntry: rawAuthor || inspected.sourceEntry, explicitRule: xsmRuleDtoMerge(inspected.explicitRule || inspected.rule || {}) };
  if (!result.narrativeContent && result.sourceContent) result.narrativeContent = opts.api.authoring.stripRuleSections(id, result.sourceContent);
  return result;
}

function studioResetAuthoringState(form, inspected, rawInput, opts) {
  if (!form || typeof form !== 'object') return;
  form.ruleFormat = 'preserve';
  form.dirtyPaths = [];
  form._rawOverrideContent = null;
  form._exportErrorDiagnostics = null;
  form._lastCanSave = true;
  form._lastDiagnostics = [];
  form.statusMsg = '';

  const hasSource = Boolean(inspected && typeof inspected.sourceContent === 'string');
  form.sourceContent = hasSource ? inspected.sourceContent : undefined;
  form.rawEntry = undefined;
  form.comment = '';
  const rawEntryObj = (inspected && inspected.sourceEntry && !inspected.sourceEntry.rule ? inspected.sourceEntry : undefined)
    || studioResolveRawAuthorEntry(form._domain || 'weather', rawInput, opts)
    || (inspected && inspected.entry ? studioResolveRawAuthorEntry(form._domain || 'weather', inspected.entry, opts) : undefined);
  form.sourceEntry = rawEntryObj;
  form._baselineExplicitRule = (inspected && inspected.explicitRule && typeof inspected.explicitRule === 'object')
    ? xsmRuleDtoMerge(inspected.explicitRule)
    : {};
  form._sourceFormat = (inspected && inspected.sourceFormat) || 'plain';
  form._sources = (inspected && inspected.sources && typeof inspected.sources === 'object')
    ? { ...inspected.sources }
    : {};
  form._sourceDiagnostics = (inspected && Array.isArray(inspected.diagnostics))
    ? inspected.diagnostics.slice()
    : [];
}

function studioMarkDirtyPath(form, ...paths) {
  if (!form || typeof form !== 'object') return;
  if (!Array.isArray(form.dirtyPaths)) form.dirtyPaths = [];
  for (const p of paths) {
    if (typeof p === 'string' && p && !form.dirtyPaths.includes(p)) {
      form.dirtyPaths.push(p);
    }
  }
  form._exportErrorDiagnostics = null;
}

function studioPruneUndefinedRuleLeaves(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) {
      delete obj[k];
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      studioPruneUndefinedRuleLeaves(v);
      if (Object.keys(v).length === 0) delete obj[k];
    }
  }
  return obj;
}

function studioComposeContentWithSourceRules(domain, sourceContent, newPureNarrative, hasNarrativeDirty, api) {
  if (typeof sourceContent !== 'string') return newPureNarrative;
  if (!hasNarrativeDirty) return sourceContent;
  const authoring = api?.authoring;
  if (typeof authoring?.preserveSourceRuleSections !== 'function') throw new Error('当前环境缺少 authoring.preserveSourceRuleSections 接口');
  return authoring.preserveSourceRuleSections(domain, sourceContent, newPureNarrative);
}

function studioRenderFormatBarHtml(form) {
  const f = form || {};
  const curFmt = f.ruleFormat || 'preserve';
  const srcFmt = f._sourceFormat || 'plain';
  const srcLabel = STUDIO_SOURCE_FORMAT_LABELS[srcFmt] || '纯叙事文本';
  const hasSource = typeof f.sourceContent === 'string';
  const chipsHtml = STUDIO_RULE_FORMATS.map(([id, label]) =>
    `<button type="button" class="aw-chip ${curFmt === id ? 'aw-chip--on' : ''}" data-aw-dev-rule-format="${esc(id)}">${esc(label)}</button>`
  ).join('');
  const optsHtml = STUDIO_RULE_FORMATS.map(([id, label]) =>
    `<option value="${esc(id)}" ${curFmt === id ? 'selected' : ''}>${esc(label)}</option>`
  ).join('');
  return `<div class="aw-dev-row aw-dev-format-bar" data-aw-dev-format-bar="1" style="padding:6px 8px;border:1px solid rgba(139,115,85,0.28);border-radius:7px;background:rgba(139,115,85,0.04)">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:4px">
      <label style="margin:0;font-weight:700">规则输出格式（并行入口 · 默认保留原格式）</label>
      <span class="aw-tag-pill" data-aw-dev-source-format="${esc(srcFmt)}">当前原稿格式：${esc(hasSource ? srcLabel : '新建草稿')}</span>
    </div>
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <div class="aw-chip-row" style="flex:1">${chipsHtml}</div>
      <select class="aw-dev-sel" style="width:auto;min-width:140px" data-aw-dev-rule-format-sel="1" aria-label="规则输出格式">${optsHtml}</select>
    </div>
  </div>`;
}

function studioBindFormatBarEvents(containerEl, form, onFormatChange) {
  if (!containerEl || !form) return;
  const setFmt = nextFmt => {
    if (!nextFmt || !['preserve', 'yaml', 'ejs'].includes(nextFmt)) return;
    form.ruleFormat = nextFmt;
    form._exportErrorDiagnostics = null;
    if (typeof containerEl.querySelectorAll === 'function') {
      containerEl.querySelectorAll('[data-aw-dev-rule-format]').forEach(btn => {
        const bFmt = btn.getAttribute('data-aw-dev-rule-format');
        if (btn.classList) {
          if (bFmt === nextFmt) btn.classList.add('aw-chip--on');
          else btn.classList.remove('aw-chip--on');
        }
      });
    }
    const sel = containerEl.querySelector('[data-aw-dev-rule-format-sel="1"]');
    if (sel && sel.value !== nextFmt) sel.value = nextFmt;
    if (typeof onFormatChange === 'function') onFormatChange(nextFmt);
  };
  if (typeof containerEl.querySelectorAll === 'function') {
    containerEl.querySelectorAll('[data-aw-dev-rule-format]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        setFmt(btn.getAttribute('data-aw-dev-rule-format'));
      };
    });
  }
  const sel = containerEl.querySelector('[data-aw-dev-rule-format-sel="1"]');
  if (sel) {
    sel.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      setFmt(sel.value);
    };
  }
}

function studioBuildLexiconHintText(domain, api) {
  const id = domain === 'phenomena' ? 'phenology' : domain;
  const lexicon = api?.authoring?.getRuleLexicon?.(id) || {};
  const domFields = (lexicon.fields && lexicon.fields[id]) || lexicon.fields || {};
  const lines = [];
  for (const [sec, map] of Object.entries(domFields)) {
    const labels = [...new Set(
      Object.values(map || {})
        .filter(s => s && s.status === 'active')
        .map(s => s.label)
    )];
    if (!labels.length) continue;
    const secTitle = sec || '顶层属性';
    lines.push(`${secTitle}：${labels.join('、')}`);
  }
  return lines.join(' ｜ ');
}

function studioRenderRawAndDiagnosticsHtml(entryTitle, rawContent, domain, api) {
  const hintText = studioBuildLexiconHintText(domain, api);
  return `
    <div class="aw-dev-diag-wrap" data-aw-dev-diag-wrap="1">
      <div class="aw-dev-diag-box" data-aw-dev-diagnostics="1"></div>
    </div>
    <div>
      <div class="aw-sec-label" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span>即将写入世界书的标准原文（标题: <span data-aw-dev-raw-title="1">${esc(entryTitle)}</span>）</span>
        <span class="aw-note-muted" data-aw-dev-raw-line-indicator="1">可直接编辑下方原稿或点击诊断定位行号</span>
      </div>
      <div class="aw-dev-raw" data-aw-dev-raw="1">${esc(rawContent)}</div>
      <details class="aw-dev-rule-box" data-aw-dev-raw-editor-box="1" open style="margin-top:6px">
        <summary>高级中文规则 / 原稿源码直接编辑（支持全部 X/S/M 词表字段与按行定位）</summary>
        <div class="aw-dev-rule-body">
          <div class="aw-note-muted" style="font-size:calc(10.5px * var(--aw-font-scale, 1));line-height:1.45;margin-bottom:4px" data-aw-dev-lexicon-hint="1">支持字段速查：${esc(hintText)}</div>
          <textarea class="aw-dev-ta aw-dev-raw-editor" data-aw-dev-raw-editor="1" rows="8" spellcheck="false" style="font-family:monospace;line-height:1.45" aria-label="可编辑世界书原稿">${esc(rawContent)}</textarea>
        </div>
      </details>
    </div>
  `;
}

function studioFocusRawLine(previewEl, lineNum) {
  if (!previewEl || typeof previewEl.querySelector !== 'function') return;
  const line = Math.max(1, Number(lineNum) || 1);
  const editor = previewEl.querySelector('[data-aw-dev-raw-editor="1"]');
  const indicator = previewEl.querySelector('[data-aw-dev-raw-line-indicator="1"]');
  if (indicator) {
    indicator.textContent = `已定位至第 ${line} 行`;
  }
  if (!editor) return;
  editor.setAttribute('data-aw-focused-line', String(line));
  const text = String(editor.value != null ? editor.value : (editor.textContent || ''));
  const lines = text.split('\n');
  let startOffset = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) {
    startOffset += lines[i].length + 1;
  }
  const targetLineText = lines[Math.min(line - 1, Math.max(0, lines.length - 1))] || '';
  const endOffset = startOffset + targetLineText.length;
  editor.setAttribute('data-aw-selection-start', String(startOffset));
  editor.setAttribute('data-aw-selection-end', String(endOffset));
  if (typeof editor.focus === 'function') editor.focus();
  if (typeof editor.setSelectionRange === 'function') {
    try { editor.setSelectionRange(startOffset, endOffset); } catch (e) { /* ignore */ }
  }
  editor.scrollTop = Math.max(0, (line - 2) * 18);
}

function studioMountDiagnosticsDom(containerEl, diagnostics, onSelectLine) {
  if (!containerEl) return;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  containerEl.innerHTML = '';
  const list = Array.isArray(diagnostics) ? diagnostics : [];
  if (!list.length || !doc || typeof doc.createElement !== 'function') {
    containerEl.setAttribute('data-aw-dev-diag-count', '0');
    return;
  }
  containerEl.setAttribute('data-aw-dev-diag-count', String(list.length));
  const hasErr = list.some(d => d && d.severity === 'error');
  containerEl.setAttribute('data-aw-dev-diag-has-error', hasErr ? '1' : '0');

  list.forEach((d, idx) => {
    if (!d) return;
    const isErr = d.severity === 'error';
    const line = Number(d.line) || 1;
    const item = doc.createElement('button');
    item.setAttribute('type', 'button');
    item.setAttribute('class', `aw-dev-diag-item aw-dev-diag-item--${isErr ? 'error' : 'warning'}`);
    item.setAttribute('data-aw-dev-diag-item', String(idx));
    item.setAttribute('data-aw-dev-diag-severity', isErr ? 'error' : 'warning');
    item.setAttribute('data-aw-dev-diag-code', String(d.code || ''));
    item.setAttribute('data-aw-dev-diag-line', String(line));
    item.setAttribute('data-aw-dev-diag-path', String(d.fieldPath || ''));
    item.setAttribute(
      'style',
      `display:block;width:100%;text-align:left;margin-bottom:5px;padding:6px 8px;border-radius:6px;cursor:pointer;font-size:calc(11px * var(--aw-font-scale, 1));line-height:1.45;border:1px solid ${isErr ? '#b91c1c' : '#b45309'};background:${isErr ? 'rgba(185,28,28,0.08)' : 'rgba(180,83,9,0.08)'};color:${isErr ? '#b91c1c' : '#b45309'}`
    );

    const headSpan = doc.createElement('div');
    headSpan.setAttribute('style', 'font-weight:700');
    const sevBadge = isErr ? '[错误 · error]' : '[警告 · warning]';
    const pathPart = d.fieldPath ? ` · 字段：${d.fieldPath}` : '';
    const codePart = d.code ? ` (${d.code})` : '';
    headSpan.textContent = `${sevBadge} 第 ${line} 行${pathPart}${codePart}`;
    item.appendChild(headSpan);

    const msgSpan = doc.createElement('div');
    msgSpan.setAttribute('data-aw-dev-diag-message', '1');
    msgSpan.textContent = String(d.message || '');
    item.appendChild(msgSpan);

    if (d.suggestion) {
      const sugSpan = doc.createElement('div');
      sugSpan.setAttribute('data-aw-dev-diag-suggestion', '1');
      sugSpan.setAttribute('style', 'opacity:0.92');
      sugSpan.textContent = `修复建议：${d.suggestion}`;
      item.appendChild(sugSpan);
    }

    item.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (typeof onSelectLine === 'function') onSelectLine(line, d);
    };
    containerEl.appendChild(item);
  });
}

function studioSyncSaveButtonState(formDiv, previewDiv, canSave) {
  const roots = [formDiv, previewDiv].filter(Boolean);
  roots.forEach(root => {
    if (typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('[data-aw-dev="save"],[data-aw-dev-save="1"],[data-aw-dev-c-save="1"],[data-aw-dev-p-save="1"]').forEach(btn => {
      btn.setAttribute('data-aw-dev-can-save', canSave ? '1' : '0');
    });
  });
}

function studioBindRawEditorAndDiagnostics({
  previewEl,
  formDiv,
  form,
  domain,
  diagnostics,
  canSave,
  onRawChange
}) {
  if (!previewEl || !form) return;
  const activeDiags = Array.isArray(form._exportErrorDiagnostics) && form._exportErrorDiagnostics.length
    ? form._exportErrorDiagnostics
    : (Array.isArray(diagnostics) ? diagnostics : []);
  const effectiveCanSave = canSave !== false && !activeDiags.some(d => d && d.severity === 'error');
  form._lastDiagnostics = activeDiags;
  form._lastCanSave = effectiveCanSave;

  const diagBox = previewEl.querySelector('[data-aw-dev-diagnostics="1"]');
  if (diagBox) {
    studioMountDiagnosticsDom(diagBox, activeDiags, line => {
      studioFocusRawLine(previewEl, line);
    });
  }
  studioSyncSaveButtonState(formDiv || previewEl.parentElement, previewEl, effectiveCanSave);

  const rawEditor = previewEl.querySelector('[data-aw-dev-raw-editor="1"]');
  if (rawEditor) {
    const handleEdit = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const nextText = String(rawEditor.value != null ? rawEditor.value : '');
      rawEditor._text = nextText;
      form._rawOverrideContent = nextText;
      form.sourceContent = nextText;
      form.content = nextText;
      form.dirtyPaths = [];
      form._exportErrorDiagnostics = null;
      if (typeof onRawChange === 'function') {
        onRawChange(nextText, rawEditor);
      }
    };
    rawEditor.oninput = handleEdit;
    rawEditor.onchange = handleEdit;
  }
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

function runStudioSaveTransaction(spec = {}) {
  const {
    opts,
    domainId,
    statusDomainId,
    form,
    payload,
    formDiv,
    previewDiv,
    setActiveStatus,
    syncSavedEntryToCodex,
    renderPreview,
    missingNameMsg,
    missingApiMsg,
    diagnostics,
    customSaveFn,
    formatSuccessMsg,
    onAfterSuccess
  } = spec;
  const targetStatusDomain = statusDomainId || domainId;
  const reportStatus = msg => {
    if (typeof setActiveStatus === 'function') setActiveStatus(formDiv, targetStatusDomain, msg);
    else if (form) {
      form.statusMsg = msg;
      const stEl = formDiv && formDiv.querySelector ? formDiv.querySelector('[data-aw-dev-status]') : null;
      if (stEl) stEl.textContent = msg;
    }
  };
  if (missingNameMsg && (!payload || !payload.name)) {
    reportStatus(missingNameMsg);
    return Promise.resolve({ ok: false });
  }
  const activeDiags = Array.isArray(diagnostics) ? diagnostics : (form && Array.isArray(form._lastDiagnostics) ? form._lastDiagnostics : []);
  const firstErr = activeDiags.find(d => d && d.severity === 'error');
  if ((form && form._lastCanSave === false) || firstErr) {
    reportStatus(typeof spec.formatDiagError === 'function' ? spec.formatDiagError(firstErr) : `规则校验未通过（${firstErr ? firstErr.message : '存在错误'}），已阻断保存`);
    return Promise.resolve({ ok: false });
  }
  const hasApiSave = Boolean(opts && opts.api && opts.api.authoring && typeof opts.api.authoring.saveEntry === 'function');
  if (!hasApiSave && typeof customSaveFn !== 'function') {
    reportStatus(missingApiMsg || '当前环境缺少 authoring.saveEntry 接口');
    return Promise.resolve({ ok: false });
  }
  const savePromise = hasApiSave
    ? opts.api.authoring.saveEntry(domainId, payload)
    : customSaveFn(payload);
  return Promise.resolve(savePromise).then(res => {
    if (!res || !res.ok) {
      if (form && res && Array.isArray(res.diagnostics) && res.diagnostics.length) {
        form._exportErrorDiagnostics = res.diagnostics;
        if (typeof renderPreview === 'function') renderPreview(previewDiv, form, true);
      }
      const firstDiag = res && Array.isArray(res.diagnostics) && res.diagnostics.find(d => d && d.severity === 'error');
      reportStatus((res && res.error) || (firstDiag && firstDiag.message) || spec.defaultErrorMsg || '写入失败：存在未修正的规则错误');
      return res || { ok: false };
    }
    if (form && typeof form === 'object' && res.entryName) {
      form.comment = res.entryName;
      const savedBook = res.bookName || res.book || '';
      if (form.sourceEntry && typeof form.sourceEntry === 'object') {
        if (!(res.replaced && form.sourceEntry._isPackedBlock)) {
          const nextSrc = { ...form.sourceEntry };
          delete nextSrc._isPackedBlock;
          delete nextSrc._packBlockIndex;
          delete nextSrc._packBlockStart;
          delete nextSrc._packBlockEnd;
          delete nextSrc._packHeaderEnd;
          delete nextSrc._packBodyEnd;
          delete nextSrc._packMetadata;
          delete nextSrc._packContainerUid;
          delete nextSrc._packContainerComment;
          if (res.uid != null) nextSrc.uid = res.uid;
          nextSrc.comment = res.entryName;
          if (Object.hasOwn(nextSrc, 'name') && studioIsStructuredWorldbookTitle(nextSrc.name)) nextSrc.name = res.entryName;
          if (payload && typeof payload.content === 'string') nextSrc.content = payload.content;
          if (savedBook) nextSrc._world = savedBook;
          form.sourceEntry = nextSrc;
        }
      } else if (res.uid != null) {
        form.sourceEntry = {
          uid: res.uid,
          comment: res.entryName,
          ...(payload && typeof payload.content === 'string' ? { content: payload.content } : {}),
          ...(savedBook ? { _world: savedBook } : {})
        };
      }
      if (targetStatusDomain === '__manifest__') {
        if (typeof form.label === 'string') form._hydratedLabel = String(form.label).trim();
      } else if (payload && payload.name) {
        if (form._hydratedSnapshot && typeof form._hydratedSnapshot === 'object') {
          form._hydratedSnapshot = { ...form._hydratedSnapshot, name: payload.name };
        }
        if (Object.hasOwn(form, '_hydratedName')) {
          form._hydratedName = payload.name;
        }
      }
    }
    if (typeof syncSavedEntryToCodex === 'function' && payload && payload.name && targetStatusDomain !== '__manifest__') {
      syncSavedEntryToCodex(domainId, payload.name);
    }
    const successMsg = typeof formatSuccessMsg === 'function'
      ? formatSuccessMsg(res)
      : `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${res.bookName || res.book || ''}`;
    reportStatus(successMsg);
    if (typeof onAfterSuccess === 'function') onAfterSuccess(res, successMsg, reportStatus);
    return res;
  }).catch(error => {
    reportStatus(`保存失败：${(error && error.message) || error}`);
    return { ok: false, error: (error && error.message) || String(error) };
  });
}

module.exports = {
  STUDIO_CODEX_THEMES,
  studioClampNum,
  studioNormalizeImageUrlInput,
  studioValidateHttpImageUrl,
  studioRenderImagePreviewHtml,
  parseStudioYamlFields,
  studioWorldbookDlcTitle,
  studioReadWorldbookRowTitle,
  studioIsStructuredWorldbookTitle,
  studioReadSourceWorldbookTitle,
  studioExtractEntryBusinessName,
  studioResolveHydratedName,
  studioResolveSourceEntry,
  studioBuildEntryTitle,
  studioClearRawSourceCache,
  studioReadEntryFields,
  resolveStudioBiomeOptions,
  studioBindCatalogAuthorSources,
  studioIndexRawWorldbookRows,
  studioResolveRawAuthorEntry,
  studioInspectEntry,
  studioResetAuthoringState,
  studioMarkDirtyPath,
  studioPruneUndefinedRuleLeaves,
  studioComposeContentWithSourceRules,
  studioRenderFormatBarHtml,
  studioBindFormatBarEvents,
  studioRenderRawAndDiagnosticsHtml,
  studioMountDiagnosticsDom,
  studioFocusRawLine,
  studioBindRawEditorAndDiagnostics,
  triggerStudioJsonDownload,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents,
  runStudioSaveTransaction,
  resolveStudioEffectiveGeo,
  resolveStudioGeoRevision,
  resolveStudioRegionOptions,
  resolveStudioSubRegionOptions,
  normalizeStudioSubRegionIds,
  resolveSubRegionNamesList,
  parseSubRegionTextToIds,
  xsmRuleDtoMerge,
  xsmRuleDtoGet,
  xsmRuleDtoSet,
  xsmRuleDtoEqual
};
