const { esc } = require('../host/domUtils');
const {
  readPureChassisGuard,
  confirmCodexReset,
  toggleCodexCue,
  revokeCodexManualEntries,
  resetCodexManualEntry
} = require('../host/overlayManager');
const {
  sortCodexDirectoryEntries,
  resolveCodexDomainSortMode,
  setCodexDomainSortMode,
  codexSearchEvaluate,
  codexResolveCurrentRegionInfo,
  matchesCurrentRegion
} = require('../units/directorySortUnit');
const {
  formatCodexEntryIdentity,
  awLoreCachedDomainCodex,
  awLoreCachedEvaluatedState,
  awLoreCachedPoolPolicy
} = require('../units/loreArticleUnit');
const {
  renderEditEntryBtnHtml
} = require('../units/splitShellUnit');
const {
  ensureCanonicalPageState,
  clearPagePeek,
  bindDeclarativePageRender
} = require('../registry/codexPageRegistry');
const {
  creatureResourceEnsureBags,
  creatureResourceEntryId,
  creatureResourceRecordState,
  creatureResourcePeekState,
  creatureResourceReadOccultEnabledFlag,
  creatureResourceBuildSearchTiers,
  creatureResourceBuildSortMeta,
  creatureResourceBuildDirectoryItem,
  creatureResourceRenderDetail,
  creatureResourceBindDetailActions
} = require('../units/creatureResourceUnit');

