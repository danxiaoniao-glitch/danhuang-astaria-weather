const CODEX_SORT_DEFAULT = 'prob_desc';
const CODEX_SORT_OPTIONS = Object.freeze([
  ['prob_desc', '概率优先'],
  ['name_asc', '名称 A→Z'],
  ['name_desc', '名称 Z→A'],
  ['collected_first', '已录优先'],
  ['source_order', '图鉴原序']
]);

const dirSortValidModes = new Set(CODEX_SORT_OPTIONS.map(([mode]) => mode));
const dirSortCollator = (() => {
  try {
    return new Intl.Collator(['zh-Hans-CN-u-co-pinyin', 'zh-CN', 'zh'], { numeric: true, sensitivity: 'base' });
  } catch (e) {
    return null;
  }
})();

function dirSortCompareText(a, b) {
  const left = String(a == null ? '' : a);
  const right = String(b == null ? '' : b);
  if (dirSortCollator) return dirSortCollator.compare(left, right);
  return left.localeCompare(right, 'zh');
}

function dirSortNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function dirSortBool(value) {
  return value === true;
}

function dirSortNormalizeMeta(raw, catalogIndex) {
  const meta = raw && typeof raw === 'object' ? raw : {};
  return {
    pinTop: dirSortBool(meta.pinTop),
    inHerePool: dirSortBool(meta.inHerePool),
    probFrac: Math.max(0, Math.min(1, dirSortNum(meta.probFrac))),
    isRevealed: dirSortBool(meta.isRevealed),
    isCollected: dirSortBool(meta.isCollected),
    publicTitle: String(meta.publicTitle == null ? '' : meta.publicTitle),
    macroCategory: String(meta.macroCategory == null ? '' : meta.macroCategory),
    subkindRank: dirSortNum(meta.subkindRank),
    catalogIndex: dirSortNum(meta.catalogIndex, catalogIndex)
  };
}

function dirSortCompareSource(a, b) {
  return a.subkindRank - b.subkindRank || a.catalogIndex - b.catalogIndex;
}

function dirSortCompareProb(a, b) {
  if (a.pinTop !== b.pinTop) return a.pinTop ? -1 : 1;
  if (a.inHerePool !== b.inHerePool) return a.inHerePool ? -1 : 1;
  if (Math.abs(a.probFrac - b.probFrac) > 1e-9) return b.probFrac - a.probFrac;
  if (a.isCollected !== b.isCollected) return a.isCollected ? -1 : 1;
  if (a.subkindRank !== b.subkindRank) return a.subkindRank - b.subkindRank;
  if (a.isRevealed && b.isRevealed) {
    const byTitle = dirSortCompareText(a.publicTitle, b.publicTitle);
    if (byTitle) return byTitle;
  }
  return a.catalogIndex - b.catalogIndex;
}

function normalizeCodexSortMode(rawMode, opts) {
  const fallback = opts && dirSortValidModes.has(opts.defaultMode) ? opts.defaultMode : CODEX_SORT_DEFAULT;
  return dirSortValidModes.has(rawMode) ? rawMode : fallback;
}

function resolveCodexDomainSortMode(UI, domainId, pageState) {
  const fromUi = UI && UI.codexSortByDomain && UI.codexSortByDomain[domainId];
  const fromPage = pageState && pageState.sortMode;
  return normalizeCodexSortMode(fromUi || fromPage);
}

function setCodexDomainSortMode(UI, domainId, nextMode, pageState) {
  const mode = normalizeCodexSortMode(nextMode);
  if (UI && typeof UI === 'object') {
    if (!UI.codexSortByDomain || typeof UI.codexSortByDomain !== 'object') UI.codexSortByDomain = {};
    UI.codexSortByDomain[domainId] = mode;
  }
  if (pageState && typeof pageState === 'object') pageState.sortMode = mode;
  return mode;
}

