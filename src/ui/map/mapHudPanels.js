const { createMapPrefsBridge } = require('./mapPrefsBridgeUnit');
// Map HUD panels composer: region detail card, vertical sub-region forecast drawer,
// and delegation to mapChangelogModal & mapModulesAndSettings.

const { esc, num } = require('../host/domUtils');
const { bindUnifiedResizeGrip, renderResizeGripHtml } = require('../host/gestureKit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS, REGION_BY_ID, SUBREGION_BY_ID } = require('../../catalog/geoCatalog');
const { awGeoMatchSubRegionMarkers } = require('./mapSubRegionHighlight');
const { BUILT_IN_CHANGELOG_V155, createMapChangelogModal } = require('./mapChangelogModal');
const { createMapModulesAndSettings } = require('./mapModulesAndSettings');

function createMapHudPanels(ctx) {
  const c = ctx || {};

  const SUBREG_CLIMATE_TINT = {
    clear: 'linear-gradient(135deg, rgba(245, 158, 11, 0.14), transparent 72%)',
    partly: 'linear-gradient(135deg, rgba(217, 119, 6, 0.10), transparent 72%)',
    cloudy: 'linear-gradient(135deg, rgba(100, 116, 139, 0.14), transparent 72%)',
    rain: 'linear-gradient(135deg, rgba(59, 130, 246, 0.15), transparent 72%)',
    thunder: 'linear-gradient(135deg, rgba(99, 102, 241, 0.17), transparent 72%)',
    snow: 'linear-gradient(135deg, rgba(147, 197, 253, 0.18), transparent 72%)',
    mist: 'linear-gradient(135deg, rgba(45, 212, 191, 0.13), transparent 72%)',
    wind: 'linear-gradient(135deg, rgba(16, 185, 129, 0.13), transparent 72%)',
    sand_heat: 'linear-gradient(135deg, rgba(234, 88, 12, 0.16), transparent 72%)'
  };

  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);

  const prefsBridge = createMapPrefsBridge(c);
  function savePrefs() { prefsBridge.savePrefs(); }
  function applyCardSizing() { if (typeof c.applyCardSizing === 'function') c.applyCardSizing(); }
  function renderBadgesContent() { if (typeof c.renderBadgesContent === 'function') c.renderBadgesContent(); }
  function closeOtherPanels(keepKey) { if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keepKey); }
  function renderAll(force) { if (typeof c.renderAll === 'function') c.renderAll(force); }
  function editingTarget(key) {
    if (typeof c.editingTarget === 'function') return Boolean(c.editingTarget(key));
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
  }

  function makeGripCtx() {
    return {
      UI: getUI(),
      host: getHost(),
      savePrefs,
      applyCardSizing
    };
  }

  function cornerGripHtml(target, title, footCls) {
    return renderResizeGripHtml(target, title, footCls || 'aw-pop-foot');
  }

  function formatArrow(delta) {
    if (delta >= 4) return ' ↗';
    if (delta <= -4) return ' ↘';
    return '';
  }

  function buildExtraAxisDimensions(snap) {
    const opts = getOpts();
    const listed = opts.api?.environment?.listDimensions ? opts.api.environment.listDimensions() : null;
    const dims = (Array.isArray(listed) && listed.length)
      ? listed
      : (Array.isArray(snap?.environment?.extraAxisMeta) ? snap.environment.extraAxisMeta : []);
    const values = (snap && snap.environment && snap.environment.extraAxes) || {};
    const out = [];
    for (const d of dims) {
      if (!d || !d.id) continue;
      const raw = values[d.id];
      if (raw == null || raw === '' || !Number.isFinite(Number(raw))) continue;
      const rawVal = Number(raw);
      const min = Number.isFinite(Number(d.min)) ? Number(d.min) : 0;
      const max = Number.isFinite(Number(d.max)) ? Number(d.max) : 100;
      const span = Math.max(1e-6, max - min);
      const pct = Math.max(0, Math.min(100, Math.round(((rawVal - min) / span) * 100)));
      const displayValue = `${Math.round(rawVal * 10) / 10}${d.unit || ''}`;
      out.push({
        id: d.id,
        label: d.shortLabel || d.label || d.id,
        value: pct,
        valueText: displayValue,
        displayValue,
        color: d.color || '#7aa2f7'
      });
    }
    return out;
  }

  const changelogModal = createMapChangelogModal(c);
  const modulesAndSettings = createMapModulesAndSettings(Object.assign({}, c, {
    cornerGripHtml,
    renderChangelogModal: changelogModal.renderChangelogModal,
    formatFeedbackMarkdown: changelogModal.formatFeedbackMarkdown
  }));

  function readCurrentSiteResources(snap, api) {
    // No per-region resource API exists: this view only describes the evaluated site.
    try {
      const state = typeof api?.domains?.getEvaluatedState === 'function'
        ? api.domains.getEvaluatedState('material')
        : null;
      if (!state) return null;
      if (state.regionId && state.regionId !== snap.location?.regionId) return null;
      if (state.eligibleCounts && typeof state.eligibleCounts === 'object') {
        const plants = Number(state.eligibleCounts.plant) || 0;
        const materials = Number(state.eligibleCounts.material) || 0;
        const guaranteed = Array.isArray(state.guaranteedRefs) ? state.guaranteedRefs.length : 0;
        return { plants, materials, guaranteed };
      }
      if (!Array.isArray(state.plants) || !Array.isArray(state.materials)) return null;
      return { plants: state.plants.length, materials: state.materials.length, guaranteed: 0 };
    } catch (e) { return null; }
  }

  function readCurrentEphemeris(snap, opts) {
    if (snap?.awaitingWorldTime === true) return null;
    if (snap?.ephemeris?.active === true) return snap.ephemeris;
    try {
      const current = opts?.api?.environment?.getCurrentEphemeris?.();
      return current?.active === true ? current : null;
    } catch (e) { return null; }
  }

  function renderDetailCard(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const dc = UI.detailCard;
    const snap = UI.snapshot;
    if (!dc) return;
    if (snap?.awaitingWorldTime === true) {
      dc.innerHTML = '<div class="aw-detail-scroll"><div class="aw-card-sec aw-note-muted" data-aw-world-time-standby="1">等待首楼世界时间同步</div></div>';
      dc.style.display = UI.modMapView && UI.forecastMode ? 'block' : 'none';
      return;
    }
    const preview = editingTarget('detail');
    const rid = preview && snap && snap.regions
      ? ((snap.location && snap.location.regionId) || Object.keys(snap.regions)[0])
      : UI.selectedRegionId;
    if ((!preview && (!UI.modMapView || !UI.forecastMode)) || !rid || !snap || !snap.regions || !snap.regions[rid]) {
      dc.style.display = 'none';
      return;
    }

    const reg = snap.regions[rid];
    const isHere = snap.location && snap.location.regionId === rid;
    const meta = REGION_BY_ID[rid];
    const ax = reg.axes || {};
    const api = opts.api;
    const ephemeris = readCurrentEphemeris(snap, opts);
    const curBias = (api?.environment?.getMageBias ? api.environment.getMageBias() : (typeof opts.getMageBias === 'function' ? opts.getMageBias() : null)) || { temp: 0, moist: 0, magic: 0 };
    const pinsAll = (api?.pool?.getChasePins ? api.pool.getChasePins() : (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null)) || { items: [] };
    const pinsHere = (pinsAll.items || []).filter(it => it.regionId === rid || it.regionId === '__all__');
    const pinSig = pinsHere.map(p => `${p.name}@${p.activeFromMsgId}`).join(',');
    const globalListCard = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const globalSig = globalListCard.map(g => g.name).join(',');
    const syncRaw = reg.narrativeSync ? reg.narrativeSync.rawText : '';
    const siteResources = readCurrentSiteResources(snap, api);
    const resourceSig = siteResources ? `${siteResources.plants}/${siteResources.materials}` : 'unevaluated';

    const curSubId = UI.detailSubRegionMap[rid] || (isHere
      ? ((snap.currentSubRegion && snap.currentSubRegion.id) || (snap.location && snap.location.subRegionId) || reg.activeSubRegionId || '')
      : (reg.activeSubRegionId || ''));
    const detailView = api?.environment?.getRegionDetailView
      ? api.environment.getRegionDetailView(rid, curSubId, snap)
      : null;
    const cardSubs = (detailView && Array.isArray(detailView.subRegions) && detailView.subRegions.length)
      ? detailView.subRegions
      : ((Array.isArray(reg.subRegions) && reg.subRegions.length)
        ? reg.subRegions
        : (typeof opts.getRegionSubRegions === 'function' ? (opts.getRegionSubRegions(rid, snap) || []) : []));
    const activeSubRow = (detailView && detailView.subRegion) || cardSubs.find(s => s && s.id === curSubId) || cardSubs[0] || null;
    const isSanctuaryHere = Boolean(isHere && snap.location && snap.location.sanctuary);
    const displaySubId = activeSubRow ? activeSubRow.id : curSubId;

    const effT = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveTemp != null) ? activeSubRow.axes.effectiveTemp : (ax.effectiveTemp != null ? ax.effectiveTemp : 50);
    const effW = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMoist != null) ? activeSubRow.axes.effectiveMoist : (ax.effectiveMoist != null ? ax.effectiveMoist : 50);
    const effM = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMagic != null) ? activeSubRow.axes.effectiveMagic : (ax.effectiveMagic != null ? ax.effectiveMagic : 50);
    const dispBase = (detailView && detailView.subRegion && detailView.subRegion.base) || (detailView && detailView.base) || (activeSubRow && activeSubRow.base) || reg.base;
    const dispTempLabel = (activeSubRow && activeSubRow.tempLabel) || reg.tempLabel;
    const dispMoistLabel = (activeSubRow && activeSubRow.moistLabel)
      || (detailView && detailView.moistLabel)
      || reg.moistLabel || '平稳';
    const dispMagicLabel = (activeSubRow && activeSubRow.magicLabel) || reg.magicLabel || '平稳';
    const dispSpecial = isSanctuaryHere ? null : ((activeSubRow && activeSubRow.special !== undefined) ? activeSubRow.special : reg.special);

    const viewSchedule = (detailView && detailView.schedule) || {};
    const viewTodayPeriods = Array.isArray(viewSchedule.todayPeriods) ? viewSchedule.todayPeriods : [];
    const viewForecast = Array.isArray(viewSchedule.forecast) ? viewSchedule.forecast : [];

    const extraAxisDims = buildExtraAxisDimensions(snap);
    const extraAxisSig = extraAxisDims.map(d => `${d.id}:${d.displayValue}`).join(',');
    const localSurprise = (detailView && detailView.localSurprise) || null;
    const localSurpriseSig = localSurprise ? `${localSurprise.name}|${localSurprise.tier}|${localSurprise.summary}|${localSurprise.icon}|${localSurprise.overridesBase}` : '';
    const candidatesSig = ((detailView && detailView.candidates) || []).map(cand => `${cand.name}:${cand.probPct}:${Boolean(cand.picked)}`).join(',');
    const cardKey = `${UI.msgId}|${rid}|${displaySubId}|${isSanctuaryHere}|${UI.iconMode}|${dispBase.label}|${dispBase.icon}|${dispBase.overrideBy || ''}|${dispBase.overriddenFrom || ''}|${localSurpriseSig}|${candidatesSig}|${dispSpecial && dispSpecial.name}|${snap.eternalNight}|${globalSig}|${effT}|${effW}|${effM}|${extraAxisSig}|${UI.showMageTuner}|${UI.candsCollapsed}|${syncRaw}|${pinSig}|${resourceSig}|${curBias.temp},${curBias.moist},${curBias.magic}`;
    const wasVisible = dc.style.display === 'flex' || dc.style.display === 'block';
    dc.style.display = 'flex';
    if (!forceRebuild && wasVisible && dc._awKey === cardKey) return;
    dc._awKey = cardKey;
    // Perf: sizing was measured before the _awKey short-circuit on every refresh.
    applyCardSizing();

    const prevScrollEl = dc.querySelector ? dc.querySelector('.aw-detail-scroll') : null;
    const prevScrollTop = prevScrollEl ? (prevScrollEl.scrollTop || 0) : 0;

    let html = '<div class="aw-card-head" style="flex-shrink:0">';
    const headIcon = isSanctuaryHere ? 'grace' : (dispSpecial ? dispSpecial.icon : dispBase.icon);
    const subTagName = activeSubRow ? activeSubRow.name : ((isHere && snap.currentSubRegion) ? snap.currentSubRegion.name : '');
    html += `<div class="aw-card-title">${renderWeatherIcon(headIcon, UI.iconMode, 18)}<span>${esc(reg.name)}</span>${isHere ? '<span class="aw-tag-pill">当前所在</span>' : ''}${subTagName ? `<span class="aw-tag-pill">${esc(subTagName)}</span>` : ''}${isHere && snap.ascension && snap.ascension.active ? `<span class="aw-tag-pill" title="尊位冠冕共鸣">${esc(snap.ascension.tierLabel)}</span>` : ''}${reg.narrativeSync ? `<span class="aw-tag-pill" title="已自动从正文${esc(reg.narrativeSync.source)}同步最新气象">${esc(reg.narrativeSync.source)}同步</span>` : ''}</div>`;
    html += `<span style="display:inline-flex;align-items:center;gap:4px"><button type="button" class="aw-chip" data-aw-open-subreg="${esc(rid)}" title="查看全大陆15大区竖版子区天气预报">子区实况</button><button type="button" class="aw-close-btn" data-aw-close="1">✕</button></span>`;
    html += '</div>';
    html += '<div class="aw-detail-scroll">';

    if (isSanctuaryHere) {
      html += `<div class="aw-note-muted">实况：<b>结界内：恒温常润（庇护生效中）</b></div>`;
      html += `<div class="aw-special-box" style="margin-top:6px"><b>结界庇护 · ${esc(snap.location.sanctuary.name)}</b><br>${esc(snap.location.sanctuary.desc)}</div>`;
      html += `<div class="aw-card-sec"><div class="aw-sanctuary-out-note">城外天候（已被结界隔绝）：${esc(dispBase.label)} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.special ? ` ｜ 城外异象：${esc(reg.special.name)}（${esc(reg.special.stage || reg.special.summary || '隔离中')}）` : ''}</div></div>`;
    } else {
      const overridePill = dispBase && dispBase.overriddenFrom && dispBase.overriddenFrom !== dispBase.label
        && (localSurprise?.overridesBase === true || (dispBase.overrideBy && dispBase.overrideBy !== dispBase.label))
        ? ` <span class="aw-tag-pill" data-aw-base-override="1" title="受突发强天象/灾厄影响已实时覆写天色">突发覆写 · 原预报：${esc(dispBase.overriddenFrom)}</span>`
        : '';
      html += `<div class="aw-note-muted">实况：<b>${esc(dispBase.label)}</b>${overridePill} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.droughtWarn ? ' ｜ <span style="color:#b45309;font-weight:700">旱情积累警戒</span>' : ''}</div>`;
    }

    html += '<div class="aw-card-sec"><div class="aw-sec-label" style="display:flex;align-items:center;justify-content:space-between"><span>天地三维实况</span>';
    if (isHere) {
      html += `<button type="button" class="aw-chip ${UI.showMageTuner || snap.isWeatherMage || snap.hasMageBias ? 'aw-chip--on' : ''}" data-aw-card-act="toggle-mage" title="天象术师/外力三维调律">${snap.hasMageBias ? '✦ 术法扰动中' : '✦ 术法调律'}</button>`;
    }
    html += '</div>';
    const baseDims = [
      { id: 'temp', label: '寒暑', value: effT, fillMod: 'temp', valueText: `${effT}·${dispTempLabel}`, trend: formatArrow(ax.dTemp || 0), bias: curBias.temp },
      { id: 'moist', label: '水汽', value: effW, fillMod: 'moist', valueText: `${effW}·${dispMoistLabel}`, trend: formatArrow(ax.dMoist || 0), bias: curBias.moist },
      { id: 'magic', label: '魔力', value: effM, fillMod: 'magic', valueText: `${effM}·${dispMagicLabel}`, trend: formatArrow(ax.dMagic || 0), bias: curBias.magic }
    ];
    html += renderNDimViewHtml({
      renderer: 'horizontal-tracks',
      variant: 'detail',
      dimensions: [...baseDims, ...extraAxisDims],
      stepper: {
        visible: Boolean(isHere && (snap.isWeatherMage || UI.showMageTuner)),
        axes: baseDims,
        attrName: 'data-aw-mage',
        step: 10,
        resetLabel: '复原'
      }
    });
    html += '</div>';

    const isDomainOn = id => (typeof api?.pool?.isDomainEnabled === 'function' ? api.pool.isDomainEnabled(id) !== false : true);
    const weatherDomainOn = isDomainOn('weather');
    const creatureDomainOn = isDomainOn('creature');
    const materialDomainOn = isDomainOn('material');
    {
      const counts = siteResources
        ? `当前地点评估：植物 ${siteResources.plants} 种 ｜ 材料 ${siteResources.materials} 种${siteResources.guaranteed ? ` ｜ 伴生必现 ${siteResources.guaranteed} 种` : ''}`
        : '当前地点资源尚未评估';
      const note = isHere ? `${counts}（仅当前所在地，不代表其他大区）` : '物产评估仅对当前所在地点实时计算；可前往图鉴查看植物与材料档案。';
      const resBtns = [
        creatureDomainOn ? '<button type="button" class="aw-chip" data-aw-resource-domain="creature">植物图鉴</button>' : '',
        materialDomainOn ? '<button type="button" class="aw-chip" data-aw-resource-domain="material">材料图鉴</button>' : ''
      ].filter(Boolean).join('');
      html += `<div class="aw-card-sec"><div class="aw-sec-label">植物与材料</div><div class="aw-note-muted">${esc(note)}</div>${resBtns ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${resBtns}</div>` : ''}</div>`;
    }

    if (!isSanctuaryHere && dispSpecial) {
      html += `<div class="aw-card-sec"><div class="aw-special-box ${reg.hasDisaster || dispSpecial.kind === 'disaster' ? 'aw-special-box--disaster' : ''}"><b>${reg.hasDisaster || dispSpecial.kind === 'disaster' ? '灾厄警报' : '✦ 正在显现'}：${esc(dispSpecial.name)}</b><br>${esc(dispSpecial.summary)}</div></div>`;
    }

    if (globalListCard.length) {
      html += `<div class="aw-card-sec"><div class="aw-special-box"><b>全大陆共鸣天象</b>：${globalListCard.map(g => (weatherDomainOn ? `<button type="button" class="aw-chip" style="margin:2px 4px 0 0" data-aw-codex-jump="${esc(g.name)}">${esc(g.name)}</button>` : `<span class="aw-tag-pill" style="margin:2px 4px 0 0">${esc(g.name)}</span>`)).join('')}</div></div>`;
    }

    if (!isSanctuaryHere && localSurprise) {
      const tierText = localSurprise.tierLabel || localSurprise.tier || localSurprise.kind || '';
      html += `<div class="aw-card-sec"><div class="aw-special-box" data-aw-local-surprise="${esc(localSurprise.name)}"><b>✧ 局部偶遇天象：${esc(localSurprise.name)}</b>${tierText ? ` <span class="aw-tag-pill">${esc(tierText)}</span>` : ''}${localSurprise.salienceText ? ` <span class="aw-tag-pill">${esc(localSurprise.salienceText)}</span>` : ''}<br>${esc(localSurprise.summary || '')}${localSurprise.overridesBase === false ? '<div class="aw-note-muted">偶遇生效中 · 未覆写基础天色</div>' : ''}</div></div>`;
    }

    if (cardSubs.length > 0) {
      html += `<div class="aw-card-sec"><div class="aw-sec-label">辖境各子区实况（点选切换下方预报视角）</div><div class="aw-card-subs-grid">`;
      cardSubs.forEach((sr, idx) => {
        const isSel = sr.id === displaySubId;
        const srSp = sr.special && !sr.special.isGlobalBanner ? ` · ${sr.special.name}` : '';
        const srOvr = sr.base && sr.base.overriddenFrom ? ' [覆写]' : '';
        const srBadge = sr.isHere ? '<span class="aw-tag-pill">当前</span>' : (idx === 0 ? '<span class="aw-tag-pill">首府</span>' : '');
        const srIcon = (sr.special && !sr.special.isGlobalBanner && sr.special.icon) || (sr.base ? sr.base.icon : 'partly');
        html += `<button type="button" class="aw-card-sub-chip ${isSel ? 'aw-card-sub-chip--active' : ''}" data-aw-card-sub="${esc(sr.id)}">
          <span style="display:inline-flex;align-items:center;gap:5px;min-width:0">${renderWeatherIcon(srIcon, UI.iconMode, 13)}<span>${esc(sr.name)}</span>${srBadge}</span>
          <span style="flex-shrink:0;font-weight:700">${esc(sr.base ? sr.base.label : '')}${esc(srSp)}${esc(srOvr)}</span>
        </button>`;
      });
      html += '</div></div>';
    }

    const cands = Array.isArray(detailView && detailView.candidates) ? detailView.candidates : [];
    const pinMapHere = {};
    pinsHere.forEach(p => { pinMapHere[p.name] = p; });
    if (cands.length > 0 || pinsHere.length > 0) {
      const topC = cands[0];
      const topHint = topC ? ` · 最高 ${esc(topC.name)} ${topC.probPct}%` : '';
      const chaseHint = pinsHere.length ? ` · ✦追寻${pinsHere.length}项` : '';
      html += `<div class="aw-card-sec">
        <button type="button" class="aw-cands-toggle" data-aw-card-act="toggle-cands" title="点击展开或收起当前气候条件下可能显现的天象概率">
          <span>此刻可遇天象概率 (${cands.length})${esc(chaseHint)}${UI.candsCollapsed ? esc(topHint) : ''}</span>
          <span>${UI.candsCollapsed ? '展开 ▸' : '收起 ▾'}</span>
        </button>`;
      if (pinsHere.length > 0) {
        const curNum = UI.msgId != null && isFinite(Number(UI.msgId)) ? Number(UI.msgId) : 0;
        html += '<div class="aw-chase-bar"><span>✦ 寻象加权：</span>';
        pinsHere.forEach(p => {
          const isAct = curNum >= (Number(p.activeFromMsgId) || 0);
          html += `<button type="button" class="aw-chip aw-chip--on" data-aw-unpin="${esc(p.name)}" data-aw-unpin-reg="${esc(p.regionId)}" title="点击取消对「${esc(p.name)}」的寻象追寻">${esc(p.name)}·${isAct ? '加权中' : '下轮生效'} ✕</button>`;
        });
        html += '</div>';
      }
      if (!UI.candsCollapsed && cands.length > 0) {
        html += '<div class="aw-note-muted" style="margin-top:3px;font-size:calc(10px * var(--aw-font-scale, 1))">点击条目直达图鉴｜权重与暂退请前往「图鉴」统一调节</div>';
        html += '<div class="aw-cand-wrap">';
        cands.slice(0, 24).forEach(cand => {
          const pin = pinMapHere[cand.name];
          const isPinned = Boolean(pin);
          const isChasedNow = Boolean(cand.isChased || isPinned);
          const isPickedNow = cand.channel === 'local' && cand.picked === true;
          const cls = (cand.tier === 'disaster' ? 'aw-cand-pill aw-cand-pill--disaster' : (cand.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill')) +
            (isChasedNow ? ' aw-cand-pill--chased' : '') + (isPickedNow ? ' aw-cand-pill--picked' : '');
          const mark = isPickedNow ? '◎' : (cand.tier === 'disaster' ? '◈' : (cand.isHighProb ? '◎' : '◌'));
          const tip = weatherDomainOn ? `${cand.summary || cand.name}（点击在图鉴查看详情与权重开关）` : (cand.summary || cand.name);
          html += weatherDomainOn
            ? `<button type="button" class="${cls}" data-aw-codex-jump="${esc(cand.name)}" data-aw-candidate-picked="${isPickedNow ? '1' : '0'}" title="${esc(tip)}">${mark} ${esc(cand.name)} ${cand.probPct}%${isPickedNow ? ' · 本轮命中' : ''}${isChasedNow ? ' ✦' : ''}</button>`
            : `<span class="${cls}" data-aw-candidate-picked="${isPickedNow ? '1' : '0'}" title="${esc(tip)}">${mark} ${esc(cand.name)} ${cand.probPct}%${isPickedNow ? ' · 本轮命中' : ''}${isChasedNow ? ' ✦' : ''}</span>`;
        });
        html += '</div>';
      }
      html += '</div>';
    }

    html += '<div class="aw-card-sec"><div class="aw-sec-label">今日四时段推演</div><div class="aw-periods-grid">';
    viewTodayPeriods.forEach(p => {
      html += `<div class="aw-period-cell ${p.isCurrent ? 'aw-period-cell--now' : ''}"><span>${esc(p.periodLabel)}</span>${renderWeatherIcon(p.icon, UI.iconMode, 14)}<span>${esc(p.label)}</span></div>`;
    });
    html += '</div></div>';

    html += '<div class="aw-card-sec"><div class="aw-sec-label">未来三日气象趋势</div>';
    viewForecast.forEach(f => {
      html += `<div class="aw-forecast-row"><span class="aw-note-muted">${esc(f.dateLabel)}</span><span>${renderWeatherIcon(f.icon, UI.iconMode, 12)} <b>${esc(f.dayLabel)}</b></span></div>`;
    });
    if (ephemeris?.meteorForecast) {
      html += `<div class="aw-note-muted" data-aw-meteor-forecast="1">流星雨预报：${esc(ephemeris.meteorForecast)}</div>`;
    }
    html += '</div>';

    if (meta && meta.notes) {
      html += `<div class="aw-card-sec aw-note-muted">区域气候志：${esc(meta.notes)}</div>`;
    }
    html += '</div>';
    html += cornerGripHtml('1', '自由拖角调整宽高 · 双击还原默认', 'aw-detail-foot');

    dc.innerHTML = html;
    const nextScrollEl = dc.querySelector ? dc.querySelector('.aw-detail-scroll') : null;
    if (nextScrollEl && prevScrollTop > 0) nextScrollEl.scrollTop = prevScrollTop;
    const detailResizeGrip = dc.querySelector('[data-aw-resize]');
    bindUnifiedResizeGrip(detailResizeGrip, dc, {
      doc: UI.doc, host: getHost(), dragCleanupTarget: UI, anchorPosition: UI.hudPos && UI.hudPos.detail,
      minW: 240, minH: 40, maxH: 96, unit: 'pct',
      getSize: () => ({ width: num(UI.cardWidth, 350), height: num(UI.cardMaxHeightPct, 76) }),
      setSize: size => { UI.cardWidth = size.width; UI.cardMaxHeightPct = size.height; applyCardSizing(); },
      resetW: 350, resetH: 76,
      onCommit: savePrefs
    });
    const closeBtn = dc.querySelector('[data-aw-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.selectedRegionId = null;
        renderBadgesContent();
        renderDetailCard();
      };
    }
    const subRegCardBtn = dc.querySelector('[data-aw-open-subreg]');
    if (subRegCardBtn) {
      subRegCardBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = subRegCardBtn.getAttribute('data-aw-open-subreg') || rid;
        closeOtherPanels('subreg');
        UI.subRegOpen = true;
        renderAll(true);
      };
    }
    const mageToggle = dc.querySelector('[data-aw-card-act="toggle-mage"]');
    if (mageToggle) {
      mageToggle.onclick = ev => {
        ev.stopPropagation();
        UI.showMageTuner = !UI.showMageTuner;
        renderDetailCard(true);
      };
    }
    const candsToggle = dc.querySelector('[data-aw-card-act="toggle-cands"]');
    if (candsToggle) {
      candsToggle.onclick = ev => {
        ev.stopPropagation();
        UI.candsCollapsed = !UI.candsCollapsed;
        savePrefs();
        renderDetailCard(true);
      };
    }
    dc.querySelectorAll('[data-aw-mage]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const [k, deltaStr] = btn.getAttribute('data-aw-mage').split(':');
        const setBiasFn = api?.environment?.adjustMageBias || opts.setMageBias;
        if (typeof setBiasFn !== 'function') return;
        const next = k === 'reset'
          ? { temp: 0, moist: 0, magic: 0 }
          : Object.assign({}, curBias, { [k]: (curBias[k] || 0) + Number(deltaStr || 0) });
        Promise.resolve(setBiasFn(next)).then(() => {
          renderAll(true);
        });
      };
    });
    dc.querySelectorAll('[data-aw-unpin]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const cname = btn.getAttribute('data-aw-unpin') || '';
        const pinReg = btn.getAttribute('data-aw-unpin-reg') || rid;
        if (!cname) return;
        if (api?.pool?.setItemMode) {
          const isPinned = pinsHere.some(p => p.name === cname && (p.regionId === pinReg || p.regionId === '__all__'));
          Promise.resolve(api.pool.setItemMode('weather', cname, isPinned ? 'normal' : 'up', { regionId: pinReg })).then(() => {
            renderDetailCard(true);
          });
        } else if (typeof opts.toggleChasePin === 'function') {
          Promise.resolve(opts.toggleChasePin(cname, pinReg)).then(() => {
            renderDetailCard(true);
          });
        }
      };
    });
    dc.querySelectorAll('[data-aw-card-sub]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const pickedSubId = btn.getAttribute('data-aw-card-sub') || '';
        UI.detailSubRegionMap[rid] = pickedSubId;
        if (UI.subRegHighlightOn && pickedSubId) {
          UI.activeHighlightSubId = pickedSubId;
          UI.activeHighlightRegionAll = false;
        }
        renderDetailCard(true);
        if (typeof c.applyForecastMarkerFade === 'function') c.applyForecastMarkerFade();
        if (c.subRegionHighlight && typeof c.subRegionHighlight.renderGeoOverlay === 'function') {
          c.subRegionHighlight.renderGeoOverlay();
        }
      };
    });
    dc.querySelectorAll('[data-aw-resource-domain]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = btn.getAttribute('data-aw-resource-domain') || 'material';
        if (UI.codexDomain === 'creature' && UI.creatureCodex) UI.creatureCodex.subkind = 'plant';
        UI.codexSelectedName = '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
    dc.querySelectorAll('[data-aw-codex-jump]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-codex-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  function renderSubRegionPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    if (c.customLandmarks && typeof c.customLandmarks.renderPop === 'function') {
      c.customLandmarks.renderPop(forceRebuild);
    }
    const pop = UI.subRegPop;
    const snap = UI.snapshot;
    if (!pop) return;
    if (snap?.awaitingWorldTime === true) {
      pop.innerHTML = '';
      pop.style.display = 'none';
      return;
    }
    if ((!editingTarget('subreg') && (!UI.modMapView || !UI.forecastMode || !UI.subRegOpen)) || !snap || !snap.regions) {
      pop.style.display = 'none';
      return;
    }
    pop.style.display = 'flex';
    const targetRid = (UI.subRegRegionId && snap.regions[UI.subRegRegionId])
      ? UI.subRegRegionId
      : ((snap.location && snap.location.regionId) || 'augustium');
    UI.subRegRegionId = targetRid;
    const regObj = snap.regions[targetRid] || snap.currentRegion;
    const api = opts.api;
    const subDetailView = api?.environment?.getRegionDetailView
      ? api.environment.getRegionDetailView(targetRid, '', snap)
      : null;
    const computedFallback = (subDetailView && Array.isArray(subDetailView.subRegions) && subDetailView.subRegions.length)
      ? subDetailView.subRegions
      : ((regObj && Array.isArray(regObj.subRegions) && regObj.subRegions.length)
        ? regObj.subRegions
        : (typeof opts.getRegionSubRegions === 'function'
        ? (opts.getRegionSubRegions(targetRid, snap) || [])
        : []));

    const subRows = computedFallback;

    const headBase = (subDetailView && subDetailView.base) || (regObj && regObj.base);
    const headIconKey = subDetailView?.localSurprise?.icon || (regObj && regObj.special && !regObj.special.isGlobalBanner ? regObj.special.icon : (headBase ? headBase.icon : 'partly'));
    if (pop.style && typeof pop.style.setProperty === 'function') {
      pop.style.setProperty('--aw-sub-head-bg', SUBREG_CLIMATE_TINT[headIconKey] || SUBREG_CLIMATE_TINT.partly);
    }

    const extraAxisDims = buildExtraAxisDimensions(snap);
    const extraAxisSig = extraAxisDims.map(d => `${d.id}:${d.displayValue}`).join(',');
    const hlSig = `${Boolean(UI.subRegHighlightOn)}:${UI.activeHighlightSubId || ''}:${Boolean(UI.activeHighlightRegionAll)}:${Boolean(UI.continentalMeshOn)}:${UI.activeLandmarksCount || 0}`;
    const rowSurpriseSig = subDetailView && subDetailView.localSurprise ? `${subDetailView.localSurprise.name}:${subDetailView.localSurprise.tier}` : '';
    const key = `${targetRid}|${UI.msgId}|${UI.iconMode}|${rowSurpriseSig}|${extraAxisSig}|${hlSig}|${subRows.map(s => `${s.id}:${s.base && s.base.label}:${s.special && s.special.name}:${s.isHere}:${Boolean(s.notes)}`).join(',')}`;
    if (!forceRebuild && pop._awKey === key) return;
    pop._awKey = key;
    // Perf: sizing was measured before the _awKey short-circuit on every refresh.
    applyCardSizing();

    const tabsHtml = REGIONS.map(r =>
      `<button type="button" class="aw-chip ${r.id === targetRid ? 'aw-chip--on' : ''}" data-aw-sr-tab="${esc(r.id)}">${esc(r.shortName)}</button>`
    ).join('');

    const markersList = Array.isArray(UI.mapMarkers) ? UI.mapMarkers : [];
    const rowsHtml = subRows.length
      ? subRows.map(sr => {
        const rowSurprise = sr.isHere && subDetailView ? subDetailView.localSurprise : null;
        const hasSp = (sr.special && !sr.special.isGlobalBanner) || rowSurprise;
        const specialName = rowSurprise?.name || (sr.special && !sr.special.isGlobalBanner && sr.special.name);
        const iconKey = (rowSurprise && rowSurprise.icon) || (sr.special && !sr.special.isGlobalBanner && sr.special.icon) || (sr.base ? sr.base.icon : 'partly');
        const spPill = hasSp
          ? `<button type="button" class="aw-chip aw-chip--on" data-aw-sr-codex="${esc(specialName)}" style="font-size:calc(10px * var(--aw-font-scale, 1));padding:1px 6px">${esc(specialName)}${rowSurprise ? ' · 本轮偶遇' : ''}</button>`
          : '';
        const isRowHl = Boolean(UI.subRegHighlightOn && (UI.activeHighlightSubId === sr.id || (!UI.activeHighlightSubId && UI.activeHighlightRegionAll)));
        const baseSrSpec = SUBREGION_BY_ID[sr.id] || sr;
        const matchedCount = markersList.length ? awGeoMatchSubRegionMarkers(baseSrSpec, markersList).length : -1;
        const emptyGeoPill = (isRowHl && matchedCount === 0 && !(Array.isArray(baseSrSpec.polygon) && baseSrSpec.polygon.length >= 3))
          ? '<span class="aw-tag-pill aw-tag-pill--warn">无匹配地图点位</span>'
          : '';
        const tVal = sr.axes && isFinite(Number(sr.axes.effectiveTemp)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveTemp))) : null;
        const mVal = sr.axes && isFinite(Number(sr.axes.effectiveMoist)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMoist))) : null;
        const aVal = sr.axes && isFinite(Number(sr.axes.effectiveMagic)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMagic))) : null;
        const barsHtml = (tVal != null && mVal != null && aVal != null)
          ? renderNDimViewHtml({
            renderer: 'horizontal-tracks',
            variant: 'subregion',
            dimensions: [
              { id: 'temp', label: '寒暑', value: tVal, fillMod: 'temp', valueText: String(sr.tempLabel || tVal) },
              { id: 'moist', label: '水汽', value: mVal, fillMod: 'moist', valueText: String(sr.moistLabel || mVal) },
              { id: 'magic', label: '魔力', value: aVal, fillMod: 'magic', valueText: String(sr.magicLabel || aVal) },
              ...extraAxisDims
            ]
          })
          : `<div class="aw-subreg-bars aw-subreg-axes"><span>${esc([sr.tempLabel, sr.moistLabel].filter(Boolean).join(' · ') || '常态气象')}</span></div>`;
        return `<div class="aw-subreg-row ${hasSp ? 'aw-subreg-row--special' : ''} ${sr.isHere ? 'aw-subreg-row--here' : ''} ${UI.subRegHighlightOn && UI.activeHighlightSubId === sr.id ? 'aw-subreg-row--hl' : ''}" data-aw-sr-row="${esc(sr.id)}" style="cursor:pointer">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span style="display:inline-flex;align-items:center;gap:5px;font-weight:700;min-width:0">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(sr.name)}</span>${sr.isHere ? '<span class="aw-tag-pill">当前</span>' : ''}${emptyGeoPill}</span>
            <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">${spPill}<span style="font-weight:700">${esc(sr.base ? sr.base.label : '')}</span></span>
          </div>
          ${sr.notes ? `<div class="aw-note-muted" style="font-size:calc(10px * var(--aw-font-scale, 1));line-height:1.42">${esc(sr.notes)}</div>` : ''}
          ${rowSurprise ? `<div class="aw-note-muted" data-aw-sr-surprise="${esc(rowSurprise.name)}" style="font-size:calc(10px * var(--aw-font-scale, 1));line-height:1.42">局部偶遇：${esc(rowSurprise.name)}${rowSurprise.tier ? ` · ${esc(rowSurprise.tier)}` : ''}｜${esc(rowSurprise.summary || '')}</div>` : ''}
          ${barsHtml}
        </div>`;
      }).join('')
      : '<div class="aw-note-muted" style="padding:10px">暂无子区数据</div>';

    const devHeadBtnsHtml = (c.geoDevTool && typeof c.geoDevTool.renderSubRegHeadBtnsHtml === 'function')
      ? c.geoDevTool.renderSubRegHeadBtnsHtml()
      : '';
    const hlOn = Boolean(UI.subRegHighlightOn && (UI.activeHighlightSubId || UI.activeHighlightRegionAll));
    const meshOn = Boolean(UI.continentalMeshOn);
    const prevListEl = pop.querySelector ? pop.querySelector('.aw-subreg-list') : null;
    const prevTabsEl = pop.querySelector ? pop.querySelector('.aw-subreg-tabs') : null;
    const prevListScrollTop = prevListEl ? (prevListEl.scrollTop || 0) : 0;
    const prevTabsScrollLeft = prevTabsEl ? (prevTabsEl.scrollLeft || 0) : 0;

    pop.innerHTML = `<div class="aw-subreg-head">
        <span style="display:inline-flex;align-items:center;gap:5px;font-weight:800;font-size:12px">${renderWeatherIcon(headIconKey, UI.iconMode, 15)}<span>子区天气预报 · ${esc((regObj && regObj.shortName) || '')}</span></span>
        <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap"><button type="button" class="aw-chip ${hlOn ? 'aw-chip--on' : ''}" data-aw-sr-hl-toggle="1" title="在地图上高亮子区范围包络与归属地标">地图范围</button><button type="button" class="aw-chip ${meshOn ? 'aw-chip--on' : ''}" data-aw-sr-mesh-toggle="1" title="同屏铺开全大陆 13 大区 53 子区无缝泰森多边形行政区划拼图">全陆区划</button><button type="button" class="aw-chip" data-aw-sr-lm-add="1" title="在当前子区安放营地/据点/标记">+ 在此设驻点</button><button type="button" class="aw-chip" data-aw-sr-lm-book="1" title="打开本存档自建地标簿">地标簿 (${UI.activeLandmarksCount || 0})</button>${devHeadBtnsHtml}<button type="button" class="aw-close-btn" data-aw-sr-close="1">×</button></span>
      </div>
      <div class="aw-subreg-tabs">${tabsHtml}</div>
      <div class="aw-subreg-list">${rowsHtml}</div>
      ${cornerGripHtml('subreg', '自由拖角调整宽高 · 双击还原默认', 'aw-pop-foot')}`;
    const nextListEl = pop.querySelector ? pop.querySelector('.aw-subreg-list') : null;
    const nextTabsEl = pop.querySelector ? pop.querySelector('.aw-subreg-tabs') : null;
    if (nextListEl && prevListScrollTop > 0) nextListEl.scrollTop = prevListScrollTop;
    if (nextTabsEl && prevTabsScrollLeft > 0) nextTabsEl.scrollLeft = prevTabsScrollLeft;
    const subRegResizeGrip = pop.querySelector('[data-aw-resize="subreg"]');
    bindUnifiedResizeGrip(subRegResizeGrip, pop, {
      doc: UI.doc, host: getHost(), dragCleanupTarget: UI, anchorPosition: UI.hudPos && UI.hudPos.subreg,
      direction: 'sw', signY: 1,
      minW: 240, minH: 220,
      getSize: () => ({ width: num(UI.subRegWidth, 340), height: num(UI.subRegHeight, 420) }),
      setSize: size => { UI.subRegWidth = size.width; UI.subRegHeight = size.height; applyCardSizing(); },
      resetW: 340, resetH: 420,
      onCommit: savePrefs
    });
    const closeBtn = pop.querySelector('[data-aw-sr-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegOpen = false;
        UI.subRegHighlightOn = false;
        UI.activeHighlightSubId = '';
        UI.activeHighlightRegionAll = false;
        UI.continentalMeshOn = false;
        renderAll(true);
      };
    }
    const hlToggleBtn = pop.querySelector('[data-aw-sr-hl-toggle="1"]');
    if (hlToggleBtn) {
      hlToggleBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.subRegHighlightOn && (UI.activeHighlightSubId || UI.activeHighlightRegionAll) && !UI.continentalMeshOn) {
          UI.subRegHighlightOn = false;
          UI.activeHighlightSubId = '';
          UI.activeHighlightRegionAll = false;
        } else {
          UI.continentalMeshOn = false;
          UI.subRegHighlightOn = true;
          if (!UI.activeHighlightSubId) UI.activeHighlightRegionAll = true;
        }
        renderAll(true);
      };
    }
    const meshToggleBtn = pop.querySelector('[data-aw-sr-mesh-toggle="1"]');
    if (meshToggleBtn) {
      meshToggleBtn.onclick = ev => {
        ev.stopPropagation();
        UI.continentalMeshOn = !UI.continentalMeshOn;
        if (UI.continentalMeshOn) {
          UI.subRegHighlightOn = true;
        }
        renderAll(true);
      };
    }
    const lmAddBtn = pop.querySelector('[data-aw-sr-lm-add="1"]');
    if (lmAddBtn) {
      lmAddBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.customLandmarks && typeof c.customLandmarks.openCreateForCurrentSubRegion === 'function') {
          c.customLandmarks.openCreateForCurrentSubRegion(UI.activeHighlightSubId, targetRid);
        }
      };
    }
    const lmBookBtn = pop.querySelector('[data-aw-sr-lm-book="1"]');
    if (lmBookBtn) {
      lmBookBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.customLandmarks && typeof c.customLandmarks.openBook === 'function') {
          c.customLandmarks.openBook();
        }
      };
    }
    pop.querySelectorAll('[data-aw-sr-row]').forEach(row => {
      row.onclick = ev => {
        if (ev.target && ev.target.closest && ev.target.closest('[data-aw-sr-codex]')) return;
        ev.stopPropagation();
        const sid = row.getAttribute('data-aw-sr-row') || '';
        if (!sid) return;
        if (UI.subRegHighlightOn && UI.activeHighlightSubId === sid) {
          UI.activeHighlightSubId = '';
          UI.activeHighlightRegionAll = false;
          UI.subRegHighlightOn = false;
        } else {
          UI.subRegHighlightOn = true;
          UI.activeHighlightSubId = sid;
          UI.activeHighlightRegionAll = false;
        }
        renderAll(true);
      };
    });
    if (c.geoDevTool && typeof c.geoDevTool.bindSubRegHeadEvents === 'function') {
      c.geoDevTool.bindSubRegHeadEvents(pop, targetRid);
    }
    pop.querySelectorAll('[data-aw-sr-tab]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = btn.getAttribute('data-aw-sr-tab') || targetRid;
        if (UI.subRegHighlightOn) {
          UI.activeHighlightSubId = '';
          UI.activeHighlightRegionAll = true;
        }
        renderAll(true);
      };
    });
    pop.querySelectorAll('[data-aw-sr-codex]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-sr-codex') || '';
        closeOtherPanels('codex');
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  return {
    makeGripCtx,
    renderToolbar: modulesAndSettings.renderToolbar,
    renderSettingsPop: modulesAndSettings.renderSettingsPop,
    renderChangelogModal: changelogModal.renderChangelogModal,
    checkAutoPopupChangelog: changelogModal.checkAutoPopupChangelog,
    renderDetailCard,
    renderSubRegionPop,
    readVersionState: modulesAndSettings.readVersionState,
    triggerSilentVersionCheck: modulesAndSettings.triggerSilentVersionCheck
  };
}

module.exports = {
  BUILT_IN_CHANGELOG_V155,
  createMapHudPanels
};
