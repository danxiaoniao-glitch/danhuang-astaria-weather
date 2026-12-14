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
  renderCustomDomainArticleHtml,
  awLoreCachedDomainCodex,
  awLoreCachedPoolPolicy
} = require('../units/loreArticleUnit');

function createManifestDomainPageFactory(deps) {
  const {
    liveCtx,
    UI,
    opts,
    clearPagePeek,
    resolveEntryPeekView,
  } = deps;

  function buildCustomDomainNDimSpec(meta, layout, entry, ctxObj) {
    if (!entry || !layout || layout.showNDimRadar === 'none') return null;
    const authoring = ctxObj?.opts?.api?.authoring;
    if (!authoring) return null;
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

  function createManifestCustomDomainPage(domainDesc) {
    const domainId = domainDesc.id;
    const opts = liveCtx.opts || {};
    const readMeta = () => {
      let m = Object.assign({ id: domainId, label: domainDesc.label }, domainDesc.manifest || {});
      try {
        m = Object.assign(m, opts.api?.authoring?.getDomainMeta?.(domainId) || {});
      } catch (e) { /* ignore */ }
      return m;
    };
    const initMeta = readMeta();
    const initTitle = initMeta.label || domainDesc.label || domainId;
    const cleanTabIcon = String(initMeta.tabIcon || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{FE0F}]/gu, '').trim();
    return {
      id: domainId,
      label: cleanTabIcon ? `${cleanTabIcon} ${initTitle}` : initTitle,
      title: initTitle,
      order: 70,
      initialState: () => ({ search: '', selectedId: '', filterValues: { chip: 'all' }, collapsedGroups: [] }),
      resolveContext(_ctx, st) {
        const meta = readMeta();
        const title = meta.label || domainDesc.label || domainId;
        const layout = resolveCustomManifestLayout(meta);
        const all = Array.isArray(opts.api?.domains?.getCatalog?.(domainId)?.all)
          ? opts.api.domains.getCatalog(domainId).all
          : [];
        const picked = new Set(
          Array.isArray(opts.api?.domains?.getEvaluatedState?.(domainId)?.pickedIds)
            ? opts.api.domains.getEvaluatedState(domainId).pickedIds
            : []
        );

        const chipFieldSpec = (layout.groupByField && layout.fields.find(f => f.key === layout.groupByField))
          || layout.fields.find(f => f.type === 'select')
          || null;
        const chipOptionSet = new Set();
        if (chipFieldSpec) {
          if (Array.isArray(chipFieldSpec.options)) {
            chipFieldSpec.options.forEach(opt => {
              const v = Array.isArray(opt) ? String(opt[0] || '').trim() : String(opt || '').trim();
              if (v) chipOptionSet.add(v);
            });
          }
          all.forEach(it => {
            const v = String((it && it.fields && it.fields[chipFieldSpec.key]) || '').trim();
            if (v) chipOptionSet.add(v);
          });
        }
        const chipOptions = Array.from(chipOptionSet);
        const activeChip = (st && st.filterValues && st.filterValues.chip) || 'all';
        const rawSearch = String(st?.search || '');
        const hasSearch = Boolean(rawSearch.trim());
        const sortMode = resolveCodexDomainSortMode(liveCtx.UI, domainId, st);

        const domCodex = awLoreCachedDomainCodex(opts.api, domainId, null) || {};
        const customBag = (liveCtx.UI && liveCtx.UI.customManualUnlocked && liveCtx.UI.customManualUnlocked[domainId]) || {};
        const isItemManualUnlocked = it => Boolean(
          (it && domCodex.manualUnlocked && (domCodex.manualUnlocked[it.id] || domCodex.manualUnlocked[it.name]))
          || (it && customBag[it.id])
        );
        const dPicked = picked;
        const isItemUnlocked = it => Boolean(
          it && (dPicked.has(it.id) || (domCodex.unlocked && (domCodex.unlocked[it.id] || domCodex.unlocked[it.name])) || isItemManualUnlocked(it))
        );
        const searchScoreByItem = new Map();
        const geoFieldKeyRe = /(?:地区|大区|子区|城市|地点|地貌|生境|产地|地带|区域|region|subregion|place|biome|habitat)/i;

        const filteredRaw = all.filter(it => {
          if (!it) return false;
          if (chipFieldSpec && activeChip && activeChip !== 'all') {
            const fv = String((it.fields && it.fields[chipFieldSpec.key]) || '未分类').trim() || '未分类';
            if (fv !== activeChip) return false;
          }
          if (!hasSearch) return true;
          const isUnlocked = isItemUnlocked(it);
          const isLockedBase = Boolean(layout.hideWhenLocked && !isUnlocked);
          const peekView = resolveEntryPeekView(st, it.id, !isLockedBase, Boolean(st && st.browseAll));
          const isRevealed = !isLockedBase || peekView.isRevealed;
          const grpVal = chipFieldSpec ? String((it.fields && it.fields[chipFieldSpec.key]) || '') : '';
          if (!isRevealed) {
            const lockedMatch = codexSearchEvaluate(rawSearch, {
              titles: [grpVal, `未知${title}`]
            });
            if (!lockedMatch.matched) return false;
            searchScoreByItem.set(it, lockedMatch);
            return true;
          }
          const subVal = (layout.subtitleField && it.fields) ? String(it.fields[layout.subtitleField] || '').trim() : '';
          const geoValues = (!isLockedBase || peekView.full) ? codexSearchBuildGeoTokens(it, null, opts.api) : [];
          const extraValues = [];
          if (!isLockedBase || peekView.full) {
            layout.fields.filter(fd => fd.slot !== 'prompt-only').forEach(fd => {
              const val = String((it.fields && it.fields[fd.key]) || '').trim();
              if (!val) return;
              if (geoFieldKeyRe.test(String(fd.key || '')) || geoFieldKeyRe.test(String(fd.label || ''))) geoValues.push(val);
              else extraValues.push(val);
            });
          }
          const match = codexSearchEvaluate(rawSearch, {
            primaryNames: [it.name],
            aliases: codexSearchEntryAliases(it),
            titles: [subVal, grpVal],
            geo: geoValues,
            extra: extraValues
          });
          if (!match.matched) return false;
          searchScoreByItem.set(it, match);
          return true;
        });

        const list = sortCodexDirectoryEntries(filteredRaw, {
          mode: sortMode,
          extractMeta: (it, catalogIndex) => {
            const isUnlocked = isItemUnlocked(it);
            const isLockedBase = Boolean(layout.hideWhenLocked && !isUnlocked);
            const peekView = resolveEntryPeekView(st, it.id, !isLockedBase, Boolean(st && st.browseAll));
            const isRevealed = !isLockedBase || peekView.isRevealed;
            const grpVal = (layout.groupByField && it.fields) ? (String(it.fields[layout.groupByField] || '').trim() || '未分类') : '';
            const admission = it.admission || null;
            const score = searchScoreByItem.get(it);
            return {
              pinTop: dPicked.has(it.id),
              codexOnly: Boolean(admission && (admission.poolEligible === false || admission.channel === 'codex_only')),
              isRevealed,
              isCollected: isUnlocked,
              publicTitle: isRevealed ? String(it.name || '') : '',
              macroCategory: grpVal,
              searchTier: score ? score.tier : 0,
              searchRank: score ? score.rank : 0,
              catalogIndex
            };
          }
        });

        const sel = list.find(it => it.id === st.selectedId || it.name === st.selectedId) || list[0] || null;
        if (sel && st) {
          if (st.peekImageEntryId && st.peekImageEntryId !== sel.id) st.peekImageEntryId = '';
          st.selectedId = sel.id;
        }
        const pol = sel && opts.api?.pool?.getItemPolicy
          ? (awLoreCachedPoolPolicy(opts.api, domainId, sel.id, null) || { mode: 'normal', muted: false })
          : { mode: 'normal', muted: false };
        return { meta, title, layout, all, list, picked, sel, pol, chipFieldSpec, chipOptions, activeChip, isItemUnlocked, isItemManualUnlocked, searchScoreByItem };
      },
      units: {
        header: d => ({
          title: d.title,
          badges: [`本轮选中 ${d.picked.size}`]
        }),
        filters: d => {
          const controls = [];
          if (d.chipFieldSpec && d.chipOptions.length > 0) {
            controls.push({
              id: 'all',
              label: '全部',
              active: d.activeChip === 'all',
              ariaPressed: d.activeChip === 'all',
              attrName: 'data-aw-cd-filter-chip',
              attrValue: 'all'
            });
            d.chipOptions.forEach(optVal => {
              controls.push({
                id: optVal,
                label: optVal,
                active: d.activeChip === optVal,
                ariaPressed: d.activeChip === optVal,
                attrName: 'data-aw-cd-filter-chip',
                attrValue: optVal
              });
            });
          }
          controls.push({ type: 'raw', html: `<span class="aw-note-muted">${d.list.length}/${d.all.length} 条</span>` });
          return {
            searchPlaceholder: `搜索 ${d.title}...`,
            chipAttr: 'data-aw-cd-filter-chip',
            controls,
            onChipClick: (chipId, pageSt) => {
              if (!pageSt.filterValues) pageSt.filterValues = {};
              pageSt.filterValues.chip = (chipId === 'all' || pageSt.filterValues.chip === chipId) ? 'all' : chipId;
            }
          };
        },
        directory: (d, st) => {
          const mapItem = (it, catalogIndex) => {
            const isUnlocked = typeof d.isItemUnlocked === 'function' ? d.isItemUnlocked(it) : d.picked.has(it.id);
            const isLockedBase = Boolean(d.layout.hideWhenLocked && !isUnlocked);
            const peekView = resolveEntryPeekView(st, it.id, !isLockedBase, false);
            const isRevealed = !isLockedBase || peekView.isRevealed;
            const subVal = (isRevealed && d.layout.subtitleField && it.fields)
              ? String(it.fields[d.layout.subtitleField] || '').trim()
              : '';
            const grpVal = (d.layout.groupByField && it.fields)
              ? (String(it.fields[d.layout.groupByField] || '').trim() || '未分类')
              : '';
            const admission = it.admission || null;
            return {
              id: it.id,
              groupId: grpVal || undefined,
              pickAttrName: 'data-aw-cd-pick',
              pickAttrValue: it.id,
              active: it === d.sel,
              locked: !isRevealed,
              title: !isRevealed ? `??? · 未知${d.title}` : it.name,
              subtitle: subVal,
              sortMeta: {
                pinTop: d.picked.has(it.id),
                codexOnly: Boolean(admission && (admission.poolEligible === false || admission.channel === 'codex_only')),
                isRevealed,
                isCollected: isUnlocked,
                publicTitle: isRevealed ? String(it.name || '') : '',
                macroCategory: grpVal,
                searchTier: d.searchScoreByItem && d.searchScoreByItem.get(it) ? d.searchScoreByItem.get(it).tier : 0,
                searchRank: d.searchScoreByItem && d.searchScoreByItem.get(it) ? d.searchScoreByItem.get(it).rank : 0,
                catalogIndex
              },
              badgeHtml: d.picked.has(it.id)
                ? '<span class="aw-tag-pill">已选中</span>'
                : (peekView.any ? '<span class="aw-tag-pill">临时偷看</span>' : '')
            };
          };
          const mappedItems = d.list.map(mapItem);
          if (d.layout.groupByField) {
            const groupMap = new Map();
            mappedItems.forEach(item => {
              const gKey = item.groupId || '未分类';
              if (!groupMap.has(gKey)) groupMap.set(gKey, []);
              groupMap.get(gKey).push(item);
            });
            const groups = Array.from(groupMap.entries()).map(([gKey, gItems]) => ({
              id: gKey,
              label: gKey,
              count: gItems.length,
              items: gItems
            }));
            return {
              mode: 'grouped-tree',
              listDataAttr: 'data-aw-cd-list',
              pickAttrName: 'data-aw-cd-pick',
              emptyText: '暂无词条',
              groups,
              items: []
            };
          }
          return {
            mode: 'flat',
            listDataAttr: 'data-aw-cd-list',
            pickAttrName: 'data-aw-cd-pick',
            emptyText: '暂无词条',
            items: mappedItems
          };
        },
        ndimView: d => (d.sel ? buildCustomDomainNDimSpec(d.meta, d.layout, d.sel, liveCtx) : null),
        poolPolicy: d => (d.sel && opts.api?.pool?.setItemMode ? {
          inlineInHead: true,
          mode: d.pol.mode,
          muted: d.pol.muted,
          modeAttr: 'data-aw-cd-mode',
          muteAttr: 'data-aw-cd-mute',
          onModeChange: m => opts.api.pool.setItemMode(domainId, d.sel.id, m),
          onMuteToggle: () => opts.api.pool.toggleItemMuted(domainId, d.sel.id)
        } : null),
        article: (d, st) => {
          if (!d.sel) return '<div class="aw-note-muted">暂无条目</div>';
          const isManualRecord = typeof d.isItemManualUnlocked === 'function' ? d.isItemManualUnlocked(d.sel) : false;
          const isUnlocked = typeof d.isItemUnlocked === 'function' ? d.isItemUnlocked(d.sel) : d.picked.has(d.sel.id);
          const isLockedBase = Boolean(d.layout.hideWhenLocked && !isUnlocked);
          const peekView = resolveEntryPeekView(st, d.sel.id, !isLockedBase, false);
          const isPeekedEntry = Boolean(peekView.full || peekView.partial);
          const isLocked = isLockedBase && !peekView.full;
          const isPeekedImage = Boolean(isLockedBase && peekView.image);
          const hookSpec = isLockedBase
            ? {
              mode: 'explore',
              title: '探索提示',
              text: '在故事进程中命中或发现本词条后自动揭晓；若剧情里已提及，也可手动补录点亮。',
              manualBtnLabel: '手动补录图鉴',
              manualBtnDisabled: false,
              manualBtnTitle: '手动将该词条记为已收录（可随时撤回恢复未收录遮罩）'
            }
            : (isManualRecord && !d.picked.has(d.sel.id)
              ? {
                mode: 'manual_recorded',
                title: '收录提示',
                text: '本词条当前由你手动补录点亮，也可随时撤回恢复未收录遮罩。',
                manualBtnLabel: '撤回手动补录',
                manualBtnActive: true,
                manualBtnTitle: '撤回手动补录，恢复未收录探索遮罩'
              }
              : { mode: 'hidden' });
          return {
            title: isLocked ? `??? · 未知${d.title}` : d.sel.name,
            realTitle: d.sel.name,
            maskedTitle: `??? · 未知${d.title}`,
            locked: isLockedBase,
            masked: isLockedBase,
            peekState: isPeekedEntry,
            badge: isPeekedEntry ? '临时偷看' : (d.picked.has(d.sel.id) ? '本轮已选中' : (isManualRecord ? '已补录' : (isLockedBase ? '未解锁' : '待命中'))),
            entry: d.sel,
            entryId: d.sel.entryId || d.sel.id || d.sel.name,
            cueDomain: d.sel.domain || domainId,
            hookSpec,
            onManualRecord: () => {
              clearPagePeek(st);
              if (isManualRecord && !d.picked.has(d.sel.id)) {
                revokeCodexManualEntries(liveCtx.UI, opts, domainId, d.sel.id);
              } else {
                recordCodexManualEntry(liveCtx.UI, opts, domainId, d.sel.id, { aliases: [d.sel.name] });
              }
            },
            html: renderCustomDomainArticleHtml(d.meta, d.sel, {
              isLocked,
              isPeekedImage,
              preset: d.layout.preset
            })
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