function createCodexSortComparator(mode, extractMeta) {
  const sortMode = normalizeCodexSortMode(mode);
  const extractor = typeof extractMeta === 'function' ? extractMeta : () => ({});
  return (leftItem, rightItem) => {
    const left = dirSortNormalizeMeta(extractor(leftItem, leftItem && leftItem.__dirSortIndex), 0);
    const right = dirSortNormalizeMeta(extractor(rightItem, rightItem && rightItem.__dirSortIndex), 0);
    if (sortMode === 'source_order') return dirSortCompareSource(left, right);
    if (sortMode === 'name_asc' || sortMode === 'name_desc') {
      if (left.isRevealed !== right.isRevealed) return left.isRevealed ? -1 : 1;
      if (left.isRevealed && right.isRevealed) {
        const byTitle = dirSortCompareText(left.publicTitle, right.publicTitle);
        if (byTitle) return sortMode === 'name_asc' ? byTitle : -byTitle;
        return dirSortCompareSource(left, right);
      }
      const byCategory = dirSortCompareText(left.macroCategory, right.macroCategory);
      return byCategory || dirSortCompareSource(left, right);
    }
    if (sortMode === 'collected_first' && left.isCollected !== right.isCollected) {
      return left.isCollected ? -1 : 1;
    }
    return dirSortCompareProb(left, right);
  };
}

function sortCodexDirectoryEntries(entries, options) {
  const source = Array.isArray(entries) ? entries : [];
  const opts = options || {};
  const extractor = typeof opts.extractMeta === 'function' ? opts.extractMeta : () => ({});
  const comparator = createCodexSortComparator(opts.mode, extractor);
  return source
    .map((entry, catalogIndex) => ({ entry, catalogIndex, meta: dirSortNormalizeMeta(extractor(entry, catalogIndex), catalogIndex) }))
    .sort((a, b) => {
      if (opts.mode === 'source_order') return dirSortCompareSource(a.meta, b.meta);
      if (opts.mode === 'name_asc' || opts.mode === 'name_desc') {
        if (a.meta.isRevealed !== b.meta.isRevealed) return a.meta.isRevealed ? -1 : 1;
        if (a.meta.isRevealed && b.meta.isRevealed) {
          const byTitle = dirSortCompareText(a.meta.publicTitle, b.meta.publicTitle);
          if (byTitle) return opts.mode === 'name_asc' ? byTitle : -byTitle;
          return dirSortCompareSource(a.meta, b.meta);
        }
        const byCategory = dirSortCompareText(a.meta.macroCategory, b.meta.macroCategory);
        return byCategory || dirSortCompareSource(a.meta, b.meta);
      }
      if (opts.mode === 'collected_first' && a.meta.isCollected !== b.meta.isCollected) return a.meta.isCollected ? -1 : 1;
      return dirSortCompareProb(a.meta, b.meta);
    })
    .map(row => row.entry);
}

function sortCodexDirectoryGroups(groups, options) {
  const source = Array.isArray(groups) ? groups : [];
  const opts = options || {};
  const extractor = typeof opts.extractMeta === 'function' ? opts.extractMeta : () => ({});
  return source.map(group => {
    if (!group || typeof group !== 'object') return group;
    const items = Array.isArray(group.items) ? group.items : [];
    return Object.assign({}, group, {
      items: sortCodexDirectoryEntries(items, { mode: opts.mode, extractMeta: extractor })
    });
  });
}

function buildCodexSortControlSpec(cfg) {
  const c = cfg || {};
  const domainId = String(c.domainId || 'weather');
  const value = normalizeCodexSortMode(c.value);
  const options = Array.isArray(c.options) && c.options.length ? c.options : CODEX_SORT_OPTIONS;
  return {
    type: 'select',
    key: domainId,
    label: '排序',
    attrName: 'data-aw-codex-sort',
    value,
    options,
    onChange: c.onChange
  };
}

module.exports = {
  CODEX_SORT_DEFAULT,
  CODEX_SORT_OPTIONS,
  normalizeCodexSortMode,
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  createCodexSortComparator,
  sortCodexDirectoryEntries,
  sortCodexDirectoryGroups,
  buildCodexSortControlSpec
};
