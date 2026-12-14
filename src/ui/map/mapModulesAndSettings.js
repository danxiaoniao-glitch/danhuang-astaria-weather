const { createMapPrefsBridge } = require('./mapPrefsBridgeUnit');
// Map HUD toolbar and view settings popover. Master controls live in the codex workbench.

const { esc, num, setClassFlag } = require('../host/domUtils');
const { bindUnifiedResizeGrip, renderResizeGripHtml } = require('../host/gestureKit');
const { renderWeatherIcon } = require('../../icons');

function createMapModulesAndSettings(ctx) {
  const c = ctx || {};
  const DEFAULT_GH_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';

  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);
  const getHudRegistry = () => c.hudRegistry || c.hudAppletRegistry || null;

  function readEternalOverride() {
    const o = getOpts();
    if (o.api?.environment?.getEternalOverride) return o.api.environment.getEternalOverride();
    return typeof o.getEternalOverride === 'function' ? o.getEternalOverride() : 'auto';
  }

  function writeEternalOverride(mode) {
    const o = getOpts();
    const fn = o.api?.environment?.setEternalOverride || o.setEternalOverride;
    return typeof fn === 'function' ? Promise.resolve(fn(mode)) : null;
  }

  const prefsBridge = createMapPrefsBridge(c);
  function savePrefs() { prefsBridge.savePrefs(); }
  function applyCardSizing() { if (typeof c.applyCardSizing === 'function') c.applyCardSizing(); }
  function applyBadgeScale() { if (typeof c.applyBadgeScale === 'function') c.applyBadgeScale(); }
  function applyForecastMarkerFade() { if (typeof c.applyForecastMarkerFade === 'function') c.applyForecastMarkerFade(); }
  function renderVeilAndBadges() { if (typeof c.renderVeilAndBadges === 'function') c.renderVeilAndBadges(); }
  function closeOtherPanels(keepKey) { if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keepKey); }
  function renderAll(force) { if (typeof c.renderAll === 'function') c.renderAll(force); }
  function editingTarget(key) {
    if (typeof c.editingTarget === 'function') return Boolean(c.editingTarget(key));
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
  }
  function cornerGripHtml(target, title) {
    return renderResizeGripHtml(target, title);
  }
  function toggleClassFlag(el, cls, on) {
    if (typeof setClassFlag === 'function') return setClassFlag(el, cls, on);
    if (!el || !el.classList) return;
    const names = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean) : [];
    const has = names.includes(cls) || (typeof el.classList.contains === 'function' && el.classList.contains(cls));
    if (Boolean(on) === has) return;
    if (on) {
      if (typeof el.classList.add === 'function') el.classList.add(cls);
      if (typeof el.className === 'string' && !el.className.split(/\s+/).includes(cls)) {
        el.className = [...names, cls].join(' ');
      }
    } else {
      if (typeof el.classList.remove === 'function') el.classList.remove(cls);
      if (typeof el.className === 'string') {
        const nextNames = names.filter(n => n !== cls);
        if (nextNames.length && !el.className.split(/\s+/).includes(nextNames[0])) {
          el.className = nextNames.join(' ');
        }
      }
    }
  }

  let _fallbackVersionState = null;
  let _fallbackCheckStarted = false;
  function readVersionState() {
    const opts = getOpts();
    if (opts.api && opts.api.cdn && typeof opts.api.cdn.getVersionState === 'function') {
      const st = opts.api.cdn.getVersionState();
      if (st && typeof st === 'object') return st;
    }
    if (typeof opts.getVersionState === 'function') {
      const st = opts.getVersionState();
      if (st && typeof st === 'object') return st;
    }
    if (!_fallbackCheckStarted && typeof opts.checkVersionUpdates === 'function') {
      _fallbackCheckStarted = true;
      triggerSilentVersionCheck(false);
    }
    if (_fallbackVersionState) return _fallbackVersionState;
    const info = opts.api?.cdn?.getVersionInfo?.() || {};
    const fallback = (opts.api?.cdn?.evaluateVersionState?.({
      scriptVersion: opts.scriptVersion || info.scriptVersion || '',
      worldbookVersion: opts.worldbookVersion || info.worldbookVersion || '',
      ...(opts.wbReport ? { wbReport: opts.wbReport } : {}),
      ...(opts.remoteReport ? { remoteReport: opts.remoteReport } : {})
    }) || { remoteOk: false, remoteError: 'version-api-unavailable' });
    return { ...fallback, remoteOk: false, remoteError: fallback.remoteError || 'version-api-unavailable' };
  }

  let _silentCheckAt = 0;
  let _silentCheckPending = null;
  function triggerSilentVersionCheck(force) {
    const opts = getOpts();
    const checkFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.checkUpdates === 'function')
      ? opts.api.cdn.checkUpdates
      : (typeof opts.checkVersionUpdates === 'function' ? opts.checkVersionUpdates : null);
    if (!checkFn) return Promise.resolve(null);
    if (_silentCheckPending) return _silentCheckPending;
    const now = Date.now();
    if (!force && now - _silentCheckAt < 15000) return Promise.resolve(null);
    const request = Promise.resolve().then(() => checkFn(Boolean(force))).then(state => {
      if (state && typeof state === 'object') _fallbackVersionState = state;
      const UI = getUI();
      renderToolbar(true);
      if (UI.codexOpen && UI.codexDomain === 'master' && typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
      return state;
    }).catch(() => null).finally(() => {
      _silentCheckAt = Date.now();
      _silentCheckPending = null;
    });
    _silentCheckPending = request;
    return request;
  }

  function renderToolbar(force) {
    const UI = getUI();
    const opts = getOpts();
    const tb = UI.toolbar;
    if (!tb) return;
    const snap = UI.snapshot;
    if (!UI.modMapView) {
      UI.forecastMode = false;
      UI.selectedRegionId = null;
      UI.settingsOpen = false;
    }
    const isCollapsed = Boolean(UI.toolbarCollapsed);
    const verState = readVersionState();
    const dotTitle = (verState.hasRedDot ?? verState.showRedDot) && verState.reasons && verState.reasons.length
      ? verState.reasons.join(' · ')
      : '有可自愈更新或世界书启用异常';
    const redDotHtml = (verState.hasRedDot ?? verState.showRedDot)
      ? `<span class="aw-red-dot" data-aw-red-dot="1" title="${esc(dotTitle)}"></span>`
      : '';
    let html = '';

    if (UI.modMapView && !UI.forecastMode && UI.showCornerBadge && snap && snap.location) {
      const reg = snap.regions && snap.regions[snap.location.regionId];
      if (reg) {
        const label = snap.location.sanctuary ? '结界恒温常润' : reg.base.label;
        const iconKey = snap.location.sanctuary ? 'grace' : (reg.special ? reg.special.icon : reg.base.icon);
        html += `<div class="aw-corner-pill" data-aw-act="open-cur" title="点击查看当前地区天象详情">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(reg.shortName)} · ${esc(label)}</span></div>`;
      }
      const matCap = snap.regionalMaterialCapsule;
      if (matCap && Array.isArray(matCap.items) && matCap.items.length > 0) {
        const capOpen = Boolean(UI.regionalMatCapsuleOpen);
        const namesPreview = matCap.items.slice(0, 3).map(it => it.name).join('、');
        html += `<div class="aw-corner-pill" data-aw-regional-material-capsule="1" data-aw-act="toggle-mat-capsule" title="当前大区静态物产速览（点击展开/折叠）"><span>物产 · ${esc(matCap.regionName || '')}${capOpen ? `：${esc(namesPreview)}` : ' ▸'}</span></div>`;
      }
    }

    if (!isCollapsed) {
      if (UI.modMapView && UI.forecastMode) {
        const em = readEternalOverride();
        const showEternalPill = Boolean(snap && snap.eternalNight) || em === 'on';
        if (showEternalPill) {
          const emText = em === 'on' ? '永夜:开' : '永夜中';
          html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--active" data-aw-act="cycle-eternal" title="当前处于阿斯塔利亚的永夜；点击可切换 自动/开/关">${emText}</button>`;
        }
      }

      html += `<button type="button" class="aw-btn aw-btn--mini ${UI.codexOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-codex" title="打开阿斯塔利亚天象图鉴">图鉴</button>`;

      if (UI.modMapView) {
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.subRegOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-subreg" title="展开当前或任意大区的极简竖版子区天气预报">子区</button>`;
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.landmarkPlacementActive || UI.landmarkPopOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-landmark-place" title="点击地图任意位置安放自建驻点或管理地标簿">标点</button>`;
        if (c.geoDevTool && typeof c.geoDevTool.renderToolbarBtnHtml === 'function') {
          html += c.geoDevTool.renderToolbarBtnHtml();
        }
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.settingsOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-settings" title="调节城市地标显示、窗口宽窄、字号与渲染档位">调节</button>`;
      }

      const hudReg = getHudRegistry();
      const customApplets = hudReg && typeof hudReg.getCustomApplets === 'function'
        ? hudReg.getCustomApplets()
        : [];
      for (const applet of customApplets) {
        if (!applet || !applet.id || applet.showInToolbar === false) continue;
        const isActive = Boolean(
          (typeof applet.isOpen === 'function' && applet.isOpen(c))
          || (UI.customApplets && UI.customApplets[applet.id])
        );
        const btnLabel = applet.toolbarLabel || applet.label || applet.title || applet.id;
        const btnTitle = applet.title || btnLabel;
        html += `<button type="button" class="aw-btn aw-btn--mini ${isActive ? 'aw-btn--active' : ''}" data-aw-act="toggle-applet:${esc(applet.id)}" title="${esc(btnTitle)}">${esc(btnLabel)}</button>`;
      }

      html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--master ${UI.codexOpen && UI.codexDomain === 'master' ? 'aw-btn--active' : ''}" data-aw-act="toggle-modules" title="前端模块总控">总控${isCollapsed ? '' : redDotHtml}</button>`;
    }

    if (UI.modMapView) {
      html += `<button type="button" class="aw-btn ${UI.forecastMode ? 'aw-btn--active' : ''}" data-aw-act="toggle-mode"><span>${UI.forecastMode ? '返回地图' : '世界'}</span></button>`;
    }

    html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--fold ${!isCollapsed ? 'aw-btn--active' : ''}" data-aw-act="toggle-tb-fold" title="${isCollapsed ? '展开图鉴、子区、调节与总控' : '收起右上角工具栏'}">${isCollapsed ? `世界 ▾${redDotHtml}` : '收起 ▴'}</button>`;

    const isCol = !isCollapsed && UI.toolbarOrientation === 'col';
    const isLeftTb = Boolean(UI.hudPos && UI.hudPos.toolbar && Number.isFinite(UI.hudPos.toolbar.x) && UI.hudPos.toolbar.x < 0.35);
    toggleClassFlag(tb, 'aw-tb--col', isCol);
    toggleClassFlag(tb, 'aw-tb--left', isLeftTb);
    if (!force && tb._awLastHtml === html) return;
    tb._awLastHtml = html;
    tb.innerHTML = html;

    tb.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'toggle-tb-fold') {
          UI.toolbarCollapsed = !UI.toolbarCollapsed;
          savePrefs();
          if (!UI.toolbarCollapsed) triggerSilentVersionCheck(false);
          renderAll(true);
        } else if (act === 'toggle-mat-capsule') {
          UI.regionalMatCapsuleOpen = !UI.regionalMatCapsuleOpen;
          renderToolbar(true);
        } else if (act === 'toggle-modules') {
          const isMasterOpen = Boolean(UI.codexOpen && UI.codexDomain === 'master');
          if (isMasterOpen) {
            UI.codexOpen = false;
          } else {
            closeOtherPanels('codex');
            UI.codexDomain = 'master';
            if (typeof c.pageRegistry?.clearSubviews === 'function') c.pageRegistry.clearSubviews();
            UI.codexOpen = true;
            triggerSilentVersionCheck(false);
          }
          renderAll(true);
        } else if (act === 'toggle-mode') {
          UI.forecastMode = !UI.forecastMode;
          if (!UI.forecastMode) closeOtherPanels('none');
          renderAll();
        } else if (act === 'toggle-codex') {
          const nextOpen = !UI.codexOpen;
          if (nextOpen) {
            closeOtherPanels('codex');
            triggerSilentVersionCheck(false);
          }
          UI.codexOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-subreg') {
          const nextOpen = !UI.subRegOpen;
          if (nextOpen) {
            closeOtherPanels('subreg');
            UI.forecastMode = true;
          }
          UI.subRegOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-settings') {
          const nextOpen = !UI.settingsOpen;
          if (nextOpen) {
            closeOtherPanels('settings');
            UI.forecastMode = true;
          }
          UI.settingsOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-landmark-place') {
          if (c.customLandmarks) {
            if (UI.landmarkPlacementActive) c.customLandmarks.cancelPlacement();
            else if (UI.landmarkPopOpen) c.customLandmarks.closePop();
            else c.customLandmarks.startPlacement();
          }
        } else if (c.geoDevTool && typeof c.geoDevTool.handleToolbarAct === 'function' && c.geoDevTool.handleToolbarAct(act)) {
          return;
        } else if (act && act.startsWith('toggle-applet:')) {
          const appletId = act.slice('toggle-applet:'.length);
          const reg = getHudRegistry();
          const applet = reg && typeof reg.getApplet === 'function' ? reg.getApplet(appletId) : null;
          if (applet) {
            UI.customApplets = UI.customApplets || {};
            const wasOpen = Boolean(
              (typeof applet.isOpen === 'function' && applet.isOpen(c))
              || UI.customApplets[appletId]
            );
            const nextOpen = !wasOpen;
            if (nextOpen && reg && typeof reg.closeOtherPanels === 'function') {
              reg.closeOtherPanels(appletId, c);
            }
            UI.customApplets[appletId] = nextOpen;
            if (typeof applet.toggle === 'function') {
              applet.toggle(c, nextOpen);
            } else if (nextOpen && typeof applet.open === 'function') {
              applet.open(c);
            } else if (!nextOpen && typeof applet.close === 'function') {
              applet.close(c);
            }
            if (reg && typeof reg.renderCustomApplets === 'function') {
              reg.renderCustomApplets(c, true);
            }
            renderToolbar(true);
          }
        } else if (act === 'cycle-eternal') {
          const cur = readEternalOverride();
          const next = cur === 'auto' ? 'on' : (cur === 'on' ? 'off' : 'auto');
          const p = writeEternalOverride(next);
          if (p) p.then(() => { renderAll(true); });
        } else if (act === 'open-cur' && snap && snap.location && UI.modMapView) {
          closeOtherPanels('detail');
          UI.forecastMode = true;
          UI.selectedRegionId = snap.location.regionId;
          renderAll(true);
        }
      };
    });
  }

  function renderSettingsPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const sp = UI.settingsPop;
    if (!sp) return;
    if (!editingTarget('settings') && (!UI.modMapView || !UI.forecastMode || !UI.settingsOpen)) {
      sp.style.display = 'none';
      return;
    }
    applyCardSizing();
    sp.style.display = 'flex';
    const em = readEternalOverride();
    const badgePct = Math.round(UI.badgeScale * 100);
    const BADGE_THEMES = { serif: '典雅衬线', scroll: '古籍手卷', glass: '琉璃夜影', clean: '极简清晰' };
    const stateKey = `${UI.markerOpacity}|${UI.landmarkDisplayMode || 'always'}|${UI.fontScale}|${UI.badgeScale}|${UI.badgeTheme}|${UI.fxLevel}|${UI.iconMode}|${em}`;
    if (!forceRebuild && sp._awKey === stateKey) return;
    sp._awKey = stateKey;

    const opText = UI.markerOpacity === 0 ? '已隐藏 (防误触)' : `${UI.markerOpacity}%`;
    const lmMode = UI.landmarkDisplayMode || 'always';
    const lmModeText = lmMode === 'hidden' ? '隐藏' : (lmMode === 'near' ? '仅近景 (>=1.5x)' : '常显');
    const fontText = UI.fontScale < 0.95 ? '小' : (UI.fontScale >= 1.19 ? '特大' : (UI.fontScale >= 1.06 ? '大' : '标准'));
    let html = '<div class="aw-card-head"><span style="font-weight:800;font-size:12px">世界视图调节</span><button type="button" class="aw-close-btn" data-aw-act="close-settings">×</button></div>';

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>原版城市地标显隐</span><span class="aw-set-val" data-aw-val="marker">${opText}</span></div>
      <input type="range" class="aw-slider" min="0" max="100" step="5" value="${UI.markerOpacity}" data-aw-range="markerOpacity">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.markerOpacity === 0 ? 'aw-chip--on' : ''}" data-aw-act="marker-0">全隐(防误触)</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 20 ? 'aw-chip--on' : ''}" data-aw-act="marker-20">淡淡透底</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 100 ? 'aw-chip--on' : ''}" data-aw-act="marker-100">全显</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>显示自建地标</span><span class="aw-set-val" data-aw-val="landmark-mode">${lmModeText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${lmMode === 'always' ? 'aw-chip--on' : ''}" data-aw-act="lm-mode-always">常显</button>
        <button type="button" class="aw-chip ${lmMode === 'near' ? 'aw-chip--on' : ''}" data-aw-act="lm-mode-near">仅近景</button>
        <button type="button" class="aw-chip ${lmMode === 'hidden' ? 'aw-chip--on' : ''}" data-aw-act="lm-mode-hidden">隐藏</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区天气标签大小</span><span class="aw-set-val" data-aw-val="bs">${badgePct}%</span></div>
      <input type="range" class="aw-slider" min="0.65" max="1.30" step="0.05" value="${UI.badgeScale}" data-aw-range="badgeScale">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${badgePct <= 78 ? 'aw-chip--on' : ''}" data-aw-act="badge-0.75">紧凑 75%</button>
        <button type="button" class="aw-chip ${badgePct >= 95 && badgePct <= 105 ? 'aw-chip--on' : ''}" data-aw-act="badge-1">标准 100%</button>
        <button type="button" class="aw-chip ${badgePct >= 115 ? 'aw-chip--on' : ''}" data-aw-act="badge-1.2">大号 120%</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区标签字体与风格</span><span class="aw-set-val">${BADGE_THEMES[UI.badgeTheme] || '典雅衬线'}</span></div>
      <div class="aw-chip-row">
        ${Object.entries(BADGE_THEMES).map(([k, lbl]) => `<button type="button" class="aw-chip ${UI.badgeTheme === k ? 'aw-chip--on' : ''}" data-aw-act="btheme-${k}">${lbl}</button>`).join('')}
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>窗口文字大小</span><span class="aw-set-val">${fontText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fontScale < 0.95 ? 'aw-chip--on' : ''}" data-aw-act="font-0.9">小</button>
        <button type="button" class="aw-chip ${UI.fontScale >= 0.95 && UI.fontScale < 1.06 ? 'aw-chip--on' : ''}" data-aw-act="font-1">标准</button>
        <button type="button" class="aw-chip ${UI.fontScale >= 1.06 && UI.fontScale < 1.19 ? 'aw-chip--on' : ''}" data-aw-act="font-1.12">大</button>
        <button type="button" class="aw-chip ${UI.fontScale >= 1.19 ? 'aw-chip--on' : ''}" data-aw-act="font-1.25">特大</button>
      </div>
    </div>`;

    const fxText = UI.fxLevel === 'off' ? '零渲染(极简省电)' : (UI.fxLevel === 'veil' ? '静态薄雾(v1省电)' : '动态云层(特效)');
    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>气象渲染档位 (防卡顿分层)</span><span class="aw-set-val">${fxText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fxLevel === 'off' ? 'aw-chip--on' : ''}" data-aw-act="fx-off">全关(零负载)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'veil' ? 'aw-chip--on' : ''}" data-aw-act="fx-veil">静态薄雾(v1)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'dynamic' ? 'aw-chip--on' : ''}" data-aw-act="fx-dynamic">动态云层</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>天气图标风格</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-act="toggle-icon">${UI.iconMode === 'svg' ? '当前:矢量SVG (点击切Emoji)' : '当前:Emoji (点击切矢量)'}</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row aw-set-row--subtle">
      <div class="aw-set-head"><span>永夜试演覆写</span><span class="aw-set-val">${em === 'on' ? '强制开' : (em === 'off' ? '强制关' : '自动识别')}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${em === 'auto' ? 'aw-chip--on' : ''}" data-aw-act="eternal-auto">自动</button>
        <button type="button" class="aw-chip ${em === 'on' ? 'aw-chip--on' : ''}" data-aw-act="eternal-on">开</button>
        <button type="button" class="aw-chip ${em === 'off' ? 'aw-chip--on' : ''}" data-aw-act="eternal-off">关</button>
      </div>
    </div>`;

    sp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('settings', '自由拖角调整宽高 · 双击还原默认')}`;
    const setResizeGrip = sp.querySelector('[data-aw-resize="settings"]');
    bindUnifiedResizeGrip(setResizeGrip, sp, {
      doc: UI.doc, host: getHost(), dragCleanupTarget: UI, anchorPosition: UI.hudPos && UI.hudPos.settings,
      direction: 'sw', signY: 1,
      minW: 210, minH: 28, maxH: 96, unit: 'pct',
      getSize: () => ({ width: num(UI.settingsWidth, 256), height: num(UI.settingsMaxHeightPct, 62) }),
      setSize: size => { UI.settingsWidth = size.width; UI.settingsMaxHeightPct = size.height; applyCardSizing(); },
      resetW: 256, resetH: 62,
      onCommit: savePrefs
    });

    sp.querySelectorAll('[data-aw-range]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const key = inp.getAttribute('data-aw-range');
        const val = Number(inp.value);
        if (!isFinite(val)) return;
        if (key === 'markerOpacity') {
          UI.markerOpacity = val;
          const lbl = sp.querySelector('[data-aw-val="marker"]');
          if (lbl) lbl.textContent = val === 0 ? '已隐藏 (防误触)' : `${val}%`;
          applyForecastMarkerFade();
        } else if (key === 'badgeScale') {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(val.toFixed(2))));
          const lbl = sp.querySelector('[data-aw-val="bs"]');
          if (lbl) lbl.textContent = `${Math.round(UI.badgeScale * 100)}%`;
          applyBadgeScale();
        }
        savePrefs();
      };
      inp.onchange = () => {
        renderSettingsPop(true);
      };
    });

    sp.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'close-settings') {
          UI.settingsOpen = false;
          renderToolbar(true);
          renderSettingsPop(true);
        } else if (act.startsWith('marker-')) {
          UI.markerOpacity = Number(act.slice(7)) || 0;
          savePrefs();
          applyForecastMarkerFade();
          renderSettingsPop(true);
        } else if (act.startsWith('lm-mode-')) {
          const nextLmMode = act.slice(8);
          if (nextLmMode === 'always' || nextLmMode === 'near' || nextLmMode === 'hidden') {
            UI.landmarkDisplayMode = nextLmMode;
            savePrefs();
            if (c.customLandmarks && typeof c.customLandmarks.position === 'function') {
              c.customLandmarks.position();
            }
            renderSettingsPop(true);
          }
        } else if (act.startsWith('badge-')) {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(act.slice(6)) || 1));
          savePrefs();
          applyBadgeScale();
          renderSettingsPop(true);
        } else if (act.startsWith('btheme-')) {
          const bt = act.slice(7);
          if (bt === 'serif' || bt === 'scroll' || bt === 'glass' || bt === 'clean') {
            UI.badgeTheme = bt;
            savePrefs();
            applyBadgeScale();
            renderSettingsPop(true);
          }
        } else if (act.startsWith('font-')) {
          const nextScale = Number(act.slice(5)) || 1;
          UI.fontScale = nextScale;
          if (UI.codexModal && UI.codexModal.style && typeof UI.codexModal.style.setProperty === 'function') {
            UI.codexModal.style.setProperty('--aw-font-scale', String(nextScale));
          }
          if (UI.overlayHost && UI.overlayHost.style && typeof UI.overlayHost.style.setProperty === 'function') {
            UI.overlayHost.style.setProperty('--aw-font-scale', String(nextScale));
          }
          savePrefs();
          applyCardSizing();
          renderSettingsPop(true);
        } else if (act === 'fx-off' || act === 'fx-veil' || act === 'fx-dynamic') {
          UI.fxLevel = act.slice(3);
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-veil') {
          UI.fxLevel = UI.fxLevel === 'off' ? 'dynamic' : 'off';
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-icon') {
          UI.iconMode = UI.iconMode === 'svg' ? 'emoji' : 'svg';
          savePrefs();
          patchSharedPrefs({ iconMode: UI.iconMode });
          renderAll(true);
        } else if (act === 'eternal-auto' || act === 'eternal-on' || act === 'eternal-off') {
          const mode = act.slice(8);
          const p = writeEternalOverride(mode);
          if (p) p.then(() => { renderAll(true); });
        } else if (act === 'cycle-eternal') {
          const next = em === 'auto' ? 'on' : (em === 'on' ? 'off' : 'auto');
          const p = writeEternalOverride(next);
          if (p) p.then(() => { renderAll(true); });
        }
      };
    });
  }

  return {
    readVersionState,
    triggerSilentVersionCheck,
    renderSettingsPop,
    renderToolbar
  };
}

module.exports = {
  createMapModulesAndSettings
};
