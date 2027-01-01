const { esc } = require('../host/domUtils');
const { codexManifestPresentation, codexManifestWatermarkSrc } = require('../host/codexPageTheme');
const {
  awLoreManifestImageUrl,
  awLoreManifestFieldLocked,
  awLoreManifestView,
  awLoreManifestArticleParts
} = require('../units/loreDomainCacheUnit');
const { formatCodexSectionTitle } = require('../units/codexPackSwitcherUnit');
const { renderCodexTriggerGuideHtml } = require('../units/codexTriggerGuideUnit');
const {
  recordCodexManualEntry,
  revokeCodexManualEntries
} = require('../host/overlayManager');
const {
  sortCodexDirectoryEntries,
  resolveCodexDomainSortMode,
  codexSearchEntryAliases,
  codexSearchBuildGeoTokens,
  codexSearchEvaluate
} = require('../units/directorySortUnit');
const {
  resolveCustomManifestLayout,
  awLoreCachedEvaluatedState,
  awLoreCachedDomainCodex,
  awLoreCachedPoolPolicy
} = require('../units/loreArticleUnit');

function createManifestDomainPageFactory(deps) {
  const {
    liveCtx,
    clearPagePeek,
    resolveEntryPeekView,
  } = deps;

  function buildCustomDomainNDimSpec(meta, layout, entry, ctxObj) {
    if (!entry || !layout || layout.showNDimRadar === 'none') return null;
    const authoring = ctxObj?.opts?.api?.authoring;
    if (!authoring?.normalizeCustomRuleValue || !authoring.getDomainSignal || !authoring.readSignalValue) return null;
    const normRule = authoring.normalizeCustomRuleValue((entry && (entry.rules || entry.rule)) || {});
    let rangeEntries = Object.entries(normRule.ranges || {}).filter(
      ([, pair]) => Array.isArray(pair) && pair.length >= 2
    );
    if (!rangeEntries.length) {
      if (layout.showNDimRadar !== 'always') return null;
      const fallbackIds = Array.isArray(meta && meta.enabledSignals) && meta.enabledSignals.length
        ? meta.enabledSignals
        : ['axis.temperature', 'axis.moisture', 'axis.mana'];
      rangeEntries = fallbackIds
        .map(id => authoring.getDomainSignal(id))
        .filter(spec => spec && spec.kind === 'range')
        .map(spec => [spec.id, [spec.min ?? 0, spec.max ?? 100]]);
    }
    if (!rangeEntries.length) return null;

    const snap = ctxObj && ctxObj.UI && ctxObj.UI.snapshot;
    const phenoState = ctxObj && ctxObj.opts && ctxObj.opts.api && ctxObj.opts.api.domains && ctxObj.opts.api.domains.getEvaluatedState
      ? ctxObj.opts.api.domains.getEvaluatedState('phenology')
      : null;
    const signalCtx = {
      snapshot: snap,
      envView: snap && snap.environment,
      phenologyState: phenoState
    };

    const dims = rangeEntries.map(([sigId, pair]) => {
      const spec = authoring.getDomainSignal(sigId);
      const sMin = spec && Number.isFinite(spec.min) ? spec.min : 0;
      const sMax = spec && Number.isFinite(spec.max) ? spec.max : 100;
      const span = Math.max(1, sMax - sMin);
      const rMin = Number.isFinite(Number(pair[0])) ? Number(pair[0]) : sMin;
      const rMax = Number.isFinite(Number(pair[1])) ? Number(pair[1]) : sMax;
      const rawCur = authoring.readSignalValue(sigId, signalCtx);
      const cur = Number.isFinite(Number(rawCur)) ? Math.round(Number(rawCur)) : Math.round((rMin + rMax) / 2);
      const ok = cur >= rMin && cur <= rMax;
      const toPct = v => Math.max(0, Math.min(100, Math.round(((v - sMin) / span) * 100)));
      return {
        id: sigId,
        label: (spec && spec.label) || sigId,
        current: toPct(cur),
        rawCurrent: cur,
        value: toPct(cur),
        min: toPct(rMin),
        max: toPct(rMax),
        ok,
        status: `${rMin}–${rMax} ${ok ? '✓' : '△'}`
      };
    });

    const allSlots = dims.every(d => d.id.startsWith('slot.'));
    if (allSlots) {
      return {
        renderer: 'vertical-gauges',
        panelAttrs: 'data-aw-cd-ndim="vertical-gauges"',
        title: `◎ ${(meta && meta.label) || '自定义域'} · 现象槽位门限`,
        dimensions: dims.map(d => ({
          id: d.id,
          label: d.label.replace(/^(?:现象|物候)槽·/, ''),
          value: d.value,
          threshold: 88,
          focused: true,
          color: d.ok ? '#2f6f4e' : '#b45309',
          trend: d.status
        }))
      };
    }
    if (dims.length >= 3) {
      return {
        renderer: 'polygon-radar',
        panelAttrs: 'data-aw-cd-ndim="polygon-radar"',
        formula: `环境门控契合 · 权重 ×${Number(normRule.weight || 1).toFixed(2)}`,
        dimensions: dims.slice(0, 6)
      };
    }
    return {
      renderer: 'horizontal-tracks',
      panelAttrs: 'data-aw-cd-ndim="horizontal-tracks"',
      title: `◎ ${(meta && meta.label) || '自定义域'} · 环境门限`,
      dimensions: dims.map(d => ({
        label: d.label,
        value: d.value,
        text: `${d.rawCurrent} (${d.status})`
      }))
    };
  }

  function resetManifestView(st) {
    clearPagePeek(st);
    st.browseAll = false;
  }

  function manifestFilters(layout, views, st) {
    const explicit = layout.filterFields.length > 0;
    const fallback = layout.groupByField || layout.fields.find(fd => fd.type === 'select'
      && !['prompt-only', 'illustration'].includes(fd.slot))?.key;
    const keys = explicit ? layout.filterFields : fallback ? [fallback] : [];
    const values = st.filterValues || (st.filterValues = {});
    const filters = [];
    keys.forEach((key, index) => {
      const fd = layout.fields.find(field => field.key === key);
      const choices = new Set();
      // Never leak declared options (even zero-count ones) of restricted fields.
      if (fd.visibility === 'public') {
        for (const option of fd.options) {
          const value = Array.isArray(option) ? option[0] : option;
          if (typeof value === 'string' && value.trim()) choices.add(value.trim());
        }
      }
      for (const view of views.values()) if (view.fields[key]) choices.add(view.fields[key]);
      const options = [...choices];
      const chips = !explicit && fd.visibility === 'public' && options.length <= 4 && options.every(s => s.length <= 3 && s !== 'all');
      const control = chips ? 'chip' : `cd${index}`;
      const active = choices.has(values[control]) ? values[control] : '';
      values[control] = active || (chips ? 'all' : '');
      if (options.length) filters.push({ key, label: fd.label, options, chips, control, active });
    });
    return filters;
  }

  function manifestToolbar(d) {
    const controls = [];
    for (const { label, options, chips, control, active } of d.filters) {
      if (chips) {
        for (const value of ['', ...options]) controls.push({
          id: value || 'all', label: value || '全部', active: active === value,
          ariaPressed: active === value, attrName: 'data-aw-cd-filter-chip'
        });
      } else {
        controls.push({ type: 'select', key: control, attrName: 'data-aw-cd-filter',
          hideLabel: true, ariaLabel: label, value: active,
          options: [['', `全部${label}`], ...options.map(value => [value, value])] });
      }
    }
    controls.push({ type: 'sort', domainId: d.meta.id, value: d.sortMode, hideLabel: true });
    return {
      searchPlaceholder: `搜索 ${d.title}…`,
      chipAttr: 'data-aw-cd-filter-chip', selectAttr: 'data-aw-cd-filter',
      controls: [{ type: 'row', className: 'aw-filter-row--manifest', controls }],
      onChipClick(id, st) { st.filterValues.chip = st.filterValues.chip === id ? 'all' : id; }
    };
  }

  function manifestSearch(query, it, view, layout, title, api) {
    const { fields, named, open } = view;
    // Alias and geography helpers inspect multiple nested sources. Only pass
    // projected fields when raw aliases/rules could mirror a hidden value.
    const unrestricted = named && layout.fields.every(fd => fd.slot !== 'prompt-only'
      && fd.slot !== 'illustration' && (open || fd.visibility !== 'locked'));
    const projected = unrestricted ? { ...it, fields } : { fields };
    const geo = codexSearchBuildGeoTokens(projected, null, api);
    const extra = [];
    for (const fd of layout.fields) {
      const value = fields[fd.key];
      if (!value) continue;
      const regional = /地区|大区|子区|城市|地点|地貌|生境|产地|地带|区域|region|place|biome|habitat/i.test(fd.key + fd.label);
      (regional ? geo : extra).push(value);
    }
    return codexSearchEvaluate(query, {
      primaryNames: named ? [it.name] : [], aliases: codexSearchEntryAliases(projected),
      titles: [fields[layout.subtitleField], fields[layout.groupByField], named ? '' : `未知${title}`], geo, extra
    });
  }

  function manifestDirectory(d) {
    const items = d.list.map(it => {
      const { fields, named, peek, index } = d.views.get(it);
      return {
        id: it.id, pickAttrValue: `row:${index}`, active: it === d.sel, locked: !named,
        title: named ? it.name : `??? · 未知${d.title}`,
        subtitle: fields[d.layout.subtitleField] || '',
        groupId: fields[d.layout.groupByField] || '未分类',
        badgeHtml: d.picked.has(it.id) ? '<span class="aw-tag-pill">已选中</span>'
          : peek.any ? '<span class="aw-tag-pill">临时偷看</span>' : ''
      };
    });
    // Catalog IDs can be true names. Only a local ordinal crosses the DOM boundary.
    const config = {
      mode: 'flat', items, skipAutoSort: true, listDataAttr: 'data-aw-cd-list',
      pickAttrName: 'data-aw-cd-pick', emptyText: '暂无词条',
      onSelect(value, st) {
        const target = d.all[Number(value.slice(4))];
        if (target !== d.sel) resetManifestView(st);
        return target?.id || d.sel?.id;
      }
    };
    if (!d.layout.groupByField) return config;
    const groups = new Map();
    for (const item of items) {
      const id = item.groupId;
      if (!groups.has(id)) groups.set(id, { id, label: id, items: [] });
      groups.get(id).items.push(item);
    }
    return { ...config, mode: 'grouped-tree', items: [], groups: [...groups.values()] };
  }

  function resolveManifestContext(meta, api, st) {
    const domainId = meta.id;
    const title = meta.label || domainId;
    const layout = resolveCustomManifestLayout(meta);
    const codexOnly = meta.mode === 'codex_only';
    const entries = api?.domains?.getCatalog?.(domainId)?.all;
    const all = Array.isArray(entries) ? entries.filter(Boolean) : [];
    const picked = new Set(codexOnly ? [] : awLoreCachedEvaluatedState(api, domainId)?.pickedIds || []);
    const ledger = awLoreCachedDomainCodex(api, domainId) || {};
    // The host ledger rolls back with floors; a local optimistic bag does not.
    const recorded = (bag, it) => [it.id, it.entryId, it.name].some(key =>
      key != null && Object.hasOwn(bag || {}, key) && Boolean(bag[key]));
    const sortMode = resolveCodexDomainSortMode(liveCtx.UI, domainId, st);
    const query = String(st.search || '').trim();
    st._ephemeralBrowseAll = true;
    if (st.browseAll) clearPagePeek(st);
    if (st._cdActiveId && st._cdActiveId !== st.selectedId) resetManifestView(st);

    function project() {
      const views = new Map();
      all.forEach((it, index) => {
        const manual = recorded(ledger.manualUnlocked, it);
        const unlocked = manual || picked.has(it.id) || recorded(ledger.unlocked, it);
        const peek = resolveEntryPeekView(st, it.id, unlocked, st.browseAll);
        const view = awLoreManifestView(layout, it, unlocked, st.browseAll, peek);
        views.set(it, { ...view, index, manual, unlocked });
      });
      const filters = manifestFilters(layout, views, st);
      const matching = all.filter(it => {
        const v = views.get(it);
        if (filters.some(f => f.active && v.fields[f.key] !== f.active)) return false;
        if (!query) return true;
        v.score = manifestSearch(query, it, v, layout, title, api);
        return v.score.matched;
      });
      const list = sortCodexDirectoryEntries(matching, {
        mode: sortMode,
        extractMeta(it, catalogIndex) {
          const v = views.get(it);
          return {
            pinTop: picked.has(it.id), isCollected: v.unlocked, isRevealed: v.named,
            codexOnly: codexOnly || it.admission?.poolEligible === false || it.admission?.channel === 'codex_only',
            publicTitle: v.named ? it.name : '', macroCategory: v.fields[layout.groupByField] || '',
            searchTier: v.score?.tier || 0, searchRank: v.score?.rank || 0, catalogIndex
          };
        }
      });
      const sel = list.find(it => it.id === st.selectedId || it.name === st.selectedId) || list[0] || null;
      return { list, sel, views, filters };
    }
    let data = project();
    // Search, filter and catalog refresh can change selection without a click.
    // Re-project before returning so even the first paint uses the new scope.
    if (st._cdActiveId && st._cdActiveId !== data.sel?.id && (st.browseAll || st.peek?.entryId)) {
      st.selectedId = data.sel?.id || '';
      resetManifestView(st);
      data = project();
    }
    st._cdActiveId = st.selectedId = data.sel?.id || '';
    const pol = !codexOnly && data.sel ? awLoreCachedPoolPolicy(api, domainId, data.sel.id) : null;
    return { meta, title, layout, all, picked, codexOnly, sortMode, ...data, pol: pol || { mode: 'normal' } };
  }

  function createManifestCustomDomainPage(domainDesc) {
    const domainId = domainDesc.id;
    const opts = liveCtx.opts || {};
    const readMeta = () => {
      let m = Object.assign({ id: domainId, label: domainDesc.label }, domainDesc.manifest || {});
      try {
        m = Object.assign(m, opts.api?.authoring?.getDomainMeta?.(domainId) || {});
      } catch (e) { /* ignore */ }
      return { ...m, id: domainId };
    };
    const initMeta = readMeta();
    const initTitle = initMeta.label || domainDesc.label || domainId;
    const api = opts.api;
    return {
      id: domainId,
      label: initTitle, iconKey: initMeta.iconKey,
      title: initTitle,
      order: Number.isFinite(initMeta.order) ? Math.max(60, Math.min(98, initMeta.order)) : 70,
      ...codexManifestPresentation(initMeta.presentation),
      ...(codexManifestWatermarkSrc(initMeta.presentation) ? { watermarkSrc: codexManifestWatermarkSrc(initMeta.presentation) } : {}),
      ...(initMeta.packId ? { packId: initMeta.packId } : {}),
      initialState: () => ({ search: '', selectedId: '', filterValues: {}, collapsedGroups: [], browseAll: false, _ephemeralBrowseAll: true }),
      onOpenTerm(name, st) {
        resetManifestView(st);
        st.search = '';
        st.filters = st.filterValues = {};
        st.selectedId = name;
      },
      resolveContext: (_ctx, st) => resolveManifestContext(readMeta(), api, st),
      units: {
        header: d => ({
          title: formatCodexSectionTitle(d.title), browseToggle: {}, hereToggle: false,
          badges: [`${d.list.length}/${d.all.length} 条`, ...(d.codexOnly ? [] : [`本轮选中 ${d.picked.size}`])]
        }),
        filters: manifestToolbar,
        directory: manifestDirectory,
        ndimView: d => !d.codexOnly && d.sel && d.views.get(d.sel).named
          ? buildCustomDomainNDimSpec(d.meta, d.layout, d.sel, liveCtx) : null,
        poolPolicy: d => (!d.codexOnly && d.sel && opts.api?.pool?.setItemMode ? {
          inlineInHead: true,
          mode: d.pol.mode,
          muted: d.pol.muted,
          modeAttr: 'data-aw-cd-mode',
          muteAttr: 'data-aw-cd-mute',
          onModeChange: m => opts.api.pool.setItemMode(domainId, d.sel.id, m),
          onMuteToggle: () => opts.api.pool.toggleItemMuted(domainId, d.sel.id)
        } : null),
        article: (d, st) => {
          if (!d.sel) return { cardHtml: '<div class="aw-note-muted">暂无条目</div>', entryCue: { active: false } };
          const it = d.sel;
          const view = d.views.get(it);
          const maskedTitle = `??? · 未知${d.title}`;
          const title = view.named ? it.name : maskedTitle;
          const titleLocked = (d.layout.hideWhenLocked || it.defaultMasked === true) && !view.open;
          const parts = awLoreManifestArticleParts(d.layout, it, view);
          const triggerGuideHtml = !d.codexOnly
            ? renderCodexTriggerGuideHtml({
                domain: domainId,
                entry: it,
                presentation: api?.codex?.getEntryPresentation?.({ domain: domainId, entryId: it.id })
              })
            : '';
          const canRecord = !view.unlocked && (d.layout.hideWhenLocked || it.defaultMasked === true || d.layout.fields.some(fd =>
            (fd.visibility === 'locked' || (Array.isArray(it.lockedFields) && it.lockedFields.includes(fd.key))) && fd.slot !== 'prompt-only' && it.fields?.[fd.key]));
          const canRevoke = view.manual && !d.picked.has(it.id);
          const hookSpec = canRecord && api?.codex?.manualRecord ? {
            mode: 'explore', title: '收录提示', manualBtnLabel: '手动补录图鉴',
            text: '补录后可查看本条全部档案。全览和单节偷看不会改变收录状态。'
          } : canRevoke && api?.codex?.revokeManualRecord ? {
            mode: 'manual_recorded', title: '收录提示', text: '本条已手动补录。',
            manualBtnLabel: '撤回手动补录', manualBtnActive: true
          } : { mode: 'hidden' };
          const flip = key => {
            if (!key || st.browseAll || view.unlocked) return;
            if (st.peek.entryId !== it.id) clearPagePeek(st);
            const fields = st.peek.fields;
            if (fields.has(key)) fields.delete(key);
            else fields.add(key);
            st.peek.entryId = fields.size ? it.id : '';
          };
          return {
            ...parts,
            html: `${triggerGuideHtml}${parts.html || ''}`,
            title, maskedTitle, locked: titleLocked, masked: titleLocked,
            titleHtml: titleLocked ? `<button type="button" class="aw-card-title" data-aw-codex-title-mask="1" aria-pressed="${view.named}" aria-label="${view.named ? '盖回名称' : '临时查看名称'}">${esc(title)}</button>` : undefined,
            entry: d.codexOnly || !view.named ? null : it, entryId: it.id, fragments: [], hookSpec,
            ...(d.codexOnly ? { cueBtnHtml: '', maskActionsHtml: '', entryCue: { active: false } } : {}),
            onTitleMask: () => flip('__title__'),
            onFragment: btn => flip(btn.getAttribute('data-aw-codex-fragment')),
            illustrationSpec: box => {
              const peekKey = box?.getAttribute?.('data-aw-cd-image') || '';
              const fd = d.layout.fields.find(f => f.slot === 'illustration' && (!peekKey || f.peekKey === peekKey));
              const isLocked = fd ? awLoreManifestFieldLocked(it, fd, view.open) : true;
              const isPeeked = Boolean(isLocked && fd && view.peek.fields?.has(fd.peekKey));
              const validImgs = fd && (!isLocked || isPeeked) && Array.isArray(it.imageMap?.[fd.key])
                ? it.imageMap[fd.key]
                    .map(item => (item && typeof item === 'object' ? { ...item, url: awLoreManifestImageUrl(item.url) } : null))
                    .filter(item => item && item.url)
                : [];
              return {
                images: validImgs,
                onToggleImagePeek: () => {
                  flip(peekKey);
                  (liveCtx.requestRender || liveCtx.renderCodexModal)?.(true);
                }
              };
            },
            onManualRecord: () => {
              resetManifestView(st);
              if (canRevoke) revokeCodexManualEntries(null, opts, domainId, it.id);
              else if (canRecord) recordCodexManualEntry(null, opts, domainId, it.id, { aliases: [it.name] });
            }
          };
        }
      }
    };
  }
  return {
    buildCustomDomainNDimSpec,
    createManifestCustomDomainPage
  };
}

module.exports = {
  createManifestDomainPageFactory
};