function creatureResourceCreateMaterialCodexPage(ctx, renderEditBtn) {
  const baseCtx = ctx || {};

  function resolveContext(liveCtx, rawPageState) {
    const c = liveCtx || baseCtx;
    const UI = c.UI || {};
    const opts = c.opts || {};
    const api = opts.api;
    const stateBag = creatureResourceEnsureBags(UI, rawPageState || { search: '', selectedId: '', filterValues: { status: 'all', category: 'all', grade: 'all' } }, 'material');
    if (!stateBag.filterValues.status) stateBag.filterValues.status = 'all';
    if (!stateBag.filterValues.category) stateBag.filterValues.category = 'all';
    if (!stateBag.filterValues.grade) stateBag.filterValues.grade = 'all';
    const sortMode = resolveCodexDomainSortMode(UI, 'material', stateBag);

    const cat = api && api.domains && api.domains.getCatalog ? api.domains.getCatalog('material') : null;
    const entries = ((cat && (cat.enabled || cat.all)) || []).filter(entry =>
      entry && entry.role !== 'occultMeta' && entry.role !== 'meta' && entry.subkind !== 'plant' && entry.domain !== 'plant'
    );
    const codex = awLoreCachedDomainCodex(api, 'material', null) || {};
    const naturalSeen = new Set([...(codex.seen || []), ...Object.keys(codex.unlocked || {})]);
    const recordOf = entry => creatureResourceRecordState(entry, {
      seen: naturalSeen,
      unlocked: codex.unlocked,
      codexManualUnlocked: codex.manualUnlocked,
      manualUnlocked: UI.materialManualUnlocked,
      manualLights: UI.materialManualLights,
      revokedManual: UI.materialRevokedManual
    });
    const isMaterialKnown = entry => recordOf(entry).known;

    const state = awLoreCachedEvaluatedState(api, 'material', null) || {};
    const resources = [...(state.materials || []), ...(state.rows || []).filter(row => row && (!row.domain || row.domain === 'material'))];
    const resourceMap = new Map(resources.map(row => [row.name || row.entry && row.entry.name || row.id, row]));

    const rawSearch = String(stateBag.search || '');
    const q = rawSearch.trim().toLowerCase();
    const hasSearch = Boolean(q);
    const status = stateBag.filterValues.status || 'all';
    const categoryFilter = stateBag.filterValues.category || 'all';
    const gradeFilter = stateBag.filterValues.grade || 'all';
    const categories = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).macroCategory).filter(Boolean))];
    const grades = [...new Set(entries.map(entry => formatCodexEntryIdentity(entry, 'material', false).shortGrade || entry.grade || entry.fields && entry.fields['品质与层级']).filter(Boolean))];
    const occultEnabled = creatureResourceReadOccultEnabledFlag(api, opts);
    const hereOnly = Boolean(UI.codexHereOnly);
    const regionInfo = codexResolveCurrentRegionInfo(UI, api, opts);
    const searchScores = new Map();

    const listSource = entries.filter(entry => {
      if (hereOnly && (!regionInfo.hasRegion || !matchesCurrentRegion(entry, regionInfo.regionId, { api }))) return false;
      const record = recordOf(entry);
      const known = record.known;
      const entryId = creatureResourceEntryId(entry);
      const idInfo = formatCodexEntryIdentity(entry, 'material', known || Boolean(stateBag.browseAll));
      if (status === 'seen' && !known) return false;
      if (status === 'locked' && known) return false;
      if (status === 'here' && !resourceMap.has(entry.name)) return false;
      if (categoryFilter !== 'all' && idInfo.macroCategory !== categoryFilter) return false;
      const entryGrade = idInfo.shortGrade || entry.grade || entry.fields && entry.fields['品质与层级'] || '';
      if (gradeFilter !== 'all' && entryGrade !== gradeFilter && (entry.grade || entry.fields && entry.fields['品质与层级']) !== gradeFilter) return false;
      if (!hasSearch) return true;
      const tiers = creatureResourceBuildSearchTiers(entry, {
        kind: 'material',
        api,
        UI,
        pageState: stateBag,
        entryId,
        known,
        natural: record.natural,
        manual: record.manual,
        browseAll: Boolean(stateBag.browseAll),
        occultEnabled
      });
      const match = codexSearchEvaluate(rawSearch, tiers);
      if (!match.matched) return false;
      searchScores.set(entry, match);
      return true;
    });
    const list = sortCodexDirectoryEntries(listSource, {
      mode: sortMode,
      extractMeta: (entry, catalogIndex) => {
        const entryId = creatureResourceEntryId(entry);
        const record = recordOf(entry);
        const peek = creatureResourcePeekState(UI, stateBag, 'material', entryId);
        const score = searchScores.get(entry);
        return creatureResourceBuildSortMeta(entry, {
          api,
          domainHint: 'material',
          known: record.known,
          browseAll: stateBag.browseAll,
          peeked: !record.known && peek.target && (peek.full || peek.title),
          resource: resourceMap.get(entry.name),
          searchTier: score ? score.tier : 0,
          searchRank: score ? score.rank : 0
        }, catalogIndex);
      }
    });

    const selected = list.find(entry => creatureResourceEntryId(entry) === stateBag.selectedId || entry.id === stateBag.selectedId || entry.name === stateBag.selectedId) || list[0] || null;
    const selectedId = selected ? creatureResourceEntryId(selected) : '';
    if (selected) {
      if (stateBag.peek.entryId && stateBag.peek.entryId !== selectedId) {
        clearPagePeek(stateBag);
      }
      stateBag.selectedId = selectedId;
    } else if (hereOnly) {
      clearPagePeek(stateBag);
      stateBag.selectedId = '';
    }
    const pureChassis = readPureChassisGuard(opts);
    const collectedCount = entries.filter(entry => isMaterialKnown(entry)).length;
    const eligibleMatCount = Number.isFinite(Number(state && state.eligibleCounts && state.eligibleCounts.material))
      ? Number(state.eligibleCounts.material)
      : resources.length;
    const guaranteedMatCount = Array.isArray(state && state.guaranteedRefs)
      ? state.guaranteedRefs.filter(r => String(r).startsWith('material:') && !String(r).startsWith('material:plant:')).length
      : resources.filter(r => r && (r.guaranteedEffective || r.guaranteed)).length;

    return {
      c, UI, opts, api, stateBag, sortMode, entries, list, resources, resourceMap,
      hereOnly, regionInfo,
      recordOf, isMaterialKnown, q, status, categoryFilter, gradeFilter, categories, grades,
      selected, selectedId, pureChassis, occultEnabled, collectedCount, eligibleMatCount, guaranteedMatCount
    };
  }

  function buildDetail(d, entry) {
    if (!entry) {
      const emptyMsg = d.hereOnly && !d.regionInfo.hasRegion
        ? '暂未获取到当前所在地，关闭「当前地区」筛选即可浏览全部材料。'
        : (d.hereOnly
          ? `当前所在大区（${esc(d.regionInfo.regionName)}）与筛选条件下暂无匹配材料。`
          : '点击左侧材料查看详情。');
      const resetBtn = d.hereOnly ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-cx="reset-here-only">查看全部地区</button></div>' : '';
      return { entry: null, entryId: '', detail: null, html: `<div class="aw-note-muted">${emptyMsg}${resetBtn}</div>` };
    }
    const { c, UI, opts, api, stateBag, resourceMap, recordOf, pureChassis, occultEnabled } = d;
    const entryId = creatureResourceEntryId(entry);
    const record = recordOf(entry);
    const peek = creatureResourcePeekState(UI, stateBag, 'material', entryId);
    if (!peek.target && peek.fields.size > 0) peek.fields.clear();
    const hasPoolApi = Boolean(api && api.pool && (api.pool.getItemPolicy || api.pool.setItemMode));
    const policy = hasPoolApi
      ? (awLoreCachedPoolPolicy(api, 'material', entryId, null) || { mode: 'normal', muted: false })
      : { mode: 'normal', muted: false };
    const detail = creatureResourceRenderDetail({
      c, UI, opts, api, kind: 'material', pageState: stateBag, entry, entryId,
      editBtnHtml: typeof renderEditBtn === 'function' ? renderEditBtn(c, entryId, entry) : undefined,
      resource: resourceMap.get(entry.name), known: record.known, natural: record.natural, manual: record.manual,
      browseAll: stateBag.browseAll, peek, pureChassis, occultEnabled, policy,
      allowPoolMode: Boolean(api && api.pool && api.pool.setItemMode),
      allowPoolMute: Boolean(api && api.pool && api.pool.toggleItemMuted)
    });
    return { entry, entryId, detail, record, peek, html: detail.html };
  }

  const page = {
    id: 'material',
    label: '材料',
    title: '材料图鉴',
    order: 40,
    isVisible: liveCtx => {
      const opts = (liveCtx && liveCtx.opts) || baseCtx.opts || {};
      return typeof opts.api?.pool?.isDomainEnabled === 'function' ? opts.api.pool.isDomainEnabled('material') !== false : true;
    },
    resolveStudioDomain: () => 'material',
    initialState: () => ensureCanonicalPageState({ search: '', selectedId: '', filterValues: { status: 'all', category: 'all', grade: 'all' } }),
    onOpenTerm(name, state, liveCtx) {
      const targetUI = (liveCtx && liveCtx.UI) || baseCtx.UI;
      if (targetUI) {
        targetUI.codexHereOnly = false;
        targetUI.phenologyOnlyHere = false;
      }
      if (state) {
        state.selectedId = name;
        state.search = '';
      }
    },
    resolveContext,
    applySelection(d, pageState, liveCtx, selectedId) {
      const rows = (d && (d.list || (!d.hereOnly && (d.entries || d.resources)))) || [];
      const id = String(selectedId || '');
      const next = rows.find(entry => entry && [creatureResourceEntryId(entry), entry.id, entry.name].some(key => key != null && String(key) === id)) || null;
      if (!next || !pageState) return;
      const canonicalId = creatureResourceEntryId(next);
      if (pageState.selectedId !== canonicalId) clearPagePeek(pageState);
      pageState.selectedId = canonicalId;
      if (d) {
        d.selected = next;
        d.selectedId = canonicalId;
      }
    },
    units: {
      header: (d, stateBag, liveCtx, extraOpts) => ({
        headKey: `material|${d.collectedCount}/${d.entries.length}|${Boolean(d.stateBag.browseAll)}|${d.hereOnly}|${d.regionInfo.regionId}|${d.pureChassis}|${Boolean(d.UI.codexDevOpen)}|${Boolean(d.UI.codexCovenantOpen)}|${d.UI.codexTheme || 'journal'}`,
        force: Boolean(extraOpts && extraOpts.domainChanged),
        closeAriaLabel: '关闭材料图鉴',
        titleHtml: `<div class="aw-card-title">阿斯塔利亚 · 世界 <span class="aw-note-muted">材料图鉴</span> <span class="aw-tag-pill">已收录 ${d.collectedCount}/${d.entries.length}</span></div>`,
        pageActionsHtml: '<button type="button" class="aw-chip" data-aw-decl-act="0" data-aw-material-reset="1">全部重置</button>',
        browseToggle: {
          pressed: Boolean(d.stateBag.browseAll),
          dataAttribute: 'data-aw-material-browse="1"',
          onToggle: () => {
            d.stateBag.browseAll = !d.stateBag.browseAll;
            clearPagePeek(d.stateBag);
            if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
            if (typeof d.c.renderCodexModal === 'function') d.c.renderCodexModal(true);
            else if (typeof d.c.requestRender === 'function') d.c.requestRender(true);
          }
        },
        hereToggle: {
          pressed: Boolean(d.hereOnly),
          onToggle: () => {
            clearPagePeek(d.stateBag);
            const nextHere = !Boolean(d.UI.codexHereOnly);
            d.UI.codexHereOnly = nextHere;
            d.UI.phenologyOnlyHere = nextHere;
            if (d.c.pageRegistry?.clearSubviews) d.c.pageRegistry.clearSubviews();
            else { d.UI.codexDevOpen = false; d.UI.codexCovenantOpen = false; }
            if (typeof d.c.renderCodexModal === 'function') d.c.renderCodexModal(true);
            else if (typeof d.c.requestRender === 'function') d.c.requestRender(true);
          }
        },
        actions: [{
          label: '全部重置',
          onClick: () => {
            if (!confirmCodexReset(d.UI, '重置材料图鉴的手动补录、临时偷看与单次投递？自然收录记录会保留。')) return;
            revokeCodexManualEntries(d.UI, d.opts, 'material');
            clearPagePeek(d.stateBag);
            d.stateBag.browseAll = false;
            setCodexDomainSortMode(d.UI, 'material', 'prob_desc', d.stateBag);
            for (const cue of d.api && d.api.injection && d.api.injection.getNextTurnCues ? d.api.injection.getNextTurnCues() : []) {
              if (cue && cue.domain === 'material') toggleCodexCue(d.UI, d.opts, 'material', cue.entryId);
            }
            if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
          }
        }]
      }),
      filters: (d, stateBag, liveCtx, extraOpts) => ({
        filterKey: `material|${d.status}|${d.categoryFilter}|${d.gradeFilter}|${d.categories.join(',')}|${d.grades.join(',')}|sort:${d.sortMode}`,
        force: Boolean(extraOpts && extraOpts.domainChanged),
        searchPlaceholder: '搜材料、大区、子区或城名…',
        selectAttr: 'data-aw-material-filter',
        sort: {
          domainId: 'material',
          value: d.sortMode,
          onChange: nextMode => {
            setCodexDomainSortMode(d.UI, 'material', nextMode, d.stateBag);
            if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
          }
        },
        controls: [
          { type: 'select', key: 'status', label: '状态', attrName: 'data-aw-material-filter', value: d.status, options: [['all', '全部状态'], ['seen', '已收录'], ['locked', '未收录'], ['here', '本区可遇']] },
          { type: 'select', key: 'category', label: '分类', attrName: 'data-aw-material-filter', value: d.categoryFilter, options: [['all', '全部分类'], ...d.categories.map(v => [v, v])] },
          { type: 'select', key: 'grade', label: '品质', attrName: 'data-aw-material-filter', value: d.gradeFilter, options: [['all', '全部品质'], ...d.grades.map(v => [v, v])] }
        ],
        onSelectChange: (key, value) => {
          d.stateBag.filterValues[key] = value;
          clearPagePeek(d.stateBag);
          if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
        }
      }),
      directory: d => {
        const items = d.list.map(entry => {
          const entryId = creatureResourceEntryId(entry);
          const record = d.recordOf(entry);
          const peek = creatureResourcePeekState(d.UI, d.stateBag, 'material', entryId);
          return creatureResourceBuildDirectoryItem({
            kind: 'material',
            api: d.api,
            entry,
            id: entryId,
            known: record.known,
            browseAll: d.stateBag.browseAll,
            peeked: !record.known && peek.target && (peek.full || peek.title),
            resource: d.resourceMap.get(entry.name),
            active: d.selectedId === entryId
          });
        });
        const hereSummary = d.hereOnly
          ? (d.regionInfo.hasRegion
            ? ` ｜ 当前地区（${esc(d.regionInfo.regionName)}）：共 ${d.list.length}/${d.entries.length} 条`
            : ` ｜ 当前地区筛选：暂未获取到当前所在地（0/${d.entries.length} 条）`)
          : '';
        const emptyText = d.entries.length === 0
          ? '未检测到已启用的《世界材料拓展》词条。'
          : (d.hereOnly && !d.regionInfo.hasRegion
            ? '暂未获取到当前所在地，待首楼同步地点后即可按当前大区筛选。'
            : (d.hereOnly ? '当前所在大区与筛选条件下暂无匹配材料。' : '当前筛选条件下暂无匹配材料。'));
        const resetActionHtml = d.hereOnly && !items.length && d.entries.length > 0
          ? '<div style="margin-top:8px"><button type="button" class="aw-chip" data-aw-dir-reset="here-only" data-aw-cx="reset-here-only">查看全部地区</button></div>'
          : '';
        return {
          items,
          skipAutoSort: true,
          headerSlotHtml: `<div class="aw-creature-pool-summary" data-aw-codex-pool-summary="1">按需唤醒 · 天象伴生 · 本区适配数量：${d.eligibleMatCount}（当前伴生必现：${d.guaranteedMatCount}）${hereSummary}</div>`,
          pickAttrName: 'data-aw-material-pick',
          emptyText,
          resetActionHtml,
          onSelect: id => {
            const next = d.list.find(entry => creatureResourceEntryId(entry) === id || entry.id === id || entry.name === id) || null;
            if (!next) return id;
            const canonicalId = creatureResourceEntryId(next);
            if (canonicalId !== d.stateBag.selectedId) clearPagePeek(d.stateBag);
            d.stateBag.selectedId = canonicalId;
            return canonicalId;
          }
        };
      },
      article: d => {
        const built = buildDetail(d, d.selected);
        if (!built.entry || !built.detail) {
          return { emptyHtml: built.html, skipDefaultDetailBindings: true, hideEditBtn: true };
        }
        return {
          cardHtml: built.html,
          entry: built.entry,
          entryId: built.entryId,
          skipDefaultDetailBindings: true,
          hideEditBtn: true,
          afterMount: (readerEl, shell, postDerived, pageState, liveCtx, requestRender) => {
            const rerender = () => {
              if (typeof d.c.savePrefs === 'function') d.c.savePrefs();
              requestRender(true);
            };
            creatureResourceBindDetailActions(readerEl, {
              c: d.c, UI: d.UI, opts: d.opts, api: d.api, kind: 'material', pageState: d.stateBag,
              entry: built.entry, entryId: built.entryId,
              known: built.record.known, natural: built.record.natural, manual: built.record.manual,
              browseAll: d.stateBag.browseAll, peek: built.peek, idInfo: built.detail.idInfo, cueActive: built.detail.cueActive,
              allowPoolMode: Boolean(d.api && d.api.pool && d.api.pool.setItemMode),
              allowPoolMute: Boolean(d.api && d.api.pool && d.api.pool.toggleItemMuted),
              onRender: rerender,
              onReset: () => {
                clearPagePeek(d.stateBag);
                resetCodexManualEntry(d.UI, d.opts, 'material', built.entryId);
              }
            });
          }
        };
      }
    }
  };

  return bindDeclarativePageRender(page, baseCtx);
}

function createMaterialCodexPage(ctx) {
  return creatureResourceCreateMaterialCodexPage(ctx, (c, selectedId, selected) =>
    renderEditEntryBtnHtml(c, { domain: 'material', entryId: selectedId, entry: selected })
  );
}

module.exports = {
  creatureResourceCreateMaterialCodexPage,
  createMaterialCodexPage
};
