const {
  MASTER_FREQUENCY_PRESETS,
  MASTER_FREQUENCY_FIELDS,
  WAKE_QUOTA_DEFAULTS,
  defaultFrequency,
  writeOccultSystemEnabled,
  readWakeQuotaConfig,
  readDebugLogEnabled,
  readLastTurnDebugReport,
  formatDebugProbPct,
  renderTurnDebugReportHtml
} = require('./masterControlDebugUnit');
// Standalone codex master-control workbench (with v1.6.2 version health card, red-dot alerts,
// collapsible token disclosure, horizontal/vertical toolbar switch, custom HUD applets),
// and view settings popover.

const { esc, num, setClassFlag } = require('../host/domUtils');
const { createTokenStatsHelper } = require('../units/tokenStatsUnit');
const { isMapViewportVisible } = require('../host/docBridge');
const {
  updateWorkbenchShellHeader,
  renderStudioSubviewIfActive,
  applyCodexSizePreset,
  applyCodexFontScale,
  isCodexFontScalePresetMatch,
  CODEX_FONT_SCALE_PRESETS
} = require('../units/splitShellUnit');

function createMasterControlCodexPage(ctx) {
  const c = ctx || {};
  const DEFAULT_GH_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
  const AUTHOR_DISCORD_URL = 'https://discord.com/channels/@danhuangniaopai';
  const FEEDBACK_ENDPOINT = typeof c.feedbackEndpoint === 'string' ? c.feedbackEndpoint : '';

  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);
  const getHudRegistry = () => c.hudRegistry || c.hudAppletRegistry || null;

  const tokenStatsHelper = createTokenStatsHelper({
    getUI,
    getOpts,
    parseBracketPair: raw => getOpts().api?.environment?.parseBracketPair?.(raw),
    pageRegistry: c.pageRegistry
  });

  function patchSharedPrefs(partial) {
    const fn = getOpts().api?.store?.patchPrefs;
    return typeof fn === 'function' ? Promise.resolve(fn(partial)) : null;
  }
  function readOccultSystemEnabled(store, opts) {
    try {
      if (typeof store?.getOccultSystemEnabled === 'function') return store.getOccultSystemEnabled() === true;
      if (typeof opts?.getOccultSystemEnabled === 'function') return opts.getOccultSystemEnabled() === true;
      if (typeof store?.getPrefs === 'function') return store.getPrefs()?.occultSystemEnabled === true;
    } catch (e) { /* missing or invalid occult state defaults to disabled */ }
    return false;
  }

  function readFrequencyConfig(store, opts) {
    if (typeof store.getTriggerFrequencyConfig === 'function') return store.getTriggerFrequencyConfig();
    if (typeof opts.getTriggerFrequencyConfig === 'function') return opts.getTriggerFrequencyConfig();
    return defaultFrequency('balanced');
  }
  async function writeFrequencyConfig(store, opts, partial) {
    if (typeof store.setTriggerFrequencyConfig === 'function') return store.setTriggerFrequencyConfig(partial);
    if (typeof opts.setTriggerFrequencyConfig === 'function') return opts.setTriggerFrequencyConfig(partial);
    throw new Error('当前环境缺少触发频率写入接口');
  }

  let _storeUnsubscribe = null;
  let destroyed = false;
  const isActive = shell => !destroyed && activeShell === shell;

  function ensureMasterStoreSubscription(store) {
    if (destroyed || _storeUnsubscribe || !store || typeof store.subscribe !== 'function') return;
    try {
      _storeUnsubscribe = store.subscribe(['prefs', 'debug', 'wakeQuota', 'catalog', 'snapshot', 'pool', 'codex', 'bookShop', 'memo', 'tokenBudget', 'pendingNear', 'geo', 'version'], () => {
        const UI = getUI();
        if (UI && UI.codexOpen && UI.codexDomain === 'master') {
          renderMaster(true);
        }
      });
    } catch (e) { /* optional subscription */ }
  }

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

  function writeUiPoolPolicy(patch) {
    const o = getOpts();
    if (o.api?.pool?.setGlobalPolicy) return Promise.resolve(o.api.pool.setGlobalPolicy('weather', patch));
    if (typeof o.setPoolPolicy === 'function') return Promise.resolve(o.setPoolPolicy(patch));
    return null;
  }

  function savePrefs() { if (typeof c.savePrefs === 'function') c.savePrefs(); }
  function applyCardSizing() { if (typeof c.applyCardSizing === 'function') c.applyCardSizing(); }
  function applyBadgeScale() { if (typeof c.applyBadgeScale === 'function') c.applyBadgeScale(); }
  function applyForecastMarkerFade() { if (typeof c.applyForecastMarkerFade === 'function') c.applyForecastMarkerFade(); }
  function renderVeilAndBadges() { if (typeof c.renderVeilAndBadges === 'function') c.renderVeilAndBadges(); }
  function closeOtherPanels(keepKey) { if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keepKey); }
  function renderAll(force) { if (destroyed) return; if (typeof c.renderAll === 'function') c.renderAll(force); }
  function startHudEdit(ev) { if (typeof c.startHudEdit === 'function') c.startHudEdit(ev); }
  function resetHudLayout(ev) { if (typeof c.resetHudLayout === 'function') c.resetHudLayout(ev); }
  function renderChangelogModal() { if (typeof c.renderChangelogModal === 'function') c.renderChangelogModal(); }
  function formatFeedbackMarkdown(curVer) {
    if (typeof c.formatFeedbackMarkdown === 'function') return c.formatFeedbackMarkdown(curVer);
    return String(getUI().feedbackBody || '');
  }
  function editingTarget(key) {
    if (typeof c.editingTarget === 'function') return Boolean(c.editingTarget(key));
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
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

  let activeShell = null;
  let _silentCheckAt = 0;
  let _silentCheckPending = null;
  function triggerSilentVersionCheck(force) {
    if (destroyed) return Promise.resolve(null);
    const opts = getOpts();
    const checkFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.checkUpdates === 'function')
      ? opts.api.cdn.checkUpdates
      : (typeof opts.checkVersionUpdates === 'function' ? opts.checkVersionUpdates : null);
    if (!checkFn) return Promise.resolve(null);
    if (_silentCheckPending) return _silentCheckPending;
    const now = Date.now();
    if (!force && now - _silentCheckAt < 15000) return Promise.resolve(null);
    const request = Promise.resolve().then(() => checkFn(Boolean(force))).then(state => {
      if (destroyed) return state;
      if (state && typeof state === 'object') _fallbackVersionState = state;
      const UI = getUI();
      if (typeof c.renderToolbar === 'function') c.renderToolbar(true);
      if (UI.codexOpen && UI.codexDomain === 'master') renderMaster(true);
      return state;
    }).catch(() => null).finally(() => {
      _silentCheckAt = Date.now();
      _silentCheckPending = null;
    });
    _silentCheckPending = request;
    return request;
  }

  function readUiPoolPolicy() {
    const opts = getOpts();
    const policy = opts.api?.pool?.getGlobalPolicy
      ? opts.api.pool.getGlobalPolicy('weather')
      : (typeof opts.getPoolPolicy === 'function' ? opts.getPoolPolicy() : null);
    const mode = policy && policy.unlockedMode;
    return {
      unlockedMode: mode === 'normal' || mode === 'mute' ? mode : 'downweight',
      hideSeenOnMap: Boolean(policy && policy.hideSeenOnMap)
    };
  }

  function renderMasterPage(shell, forceRebuild) {
    if (!isActive(shell)) return;
    const isActiveContinuation = () => isActive(shell);
    const UI = getUI();
    const opts = getOpts();
    const host = getHost();
    const mp = shell && shell.bodyDiv;
    if (!mp) return;
    const defaultRepo = String(opts.defaultCdnRepo || DEFAULT_GH_REPO);
    const versionInfo = opts.api?.cdn?.getVersionInfo?.() || {};
    const currentVersion = String(opts.scriptVersion || versionInfo.scriptVersion || '');
    const cdnCfg = opts.api?.cdn?.getConfig
      ? opts.api.cdn.getConfig()
      : (typeof opts.getCdnConfig === 'function'
        ? opts.getCdnConfig()
        : { enabled: false, repo: defaultRepo, targetVersion: currentVersion, activeVersion: currentVersion });
    const curVer = String(opts.scriptVersion || (cdnCfg && cdnCfg.activeVersion) || currentVersion);
    updateWorkbenchShellHeader(shell, {
      ctx: c,
      domainId: 'master',
      resolveStudioDomain: (_pageState, liveCtx) => (liveCtx?.devStudio?.resolveStudioTargetDomain?.(liveCtx?.UI?.devActiveDomain) || 'weather'),
      sharedActions: true,
      force: true,
      headKey: `master|${curVer}`,
      titleHtml: `<div class="aw-codex-title" aria-label="阿斯塔利亚世界 · 模块与系统总控"><strong>阿斯塔利亚 · 世界 · 模块与系统总控</strong> <span class="aw-tag-pill">运行 v${esc(curVer)}</span></div>`
    });
    if (renderStudioSubviewIfActive(shell, c, { forceRebuild: Boolean(forceRebuild) })) {
      mp._awKey = '';
      return;
    }
    triggerSilentVersionCheck(false);
    if (shell.filtersDiv) shell.filtersDiv.style.display = 'none';
    const ownerDoc = mp.ownerDocument || UI.hostDoc || UI.doc || host?.document || null;
    const verState = readVersionState();
    const tokenInfo = tokenStatsHelper.computeCurrentTokenStats();
    const { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled } = tokenInfo;
    const poolPolicy = readUiPoolPolicy();
    const store = opts.api?.store || {};
    ensureMasterStoreSubscription(store);
    const occultEnabled = readOccultSystemEnabled(store, opts) === true;
    const frequency = readFrequencyConfig(store, opts);
    const wakeQuota = readWakeQuotaConfig(store);
    const wakeQuotaSig = JSON.stringify([wakeQuota, UI.wakeQuotaStatusMsg, UI.wakeQuotaStatusErr, UI.wakeQuotaDetailsOpen]);
    const debugLogEnabled = readDebugLogEnabled(store, opts);
    const debugReport = readLastTurnDebugReport(store, opts);
    const debugSig = `${debugLogEnabled}|${debugReport ? `${debugReport.revision}:${debugReport.floor}:${debugReport.timestamp}` : 'null'}|${Boolean(UI.debugAuditDetailsOpen)}|${Boolean(UI.debugPayloadsOpen)}|${UI.debugCopyStatusMsg || ''}`;
    const domainEnabled = id => {
      if (typeof opts.api?.pool?.isDomainEnabled === 'function') return opts.api.pool.isDomainEnabled(id);
      if (id === 'creature' && hasCreature) return Boolean(creatureEnabled);
      return null;
    };
    const domainToggleDefs = [
      ['weather', '天象', domainEnabled('weather')],
      ['creature', '魔物', hasCreature || typeof opts.api?.pool?.isDomainEnabled === 'function' ? domainEnabled('creature') : null],
      ['plant', '植物', domainEnabled('plant')],
      ['phenology', '现象', domainEnabled('phenology')],
      ['material', '材料', domainEnabled('material')],
      ['book', '书籍', domainEnabled('book')]
    ];
    const moduleState = {
      weather: domainToggleDefs[0][2],
      creature: domainToggleDefs[1][2],
      plant: domainToggleDefs[2][2],
      phenology: domainToggleDefs[3][2],
      material: domainToggleDefs[4][2],
      book: domainToggleDefs[5][2]
    };
    const shortcutState = {
      floating: UI.modCodexFloatingBall === true, tavern: UI.modCodexTavernPortal === true,
      input: UI.modCodexInputButton !== false
    };
    const wbRep = verState.wbReport || {};
    const verSig = `${verState.showRedDot}|${wbRep.status}|${wbRep.bridgeState || ''}|${wbRep.installedWorldbookLabel}|${wbRep.duplicateBridgeWarning || ''}|${wbRep.missingMergedSlotsWarning || ''}|${wbRep.legacyBridgeWarning || ''}|${verState.hasWorldbookUpdate ? 1 : 0}|${verState.worldbookUpdateHint || ''}|${verState.latestWorldbook ? verState.latestWorldbook.raw : ''}|${verState.latestFrontend ? verState.latestFrontend.raw : ''}|${verState.compatibleFrontend ? verState.compatibleFrontend.raw : ''}|${verState.checkedAt}|${verState.remoteError}`;
    const key = `${UI.modMapView}|${UI.modTextFloat}|${UI.textFloatFontSize}|${UI.modMemoBook}|${UI.modMemoAutoCollect}|${rMode}|${cBrief}|${srBrief}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${bPair.raw}|${UI.bracketDraft}|${UI.memoWidthPct}|${UI.memoHeightPct}|${UI.toolbarOrientation}|${UI.codexTheme}|${UI.fontScale || 1}|${UI.codexW || 0}x${UI.codexH || 0}|${Boolean(UI.codexMaximized)}|${UI.iconMode}|${UI.fbookStyle}|${cdnCfg.enabled}|${cdnCfg.repo}|${cdnCfg.targetVersion}|${UI.cdnStatusMsg}|${verSig}|${UI.feedbackOpen}|${UI.feedbackCategory}|${UI.feedbackStatusMsg}|${creatureEnabled}|${pureChassis}|${occultEnabled}|${frequency ? frequency.preset : ''}|${moduleState.weather}|${moduleState.creature}|${moduleState.plant}|${moduleState.phenology}|${moduleState.material}|${moduleState.book}|${shortcutState.floating}|${shortcutState.tavern}|${shortcutState.input}|${wakeQuotaSig}|${debugSig}`;

    const hasMasterDom = Boolean(mp.querySelector && mp.querySelector('.aw-master-workbench'));
    const activeEl = ownerDoc && ownerDoc.activeElement;
    const isEditingWakeInput = Boolean(activeEl && activeEl.getAttribute && activeEl.getAttribute('data-aw-wake-quota') && activeEl.tagName === 'INPUT');
    if (hasMasterDom && ((!forceRebuild && mp._awKey === key) || (!forceRebuild && isEditingWakeInput))) {
      return;
    }
    mp._awKey = key;

    const canToggleDomain = id => typeof opts.api?.pool?.setDomainEnabled === 'function'
      || (id === 'creature' && typeof opts.setCreatureEnabled === 'function');
    const domainButtonsHtml = domainToggleDefs.map(([id, label, on]) => {
      const enabled = on === true;
      const available = on != null && canToggleDomain(id);
      const tip = id === 'weather'
        ? (enabled ? '点击关闭天象扩展（保留基础天气预报，仅关闭特殊天象与偶遇注入）' : '点击恢复天象扩展与右侧书签')
        : (enabled ? `点击关闭「${label}」并隐藏右侧书签与快捷入口` : `点击恢复「${label}」并重新显示右侧书签`);
      return `<button type="button" class="aw-chip ${enabled ? 'aw-chip--on' : ''}" data-aw-domain-toggle="${id}" data-aw-mod="${id}" aria-pressed="${enabled ? 'true' : 'false'}" ${available ? `title="${esc(tip)}"` : 'disabled title="当前后端接口不可用"'}>${esc(label)}</button>`;
    }).join('');
    const closedDomainLabels = domainToggleDefs.filter(([, , on]) => on === false).map(([, label]) => label);
    const domainToggleHint = moduleState.weather === false
      ? '天象已关闭：保留基础天气预报，仅关闭特殊天象与偶遇注入。'
      : '关闭后对应右侧书签与快捷入口隐藏，可随时在此一键恢复；关闭天象时保留基础天气预报，仅关闭特殊天象与偶遇注入。';
    const domainStatusSummary = closedDomainLabels.length
      ? `已关闭：${closedDomainLabels.join('、')}`
      : '全部开启';

    const rows = [
      ['map', '地图世界视图', '大区气象、子区实况、现象蓄压、物产与三日预报', UI.modMapView],
      ['text', '正文世界浮窗', '正文天象、生物、现象与材料词条高亮及随文浮窗', UI.modTextFloat],
      ['memo', '手账本', '默认关闭；开启后从酒馆魔棒菜单打开（已写内容永久保留）', UI.modMemoBook]
    ];

    let modulesHtml = '<section class="aw-master-card" data-aw-master-card="modules"><h3>模块与推演</h3>';
    modulesHtml += `<div class="aw-mod-row" data-aw-domain-enable-row="1" style="flex-direction:column;align-items:stretch;gap:5px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="aw-mod-name">图鉴启用</span>
        <span style="display:inline-flex;gap:4px;flex-wrap:wrap" data-aw-domain-toggle-group="1">${domainButtonsHtml}</span>
        <span class="aw-mod-desc" data-aw-domain-toggle-status="1">${esc(domainStatusSummary)}</span>
      </div>
      <div class="aw-mod-desc" data-aw-domain-toggle-hint="1">${esc(domainToggleHint)}</div>
    </div>`;
    rows.forEach(([id, title, desc, on]) => {
      const fsCtrlHtml = id === 'text'
        ? `<div style="display:flex;align-items:center;gap:5px;margin-top:4px;font-size:calc(11px * var(--aw-font-scale, 1));color:var(--theme-text-secondary,#5c4935)">
            <span>浮窗字号</span>
            <button type="button" class="aw-mini-step" data-aw-float-fs="-1" title="减小浮窗字号">-</button>
            <button type="button" class="aw-chip" data-aw-float-fs-reset="1" title="点击恢复默认 15px" style="padding:1px 6px">${UI.textFloatFontSize}px</button>
            <button type="button" class="aw-mini-step" data-aw-float-fs="+1" title="增大浮窗字号">+</button>
          </div>`
        : '';
      modulesHtml += `<div class="aw-mod-row">
        <div class="aw-mod-info"><span class="aw-mod-name">${esc(title)}</span><span class="aw-mod-desc">${esc(desc)}</span>${fsCtrlHtml}</div>
        <button type="button" class="aw-mod-toggle ${on ? 'aw-mod-toggle--on' : ''}" data-aw-mod="${id}" ${on == null ? 'disabled title="当前后端接口不可用"' : ''}>${on == null ? '不可关闭' : (on ? '已开启' : '已关闭')}</button>
      </div>`;
    });

    modulesHtml += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">神秘学系统</span><span class="aw-mod-desc">控制神秘学专属条目与相关叙事；宿主世界书同步结果以实际方法回传为准。</span></span>
        <button type="button" class="aw-mod-toggle ${occultEnabled ? 'aw-mod-toggle--on' : ''}" data-aw-occult="1">${occultEnabled ? '已开启' : '已关闭'}</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="aw-mod-name">触发频率</span>
        ${frequency ? `<span style="display:inline-flex;gap:4px;flex-wrap:wrap">
          ${[['restrained', '0.5× 克制'], ['balanced', '1× 均衡'], ['rich', '1.35× 丰富'], ['dense', '1.8× 密集']].map(([id, label]) => `<button type="button" class="aw-chip ${frequency.preset === id ? 'aw-chip--on' : ''}" data-aw-frequency="${id}">${label}</button>`).join('')}
          <button type="button" class="aw-chip" data-aw-frequency-reset="1">恢复均衡</button>
        </span><span class="aw-mod-desc">当前：${esc(frequency.preset || 'custom')}</span>` : '<span class="aw-chip">接口不可用</span>'}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">可选图鉴快捷入口</span><span class="aw-mod-desc">随行图鉴典籍默认开启；其余快捷入口可按需开启，地图工具栏始终保留图鉴入口。</span></span>
      </div>
      ${[['floating', '随行图鉴典籍（全局悬浮）'], ['tavern', '酒馆魔棒图鉴项'], ['input', '输入框上方图鉴按钮']].map(([id, label]) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><span class="aw-mod-name">${label}</span><span class="aw-chip-row" style="flex-shrink:0;white-space:nowrap">${id === 'floating' ? `<button type="button" class="aw-chip ${(UI.fbookStyle || 'tome') !== 'minimal' ? 'aw-chip--on' : ''}" data-aw-fbook-style="tome" title="精装硬壳小书外观">典籍精装</button><button type="button" class="aw-chip ${UI.fbookStyle === 'minimal' ? 'aw-chip--on' : ''}" data-aw-fbook-style="minimal" title="极简软角徽章外观">极简软角徽章</button><button type="button" class="aw-chip" data-aw-fbook-reset="1">复位典籍位置</button>` : ''}<button type="button" class="aw-mod-toggle ${shortcutState[id] ? 'aw-mod-toggle--on' : ''}" data-aw-codex-shortcut="${id}">${shortcutState[id] ? '已开启' : '已关闭'}</button></span></div>`).join('')}
    </div>`;

    modulesHtml += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带本大区子区实况</span>
        <button type="button" class="aw-mod-toggle ${srBrief ? 'aw-mod-toggle--on' : ''}" data-aw-srbrief="1">${srBrief ? '已开启' : '已关闭'}</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带全大陆14区简况</span>
        <button type="button" class="aw-mod-toggle ${cBrief ? 'aw-mod-toggle--on' : ''}" data-aw-cbrief="1">${cBrief ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    modulesHtml += '</section>';
    const curCodexSizeId = UI.codexMaximized
      ? 'max'
      : (!UI.codexW && !UI.codexH
        ? 'default'
        : (Math.abs((UI.codexW || 0) - 1040) <= 6 && Math.abs((UI.codexH || 0) - 700) <= 6
          ? 'wide'
          : (Math.abs((UI.codexW || 0) - 1280) <= 6 && Math.abs((UI.codexH || 0) - 840) <= 6 ? 'large' : 'custom')));
    const curFontScale = Number.isFinite(UI.fontScale) ? UI.fontScale : 1;
    let entryHtml = `<section class="aw-master-card" data-aw-master-card="entry"><h3>入口与界面</h3><div class="aw-chip-row" style="margin-bottom:6px"><span class="aw-mod-name">图鉴排版</span>${[['journal','手札'],['parchment','羊皮卷'],['archive','档案馆'],['minimal','极简']].map(([id,label]) => `<button type="button" class="aw-chip ${UI.codexTheme === id ? 'aw-chip--on' : ''}" data-aw-master-theme="${id}">${label}</button>`).join('')}</div><div class="aw-chip-row aw-master-codex-size-row" style="margin-bottom:6px"><span class="aw-mod-name">图鉴窗体</span>${[['default','标准'],['wide','宽屏'],['large','巨幅'],['max','铺满'],['center','居中']].map(([id,label]) => `<button type="button" class="aw-chip ${curCodexSizeId === id ? 'aw-chip--on' : ''}" data-aw-master-codex-size="${id}">${label}</button>`).join('')}</div><div class="aw-chip-row" style="margin-bottom:6px"><span class="aw-mod-name">全局字号</span>${CODEX_FONT_SCALE_PRESETS.map(([sc,label]) => `<button type="button" class="aw-chip ${isCodexFontScalePresetMatch(curFontScale, sc) ? 'aw-chip--on' : ''}" data-aw-master-fscale="${sc}">${label}</button>`).join('')}</div><div class="aw-chip-row" style="margin-bottom:6px"><span class="aw-mod-name">图标配色</span><button type="button" class="aw-chip ${UI.iconMode !== 'mono' ? 'aw-chip--on' : ''}" data-aw-icon-mode="svg">原版彩线 SVG</button><button type="button" class="aw-chip ${UI.iconMode === 'mono' ? 'aw-chip--on' : ''}" data-aw-icon-mode="mono">素色墨线 SVG</button></div><div class="aw-mod-row">
      <span class="aw-mod-name">界面布局编辑</span>
      <span class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-tb-orient="1" title="切换工具栏展开方向：横排 / 竖排">${UI.toolbarOrientation === 'col' ? '工具栏:竖排' : '工具栏:横排'}</button>
        <button type="button" class="aw-chip" data-aw-hud-edit="1">自定义布局</button>
        <button type="button" class="aw-chip" data-aw-window-reset="1">重置</button>
      </span>
    </div>`;

    const bracketPresets = [
      ['『』', '『』推荐'],
      ['「」', '「」原版'],
      ['【】', '【】'],
      ['[]', '[]'],
      ['《》', '《》']
    ];
    const wDisp = UI.memoWidthPct > 0 ? `${UI.memoWidthPct}%` : '默认';
    const hDisp = UI.memoHeightPct > 0 ? `${UI.memoHeightPct}%` : '默认';
    entryHtml += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px" data-aw-bracket-box="1">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span class="aw-mod-name">正文天象识别框</span>
        <span style="font-size:calc(11px * var(--aw-font-scale, 1));opacity:0.86">当前：<b>${esc(bPair.open)}天象名${esc(bPair.close)}</b></span>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${bracketPresets.map(([val, lbl]) => `<button type="button" class="aw-chip ${bPair.raw === val ? 'aw-chip--on' : ''}" data-aw-bracket="${esc(val)}">${esc(lbl)}</button>`).join('')}
      </div>
      <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
        <input type="text" class="aw-master-input" style="flex:1 1 110px;min-width:92px;height:24px;max-height:24px;box-sizing:border-box" data-aw-bracket-input="1" value="${esc(UI.bracketDraft || bPair.raw)}" placeholder="自定义成对框如 〔〕">
        <button type="button" class="aw-chip" data-aw-bracket-apply="1">应用自定义</button>
      </div>
    </div>
    <div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">纯底盘推演（自由留白）</span><span class="aw-mod-desc">开启后停用预设图鉴抽卡，只给 AI 基本天色、气候和环境感受，剧情怎么演由你决定。</span></span>
        <button type="button" class="aw-mod-toggle ${pureChassis ? 'aw-mod-toggle--on' : ''}" data-aw-pure-chassis="1">${pureChassis ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    entryHtml += '</section>';
    let advancedHtml = `<section class="aw-master-card" data-aw-master-card="advanced"><h3>高级偏好</h3><div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <details class="aw-mod-details">
        <summary>随机池避让 / 演算强度 / 手账与地标参数</summary>
        <div style="display:flex;flex-direction:column;gap:7px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">防看腻：预报隐藏已收录天象</span>
            <button type="button" class="aw-mod-toggle ${poolPolicy.hideSeenOnMap ? 'aw-mod-toggle--on' : ''}" data-aw-hideseen="1">${poolPolicy.hideSeenOnMap ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">已收录自动避让</span>
            <span style="display:inline-flex;gap:4px;flex-wrap:wrap">
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'normal' ? 'aw-chip--on' : ''}" data-aw-unlmode="normal">正常</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'downweight' ? 'aw-chip--on' : ''}" data-aw-unlmode="downweight">自动降权4%</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'mute' ? 'aw-chip--on' : ''}" data-aw-unlmode="mute">暂退随机池</button>
            </span>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">天象交互演算强度</span>
            <span style="display:inline-flex;gap:4px">
              <button type="button" class="aw-chip ${rMode !== 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="atmosphere">氛围感渲染</button>
              <button type="button" class="aw-chip ${rMode === 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="realism">最真实演算(测试版)</button>
            </span>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">手账自动收录</span>
            <button type="button" class="aw-mod-toggle ${UI.modMemoAutoCollect ? 'aw-mod-toggle--on' : ''}" data-aw-mod="memoAuto">${UI.modMemoAutoCollect ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span class="aw-mod-name">手账窗口大小</span>
              <button type="button" class="aw-chip" data-aw-mbsize-reset="1">恢复默认</button>
            </div>
            <div class="aw-set-head"><span>宽度</span><span class="aw-set-val">${esc(wDisp)}</span></div>
            <input type="range" class="aw-slider" min="55" max="98" step="2" value="${UI.memoWidthPct > 0 ? UI.memoWidthPct : 86}" data-aw-mbsize-w="1">
            <div class="aw-set-head"><span>高度</span><span class="aw-set-val">${esc(hDisp)}</span></div>
            <input type="range" class="aw-slider" min="40" max="94" step="2" value="${UI.memoHeightPct > 0 ? UI.memoHeightPct : 62}" data-aw-mbsize-h="1">
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <span class="aw-mod-name">显示自建地标</span>
            <div class="aw-chip-row">
              <button type="button" class="aw-chip ${(UI.landmarkDisplayMode || 'always') === 'always' ? 'aw-chip--on' : ''}" data-aw-lm-disp="always">常显</button>
              <button type="button" class="aw-chip ${UI.landmarkDisplayMode === 'near' ? 'aw-chip--on' : ''}" data-aw-lm-disp="near">仅近景</button>
              <button type="button" class="aw-chip ${UI.landmarkDisplayMode === 'hidden' ? 'aw-chip--on' : ''}" data-aw-lm-disp="hidden">隐藏</button>
            </div>
          </div>
        </div>
      </details>
      <details class="aw-mod-details" data-aw-wake-quota-details="1" ${UI.wakeQuotaDetailsOpen !== false ? 'open' : ''}>
        <summary>唤醒与伴生配额（被动蓝灯扫描窗 · Token 预算 · 五域上限）</summary>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:5px" data-aw-wake-quota-panel="1">
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 8px;align-items:center">
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>扫描楼数 (1-10)</span><input type="number" class="aw-master-input" style="width:58px" min="1" max="10" step="1" data-aw-wake-quota="greenLightScanFloors" value="${esc(String(UI.wakeQuotaDraft?.greenLightScanFloors ?? wakeQuota.greenLightScanFloors ?? 4))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>每楼字符 (0或500-12000)</span><input type="number" class="aw-master-input" style="width:68px" min="0" max="12000" step="100" data-aw-wake-quota="greenLightScanCharsPerFloor" value="${esc(String(UI.wakeQuotaDraft?.greenLightScanCharsPerFloor ?? wakeQuota.greenLightScanCharsPerFloor ?? 3000))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>被动冷却楼 (0-8)</span><input type="number" class="aw-master-input" style="width:58px" min="0" max="8" step="1" data-aw-wake-quota="greenLightCooldownTurns" value="${esc(String(UI.wakeQuotaDraft?.greenLightCooldownTurns ?? wakeQuota.greenLightCooldownTurns ?? 2))}"></label>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>安全次级别名</span><button type="button" class="aw-mod-toggle ${wakeQuota.greenLightAllowAliases !== false ? 'aw-mod-toggle--on' : ''}" data-aw-wake-quota="greenLightAllowAliases" data-aw-wake-quota-bool="${wakeQuota.greenLightAllowAliases !== false ? '1' : '0'}">${wakeQuota.greenLightAllowAliases !== false ? '已开启' : '已关闭'}</button></div>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>单轮总条数 (1-10)</span><input type="number" class="aw-master-input" style="width:58px" min="1" max="10" step="1" data-aw-wake-quota="greenLightMaxTotal" value="${esc(String(UI.wakeQuotaDraft?.greenLightMaxTotal ?? wakeQuota.greenLightMaxTotal ?? 4))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>Token预算 (200-4000)</span><input type="number" class="aw-master-input" style="width:68px" min="200" max="4000" step="50" data-aw-wake-quota="greenLightTokenBudget" value="${esc(String(UI.wakeQuotaDraft?.greenLightTokenBudget ?? wakeQuota.greenLightTokenBudget ?? 800))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>植物上限 (0-5)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="5" step="1" data-aw-wake-quota="capPlant" value="${esc(String(UI.wakeQuotaDraft?.capPlant ?? wakeQuota.capPlant ?? 2))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>材料上限 (0-5)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="5" step="1" data-aw-wake-quota="capMaterial" value="${esc(String(UI.wakeQuotaDraft?.capMaterial ?? wakeQuota.capMaterial ?? 2))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>书籍上限 (0-2)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="2" step="1" data-aw-wake-quota="capBook" value="${esc(String(UI.wakeQuotaDraft?.capBook ?? wakeQuota.capBook ?? 2))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>伴生同框 (0-3)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="3" step="1" data-aw-wake-quota="companionMaxPerTurn" value="${esc(String(UI.wakeQuotaDraft?.companionMaxPerTurn ?? wakeQuota.companionMaxPerTurn ?? 2))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>魔物蓝灯 (0-3)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="3" step="1" data-aw-wake-quota="capMonsterBlue" value="${esc(String(UI.wakeQuotaDraft?.capMonsterBlue ?? wakeQuota.capMonsterBlue ?? 2))}"></label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span>天象/现象蓝灯 (0-3)</span><input type="number" class="aw-master-input" style="width:54px" min="0" max="3" step="1" data-aw-wake-quota="capWeatherPheno" value="${esc(String(UI.wakeQuotaDraft?.capWeatherPheno ?? wakeQuota.capWeatherPheno ?? 1))}"></label>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:2px">
            <span class="aw-note-muted" style="font-size:calc(11px * var(--aw-font-scale, 1))">修订版 #${esc(String(wakeQuota.revision ?? 0))}（0=全文扫描 / 0=关闭对应自动通道）</span>
            <span style="display:inline-flex;gap:5px;flex-wrap:wrap">
              <button type="button" class="aw-chip" data-aw-wake-quota-reset="1">恢复默认配额</button>
              <button type="button" class="aw-chip aw-chip--on" data-aw-wake-quota-save="1">保存配额</button>
            </span>
          </div>
          ${UI.wakeQuotaStatusMsg ? `<div class="aw-mod-desc" data-aw-wake-quota-status="1" data-aw-wake-quota-err="${UI.wakeQuotaStatusErr ? '1' : '0'}" style="color:${UI.wakeQuotaStatusErr ? '#b91c1c' : 'var(--aw-book-brass, #7a5c2e)'};font-weight:600">${esc(UI.wakeQuotaStatusMsg)}</div>` : '<div class="aw-mod-desc" data-aw-wake-quota-status="1" data-aw-wake-quota-err="0"></div>'}
        </div>
      </details>
      <details class="aw-mod-details" data-aw-debug-audit-details="1" ${UI.debugAuditDetailsOpen ? 'open' : ''}>
        <summary>开发者调试（每轮注入审计）</summary>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:5px" data-aw-debug-audit-panel="1">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div class="aw-mod-info">
              <div class="aw-mod-name">每轮注入审计（F12 控制台 + 本地快照）</div>
              <div class="aw-mod-desc">开启后仅在真正提交写入新回合时于浏览器控制台（F12）折叠打印每轮实际注入的条目、触发原因、进池候选名单与落选原因、世界书解析告警及最终写入各槽位的完整正文（关闭期间不采集、不刷屏）。</div>
            </div>
            <button type="button" class="aw-mod-toggle ${debugLogEnabled ? 'aw-mod-toggle--on' : ''}" data-aw-debug-injection-toggle="1" aria-pressed="${debugLogEnabled ? 'true' : 'false'}">${debugLogEnabled ? '已开启' : '已关闭'}</button>
          </div>
          <div data-aw-debug-report-view="1">
            ${renderTurnDebugReportHtml(debugReport, UI)}
          </div>
        </div>
      </details>
    </div>`;

    const wbBadgeCls = wbRep.status === 'matched'
      ? 'aw-ver-badge--ok'
      : (wbRep.status === 'wb_outdated' || wbRep.status === 'script_outdated' || wbRep.bridgeState === 'pending'
        ? 'aw-ver-badge--warn'
        : 'aw-ver-badge--err');
    const wbBadgeTxt = wbRep.status === 'matched'
      ? (wbRep.bridgeState === 'merged_ready' ? `✓ ${wbRep.statusLabel} · 合并槽位就绪` : `✓ ${wbRep.statusLabel}`)
      : (wbRep.statusLabel || '未知');
    const compatSwitchTarget = (wbRep.status === 'wb_outdated' && verState.compatibleFrontend && verState.compatibleFrontend.raw !== curVer)
      ? { ver: verState.compatibleFrontend.raw, label: `切回兼容版 ${verState.compatibleFrontend.tag}` }
      : (verState.hasCompatibleUpdate && verState.compatibleFrontend
        ? { ver: verState.compatibleFrontend.raw, label: `切换至 ${verState.compatibleFrontend.tag}` }
        : null);
    const latestSwitchTarget = (verState.hasFrontendUpdate && verState.latestFrontend && (!compatSwitchTarget || compatSwitchTarget.ver !== verState.latestFrontend.raw))
      ? { ver: verState.latestFrontend.raw, label: `更新至 ${verState.latestFrontend.tag}` }
      : null;
    const checkSourceLbl = verState.remoteOk
      ? (verState.remoteSource === 'jsdelivr' ? 'jsDelivr' : 'GitHub') + (verState.fromCache ? '·缓存' : '')
      : (verState.remoteError ? '离线/本地' : '未检查');

    advancedHtml += '</section>';
    const verAdvOpen = Boolean(UI.verAdvancedOpen);
    let versionHtml = `<section class="aw-master-card" data-aw-master-card="version"><h3>版本与热更</h3><div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px;margin-top:2px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <span class="aw-mod-name">版本匹配与更新${verState.showRedDot ? ' · <span style="color:#e11d48;font-weight:700">待处理</span>' : ''}</span>
        <span style="display:inline-flex;gap:4px;flex-wrap:wrap">
          <button type="button" class="aw-chip" data-aw-ver-check="1" title="检查 GitHub / jsDelivr 最新版本">${esc('检查更新 · ' + checkSourceLbl)}</button>
          <button type="button" class="aw-chip" data-aw-open-changelog="1">查看更新公告</button>
        </span>
      </div>
      <div class="aw-ver-card" data-aw-ver-card="1">
        <div class="aw-ver-row">
          <span>${esc(verState.wbLine)}</span>
          <span class="aw-ver-badge ${wbBadgeCls}">${esc(wbBadgeTxt)}</span>
        </div>
        <div class="aw-ver-row">
          <span>${esc(verState.compatLine)}</span>
          ${compatSwitchTarget ? `<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-quick="${esc(compatSwitchTarget.ver)}">${esc(compatSwitchTarget.label)}</button>` : ''}
        </div>
        <div class="aw-ver-row" style="opacity:0.86;font-size:calc(11px * var(--aw-font-scale, 1))">
          <span>${esc(verState.scriptLine)} ｜ 配套世界书：${esc(verState.worldbookTag)}</span>
          ${latestSwitchTarget ? `<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-quick="${esc(latestSwitchTarget.ver)}">${esc(latestSwitchTarget.label)}</button>` : ''}
        </div>
        ${wbRep.detailMessage
          ? `<div class="aw-ver-hint">${esc(wbRep.detailMessage)}</div>`
          : (verState.worldbookUpdateHint ? `<div class="aw-ver-hint" data-aw-wb-update-hint="1">${esc(verState.worldbookUpdateHint)}</div>` : '')}
        ${wbRep.duplicateBridgeWarning
          ? `<div class="aw-ver-hint aw-ver-hint--action" data-aw-bridge-dup-warn="1"><span>${esc(wbRep.duplicateBridgeWarning)}</span><button type="button" class="aw-chip" data-aw-unbind-legacy-bridge="1">解绑旧同步书</button></div>`
          : ''}
        ${wbRep.missingMergedSlotsWarning
          ? `<div class="aw-ver-hint aw-ver-hint--action" data-aw-bridge-missing-warn="1"><span>${esc(wbRep.missingMergedSlotsWarning)}</span><button type="button" class="aw-chip" data-aw-bind-legacy-bridge="1">手动挂载兼容同步书</button></div>`
          : ''}
        ${wbRep.legacyBridgeWarning
          ? `<div class="aw-ver-hint aw-ver-hint--action" data-aw-legacy-bridge-warn="1"><span>${esc(wbRep.legacyBridgeWarning)}</span><button type="button" class="aw-chip" data-aw-unbind-legacy-bridge="1">解绑旧同步书</button></div>`
          : ''}
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
        <label style="font-size:calc(11px * var(--aw-font-scale, 1));opacity:0.8">目标版本</label>
        <input type="text" class="aw-master-input" style="width:76px;flex:0 0 auto" data-aw-cdn-ver="1" ${UI.cdnSwitching ? 'readonly' : ''} value="${esc(cdnCfg.targetVersion || curVer)}" placeholder="${esc(curVer)}">
        <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-apply="1" ${UI.cdnSwitching ? 'disabled' : ''}>${UI.cdnSwitching ? '切换中…' : '拉取更新'}</button>
        <button type="button" class="aw-mod-toggle" data-aw-cdn-local="1" ${UI.cdnSwitching ? 'disabled' : ''}>${cdnCfg.enabled ? '切回本地' : '当前:内置'}</button>
        <button type="button" class="aw-chip" data-aw-ver-adv-toggle="1" aria-expanded="${verAdvOpen ? 'true' : 'false'}">${verAdvOpen ? '收起高级源 ▴' : '高级源与仓库 ▾'}</button>
      </div>
      <div data-aw-ver-adv-panel="1" ${verAdvOpen ? '' : 'hidden'} style="font-size:calc(11px * var(--aw-font-scale, 1));opacity:0.85;margin-top:4px;min-width:0;overflow-wrap:anywhere">
        <div style="margin-bottom:4px">官方源：${esc(cdnCfg.repo || defaultRepo)} · 当前内核 v${esc(curVer)}</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap">
          <input type="text" class="aw-master-input" style="flex:1;min-width:0" data-aw-cdn-repo="1" ${UI.cdnSwitching ? 'readonly' : ''} value="${esc(cdnCfg.repo || defaultRepo)}" placeholder="用户名/仓库名">
          <button type="button" class="aw-chip" data-aw-cdn-resetrepo="1">恢复官方源</button>
        </div>
      </div>
      ${UI.cdnNetworkError ? `<div class="aw-mod-desc" data-aw-cdn-net-err="1" style="min-width:0;overflow-wrap:anywhere;color:#b45309">网络检查提示：${esc(UI.cdnNetworkError)}</div>` : ''}
      ${UI.cdnActionError ? `<div class="aw-mod-desc" data-aw-cdn-act-err="1" style="min-width:0;overflow-wrap:anywhere;color:#e11d48">操作提示：${esc(UI.cdnActionError)}</div>` : ''}
      <div class="aw-mod-desc" data-aw-cdn-status="1" style="min-width:0;overflow-wrap:anywhere">${esc(UI.cdnStatusMsg || '输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（支持 GitHub/jsDelivr 自动查新与 5 分钟缓存冷却）；当前 v' + curVer)}</div>
    </div>`;

    const fbCats = [
      ['bug', '使用 Bug'],
      ['opt', '优化建议'],
      ['idea', '天象灵感'],
      ['auth', '授权联系'],
      ['other', '其他反馈']
    ].map(([id, lbl]) => `<button type="button" class="aw-chip ${UI.feedbackCategory === id ? 'aw-chip--on' : ''}" data-aw-fb-cat="${id}">${lbl}</button>`).join('');

    versionHtml += '</section>';
    let feedbackHtml = `<section class="aw-master-card" data-aw-master-card="feedback"><h3>问题反馈</h3><div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <button type="button" class="aw-cands-toggle" data-aw-fb-toggle="1">
        <span class="aw-mod-name">问题反馈与交流窗口</span>
        <span style="font-size:calc(11px * var(--aw-font-scale, 1));opacity:0.75">${UI.feedbackOpen ? '收起 ▾' : '展开 ▸'}</span>
      </button>
      ${UI.feedbackOpen ? `<div class="aw-fb-box" data-aw-fb-panel="1">
        <div style="display:flex;gap:4px;flex-wrap:wrap">${fbCats}</div>
        <textarea class="aw-fb-ta" data-aw-fb-body="1" placeholder="【必填】描述遇到的问题、优化建议、天象灵感投稿或授权联系说明…">${esc(UI.feedbackBody)}</textarea>
        <input type="text" class="aw-master-input" style="width:100%;box-sizing:border-box" data-aw-fb-expect="1" value="${esc(UI.feedbackExpect)}" placeholder="期待修复后效果 / 灵感补充设定（选填）">
        <input type="text" class="aw-master-input" style="width:100%;box-sizing:border-box" data-aw-fb-contact="1" value="${esc(UI.feedbackContact)}" placeholder="你的称呼 / Discord 或 QQ 备注（选填）">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-dc="1">前往作者 Discord</button>
          ${FEEDBACK_ENDPOINT ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-send="1">直达投递</button>' : ''}
          <button type="button" class="aw-mod-toggle" data-aw-fb-copy="1">复制规范报告</button>
          <button type="button" class="aw-mod-toggle" data-aw-fb-gh="1">提交到 GitHub</button>
        </div>
        ${UI.feedbackStatusMsg ? `<div class="aw-mod-desc" style="color:var(--aw-book-brass, #b8924a)">${esc(UI.feedbackStatusMsg)}</div>` : ''}
        <div class="aw-mod-desc" style="font-size:calc(10.5px * var(--aw-font-scale, 1));opacity:0.78">提示：填写上方内容后点「复制规范报告」，直达作者 Discord 或 GitHub 主页粘贴并附上截图发送即可；恶意辱骂将直接屏蔽。</div>
      </div>` : ''}
    </div>`;

    feedbackHtml += '</section>';
    const noteHtml = '<div class="aw-note-muted" style="margin-top:6px;padding-top:5px;border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);font-size:calc(11px * var(--aw-font-scale, 1))">✦ 底层天气演算、&lt;weather_current&gt; 注入与 &lt;tp&gt; 同步永久静默运行，不受界面开关影响。</div>';
    const html = `<div class="aw-master-grid"><div class="aw-master-col">${modulesHtml}${entryHtml}</div><div class="aw-master-col">${advancedHtml}${versionHtml}${feedbackHtml}${noteHtml}</div></div>`;
    const prevWbEl = mp.querySelector ? mp.querySelector('.aw-master-workbench') : null;
    const prevScrollTop = prevWbEl ? (prevWbEl.scrollTop || 0) : 0;
    mp.innerHTML = `<div class="aw-master-workbench">${html}</div>`;
    const nextWbEl = mp.querySelector ? mp.querySelector('.aw-master-workbench') : null;
    if (nextWbEl && prevScrollTop > 0) nextWbEl.scrollTop = prevScrollTop;

    const fbookResetBtn = mp.querySelector('[data-aw-fbook-reset]');
    if (fbookResetBtn) {
      fbookResetBtn.onclick = ev => {
        ev.stopPropagation();
        const reg = getHudRegistry();
        if (reg && typeof reg.resetBookPosition === 'function') {
          reg.resetBookPosition(c);
        } else {
          UI.codexBookPos = { xRatio: null, yRatio: 0.72, side: 'right', docked: false };
          savePrefs();
        }
        if (reg && typeof reg.syncHostCodexShortcuts === 'function') reg.syncHostCodexShortcuts(c);
        renderMaster(true);
      };
    }

    mp.querySelectorAll('[data-aw-fbook-style]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.fbookStyle = btn.getAttribute('data-aw-fbook-style') === 'minimal' ? 'minimal' : 'tome';
        savePrefs();
        const reg = getHudRegistry();
        if (reg && typeof reg.syncHostCodexShortcuts === 'function') reg.syncHostCodexShortcuts(c);
        if (reg && typeof reg.resetBookPosition === 'function' && UI.codexBookPos) {
          const doc = (UI.codexModal && UI.codexModal.ownerDocument) || UI.hostDoc || UI.doc;
          const bookEl = doc && typeof doc.getElementById === 'function' ? doc.getElementById('__aw_codex_floating_book__') : null;
          if (bookEl) bookEl.setAttribute('data-aw-fbook-style', UI.fbookStyle);
        }
        renderMaster(true);
      };
    });

    mp.querySelectorAll('[data-aw-master-theme]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.codexTheme = btn.getAttribute('data-aw-master-theme') || 'journal';
        if (UI.codexModal && typeof UI.codexModal.setAttribute === 'function') {
          UI.codexModal.setAttribute('data-aw-book-theme', UI.codexTheme);
        }
        savePrefs();
        renderAll(true);
        renderMaster(true);
      };
    });

    mp.querySelectorAll('[data-aw-master-codex-size]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const presetId = btn.getAttribute('data-aw-master-codex-size') || 'default';
        applyCodexSizePreset(UI.codexModal, UI, presetId, { ctx: c, savePrefs });
        renderMaster(true);
      };
    });

    mp.querySelectorAll('[data-aw-master-fscale]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const sc = Number(btn.getAttribute('data-aw-master-fscale'));
        if (Number.isFinite(sc)) {
          applyCodexFontScale(UI.codexModal, UI, sc, { ctx: c, savePrefs });
          renderAll(true);
          renderMaster(true);
        }
      };
    });

    mp.querySelectorAll('[data-aw-icon-mode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.iconMode = btn.getAttribute('data-aw-icon-mode') === 'mono' ? 'mono' : 'svg';
        savePrefs();
        renderAll(true);
        renderMaster(true);
      };
    });

    const tbOrientBtn = mp.querySelector('[data-aw-tb-orient]');
    if (tbOrientBtn) {
      tbOrientBtn.onclick = ev => {
        ev.stopPropagation();
        UI.toolbarOrientation = UI.toolbarOrientation === 'col' ? 'row' : 'col';
        savePrefs();
        renderAll(true);
      };
    }
    const editLayout = mp.querySelector('[data-aw-hud-edit]');
    if (editLayout) editLayout.onclick = ev => {
      ev.stopPropagation();
      if (!isMapViewportVisible(getHost(), UI)) {
        UI.cdnStatusMsg = '展开状态栏地图后可调整地图 HUD 位置';
        renderMaster(true);
        return;
      }
      UI.codexOpen = false;
      if (typeof c.renderCodexModal === 'function') c.renderCodexModal(true);
      startHudEdit(ev);
    };
    const resetWindows = mp.querySelector('[data-aw-window-reset]');
    if (resetWindows) resetWindows.onclick = resetHudLayout;

    const clBtn = mp.querySelector('[data-aw-open-changelog]');
    if (clBtn) {
      clBtn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('changelog');
        UI.changelogOpen = true;
        renderAll();
        renderChangelogModal();
      };
    }
    const mbWInp = mp.querySelector('[data-aw-mbsize-w]');
    const mbHInp = mp.querySelector('[data-aw-mbsize-h]');
    const mbReset = mp.querySelector('[data-aw-mbsize-reset]');
    if (mbWInp) {
      mbWInp.onclick = ev => ev.stopPropagation();
      mbWInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoWidthPct = Math.max(55, Math.min(98, Math.round(Number(mbWInp.value) || 86)));
        savePrefs();
        if (!patchSharedPrefs({ memoWidthPct: UI.memoWidthPct }) && typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderMaster(true);
      };
    }
    if (mbHInp) {
      mbHInp.onclick = ev => ev.stopPropagation();
      mbHInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoHeightPct = Math.max(40, Math.min(94, Math.round(Number(mbHInp.value) || 62)));
        savePrefs();
        if (!patchSharedPrefs({ memoHeightPct: UI.memoHeightPct }) && typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderMaster(true);
      };
    }
    if (mbReset) {
      mbReset.onclick = ev => {
        ev.stopPropagation();
        UI.memoWidthPct = 0;
        UI.memoHeightPct = 0;
        savePrefs();
        if (!patchSharedPrefs({ memoWidthPct: 0, memoHeightPct: 0 }) && typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderMaster(true);
      };
    }

    mp.querySelectorAll('[data-aw-lm-disp]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-aw-lm-disp');
        if (mode === 'always' || mode === 'near' || mode === 'hidden') {
          UI.landmarkDisplayMode = mode;
          savePrefs();
          if (c.customLandmarks && typeof c.customLandmarks.position === 'function') {
            c.customLandmarks.position();
          }
          renderMaster(true);
        }
      };
    });

    const verInp = mp.querySelector('[data-aw-cdn-ver]');
    const repoInp = mp.querySelector('[data-aw-cdn-repo]');
    const resetRepoBtn = mp.querySelector('[data-aw-cdn-resetrepo]');
    const applyUpdateFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.applyUpdate === 'function')
      ? opts.api.cdn.applyUpdate
      : (typeof opts.applyCdnUpdate === 'function' ? opts.applyCdnUpdate : null);
    const disableUpdateFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.disable === 'function')
      ? opts.api.cdn.disable
      : ((opts.api && opts.api.cdn && typeof opts.api.cdn.disableUpdate === 'function')
        ? opts.api.cdn.disableUpdate
        : (typeof opts.disableCdnUpdate === 'function' ? opts.disableCdnUpdate : null));
    const checkUpdatesFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.checkUpdates === 'function')
      ? opts.api.cdn.checkUpdates
      : (typeof opts.checkVersionUpdates === 'function' ? opts.checkVersionUpdates : null);

    if (verInp) verInp.onclick = ev => ev.stopPropagation();
    if (repoInp) repoInp.onclick = ev => ev.stopPropagation();
    if (resetRepoBtn) {
      resetRepoBtn.onclick = ev => {
        ev.stopPropagation();
        if (repoInp) repoInp.value = defaultRepo;
        if (applyUpdateFn) {
          UI.cdnStatusMsg = '已重置为官方源：' + defaultRepo;
        }
        renderMaster(true);
      };
    }
    const verAdvToggleBtn = mp.querySelector('[data-aw-ver-adv-toggle]');
    if (verAdvToggleBtn) {
      verAdvToggleBtn.onclick = ev => {
        ev.stopPropagation();
        UI.verAdvancedOpen = !UI.verAdvancedOpen;
        const advPanel = mp.querySelector('[data-aw-ver-adv-panel]');
        if (advPanel) {
          if (UI.verAdvancedOpen) {
            advPanel.removeAttribute('hidden');
            advPanel.hidden = false;
          } else {
            advPanel.setAttribute('hidden', '');
            advPanel.hidden = true;
          }
        }
        renderMaster(true);
      };
    }
    const verCheckBtn = mp.querySelector('[data-aw-ver-check]');
    if (verCheckBtn) {
      verCheckBtn.onclick = async ev => {
        ev.stopPropagation();
        UI.cdnStatusMsg = '正在检查 GitHub / jsDelivr 最新版本...';
        renderMaster(true);
        if (checkUpdatesFn) {
          try {
            const st = await checkUpdatesFn(true);
            if (!isActiveContinuation()) return;
            if (st && st.remoteOk) {
              UI.cdnNetworkError = '';
              UI.cdnStatusMsg = `检查完成（${st.remoteSource === 'jsdelivr' ? 'jsDelivr' : 'GitHub'}）：最新前端 ${st.latestFrontend ? st.latestFrontend.tag : 'v' + curVer}，最新世界书 ${st.latestWorldbook ? st.latestWorldbook.tag : verState.worldbookTag}`;
            } else {
              UI.cdnNetworkError = (st && st.remoteError) || '网络未连接，已保活缓存与本地检测';
              UI.cdnStatusMsg = `版本检查未连接（${UI.cdnNetworkError}），已保留本地世界书检测`;
            }
          } catch (e) {
            if (!isActiveContinuation()) return;
            UI.cdnNetworkError = e && e.message ? e.message : '网络异常';
            UI.cdnStatusMsg = '版本检查失败：' + UI.cdnNetworkError;
          }
          renderToolbar(true);
          renderMaster(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-cdn-quick]').forEach(qBtn => {
      qBtn.onclick = async ev => {
        ev.stopPropagation();
        if (UI.cdnSwitching) return;
        const ver = String(qBtn.getAttribute('data-aw-cdn-quick') || '').trim();
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        if (!ver) return;
        UI.cdnSwitching = true;
        UI.cdnActionError = '';
        if (verInp) verInp.readOnly = true;
        if (repoInp) repoInp.readOnly = true;
        UI.cdnStatusMsg = `正在从 jsDelivr 热切换至 v${ver}...`;
        renderMaster(true);
        if (applyUpdateFn) {
          try {
            const res = await applyUpdateFn({ enabled: true, repo, targetVersion: ver });
            if (!isActiveContinuation()) return;
            UI.cdnStatusMsg = (res && res.message) ? res.message : `已切换至 v${ver}`;
          } catch (e) {
            if (!isActiveContinuation()) return;
            UI.cdnActionError = e && e.message ? e.message : '网络或版本号有误';
            UI.cdnStatusMsg = '切换失败：' + UI.cdnActionError;
          } finally {
            if (!isActiveContinuation()) return;
            UI.cdnSwitching = false;
            if (verInp) verInp.readOnly = false;
            if (repoInp) repoInp.readOnly = false;
          }
          renderMaster(true);
        } else {
          UI.cdnSwitching = false;
        }
      };
    });
    const applyCdnBtn = mp.querySelector('[data-aw-cdn-apply]');
    if (applyCdnBtn) {
      applyCdnBtn.onclick = async ev => {
        ev.stopPropagation();
        if (UI.cdnSwitching) return;
        const ver = verInp ? String(verInp.value || '').trim() : curVer;
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        UI.cdnSwitching = true;
        UI.cdnActionError = '';
        if (verInp) verInp.readOnly = true;
        if (repoInp) repoInp.readOnly = true;
        UI.cdnStatusMsg = `正在从 jsDelivr 拉取 ${ver || curVer}...`;
        renderMaster(true);
        if (applyUpdateFn) {
          try {
            const res = await applyUpdateFn({ enabled: true, repo, targetVersion: ver || curVer });
            if (!isActiveContinuation()) return;
            UI.cdnStatusMsg = (res && res.message) ? res.message : '已完成热更新检查';
          } catch (e) {
            if (!isActiveContinuation()) return;
            UI.cdnActionError = e && e.message ? e.message : '网络或版本号有误';
            UI.cdnStatusMsg = '拉取失败：' + UI.cdnActionError;
          } finally {
            if (!isActiveContinuation()) return;
            UI.cdnSwitching = false;
            if (verInp) verInp.readOnly = false;
            if (repoInp) repoInp.readOnly = false;
          }
          renderMaster(true);
        } else {
          UI.cdnSwitching = false;
        }
      };
    }
    const localCdnBtn = mp.querySelector('[data-aw-cdn-local]');
    if (localCdnBtn) {
      localCdnBtn.onclick = ev => {
        ev.stopPropagation();
        if (disableUpdateFn) disableUpdateFn();
        UI.cdnStatusMsg = '已切回本地内置脚本（刷新后不再联网检测）';
        renderMaster(true);
      };
    }
    const unbindBridgeBtn = mp.querySelector('[data-aw-unbind-legacy-bridge]');
    if (unbindBridgeBtn) {
      unbindBridgeBtn.onclick = async ev => {
        ev.stopPropagation();
        const unbindFn = opts.api?.injection?.unbindLegacyBridgeBooks || opts.unbindLegacyBridgeBooks;
        if (typeof unbindFn !== 'function') {
          UI.cdnStatusMsg = '当前环境不支持自动解绑，请在酒馆世界书设置中取消全局绑定旧同步书';
          renderMaster(true);
          return;
        }
        try {
          const res = await unbindFn();
          if (!isActiveContinuation()) return;
          if (res && res.ok) {
            const names = Array.isArray(res.unboundBooks) && res.unboundBooks.length ? res.unboundBooks.join(' / ') : '旧同步世界书';
            UI.cdnStatusMsg = `已从全局世界书解绑：${names}`;
          } else {
            const reasonTxt = res && res.reason && res.reason !== 'no_api' ? `（${res.reason}）` : '';
            UI.cdnStatusMsg = `未能解绑旧同步书${reasonTxt}，请在酒馆世界书设置中手动取消勾选`;
          }
        } catch (e) {
          if (!isActiveContinuation()) return;
          UI.cdnStatusMsg = '解绑失败：' + (e && e.message ? e.message : '请在酒馆世界书设置中手动取消勾选');
        }
        renderMaster(true);
      };
    }
    const bindBridgeBtn = mp.querySelector('[data-aw-bind-legacy-bridge]');
    if (bindBridgeBtn) {
      bindBridgeBtn.onclick = async ev => {
        ev.stopPropagation();
        const bindFn = opts.api?.injection?.bindStandaloneBridgeBook || opts.bindStandaloneBridgeBook;
        if (typeof bindFn !== 'function') {
          UI.cdnStatusMsg = '当前环境不支持自动创建兼容同步书，建议直接导入新版《世界的世界书》';
          renderMaster(true);
          return;
        }
        try {
          const res = await bindFn();
          if (!isActiveContinuation()) return;
          if (res && res.ok) {
            UI.cdnStatusMsg = `已手动生成并绑定兼容同步书：${res.bookName || '阿斯塔利亚同步'}`;
          } else if (res && res.reason === 'already_merged') {
            UI.cdnStatusMsg = '当前主世界书已内置同步槽位，无需重复挂载独立同步书';
          } else {
            const reasonTxt = res && res.reason && res.reason !== 'no_api' ? `（${res.reason}）` : '';
            UI.cdnStatusMsg = `未能挂载兼容同步书${reasonTxt}，建议直接导入新版《世界的世界书》`;
          }
        } catch (e) {
          if (!isActiveContinuation()) return;
          UI.cdnStatusMsg = '挂载失败：' + (e && e.message ? e.message : '建议直接导入新版《世界的世界书》');
        }
        renderMaster(true);
      };
    }
    const fbToggle = mp.querySelector('[data-aw-fb-toggle]');
    if (fbToggle) {
      fbToggle.onclick = ev => {
        ev.stopPropagation();
        UI.feedbackOpen = !UI.feedbackOpen;
        renderMaster(true);
      };
    }
    if (UI.feedbackOpen) {
      mp.querySelectorAll('[data-aw-fb-cat]').forEach(cb => {
        cb.onclick = ev => {
          ev.stopPropagation();
          UI.feedbackCategory = cb.getAttribute('data-aw-fb-cat') || 'bug';
          renderMaster(true);
        };
      });
      const fbBodyInp = mp.querySelector('[data-aw-fb-body]');
      const fbExpInp = mp.querySelector('[data-aw-fb-expect]');
      const fbConInp = mp.querySelector('[data-aw-fb-contact]');
      if (fbBodyInp) {
        fbBodyInp.onclick = ev => ev.stopPropagation();
        fbBodyInp.oninput = () => { UI.feedbackBody = fbBodyInp.value || ''; };
      }
      if (fbExpInp) {
        fbExpInp.onclick = ev => ev.stopPropagation();
        fbExpInp.oninput = () => { UI.feedbackExpect = fbExpInp.value || ''; };
      }
      if (fbConInp) {
        fbConInp.onclick = ev => ev.stopPropagation();
        fbConInp.oninput = () => { UI.feedbackContact = fbConInp.value || ''; };
      }
      const fbCopy = mp.querySelector('[data-aw-fb-copy]');
      if (fbCopy) {
        fbCopy.onclick = ev => {
          ev.stopPropagation();
          const md = formatFeedbackMarkdown(curVer);
          try {
            const nav = (ownerDoc && ownerDoc.defaultView && ownerDoc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(md);
              UI.feedbackStatusMsg = '已复制规范反馈模板，可直接粘贴发给作者 ✓';
            } else {
              UI.feedbackStatusMsg = '已生成规范文本：请在开发工具或文本区复制';
            }
          } catch (e) {
            UI.feedbackStatusMsg = '请手动复制内容';
          }
          renderMaster(true);
        };
      }
      const fbDc = mp.querySelector('[data-aw-fb-dc]');
      if (fbDc) {
        fbDc.onclick = ev => {
          ev.stopPropagation();
          try {
            const Win = (ownerDoc && ownerDoc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(AUTHOR_DISCORD_URL, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开作者 Discord 页面（可点击「复制规范报告」粘贴发送）';
          } catch (e) {
            UI.feedbackStatusMsg = '请前往 Discord：' + AUTHOR_DISCORD_URL;
          }
          renderMaster(true);
        };
      }
      const fbGh = mp.querySelector('[data-aw-fb-gh]');
      if (fbGh) {
        fbGh.onclick = ev => {
          ev.stopPropagation();
          const repoSlug = (cdnCfg && cdnCfg.repo) || defaultRepo;
          const title = encodeURIComponent(`[${UI.feedbackCategory}] ${(UI.feedbackBody || '反馈').slice(0, 36)}`);
          const body = encodeURIComponent(formatFeedbackMarkdown(curVer));
          const issueUrl = `https://github.com/${repoSlug}/issues/new?title=${title}&body=${body}`;
          try {
            const Win = (ownerDoc && ownerDoc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(issueUrl, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开反馈提交页（如有截图请在页面直接粘贴）✓';
          } catch (e) {
            UI.feedbackStatusMsg = '请访问：' + issueUrl;
          }
          renderMaster(true);
        };
      }
      const fbSend = mp.querySelector('[data-aw-fb-send]');
      if (fbSend && FEEDBACK_ENDPOINT) {
        fbSend.onclick = async ev => {
          ev.stopPropagation();
          UI.feedbackStatusMsg = '正在投递反馈...';
          renderMaster(true);
          try {
            const fd = new FormData();
            fd.append('category', UI.feedbackCategory);
            fd.append('message', formatFeedbackMarkdown(curVer));
            const ffn = (host && host.fetch) || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
            const r = ffn ? await ffn(FEEDBACK_ENDPOINT, { method: 'POST', body: fd }) : null;
            if (!isActiveContinuation()) return;
            UI.feedbackStatusMsg = r && r.ok ? '已成功投递至开发者反馈箱，感谢建议！' : '投递未成功，可点「复制规范报告」或前往 GitHub 提交';
          } catch (e) {
            if (!isActiveContinuation()) return;
            UI.feedbackStatusMsg = '网络异常，可点「复制规范报告」或前往 GitHub 提交';
          }
          if (isActiveContinuation()) renderMaster(true);
        };
      }
    }
    const pureBtn = mp.querySelector('[data-aw-pure-chassis]');
    if (pureBtn) pureBtn.onclick = () => {
      const p = patchSharedPrefs({ pureChassisMode: !pureChassis });
      if (p) { p.then(() => renderMaster(true)); return; }
      if (typeof opts.setPureChassisMode !== 'function') return;
      Promise.resolve(opts.setPureChassisMode(!pureChassis)).then(() => renderMaster(true));
    };
    mp.querySelectorAll('[data-aw-realism]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextMode = btn.getAttribute('data-aw-realism') === 'realism' ? 'realism' : 'atmosphere';
        UI.realismMode = nextMode;
        savePrefs();
        const p = patchSharedPrefs({ realismMode: nextMode });
        if (p) {
          p.then(() => { renderMaster(true); });
        } else if (typeof opts.setRealismMode === 'function') {
          Promise.resolve(opts.setRealismMode(nextMode)).then(() => { renderMaster(true); });
        } else {
          renderMaster(true);
        }
      };
    });
    const cbBtn = mp.querySelector('[data-aw-cbrief]');
    if (cbBtn) {
      cbBtn.onclick = ev => {
        ev.stopPropagation();
        const nextBrief = !cBrief;
        const p = patchSharedPrefs({ continentBrief: nextBrief });
        if (p) {
          p.then(() => { renderMaster(true); });
        } else if (typeof opts.setContinentBrief === 'function') {
          Promise.resolve(opts.setContinentBrief(nextBrief)).then(() => { renderMaster(true); });
        } else {
          renderMaster(true);
        }
      };
    }
    const applyBracketSpec = rawSpec => {
      const parsed = opts.api?.codex?.parseBracketPair?.(rawSpec);
      const fallback = String(rawSpec || '').match(/^(.+?)(?:\s*\|\s*|\s*)(.+)$/);
      const nextPair = parsed || (fallback ? { open: fallback[1], close: fallback[2], raw: `${fallback[1]}${fallback[2]}` } : { open: '《', close: '》', raw: '《》' });
      UI.weatherBracket = nextPair.raw;
      UI.bracketDraft = nextPair.raw;
      savePrefs();
      const p = patchSharedPrefs({ weatherBracket: nextPair.raw });
      if (p) {
        p.then(() => { renderMaster(true); });
      } else if (typeof opts.setWeatherBracket === 'function') {
        Promise.resolve(opts.setWeatherBracket(nextPair.raw)).then(() => { renderMaster(true); });
      } else {
        renderMaster(true);
      }
    };
    const srBriefBtn = mp.querySelector('[data-aw-srbrief]');
    if (srBriefBtn) {
      srBriefBtn.onclick = ev => {
        ev.stopPropagation();
        const nextSr = !srBrief;
        const p = patchSharedPrefs({ subRegionBrief: nextSr });
        if (p) {
          p.then(() => { renderMaster(true); });
        } else if (typeof opts.setSubRegionBrief === 'function') {
          Promise.resolve(opts.setSubRegionBrief(nextSr)).then(() => { renderMaster(true); });
        } else {
          renderMaster(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-float-fs]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const d = Number(btn.getAttribute('data-aw-float-fs')) || 0;
        UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round((UI.textFloatFontSize || 15) + d)));
        savePrefs();
        if (!patchSharedPrefs({ textFloatFontSize: UI.textFloatFontSize }) && typeof opts.onTextFloatFontSizeChanged === 'function') {
          opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        }
        renderMaster(true);
      };
    });
    const fsResetBtn = mp.querySelector('[data-aw-float-fs-reset]');
    if (fsResetBtn) {
      fsResetBtn.onclick = ev => {
        ev.stopPropagation();
        UI.textFloatFontSize = 15;
        savePrefs();
        if (!patchSharedPrefs({ textFloatFontSize: 15 }) && typeof opts.onTextFloatFontSizeChanged === 'function') {
          opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        }
        renderMaster(true);
      };
    }
    const hideSeenBtn = mp.querySelector('[data-aw-hideseen]');
    if (hideSeenBtn) {
      hideSeenBtn.onclick = ev => {
        ev.stopPropagation();
        const nextHide = !poolPolicy.hideSeenOnMap;
        const p = writeUiPoolPolicy({ hideSeenOnMap: nextHide });
        if (p) p.then(() => { renderAll(true); });
        else renderAll(true);
      };
    }
    mp.querySelectorAll('[data-aw-unlmode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-aw-unlmode') || 'downweight';
        const p = writeUiPoolPolicy({ unlockedMode: mode });
        if (p) p.then(() => { renderAll(true); });
        else renderAll(true);
      };
    });
    mp.querySelectorAll('[data-aw-bracket]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(btn.getAttribute('data-aw-bracket'));
      };
    });
    const brInput = mp.querySelector('[data-aw-bracket-input]');
    if (brInput) {
      brInput.onclick = ev => ev.stopPropagation();
      brInput.oninput = () => { UI.bracketDraft = brInput.value; };
      brInput.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          ev.stopPropagation();
          applyBracketSpec(brInput.value);
        }
      };
    }
    const brApply = mp.querySelector('[data-aw-bracket-apply]');
    if (brApply) {
      brApply.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(brInput ? brInput.value : UI.bracketDraft);
      };
    }
    mp.querySelectorAll('[data-aw-codex-shortcut]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const id = btn.getAttribute('data-aw-codex-shortcut');
        const key = id === 'floating' ? 'modCodexFloatingBall' : id === 'tavern' ? 'modCodexTavernPortal' : 'modCodexInputButton';
        UI[key] = !UI[key];
        if (id === 'floating') UI.codexFloatingExplicit = true;
        savePrefs();
        if (typeof getHudRegistry()?.syncHostCodexShortcuts === 'function') getHudRegistry().syncHostCodexShortcuts(c);
        if (typeof getHudRegistry()?.mountChatPortals === 'function') getHudRegistry().mountChatPortals(UI.hostDoc || ownerDoc);
        renderAll(true);
        renderMaster(true);
      };
    });
    const occultBtn = mp.querySelector('[data-aw-occult]');
    if (occultBtn) occultBtn.onclick = async ev => {
      ev.stopPropagation();
      occultBtn.disabled = true;
      try { await writeOccultSystemEnabled(store, opts, !occultEnabled); if (isActiveContinuation()) renderAll(true); }
      catch (e) { if (isActiveContinuation()) { UI.cdnStatusMsg = '神秘学开关更新失败：' + (e && e.message ? e.message : String(e)); renderMaster(true); } }
      finally { if (isActiveContinuation()) occultBtn.disabled = false; }
    };
    mp.querySelectorAll('[data-aw-frequency]').forEach(btn => {
      btn.onclick = async ev => {
        ev.stopPropagation();
        btn.disabled = true;
        try { await writeFrequencyConfig(store, opts, { preset: btn.getAttribute('data-aw-frequency') }); if (isActiveContinuation()) renderMaster(true); }
        catch (e) { if (isActiveContinuation()) { UI.cdnStatusMsg = '频率更新失败：' + (e && e.message ? e.message : String(e)); renderMaster(true); } }
        finally { if (isActiveContinuation()) btn.disabled = false; }
      };
    });
    const frequencyReset = mp.querySelector('[data-aw-frequency-reset]');
    if (frequencyReset) frequencyReset.onclick = async ev => {
      ev.stopPropagation(); frequencyReset.disabled = true;
      try { await writeFrequencyConfig(store, opts, { preset: 'balanced' }); if (isActiveContinuation()) renderMaster(true); }
      catch (e) { if (isActiveContinuation()) { UI.cdnStatusMsg = '频率重置失败：' + (e && e.message ? e.message : String(e)); renderMaster(true); } }
      finally { if (isActiveContinuation()) frequencyReset.disabled = false; }
    };

    const wakeDetails = mp.querySelector('[data-aw-wake-quota-details="1"]');
    if (wakeDetails) {
      wakeDetails.ontoggle = () => {
        UI.wakeQuotaDetailsOpen = Boolean(wakeDetails.open);
      };
    }

    const commitWakeQuotaPatch = async (patchObj, isReset = false) => {
      if (typeof store.setWakeQuotaConfig !== 'function' && typeof store.resetWakeQuotaConfig !== 'function') {
        UI.wakeQuotaStatusErr = true;
        UI.wakeQuotaStatusMsg = '保存失败：唤醒配额持久化接口不可用';
        renderMaster(true);
        return;
      }
      const latestQuota = readWakeQuotaConfig(store);
      const expectedRevision = Number.isInteger(latestQuota.revision) ? latestQuota.revision : (Number.isInteger(wakeQuota.revision) ? wakeQuota.revision : undefined);
      try {
        const res = isReset
          ? await store.resetWakeQuotaConfig({ expectedRevision })
          : await store.setWakeQuotaConfig(patchObj, { expectedRevision });
        if (!isActiveContinuation()) return;
        UI.wakeQuotaDraft = null;
        UI.wakeQuotaStatusErr = false;
        UI.wakeQuotaStatusMsg = isReset
          ? `已恢复默认配额（修订 #${res && res.revision != null ? res.revision : 0}）`
          : `配额已保存（修订 #${res && res.revision != null ? res.revision : 0}）`;
        renderAll(true);
        renderMaster(true);
      } catch (err) {
        if (!isActiveContinuation()) return;
        UI.wakeQuotaDraft = null;
        const code = err && err.code ? `[${err.code}] ` : '';
        UI.wakeQuotaStatusErr = true;
        UI.wakeQuotaStatusMsg = `保存失败：${code}${err && err.message ? err.message : String(err)}`;
        renderMaster(true);
      }
    };

    const readWakeInputsPatch = () => {
      const patch = {};
      mp.querySelectorAll('input[data-aw-wake-quota]').forEach(inp => {
        const k = inp.getAttribute('data-aw-wake-quota');
        if (!k) return;
        const draftVal = UI.wakeQuotaDraft && Object.prototype.hasOwnProperty.call(UI.wakeQuotaDraft, k)
          ? UI.wakeQuotaDraft[k]
          : inp.value;
        const rawVal = String(draftVal ?? '').trim();
        patch[k] = rawVal === '' ? NaN : Number(rawVal);
      });
      const aliasBtn = mp.querySelector('button[data-aw-wake-quota="greenLightAllowAliases"]');
      if (aliasBtn) {
        patch.greenLightAllowAliases = aliasBtn.getAttribute('data-aw-wake-quota-bool') === '1';
      }
      return patch;
    };

    mp.querySelectorAll('input[data-aw-wake-quota]').forEach(inp => {
      inp.onclick = ev => ev.stopPropagation();
      inp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = inp.getAttribute('data-aw-wake-quota');
        if (!k) return;
        if (!UI.wakeQuotaDraft || typeof UI.wakeQuotaDraft !== 'object') UI.wakeQuotaDraft = {};
        UI.wakeQuotaDraft[k] = inp.value;
      };
      inp.onkeydown = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (ev && ev.key === 'Enter') {
          if (ev.preventDefault) ev.preventDefault();
          commitWakeQuotaPatch(readWakeInputsPatch(), false);
        }
      };
    });

    const aliasToggleBtn = mp.querySelector('button[data-aw-wake-quota="greenLightAllowAliases"]');
    if (aliasToggleBtn) {
      aliasToggleBtn.onclick = ev => {
        ev.stopPropagation();
        const curBool = aliasToggleBtn.getAttribute('data-aw-wake-quota-bool') === '1';
        commitWakeQuotaPatch({ greenLightAllowAliases: !curBool }, false);
      };
    }

    const wakeSaveBtn = mp.querySelector('[data-aw-wake-quota-save="1"]');
    if (wakeSaveBtn) {
      wakeSaveBtn.onclick = ev => {
        ev.stopPropagation();
        commitWakeQuotaPatch(readWakeInputsPatch(), false);
      };
    }

    const wakeResetBtn = mp.querySelector('[data-aw-wake-quota-reset="1"]');
    if (wakeResetBtn) {
      wakeResetBtn.onclick = ev => {
        ev.stopPropagation();
        commitWakeQuotaPatch({}, true);
      };
    }

    const debugAuditDetails = mp.querySelector('[data-aw-debug-audit-details="1"]');
    if (debugAuditDetails) {
      debugAuditDetails.ontoggle = () => {
        UI.debugAuditDetailsOpen = Boolean(debugAuditDetails.open);
      };
    }

    const debugPayloadsDetails = mp.querySelector('[data-aw-debug-sec="payloads"]');
    if (debugPayloadsDetails) {
      debugPayloadsDetails.ontoggle = () => {
        UI.debugPayloadsOpen = Boolean(debugPayloadsDetails.open);
      };
    }

    const debugToggleBtn = mp.querySelector('[data-aw-debug-injection-toggle="1"]');
    if (debugToggleBtn) {
      debugToggleBtn.onclick = async ev => {
        ev.stopPropagation();
        debugToggleBtn.disabled = true;
        const next = !debugLogEnabled;
        try {
          if (typeof store.patchPrefs === 'function') {
            await store.patchPrefs({ debugInjectionLog: next });
          }
          if (isActiveContinuation()) renderMaster(true);
        } catch (err) {
          if (!isActiveContinuation()) return;
          UI.debugCopyStatusMsg = `开关保存失败：${err && err.message ? err.message : String(err)}`;
          renderMaster(true);
        } finally {
          if (isActiveContinuation()) debugToggleBtn.disabled = false;
        }
      };
    }

    const debugCopyBtn = mp.querySelector('[data-aw-debug-copy-report="1"]');
    if (debugCopyBtn) {
      debugCopyBtn.onclick = async ev => {
        ev.stopPropagation();
        const latestRep = readLastTurnDebugReport(store, opts);
        if (!latestRep) {
          UI.debugCopyStatusMsg = '当前尚无本轮调试报告可复制';
          renderMaster(true);
          return;
        }
        const jsonText = JSON.stringify(latestRep, null, 2);
        UI._lastCopiedDebugReportJson = jsonText;
        try {
          const nav = (ownerDoc && ownerDoc.defaultView && ownerDoc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
            await nav.clipboard.writeText(jsonText);
            if (!isActiveContinuation()) return;
            UI.debugCopyStatusMsg = `已复制本轮调试报告（修订 #${latestRep.revision ?? 0} · 楼层 #${latestRep.floor ?? '-'}）`;
          } else {
            UI.debugCopyStatusMsg = `已生成本轮调试报告快照（修订 #${latestRep.revision ?? 0}）`;
          }
        } catch (e) {
          if (!isActiveContinuation()) return;
          UI.debugCopyStatusMsg = `已生成本轮调试报告快照（修订 #${latestRep.revision ?? 0}）`;
        }
        if (isActiveContinuation()) renderMaster(true);
      };
    }
    mp.querySelectorAll('[data-aw-mod]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const k = btn.getAttribute('data-aw-mod');
        if (k === 'weather' || k === 'creature' || k === 'plant' || k === 'phenology' || k === 'material' || k === 'book') {
          btn.disabled = true;
          const domain = k;
          const curOn = moduleState[domain] === true;
          const next = !curOn;
          const setDomainP = typeof opts.api?.pool?.setDomainEnabled === 'function'
            ? opts.api.pool.setDomainEnabled(domain, next)
            : (domain === 'creature' && typeof opts.setCreatureEnabled === 'function' ? opts.setCreatureEnabled(next) : null);
          Promise.resolve(setDomainP).then(() => {
            if (!isActiveContinuation()) return;
            if (c.pageRegistry && typeof c.pageRegistry.syncActiveShell === 'function') {
              c.pageRegistry.syncActiveShell(false);
            }
            renderAll(true);
          }).catch(() => {}).finally(() => {
            if (isActiveContinuation()) btn.disabled = false;
          });
          return;
        }
        if (k === 'map') {
          UI.modMapView = !UI.modMapView;
          if (!UI.modMapView) {
            UI.forecastMode = false;
            UI.selectedRegionId = null;
            UI.settingsOpen = false;
          }
        } else if (k === 'text') {
          UI.modTextFloat = !UI.modTextFloat;
        } else if (k === 'memo') {
          UI.modMemoBook = !UI.modMemoBook;
          UI.memoExplicit = true;
        } else if (k === 'memoAuto') {
          UI.modMemoAutoCollect = !UI.modMemoAutoCollect;
        } else if (k === 'floating' || k === 'tavern' || k === 'input') {
          const key = k === 'floating' ? 'modCodexFloatingBall' : k === 'tavern' ? 'modCodexTavernPortal' : 'modCodexInputButton';
          UI[key] = !UI[key];
          if (k === 'floating') UI.codexFloatingExplicit = true;
          savePrefs();
          renderAll(true);
          return;
        }
        savePrefs();
        const modPatch = {
          modMapView: UI.modMapView,
          modTextFloat: UI.modTextFloat,
          modMemoBook: UI.modMemoBook,
          modMemoAutoCollect: UI.modMemoAutoCollect
        };
        if (!patchSharedPrefs(modPatch) && typeof opts.onModulePrefsChanged === 'function') {
          opts.onModulePrefsChanged(modPatch);
        }
        renderAll(true);
      };
    });
  }

  function renderMaster(forceRebuild) {
    if (!destroyed && activeShell) renderMasterPage(activeShell, forceRebuild);
  }

  function destroyMaster() {
    if (destroyed) return;
    destroyed = true;
    activeShell = null;
    _silentCheckPending = null;
    if (typeof _storeUnsubscribe === 'function') { try { _storeUnsubscribe(); } catch (e) { /* ignore */ } }
    _storeUnsubscribe = null;
  }
  return {
    id: 'master', label: '总控', order: 90, alignEnd: true,
    resolveStudioDomain: (_pageState, liveCtx) => (liveCtx?.devStudio?.resolveStudioTargetDomain?.(liveCtx?.UI?.devActiveDomain) || 'weather'),
    hasRedDot: () => !destroyed && Boolean(readVersionState().showRedDot),
    initialState: () => ({}),
    render(liveCtx, shell) { if (destroyed) return; activeShell = shell; renderMasterPage(shell, true); },
    triggerSilentVersionCheck,
    destroy: destroyMaster,
    dispose: destroyMaster
  };
}

module.exports = { createMasterControlCodexPage };
