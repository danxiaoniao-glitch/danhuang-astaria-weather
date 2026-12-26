const { esc } = require('../host/domUtils');

function createTokenStatsHelper(ctx) {
  const c = ctx || {};
  const getUi = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};

  function resolveBracketPair(raw) {
    if (typeof c.parseBracketPair === 'function') {
      const parsed = c.parseBracketPair(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
    if (typeof parseBracketPair === 'function') return parseBracketPair(raw);
    return { raw: String(raw || '[]') };
  }

  function resolveFallbackTokenStats(snapshot, extraOpts) {
    if (typeof c.getRealismTokenStats === 'function') return c.getRealismTokenStats(snapshot, extraOpts);
    if (typeof getRealismTokenStats === 'function') return getRealismTokenStats(snapshot, extraOpts);
    return {
      totalTokens: 0,
      totalChars: 0,
      atmosBaseChars: 0,
      atmosBaseTokens: 0,
      weatherLoreChars: 0,
      weatherLoreTokens: 0,
      briefChars: 0,
      briefTokens: 0,
      phenologyChars: 0,
      phenologyTokens: 0,
      memoShareChars: 0,
      memoShareTokens: 0,
      creatureChars: 0,
      creatureTokens: 0,
      materialChars: 0,
      materialTokens: 0,
      bookWakeChars: 0,
      bookWakeTokens: 0,
      bookShopChars: 0,
      bookShopTokens: 0,
      extensionsChars: 0,
      extensionsTokens: 0,
      extensionsMounted: false,
      extensionsTruncated: false,
      customDomainsChars: 0,
      customDomainsTokens: 0,
      atmosChars: 0,
      atmosTokens: 0,
      realismChars: 0,
      realismTokens: 0,
      deltaTokens: 0
    };
  }

  function computeCurrentTokenStats(overrideOpts) {
    const UI = getUi();
    const opts = getOpts();
    const api = opts.api;
    const prefs = api?.store?.getPrefs ? (api.store.getPrefs() || {}) : null;
    const ov = overrideOpts || {};
    const rMode = ov.realismMode
      || (prefs && prefs.realismMode)
      || (typeof opts.getRealismMode === 'function' ? (opts.getRealismMode() || UI.realismMode) : UI.realismMode);
    const pureChassis = ov.pureChassisMode !== undefined
      ? Boolean(ov.pureChassisMode)
      : (prefs && prefs.pureChassisMode !== undefined
        ? Boolean(prefs.pureChassisMode)
        : (typeof opts.getPureChassisMode === 'function' ? Boolean(opts.getPureChassisMode()) : false));
    const bRaw = ov.weatherBracket || ov.bracketPair
      || (prefs && prefs.weatherBracket)
      || (typeof opts.getWeatherBracket === 'function' ? (opts.getWeatherBracket() || UI.weatherBracket) : UI.weatherBracket);
    const bPair = resolveBracketPair(bRaw);
    const cBrief = ov.continentBrief !== undefined
      ? Boolean(ov.continentBrief)
      : (prefs && prefs.continentBrief !== undefined
        ? prefs.continentBrief !== false
        : (typeof opts.getContinentBrief === 'function' ? opts.getContinentBrief() !== false : true));
    const srBrief = ov.subRegionBrief !== undefined
      ? Boolean(ov.subRegionBrief)
      : (prefs && prefs.subRegionBrief !== undefined
        ? prefs.subRegionBrief !== false
        : (typeof opts.getSubRegionBrief === 'function' ? opts.getSubRegionBrief() !== false : true));
    const tStats = api?.injection?.previewTokenStats
      ? api.injection.previewTokenStats(Object.assign({
        realismMode: rMode,
        weatherBracket: bPair.raw,
        bracketPair: bPair.raw,
        continentBrief: cBrief,
        subRegionBrief: srBrief,
        pureChassisMode: pureChassis
      }, ov))
      : (typeof opts.getTokenStats === 'function'
        ? opts.getTokenStats(rMode, bPair.raw, cBrief, srBrief)
        : resolveFallbackTokenStats(UI.snapshot, {
          realismMode: rMode,
          bracketPair: bPair.raw,
          continentBrief: cBrief,
          subRegionBrief: srBrief,
          pureChassisMode: pureChassis
        }));
    // Current preview already contains the totals. Ask only for committed slot metadata.
    const breakdown = api?.injection?.getTokenBreakdown?.(api.injection.previewTokenStats && !overrideOpts ? { slotsOnly: true } : undefined);
    const findSlot = id => Array.isArray(breakdown?.slots)
      ? breakdown.slots.find(s => s && (s.slotId === id || s.id === id || s.domainId === id))
      : null;
    const matSlot = findSlot('material');
    const bookSlot = findSlot('book');
    const bookShopSlot = findSlot('bookShop');
    const extSlot = findSlot('extensions');
    const readDomainOn = id => (api?.pool?.isDomainEnabled ? Boolean(api.pool.isDomainEnabled(id)) : true);
    const weatherEnabled = readDomainOn('weather');
    const phenologyEnabled = readDomainOn('phenology');
    const plantEnabled = readDomainOn('plant');
    const materialEnabled = readDomainOn('material');
    const bookEnabled = readDomainOn('book');

    const memoShareChars = Number(tStats.memoShareChars || breakdown?.memoShareChars) || 0;
    const memoShareTokens = Number(tStats.memoShareTokens || breakdown?.memoShareTokens) || 0;
    const materialChars = !pureChassis && (plantEnabled || materialEnabled)
      ? (Number(tStats.materialChars ?? matSlot?.chars) || 0)
      : 0;
    const materialTokens = !pureChassis && (plantEnabled || materialEnabled)
      ? (Number(tStats.materialTokens ?? matSlot?.tokens) || 0)
      : 0;
    const bookWakeChars = !pureChassis && bookEnabled
      ? (Number(tStats.bookWakeChars ?? bookSlot?.chars) || 0)
      : 0;
    const bookWakeTokens = !pureChassis && bookEnabled
      ? (Number(tStats.bookWakeTokens ?? bookSlot?.tokens) || 0)
      : 0;
    const bookShopChars = !pureChassis && bookEnabled
      ? (Number(tStats.bookShopChars ?? bookShopSlot?.chars) || 0)
      : 0;
    const bookShopTokens = !pureChassis && bookEnabled
      ? (Number(tStats.bookShopTokens ?? bookShopSlot?.tokens) || 0)
      : 0;
    const customDomainsChars = !pureChassis
      ? (Number(tStats.customDomainsChars ?? extSlot?.chars) || 0)
      : 0;
    const customDomainsTokens = !pureChassis
      ? (Number(tStats.customDomainsTokens ?? extSlot?.tokens) || 0)
      : 0;
    const extensionsTokens = !pureChassis
      ? (Number(tStats.extensionsTokens !== undefined ? (tStats.extensionsTokens || (!tStats.extensionsMounted && customDomainsTokens > 0 ? customDomainsTokens : 0)) : (extSlot?.tokens ?? customDomainsTokens)) || 0)
      : 0;
    const extensionsMounted = Boolean(tStats.extensionsMounted || extSlot || customDomainsChars > 0);
    const extensionsTruncated = Boolean(!pureChassis && (tStats.extensionsTruncated || extSlot?.truncated));
    const customBudgetWarn = Boolean(!pureChassis && (extensionsTruncated || extensionsTokens >= 440));
    const pendingNearCount = Number(tStats.pendingNearCount ?? (api?.codex?.getPendingNearInspections?.()?.length || 0)) || 0;
    const bookShopHasIntent = Boolean(tStats.bookShopHasIntent ?? api?.codex?.getBookShopIntent?.()?.active);
    const questAssistantMounted = Boolean(tStats.questAssistantMounted ?? breakdown?.questAssistantMounted);

    const creatureCat = api?.domains?.getCatalog ? api.domains.getCatalog('creature') : null;
    const creatureCount = Array.isArray(creatureCat?.entries)
      ? creatureCat.entries.length
      : (Array.isArray(creatureCat?.all)
        ? creatureCat.all.length
        : (Array.isArray(opts.getCreatureState?.()?.entries) ? opts.getCreatureState().entries.length : 0));
    const hasCreature = creatureCount > 0;
    const creatureEnabled = hasCreature && (api?.pool?.isDomainEnabled
      ? Boolean(api.pool.isDomainEnabled('creature'))
      : (typeof opts.getCreatureEnabled === 'function'
        ? Boolean(opts.getCreatureEnabled())
        : Boolean(opts.getCreatureState?.()?.enabled)));
    const creatureChars = !pureChassis && creatureEnabled
      ? (Number(tStats.creatureChars ?? breakdown?.creatureChars) || 0)
      : 0;
    const creatureTokens = !pureChassis && creatureEnabled
      ? (Number(tStats.creatureTokens ?? breakdown?.creatureTokens) || 0)
      : 0;
    const questAssistantActive = Boolean(questAssistantMounted && !pureChassis && creatureEnabled && (tStats.questAssistantActive ?? breakdown?.questAssistantActive));
    const questAssistantChars = questAssistantMounted && !pureChassis && creatureEnabled
      ? (Number(tStats.questAssistantChars ?? breakdown?.questAssistantChars) || 0)
      : 0;
    const questAssistantTokens = questAssistantMounted && !pureChassis && creatureEnabled
      ? (Number(tStats.questAssistantTokens ?? breakdown?.questAssistantTokens) || 0)
      : 0;

    let extraItems = [];
    if (c.pageRegistry && typeof c.pageRegistry.getExtraTokenItems === 'function') {
      const res = c.pageRegistry.getExtraTokenItems({ UI, opts, tStats });
      if (Array.isArray(res)) extraItems = res.filter(Boolean);
    }

    return {
      tStats, rMode, pureChassis, bPair, cBrief, srBrief,
      weatherEnabled, phenologyEnabled, plantEnabled, materialEnabled, bookEnabled,
      hasCreature, creatureEnabled, extraItems,
      creatureChars, creatureTokens,
      memoShareChars, memoShareTokens,
      questAssistantMounted, questAssistantActive, questAssistantChars, questAssistantTokens,
      materialChars, materialTokens,
      bookWakeChars, bookWakeTokens,
      bookShopChars, bookShopTokens,
      extensionsMounted, extensionsTruncated, customBudgetWarn,
      pendingNearCount, bookShopHasIntent,
      customDomainsChars, customDomainsTokens
    };
  }

  function buildCollapsibleTokenStatsHtml(info, isOpen, extraAttr = '') {
    const {
      tStats, rMode, pureChassis, cBrief, srBrief,
      weatherEnabled = true, phenologyEnabled = true, plantEnabled = true, materialEnabled = true, bookEnabled = true,
      hasCreature, creatureEnabled, extraItems = []
    } = info;
    const extraChars = extraItems.reduce((acc, it) => acc + (Number(it.chars) || 0), 0);
    const extraTokens = extraItems.reduce((acc, it) => acc + (Number(it.tokens) || 0), 0);
    const atmosBaseChars = Number(tStats.atmosBaseChars) || 0;
    const atmosBaseTokens = Number(tStats.atmosBaseTokens) || 0;
    const weatherLoreChars = Number(tStats.weatherLoreChars) || 0;
    const weatherLoreTokens = Number(tStats.weatherLoreTokens) || 0;
    const briefChars = Number(tStats.briefChars) || 0;
    const briefTokens = Number(tStats.briefTokens) || 0;
    const phenologyChars = Number(tStats.phenologyChars) || 0;
    const phenologyTokens = Number(tStats.phenologyTokens) || 0;
    const memoShareChars = Number(info.memoShareChars ?? tStats.memoShareChars) || 0;
    const memoShareTokens = Number(info.memoShareTokens ?? tStats.memoShareTokens) || 0;
    const creatureChars = !pureChassis && creatureEnabled ? (Number(info.creatureChars ?? tStats.creatureChars) || 0) : 0;
    const creatureTokens = !pureChassis && creatureEnabled ? (Number(info.creatureTokens ?? tStats.creatureTokens) || 0) : 0;
    const questAssistantMounted = Boolean(info.questAssistantMounted ?? tStats.questAssistantMounted);
    const questAssistantActive = Boolean(!pureChassis && creatureEnabled && (info.questAssistantActive ?? tStats.questAssistantActive));
    const questAssistantChars = questAssistantMounted && !pureChassis && creatureEnabled
      ? (Number(info.questAssistantChars ?? tStats.questAssistantChars) || 0)
      : 0;
    const questAssistantTokens = questAssistantMounted && !pureChassis && creatureEnabled
      ? (Number(info.questAssistantTokens ?? tStats.questAssistantTokens) || 0)
      : 0;
    const materialChars = !pureChassis ? (Number(info.materialChars ?? tStats.materialChars) || 0) : 0;
    const materialTokens = !pureChassis ? (Number(info.materialTokens ?? tStats.materialTokens) || 0) : 0;
    const bookWakeChars = !pureChassis ? (Number(info.bookWakeChars ?? tStats.bookWakeChars) || 0) : 0;
    const bookWakeTokens = !pureChassis ? (Number(info.bookWakeTokens ?? tStats.bookWakeTokens) || 0) : 0;
    const bookShopChars = !pureChassis ? (Number(info.bookShopChars ?? tStats.bookShopChars) || 0) : 0;
    const bookShopTokens = !pureChassis ? (Number(info.bookShopTokens ?? tStats.bookShopTokens) || 0) : 0;
    const customDomainsChars = !pureChassis ? (Number(info.customDomainsChars ?? tStats.customDomainsChars) || 0) : 0;
    const customDomainsTokens = !pureChassis ? (Number(info.customDomainsTokens ?? tStats.customDomainsTokens) || 0) : 0;
    const extensionsMounted = Boolean(info.extensionsMounted ?? tStats.extensionsMounted ?? customDomainsChars > 0);
    const customBudgetWarn = Boolean(!pureChassis && (info.customBudgetWarn ?? (tStats.extensionsTruncated || customDomainsTokens >= 440)));
    const pendingNearCount = Number(info.pendingNearCount ?? tStats.pendingNearCount) || 0;
    const bookShopHasIntent = Boolean(info.bookShopHasIntent ?? tStats.bookShopHasIntent);

    const sliceCharsSum = atmosBaseChars + weatherLoreChars + briefChars + phenologyChars + memoShareChars
      + creatureChars + questAssistantChars + materialChars + bookWakeChars + bookShopChars + customDomainsChars + extraChars;
    const sliceTokensSum = atmosBaseTokens + weatherLoreTokens + briefTokens + phenologyTokens + memoShareTokens
      + creatureTokens + questAssistantTokens + materialTokens + bookWakeTokens + bookShopTokens + customDomainsTokens + extraTokens;
    const totalChars = sliceCharsSum;
    const totalTokens = sliceTokensSum;

    const ruleSummary = `氛围感 ${tStats.atmosChars} 字（约 ${tStats.atmosTokens} Tokens）｜真实演算 ${tStats.realismChars} 字（约 ${tStats.realismTokens} Tokens，净增 +${tStats.deltaTokens} Tokens）`;
    const creatureStatus = !hasCreature
      ? '未挂载魔物世界书（0 字）'
      : !creatureEnabled
        ? '当前已关闭 · 按回合触发'
        : pureChassis
          ? '纯底盘模式已静默（0 字）'
          : creatureTokens > 0
            ? (pendingNearCount > 0 ? '含待下一轮兑现循迹近观' : '本轮已触发注入')
            : '本轮未触发（0 字） · 按回合动态触发';

    const materialStatus = !plantEnabled && !materialEnabled
      ? '植物与材料当前已关闭（0 字）'
      : pureChassis
        ? '纯底盘模式已静默（0 字）'
        : materialTokens > 0
          ? `植物${plantEnabled ? '开' : '关'}/材料${materialEnabled ? '开' : '关'} · 本轮已触发`
          : `植物${plantEnabled ? '开' : '关'}/材料${materialEnabled ? '开' : '关'} · 按需/远景触发（0 字）`;

    const bookWakeStatus = !bookEnabled
      ? '当前已关闭（0 字）'
      : pureChassis
        ? '纯底盘模式已静默（0 字）'
        : bookWakeTokens > 0
          ? '对话提及按需触发'
          : '未提及（0 字）';

    const bookShopStatus = !bookEnabled
      ? '当前已关闭（0 字）'
      : pureChassis
        ? '纯底盘模式已静默（0 字）'
        : bookShopHasIntent
          ? '待下一轮兑现购书/追刊/拾取意图'
          : bookShopTokens > 0
            ? '极简在架白名单'
            : '当前地貌无在架书目（0 字）';

    const customStatus = !extensionsMounted && customDomainsChars === 0
      ? '未挂载自建扩展域（0 字） · 自建域共享 ≤450 Tokens 上限'
      : '自建域共享 ≤450 Tokens 上限';

    const memoRowHtml = memoShareChars > 0
      ? `
        <div class="aw-token-row" data-aw-token-row="memoShare">
          <span><b>手账展示页</b>（<code>&lt;memo_page_shown&gt;</code>）</span>
          <span>${memoShareChars} 字 · 约 ${memoShareTokens} Tokens</span>
        </div>`
      : '';
    const questAssistantStatus = !hasCreature
      ? '未挂载魔物世界书（0 字）'
      : !creatureEnabled
        ? '生物引擎已关闭（0 字）'
        : pureChassis
          ? '纯底盘模式已静默（0 字）'
          : (questAssistantTokens > 0 || questAssistantActive)
            ? '检出待建榜/换图/重扫 · 下轮按需投递名录'
            : '已检出任务助手协议 · 本轮待命（0 字）';
    const questAssistantRowHtml = questAssistantMounted
      ? `
        <div class="aw-token-row" data-aw-token-row="questAssistant">
          <span><b>冒险手记委托桥接</b>（<code>&lt;creature_ecology&gt;</code> · ${esc(questAssistantStatus)}）</span>
          <span>${questAssistantChars} 字 · 约 ${questAssistantTokens} Tokens</span>
        </div>`
      : '';
    const materialRowHtml = `
        <div class="aw-token-row" data-aw-token-row="material">
          <span><b>植物与风物材料</b>（<code>&lt;world_materials&gt;</code> · ${esc(materialStatus)}）</span>
          <span>${materialChars} 字 · 约 ${materialTokens} Tokens</span>
        </div>`;
    const bookWakeRowHtml = `
        <div class="aw-token-row" data-aw-token-row="bookWake">
          <span><b>书籍按需唤醒</b>（<code>&lt;world_books&gt;</code> · ${esc(bookWakeStatus)}）</span>
          <span>${bookWakeChars} 字 · 约 ${bookWakeTokens} Tokens</span>
        </div>`;
    const bookShopRowHtml = `
        <div class="aw-token-row" data-aw-token-row="bookShop">
          <span><b>书店/遗迹引导</b>（<code>${bookShopHasIntent ? '&lt;book_shop_prompt&gt;' : '&lt;world_book_shop&gt;'}</code> · ${esc(bookShopStatus)}）</span>
          <span>${bookShopChars} 字 · 约 ${bookShopTokens} Tokens</span>
        </div>`;
    const customBudgetWarnHtml = customBudgetWarn
      ? '<span class="aw-ver-badge aw-ver-badge--warn" data-aw-custom-budget-warn="1" style="margin-left:6px">已触发 ≤450 Tokens 汇总槽预算熔断</span>'
      : '';
    const customRowHtml = `
        <div class="aw-token-row" data-aw-token-row="customDomains">
          <span><b>自定义扩展汇总槽</b>（${esc(customStatus)}）${customBudgetWarnHtml}</span>
          <span>${customDomainsChars} 字 · 约 ${customDomainsTokens} Tokens</span>
        </div>`;

    const extraRowsHtml = extraItems.map(item => `
        <div class="aw-token-row">
          <span><b>${esc(item.label || '扩展引擎')}</b>${item.desc ? `（${esc(item.desc)}）` : ''}</span>
          <span>${Number(item.chars) || 0} 字 · 约 ${Number(item.tokens) || 0} Tokens</span>
        </div>`).join('');

    const weatherLoreHint = !weatherEnabled
      ? '天象扩展当前已关闭（0 字）'
      : '<code>&lt;weather_lore&gt;</code> · 仅本轮有特殊天象触发时计入';
    const phenologyHint = !phenologyEnabled
      ? '当前已关闭（0 字）'
      : '本轮激活时计入';

    return `<details class="aw-mod-details aw-mod-token-details aw-token-details" data-aw-token-stats="1" data-aw-token-details="1"${extraAttr ? ` ${extraAttr}` : ''}${isOpen ? ' open' : ''}>
      <summary>下一轮Token上传公示 <span class="aw-token-summary-hint" style="opacity:0.72;font-weight:500">（Token 公示：本轮实算约 <b>${totalTokens}</b> Tokens · ${totalChars} 字 · 含天象/现象/生物/风物/书籍明细 ▾）</span></summary>
      <div class="aw-mod-token-stats aw-token-breakdown" data-aw-token-breakdown="1">
        <div class="aw-token-row">
          <span><b>天象底盘</b>（时间/地点/气候基线/星穹/${pureChassis ? '纯底盘留白' : (rMode === 'realism' ? '最真实演算' : '氛围感规则')}）</span>
          <span>${atmosBaseChars} 字 · 约 ${atmosBaseTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--sub">
          <span>规则条对比：${esc(ruleSummary)}</span>
        </div>
        <div class="aw-token-row">
          <span><b>特殊天象词条</b>（${weatherLoreHint}）</span>
          <span>${weatherLoreChars} 字 · 约 ${weatherLoreTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>实况与大陆简况</b>（本区子区实况${srBrief ? '开' : '关'} + 全大陆14区简况${cBrief ? '开' : '关'}）</span>
          <span>${briefChars} 字 · 约 ${briefTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>现象引擎</b>（${esc(phenologyHint)}）</span>
          <span>${phenologyChars} 字 · 约 ${phenologyTokens} Tokens</span>
        </div>${memoRowHtml}
        <div class="aw-token-row">
          <span><b>生物引擎</b>（${esc(creatureStatus)}）</span>
          <span>生物 ${creatureChars} 字 · 约 ${creatureTokens} Tokens</span>
        </div>${questAssistantRowHtml}${materialRowHtml}${bookWakeRowHtml}${bookShopRowHtml}${customRowHtml}${extraRowsHtml}
        <div class="aw-token-row aw-token-row--total">
          <span><b>本轮实际合计</b>（以上各子引擎当轮实发总和）</span>
          <span><b>${totalChars} 字 · 约 ${totalTokens} Tokens</b></span>
        </div>
      </div>
    </details>`;
  }

  function updateCodexTokenBar(shell, cacheSignature) {
    const bar = shell.tokenBarDiv;
    if (!bar) return undefined;
    const UI = getUi();
    const prefs = getOpts().api?.store?.getPrefs?.();
    const key = `${cacheSignature}|${Boolean(UI.codexTokenDetailsOpen)}|${prefs?.realismMode ?? UI.realismMode}|${prefs?.pureChassisMode ?? ''}|${prefs?.continentBrief ?? ''}|${prefs?.subRegionBrief ?? ''}|${prefs?.weatherBracket ?? UI.weatherBracket}|${UI._tickRevision || 0}`;
    if (bar._awTokenCacheSig === key) return bar._awTokenInfo;
    const ti = computeCurrentTokenStats();
    const sig = JSON.stringify([ti.tStats, ti.rMode, ti.pureChassis, ti.cBrief, ti.srBrief, ti.weatherEnabled, ti.phenologyEnabled, ti.plantEnabled, ti.materialEnabled, ti.bookEnabled, ti.hasCreature, ti.creatureEnabled, ti.memoShareChars, ti.materialChars, ti.bookWakeChars, ti.bookShopChars, ti.customDomainsChars, ti.customBudgetWarn, ti.extraItems]);
    if (bar._awTokenSig !== sig) {
      UI.codexTokenDetailsOpen = Boolean(bar.querySelector('[data-aw-codex-token-stats]')?.open ?? UI.codexTokenDetailsOpen);
      bar.innerHTML = buildCollapsibleTokenStatsHtml(ti, UI.codexTokenDetailsOpen, 'data-aw-codex-token-stats="1"');
      const next = bar.querySelector('[data-aw-codex-token-stats]');
      if (next) next.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(next.open); };
      bar._awTokenSig = sig;
    }
    bar._awTokenInfo = ti;
    bar._awTokenCacheSig = key;
    return ti;
  }

  function renderTokenStatsBarHtml(isOpen, extraAttr = '') {
    const info = computeCurrentTokenStats();
    return {
      info,
      html: buildCollapsibleTokenStatsHtml(info, Boolean(isOpen), extraAttr)
    };
  }

  function bindTokenStatsToggle(containerEl, onToggle) {
    if (!containerEl || !containerEl.querySelector) return null;
    const statsEl = containerEl.querySelector('[data-aw-token-details], [data-aw-token-stats]');
    if (!statsEl) return null;
    statsEl.ontoggle = () => {
      if (typeof onToggle === 'function') onToggle(Boolean(statsEl.open), statsEl);
    };
    return statsEl;
  }

  return {
    computeCurrentTokenStats,
    updateCodexTokenBar,
    buildCollapsibleTokenStatsHtml,
    renderTokenStatsBarHtml,
    bindTokenStatsToggle
  };
}

module.exports = {
  createTokenStatsHelper
};
