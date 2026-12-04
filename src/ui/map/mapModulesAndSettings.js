// Map HUD toolbar, modules master popover (with v1.6.2 version health card, red-dot alerts,
// collapsible token disclosure, horizontal/vertical toolbar switch, custom HUD applets),
// and view settings popover.

const { esc, num, setClassFlag } = require('../host/domUtils');
const { bindCornerResizeGrip } = require('../host/gestureKit');
const { createTokenStatsHelper } = require('../units/tokenStatsUnit');
const { renderWeatherIcon } = require('../../icons');
const { parseBracketPair } = require('../../loreScanner');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, evaluateUpdateState } = require('../../versioning');

function createMapModulesAndSettings(ctx) {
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
    parseBracketPair,
    pageRegistry: c.pageRegistry
  });

  function patchSharedPrefs(partial) {
    const fn = getOpts().api?.store?.patchPrefs;
    return typeof fn === 'function' ? Promise.resolve(fn(partial)) : null;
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
  function renderAll(force) { if (typeof c.renderAll === 'function') c.renderAll(force); }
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
  function makeGripCtx() {
    return {
      UI: getUI(),
      host: getHost(),
      savePrefs,
      applyCardSizing
    };
  }
  function cornerGripHtml(target, title) {
    if (typeof c.cornerGripHtml === 'function') return c.cornerGripHtml(target, title, 'aw-pop-foot');
    return `<div class="aw-pop-foot"><span class="aw-resize-grip" data-aw-resize="${esc(target)}" title="${esc(title || '自由拖角调整宽高 · 双击还原默认')}">↙</span><span class="aw-pop-foot-hint">拖角缩放 · 双击还原</span></div>`;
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
    return evaluateUpdateState({
      scriptVersion: opts.scriptVersion || SCRIPT_VERSION,
      worldbookVersion: opts.worldbookVersion || WORLDBOOK_VERSION
    });
  }

  let _silentCheckAt = 0;
  function triggerSilentVersionCheck(force) {
    const opts = getOpts();
    const checkFn = (opts.api && opts.api.cdn && typeof opts.api.cdn.checkUpdates === 'function')
      ? opts.api.cdn.checkUpdates
      : (typeof opts.checkVersionUpdates === 'function' ? opts.checkVersionUpdates : null);
    if (!checkFn) return;
    const now = Date.now();
    if (!force && now - _silentCheckAt < 15000) return;
    _silentCheckAt = now;
    Promise.resolve(checkFn(Boolean(force))).then(() => {
      const UI = getUI();
      renderToolbar(true);
      if (UI.modulesOpen) renderModulesPop(true);
    }).catch(() => {});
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

  function renderModulesPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const host = getHost();
    const mp = UI.modulesPop;
    if (!mp) return;
    if (!UI.modulesOpen && !editingTarget('modules')) {
      mp.style.display = 'none';
      return;
    }
    mp.style.display = 'flex';
    applyCardSizing();

    const defaultRepo = String(opts.defaultCdnRepo || DEFAULT_GH_REPO);
    const cdnCfg = opts.api?.cdn?.getConfig
      ? opts.api.cdn.getConfig()
      : (typeof opts.getCdnConfig === 'function'
        ? opts.getCdnConfig()
        : { enabled: false, repo: defaultRepo, targetVersion: opts.scriptVersion || SCRIPT_VERSION, activeVersion: opts.scriptVersion || SCRIPT_VERSION });
    const curVer = String(opts.scriptVersion || (cdnCfg && cdnCfg.activeVersion) || SCRIPT_VERSION);
    const verState = readVersionState();
    const tokenInfo = tokenStatsHelper.computeCurrentTokenStats();
    const { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled } = tokenInfo;
    const poolPolicy = readUiPoolPolicy();
    const store = opts.api?.store || {};
    const occultEnabled = typeof store.getOccultSystemEnabled === 'function' ? store.getOccultSystemEnabled() !== false : null;
    const frequency = typeof store.getTriggerFrequencyConfig === 'function' ? store.getTriggerFrequencyConfig() : null;
    const domainEnabled = id => typeof opts.api?.pool?.isDomainEnabled === 'function' ? opts.api.pool.isDomainEnabled(id) : null;
    const moduleState = { phenomenon: domainEnabled('phenology'), material: domainEnabled('material') };
    const shortcutState = {
      floating: UI.modCodexFloatingBall === true, tavern: UI.modCodexTavernPortal === true,
      input: UI.modCodexInputButton === true
    };
    const tokenOpen = Boolean(UI.tokenStatsOpen || UI.modTokenDetailsOpen);
    const wbRep = verState.wbReport || {};
    const verSig = `${verState.showRedDot}|${wbRep.status}|${wbRep.installedWorldbookLabel}|${verState.latestFrontend ? verState.latestFrontend.raw : ''}|${verState.compatibleFrontend ? verState.compatibleFrontend.raw : ''}|${verState.checkedAt}|${verState.remoteError}`;
    const key = `${UI.modMapView}|${UI.modTextFloat}|${UI.textFloatFontSize}|${UI.modMemoBook}|${UI.modMemoAutoCollect}|${rMode}|${cBrief}|${srBrief}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${bPair.raw}|${UI.bracketDraft}|${UI.memoWidthPct}|${UI.memoHeightPct}|${tokenOpen}|${UI.toolbarOrientation}|${cdnCfg.enabled}|${cdnCfg.repo}|${cdnCfg.targetVersion}|${UI.cdnStatusMsg}|${verSig}|${UI.feedbackOpen}|${UI.feedbackCategory}|${UI.feedbackStatusMsg}|${creatureEnabled}|${pureChassis}|${occultEnabled}|${frequency ? frequency.preset : ''}|${moduleState.phenomenon}|${moduleState.material}|${shortcutState.floating}|${shortcutState.tavern}|${shortcutState.input}`;
    const tokenSig = JSON.stringify([tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled, tokenInfo.extraItems]);
    const tokenHtml = tokenStatsHelper.buildCollapsibleTokenStatsHtml(tokenInfo, tokenOpen, 'data-aw-mod-token-stats="1"');

    if (!forceRebuild && mp._awKey === key) {
      if (mp._awTokenSig !== tokenSig) {
        mp._awTokenSig = tokenSig;
        const statsEl = mp.querySelector('[data-aw-token-details], [data-aw-token-stats]');
        if (statsEl) {
          const wasOpen = Boolean(statsEl.open);
          UI.tokenStatsOpen = wasOpen;
          UI.modTokenDetailsOpen = wasOpen;
          statsEl.outerHTML = tokenStatsHelper.buildCollapsibleTokenStatsHtml(tokenInfo, wasOpen, 'data-aw-mod-token-stats="1"');
          tokenStatsHelper.bindTokenStatsToggle(mp, open => {
            UI.tokenStatsOpen = open;
            UI.modTokenDetailsOpen = open;
            savePrefs();
          });
        }
      }
      return;
    }
    mp._awKey = key;
    mp._awTokenSig = tokenSig;

    const rows = [
      ['map', '地图天象预报', '大区气象、子区实况、星穹共鸣与三日预报', UI.modMapView],
      ['text', '正文天象浮窗', '正文专有天象词条高亮与随文解释浮窗', UI.modTextFloat],
      ['memo', '手账本', '默认关闭；开启后从酒馆魔棒菜单打开（已写内容永久保留）', UI.modMemoBook]
    ];
    if (hasCreature && (opts.api?.pool?.setDomainEnabled || typeof opts.setCreatureEnabled === 'function')) {
      rows.push(['creature', '生物生态 Demo', '启用生物随机池、尾部注入与正文生物词条浮窗', creatureEnabled]);
    }
    if (typeof opts.api?.pool?.setDomainEnabled === 'function') {
      rows.push(['phenomenon', '物候现象', '当前后端将 phenology 设为核心常开域，未提供可关闭 API', null]);
      rows.push(['material', '植物与材料', '控制植物材料随机池与世界材料叙事', moduleState.material]);
    }

    let html = `<div class="aw-card-head"><span style="font-weight:800;font-size:12px">阿斯塔利亚 <span class="aw-tag-pill">运行 v${esc(curVer)}</span></span><button type="button" class="aw-close-btn" data-aw-mod-close="1">×</button></div>`;
    html += tokenHtml;
    rows.forEach(([id, title, desc, on]) => {
      const fsCtrlHtml = id === 'text'
        ? `<div style="display:flex;align-items:center;gap:5px;margin-top:4px;font-size:10px;color:var(--theme-text-secondary,#5c4935)">
            <span>浮窗字号</span>
            <button type="button" class="aw-mini-step" data-aw-float-fs="-1" title="减小浮窗字号">-</button>
            <button type="button" class="aw-chip" data-aw-float-fs-reset="1" title="点击恢复默认 15px" style="padding:1px 6px">${UI.textFloatFontSize}px</button>
            <button type="button" class="aw-mini-step" data-aw-float-fs="+1" title="增大浮窗字号">+</button>
          </div>`
        : '';
      html += `<div class="aw-mod-row">
        <div class="aw-mod-info"><span class="aw-mod-name">${esc(title)}</span><span class="aw-mod-desc">${esc(desc)}</span>${fsCtrlHtml}</div>
        <button type="button" class="aw-mod-toggle ${on ? 'aw-mod-toggle--on' : ''}" data-aw-mod="${id}" ${on == null ? 'disabled title="当前后端接口不可用"' : ''}>${on == null ? '不可关闭' : (on ? '已开启' : '已关闭')}</button>
      </div>`;
    });

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">神秘学系统</span><span class="aw-mod-desc">控制神秘学专属条目与相关叙事；宿主世界书同步结果以实际方法回传为准。</span></span>
        ${occultEnabled == null ? '<span class="aw-chip">接口不可用</span>' : `<button type="button" class="aw-mod-toggle ${occultEnabled ? 'aw-mod-toggle--on' : ''}" data-aw-occult="1">${occultEnabled ? '已开启' : '已关闭'}</button>`}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="aw-mod-name">触发频率</span>
        ${frequency ? `<span style="display:inline-flex;gap:4px;flex-wrap:wrap">
          ${[['restrained', '0.5× 克制'], ['balanced', '1× 均衡'], ['rich', '1.35× 丰富'], ['dense', '1.8× 密集']].map(([id, label]) => `<button type="button" class="aw-chip ${frequency.preset === id ? 'aw-chip--on' : ''}" data-aw-frequency="${id}">${label}</button>`).join('')}
          <button type="button" class="aw-chip" data-aw-frequency-reset="1">恢复均衡</button>
        </span><span class="aw-mod-desc">当前：${esc(frequency.preset || 'custom')}</span>` : '<span class="aw-chip">接口不可用</span>'}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">可选图鉴快捷入口</span><span class="aw-mod-desc">默认全部关闭，保留工具栏原有图鉴入口。</span></span>
      </div>
      ${[['floating', '图鉴浮球'], ['tavern', '酒馆魔棒图鉴项'], ['input', '输入框上方图鉴按钮']].map(([id, label]) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><span class="aw-mod-name">${label}</span><button type="button" class="aw-mod-toggle ${shortcutState[id] ? 'aw-mod-toggle--on' : ''}" data-aw-codex-shortcut="${id}">${shortcutState[id] ? '已开启' : '已关闭'}</button></div>`).join('')}
    </div>`;

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带本大区子区实况</span>
        <button type="button" class="aw-mod-toggle ${srBrief ? 'aw-mod-toggle--on' : ''}" data-aw-srbrief="1">${srBrief ? '已开启' : '已关闭'}</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带全大陆14区简况</span>
        <button type="button" class="aw-mod-toggle ${cBrief ? 'aw-mod-toggle--on' : ''}" data-aw-cbrief="1">${cBrief ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row">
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
    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">纯底盘推演（自由留白）</span><span class="aw-mod-desc">开启后停用预设图鉴抽卡，只给 AI 基本天色、气候和环境感受，剧情怎么演由你决定。</span></span>
        <button type="button" class="aw-mod-toggle ${pureChassis ? 'aw-mod-toggle--on' : ''}" data-aw-pure-chassis="1">${pureChassis ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <details class="aw-mod-details">
        <summary>高级偏好（随机池避让 / 演算强度 / 识别框 / 手账参数）</summary>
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
          <div style="display:flex;flex-direction:column;gap:4px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
              <span class="aw-mod-name">正文天象识别框</span>
              <span style="font-size:10px;opacity:0.82">当前：<b>${esc(bPair.open)}天象名${esc(bPair.close)}</b></span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              ${bracketPresets.map(([val, lbl]) => `<button type="button" class="aw-chip ${bPair.raw === val ? 'aw-chip--on' : ''}" data-aw-bracket="${esc(val)}">${esc(lbl)}</button>`).join('')}
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
              <input type="text" class="aw-codex-search" style="flex:1;min-width:92px;padding:2px 6px;font-size:10.5px" data-aw-bracket-input="1" value="${esc(UI.bracketDraft || bPair.raw)}" placeholder="自定义成对框如 〔〕">
              <button type="button" class="aw-chip" data-aw-bracket-apply="1">应用自定义</button>
            </div>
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
    </div>`;

    const wbBadgeCls = wbRep.status === 'matched'
      ? 'aw-ver-badge--ok'
      : (wbRep.status === 'wb_outdated' || wbRep.status === 'script_outdated' ? 'aw-ver-badge--warn' : 'aw-ver-badge--err');
    const wbBadgeTxt = wbRep.status === 'matched' ? `✓ ${wbRep.statusLabel}` : (wbRep.statusLabel || '未知');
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

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px;margin-top:2px">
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
        <div class="aw-ver-row" style="opacity:0.86;font-size:10px">
          <span>${esc(verState.scriptLine)} ｜ 配套世界书：${esc(verState.worldbookTag)}</span>
          ${latestSwitchTarget ? `<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-quick="${esc(latestSwitchTarget.ver)}">${esc(latestSwitchTarget.label)}</button>` : ''}
        </div>
        ${wbRep.detailMessage ? `<div class="aw-ver-hint">${esc(wbRep.detailMessage)}</div>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
        <label style="font-size:10px;opacity:0.8">目标版本</label>
        <input type="text" class="aw-codex-search" style="width:76px;flex:0 0 auto;padding:2px 6px;font-size:10.5px" data-aw-cdn-ver="1" value="${esc(cdnCfg.targetVersion || curVer)}" placeholder="${esc(curVer)}">
        <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-apply="1">拉取更新</button>
        <button type="button" class="aw-mod-toggle" data-aw-cdn-local="1">${cdnCfg.enabled ? '切回本地' : '当前:内置'}</button>
      </div>
      <details style="font-size:10px;opacity:0.78">
        <summary style="cursor:pointer;user-select:none">官方源：${esc(cdnCfg.repo || defaultRepo)}（展开可改） · 当前内核 v${esc(curVer)}</summary>
        <div style="display:flex;gap:4px;margin-top:4px">
          <input type="text" class="aw-codex-search" style="flex:1;min-width:0;padding:2px 6px;font-size:10px" data-aw-cdn-repo="1" value="${esc(cdnCfg.repo || defaultRepo)}" placeholder="用户名/仓库名">
          <button type="button" class="aw-chip" data-aw-cdn-resetrepo="1">恢复官方源</button>
        </div>
      </details>
      <div class="aw-mod-desc" data-aw-cdn-status="1">${esc(UI.cdnStatusMsg || '输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（支持 GitHub/jsDelivr 自动查新与 5 分钟缓存冷却）；当前 v' + curVer)}</div>
    </div>`;

    const fbCats = [
      ['bug', '使用 Bug'],
      ['opt', '优化建议'],
      ['idea', '天象灵感'],
      ['auth', '授权联系'],
      ['other', '其他反馈']
    ].map(([id, lbl]) => `<button type="button" class="aw-chip ${UI.feedbackCategory === id ? 'aw-chip--on' : ''}" data-aw-fb-cat="${id}">${lbl}</button>`).join('');

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <button type="button" class="aw-cands-toggle" data-aw-fb-toggle="1">
        <span class="aw-mod-name">问题反馈与交流窗口</span>
        <span style="font-size:10px;opacity:0.75">${UI.feedbackOpen ? '收起 ▾' : '展开 ▸'}</span>
      </button>
      ${UI.feedbackOpen ? `<div class="aw-fb-box" data-aw-fb-panel="1">
        <div style="display:flex;gap:4px;flex-wrap:wrap">${fbCats}</div>
        <textarea class="aw-fb-ta" data-aw-fb-body="1" placeholder="【必填】描述遇到的问题、优化建议、天象灵感投稿或授权联系说明…">${esc(UI.feedbackBody)}</textarea>
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-expect="1" value="${esc(UI.feedbackExpect)}" placeholder="期待修复后效果 / 灵感补充设定（选填）">
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-contact="1" value="${esc(UI.feedbackContact)}" placeholder="你的称呼 / Discord 或 QQ 备注（选填）">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-dc="1">前往作者 Discord</button>
          ${FEEDBACK_ENDPOINT ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-send="1">直达投递</button>' : ''}
          <button type="button" class="aw-mod-toggle" data-aw-fb-copy="1">复制规范报告</button>
          <button type="button" class="aw-mod-toggle" data-aw-fb-gh="1">提交到 GitHub</button>
        </div>
        ${UI.feedbackStatusMsg ? `<div class="aw-mod-desc" style="color:var(--theme-primary-bg, #8b3a2b)">${esc(UI.feedbackStatusMsg)}</div>` : ''}
        <div class="aw-mod-desc" style="font-size:9.5px;opacity:0.78">提示：填写上方内容后点「复制规范报告」，直达作者 Discord 或 GitHub 主页粘贴并附上截图发送即可；恶意辱骂将直接屏蔽。</div>
      </div>` : ''}
    </div>`;

    html += '<div class="aw-note-muted" style="margin-top:6px;padding-top:5px;border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);font-size:10px">✦ 底层天气演算、&lt;weather_current&gt; 注入与 &lt;tp&gt; 同步永久静默运行，不受界面开关影响。</div>';
    mp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('modules', '自由拖角调整宽高 · 双击还原默认')}`;

    tokenStatsHelper.bindTokenStatsToggle(mp, open => {
      UI.tokenStatsOpen = open;
      UI.modTokenDetailsOpen = open;
      savePrefs();
    });

    const modResizeGrip = mp.querySelector('[data-aw-resize="modules"]');
    bindCornerResizeGrip(makeGripCtx(), modResizeGrip, mp, {
      hudKey: 'modules',
      wKey: 'modulesWidth',
      hKey: 'modulesMaxHeightPct',
      heightMode: 'pct',
      unit: 'pct',
      getW: () => num(UI.modulesWidth, 304),
      setW: v => { UI.modulesWidth = v; },
      getH: () => num(UI.modulesMaxHeightPct, 58),
      setH: v => { UI.modulesMaxHeightPct = v; },
      minW: 240, maxW: 560, minH: 28, maxH: 94,
      resetW: 304, resetH: 58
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
    if (editLayout) editLayout.onclick = startHudEdit;
    const resetWindows = mp.querySelector('[data-aw-window-reset]');
    if (resetWindows) resetWindows.onclick = resetHudLayout;

    const closeBtn = mp.querySelector('[data-aw-mod-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.modulesOpen = false;
        renderToolbar(true);
        renderModulesPop(true);
      };
    }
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
        renderModulesPop(true);
      };
    }
    if (mbHInp) {
      mbHInp.onclick = ev => ev.stopPropagation();
      mbHInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoHeightPct = Math.max(40, Math.min(94, Math.round(Number(mbHInp.value) || 62)));
        savePrefs();
        if (!patchSharedPrefs({ memoHeightPct: UI.memoHeightPct }) && typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }
    if (mbReset) {
      mbReset.onclick = ev => {
        ev.stopPropagation();
        UI.memoWidthPct = 0;
        UI.memoHeightPct = 0;
        savePrefs();
        if (!patchSharedPrefs({ memoWidthPct: 0, memoHeightPct: 0 }) && typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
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
          renderModulesPop(true);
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
        renderModulesPop(true);
      };
    }
    const verCheckBtn = mp.querySelector('[data-aw-ver-check]');
    if (verCheckBtn) {
      verCheckBtn.onclick = async ev => {
        ev.stopPropagation();
        UI.cdnStatusMsg = '正在检查 GitHub / jsDelivr 最新版本...';
        renderModulesPop(true);
        if (checkUpdatesFn) {
          try {
            const st = await checkUpdatesFn(true);
            UI.cdnStatusMsg = st && st.remoteOk
              ? `检查完成（${st.remoteSource === 'jsdelivr' ? 'jsDelivr' : 'GitHub'}）：最新前端 ${st.latestFrontend ? st.latestFrontend.tag : 'v' + curVer}，最新世界书 ${st.latestWorldbook ? st.latestWorldbook.tag : verState.worldbookTag}`
              : `版本检查未连接（${(st && st.remoteError) || '请检查网络'}），已保留本地世界书检测`;
          } catch (e) {
            UI.cdnStatusMsg = '版本检查失败：' + (e && e.message ? e.message : '网络异常');
          }
          renderToolbar(true);
          renderModulesPop(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-cdn-quick]').forEach(qBtn => {
      qBtn.onclick = async ev => {
        ev.stopPropagation();
        const ver = String(qBtn.getAttribute('data-aw-cdn-quick') || '').trim();
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        if (!ver) return;
        UI.cdnStatusMsg = `正在从 jsDelivr 热切换至 v${ver}...`;
        renderModulesPop(true);
        if (applyUpdateFn) {
          try {
            const res = await applyUpdateFn({ enabled: true, repo, targetVersion: ver });
            UI.cdnStatusMsg = (res && res.message) ? res.message : `已切换至 v${ver}`;
          } catch (e) {
            UI.cdnStatusMsg = '切换失败：' + (e && e.message ? e.message : '网络或版本号有误');
          }
          renderModulesPop(true);
        }
      };
    });
    const applyCdnBtn = mp.querySelector('[data-aw-cdn-apply]');
    if (applyCdnBtn) {
      applyCdnBtn.onclick = async ev => {
        ev.stopPropagation();
        const ver = verInp ? String(verInp.value || '').trim() : curVer;
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        UI.cdnStatusMsg = `正在从 jsDelivr 拉取 ${ver || curVer}...`;
        renderModulesPop(true);
        if (applyUpdateFn) {
          try {
            const res = await applyUpdateFn({ enabled: true, repo, targetVersion: ver || curVer });
            UI.cdnStatusMsg = (res && res.message) ? res.message : '已完成热更新检查';
          } catch (e) {
            UI.cdnStatusMsg = '拉取失败：' + (e && e.message ? e.message : '网络或版本号有误');
          }
          renderModulesPop(true);
        }
      };
    }
    const localCdnBtn = mp.querySelector('[data-aw-cdn-local]');
    if (localCdnBtn) {
      localCdnBtn.onclick = ev => {
        ev.stopPropagation();
        if (disableUpdateFn) disableUpdateFn();
        UI.cdnStatusMsg = '已切回本地内置脚本（刷新后不再联网检测）';
        renderModulesPop(true);
      };
    }
    const fbToggle = mp.querySelector('[data-aw-fb-toggle]');
    if (fbToggle) {
      fbToggle.onclick = ev => {
        ev.stopPropagation();
        UI.feedbackOpen = !UI.feedbackOpen;
        renderModulesPop(true);
      };
    }
    if (UI.feedbackOpen) {
      mp.querySelectorAll('[data-aw-fb-cat]').forEach(cb => {
        cb.onclick = ev => {
          ev.stopPropagation();
          UI.feedbackCategory = cb.getAttribute('data-aw-fb-cat') || 'bug';
          renderModulesPop(true);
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
            const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(md);
              UI.feedbackStatusMsg = '已复制规范反馈模板，可直接粘贴发给作者 ✓';
            } else {
              UI.feedbackStatusMsg = '已生成规范文本：请在开发工具或文本区复制';
            }
          } catch (e) {
            UI.feedbackStatusMsg = '请手动复制内容';
          }
          renderModulesPop(true);
        };
      }
      const fbDc = mp.querySelector('[data-aw-fb-dc]');
      if (fbDc) {
        fbDc.onclick = ev => {
          ev.stopPropagation();
          try {
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(AUTHOR_DISCORD_URL, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开作者 Discord 页面（可点击「复制规范报告」粘贴发送）';
          } catch (e) {
            UI.feedbackStatusMsg = '请前往 Discord：' + AUTHOR_DISCORD_URL;
          }
          renderModulesPop(true);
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
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(issueUrl, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开反馈提交页（如有截图请在页面直接粘贴）✓';
          } catch (e) {
            UI.feedbackStatusMsg = '请访问：' + issueUrl;
          }
          renderModulesPop(true);
        };
      }
      const fbSend = mp.querySelector('[data-aw-fb-send]');
      if (fbSend && FEEDBACK_ENDPOINT) {
        fbSend.onclick = async ev => {
          ev.stopPropagation();
          UI.feedbackStatusMsg = '正在投递反馈...';
          renderModulesPop(true);
          try {
            const fd = new FormData();
            fd.append('category', UI.feedbackCategory);
            fd.append('message', formatFeedbackMarkdown(curVer));
            const ffn = (host && host.fetch) || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
            const r = ffn ? await ffn(FEEDBACK_ENDPOINT, { method: 'POST', body: fd }) : null;
            UI.feedbackStatusMsg = r && r.ok ? '已成功投递至开发者反馈箱，感谢建议！' : '投递未成功，可点「复制规范报告」或前往 GitHub 提交';
          } catch (e) {
            UI.feedbackStatusMsg = '网络异常，可点「复制规范报告」或前往 GitHub 提交';
          }
          renderModulesPop(true);
        };
      }
    }
    const pureBtn = mp.querySelector('[data-aw-pure-chassis]');
    if (pureBtn) pureBtn.onclick = () => {
      const p = patchSharedPrefs({ pureChassisMode: !pureChassis });
      if (p) { p.then(() => renderModulesPop(true)); return; }
      if (typeof opts.setPureChassisMode !== 'function') return;
      Promise.resolve(opts.setPureChassisMode(!pureChassis)).then(() => renderModulesPop(true));
    };
    mp.querySelectorAll('[data-aw-realism]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextMode = btn.getAttribute('data-aw-realism') === 'realism' ? 'realism' : 'atmosphere';
        UI.realismMode = nextMode;
        savePrefs();
        const p = patchSharedPrefs({ realismMode: nextMode });
        if (p) {
          p.then(() => { renderModulesPop(true); });
        } else if (typeof opts.setRealismMode === 'function') {
          Promise.resolve(opts.setRealismMode(nextMode)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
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
          p.then(() => { renderModulesPop(true); });
        } else if (typeof opts.setContinentBrief === 'function') {
          Promise.resolve(opts.setContinentBrief(nextBrief)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    }
    const applyBracketSpec = rawSpec => {
      const nextPair = parseBracketPair(rawSpec);
      UI.weatherBracket = nextPair.raw;
      UI.bracketDraft = nextPair.raw;
      savePrefs();
      const p = patchSharedPrefs({ weatherBracket: nextPair.raw });
      if (p) {
        p.then(() => { renderModulesPop(true); });
      } else if (typeof opts.setWeatherBracket === 'function') {
        Promise.resolve(opts.setWeatherBracket(nextPair.raw)).then(() => { renderModulesPop(true); });
      } else {
        renderModulesPop(true);
      }
    };
    const srBriefBtn = mp.querySelector('[data-aw-srbrief]');
    if (srBriefBtn) {
      srBriefBtn.onclick = ev => {
        ev.stopPropagation();
        const nextSr = !srBrief;
        const p = patchSharedPrefs({ subRegionBrief: nextSr });
        if (p) {
          p.then(() => { renderModulesPop(true); });
        } else if (typeof opts.setSubRegionBrief === 'function') {
          Promise.resolve(opts.setSubRegionBrief(nextSr)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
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
        renderModulesPop(true);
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
        renderModulesPop(true);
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
        savePrefs();
        if (typeof getHudRegistry()?.mountChatPortals === 'function') getHudRegistry().mountChatPortals(UI.doc);
        renderAll(true);
      };
    });
    const occultBtn = mp.querySelector('[data-aw-occult]');
    if (occultBtn) occultBtn.onclick = async ev => {
      ev.stopPropagation();
      occultBtn.disabled = true;
      try { await store.setOccultSystemEnabled(!occultEnabled); renderAll(true); }
      catch (e) { UI.cdnStatusMsg = '神秘学开关更新失败：' + (e && e.message ? e.message : String(e)); renderModulesPop(true); }
      finally { occultBtn.disabled = false; }
    };
    mp.querySelectorAll('[data-aw-frequency]').forEach(btn => {
      btn.onclick = async ev => {
        ev.stopPropagation();
        btn.disabled = true;
        try { await store.setTriggerFrequencyConfig({ preset: btn.getAttribute('data-aw-frequency') }); renderModulesPop(true); }
        catch (e) { UI.cdnStatusMsg = '频率更新失败：' + (e && e.message ? e.message : String(e)); renderModulesPop(true); }
        finally { btn.disabled = false; }
      };
    });
    const frequencyReset = mp.querySelector('[data-aw-frequency-reset]');
    if (frequencyReset) frequencyReset.onclick = async ev => {
      ev.stopPropagation(); frequencyReset.disabled = true;
      try { await store.resetTriggerFrequencyConfig(); renderModulesPop(true); }
      catch (e) { UI.cdnStatusMsg = '频率重置失败：' + (e && e.message ? e.message : String(e)); renderModulesPop(true); }
      finally { frequencyReset.disabled = false; }
    };
    mp.querySelectorAll('[data-aw-mod]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const k = btn.getAttribute('data-aw-mod');
        if (k === 'creature' || k === 'material') {
          btn.disabled = true;
          const domain = k === 'creature' ? 'creature' : 'material';
          const next = k === 'creature' ? !creatureEnabled : !moduleState.material;
          const setDomainP = opts.api?.pool?.setDomainEnabled
            ? opts.api.pool.setDomainEnabled(domain, next)
            : opts.setCreatureEnabled(next);
          Promise.resolve(setDomainP).then(() => renderAll(true)).catch(() => {}).finally(() => {
            btn.disabled = false;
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
    const dotTitle = verState.showRedDot && verState.reasons && verState.reasons.length
      ? verState.reasons.join(' · ')
      : '有可用更新或世界书版本异常';
    const redDotHtml = verState.showRedDot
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

      html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--master ${UI.modulesOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-modules" title="前端模块总控">总控${redDotHtml}</button>`;
    }

    if (UI.modMapView) {
      html += `<button type="button" class="aw-btn ${UI.forecastMode ? 'aw-btn--active' : ''}" data-aw-act="toggle-mode"><span>${UI.forecastMode ? '返回地图' : '天象预报'}</span></button>`;
    }

    html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--fold ${!isCollapsed ? 'aw-btn--active' : ''}" data-aw-act="toggle-tb-fold" title="${isCollapsed ? '展开图鉴、子区、调节与总控' : '收起右上角工具栏'}">${isCollapsed ? `天象 ▾${redDotHtml}` : '收起 ▴'}</button>`;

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
        } else if (act === 'toggle-modules') {
          const nextOpen = !UI.modulesOpen;
          if (nextOpen) {
            closeOtherPanels('modules');
            triggerSilentVersionCheck(false);
          }
          UI.modulesOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-mode') {
          UI.forecastMode = !UI.forecastMode;
          UI.modulesOpen = false;
          if (!UI.forecastMode) closeOtherPanels('none');
          renderAll();
        } else if (act === 'toggle-codex') {
          const nextOpen = !UI.codexOpen;
          if (nextOpen) closeOtherPanels('codex');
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
    const fontText = UI.fontScale < 0.95 ? '小' : (UI.fontScale > 1.05 ? '大' : '适中');
    let html = '<div class="aw-card-head"><span style="font-weight:800;font-size:12px">天象视图调节</span><button type="button" class="aw-close-btn" data-aw-act="close-settings">×</button></div>';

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
        <button type="button" class="aw-chip ${UI.fontScale >= 0.95 && UI.fontScale <= 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1">适中</button>
        <button type="button" class="aw-chip ${UI.fontScale > 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1.15">大</button>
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
    bindCornerResizeGrip(makeGripCtx(), setResizeGrip, sp, {
      hudKey: 'settings',
      wKey: 'settingsWidth',
      hKey: 'settingsMaxHeightPct',
      heightMode: 'pct',
      unit: 'pct',
      getW: () => num(UI.settingsWidth, 256),
      setW: v => { UI.settingsWidth = v; },
      getH: () => num(UI.settingsMaxHeightPct, 62),
      setH: v => { UI.settingsMaxHeightPct = v; },
      minW: 210, maxW: 520, minH: 28, maxH: 94,
      resetW: 256, resetH: 62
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
          UI.fontScale = Number(act.slice(5)) || 1;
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
    renderModulesPop,
    renderSettingsPop,
    renderToolbar,
    tokenStatsHelper
  };
}

module.exports = {
  createMapModulesAndSettings
};
