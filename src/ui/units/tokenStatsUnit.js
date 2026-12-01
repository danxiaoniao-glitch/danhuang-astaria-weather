const { esc } = require('../host/domUtils');

function createTokenStatsHelper(ctx) {
  const c = ctx || {};
  const getUi = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};

  function resolveBracketPair(raw) {
    if (typeof c.parseBracketPair === 'function') return c.parseBracketPair(raw);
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
      creatureChars: 0,
      creatureTokens: 0,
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
    const hasCreature = Boolean(api?.pool?.isDomainEnabled || typeof opts.getCreatureState === 'function');
    const creatureEnabled = hasCreature && (api?.pool?.isDomainEnabled
      ? Boolean(api.pool.isDomainEnabled('creature'))
      : (typeof opts.getCreatureEnabled === 'function'
        ? Boolean(opts.getCreatureEnabled())
        : Boolean(opts.getCreatureState?.()?.enabled)));

    let extraItems = [];
    if (c.pageRegistry && typeof c.pageRegistry.getExtraTokenItems === 'function') {
      const res = c.pageRegistry.getExtraTokenItems({ UI, opts, tStats });
      if (Array.isArray(res)) extraItems = res.filter(Boolean);
    }

    return { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled, extraItems };
  }

  function buildCollapsibleTokenStatsHtml(info, isOpen, extraAttr = '') {
    const { tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled, extraItems = [] } = info;
    const extraChars = extraItems.reduce((acc, it) => acc + (Number(it.chars) || 0), 0);
    const extraTokens = extraItems.reduce((acc, it) => acc + (Number(it.tokens) || 0), 0);
    const totalTokens = (tStats.totalTokens || 0) + extraTokens;
    const totalChars = (tStats.totalChars || 0) + extraChars;
    const atmosBaseChars = tStats.atmosBaseChars ?? 0;
    const atmosBaseTokens = tStats.atmosBaseTokens ?? 0;
    const weatherLoreChars = tStats.weatherLoreChars ?? 0;
    const weatherLoreTokens = tStats.weatherLoreTokens ?? 0;
    const briefChars = tStats.briefChars ?? 0;
    const briefTokens = tStats.briefTokens ?? 0;
    const phenologyChars = tStats.phenologyChars ?? 0;
    const phenologyTokens = tStats.phenologyTokens ?? 0;
    const creatureChars = tStats.creatureChars || 0;
    const creatureTokens = tStats.creatureTokens || 0;
    const ruleSummary = `氛围感 ${tStats.atmosChars} 字（约 ${tStats.atmosTokens} Tokens）｜真实演算 ${tStats.realismChars} 字（约 ${tStats.realismTokens} Tokens，净增 +${tStats.deltaTokens} Tokens）`;
    const creatureStatus = !hasCreature
      ? '未接入'
      : !creatureEnabled
        ? '当前已关闭 · 按回合触发'
        : creatureTokens > 0
          ? '本轮已触发注入'
          : '本轮未触发（0 字） · 按回合动态触发';

    const extraRowsHtml = extraItems.map(item => `
        <div class="aw-token-row">
          <span><b>${esc(item.label || '扩展引擎')}</b>${item.desc ? `（${esc(item.desc)}）` : ''}</span>
          <span>${Number(item.chars) || 0} 字 · 约 ${Number(item.tokens) || 0} Tokens</span>
        </div>`).join('');

    return `<details class="aw-mod-details aw-mod-token-details aw-token-details" data-aw-token-stats="1" data-aw-token-details="1"${extraAttr ? ` ${extraAttr}` : ''}${isOpen ? ' open' : ''}>
      <summary>下一轮Token上传公示 <span class="aw-token-summary-hint" style="opacity:0.72;font-weight:500">（Token 公示：本轮实算约 <b>${totalTokens}</b> Tokens · ${totalChars} 字 · 含天象/物候/生物动态明细 ▾）</span></summary>
      <div class="aw-mod-token-stats aw-token-breakdown" data-aw-token-breakdown="1">
        <div class="aw-token-row">
          <span><b>天象底盘</b>（时间/地点/气候基线/星穹/${pureChassis ? '纯底盘留白' : (rMode === 'realism' ? '最真实演算' : '氛围感规则')}）</span>
          <span>${atmosBaseChars} 字 · 约 ${atmosBaseTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--sub">
          <span>规则条对比：${esc(ruleSummary)}</span>
        </div>
        <div class="aw-token-row">
          <span><b>特殊天象词条</b>（<code>&lt;weather_lore&gt;</code> · 仅本轮有特殊天象触发时计入）</span>
          <span>${weatherLoreChars} 字 · 约 ${weatherLoreTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>实况与大陆简况</b>（本区子区实况${srBrief ? '开' : '关'} + 全大陆14区简况${cBrief ? '开' : '关'}）</span>
          <span>${briefChars} 字 · 约 ${briefTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>物候引擎</b>（本轮激活时计入）</span>
          <span>${phenologyChars} 字 · 约 ${phenologyTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>生物引擎</b>（${esc(creatureStatus)}）</span>
          <span>生物 ${creatureChars} 字 · 约 ${creatureTokens} Tokens</span>
        </div>${extraRowsHtml}
        <div class="aw-token-row aw-token-row--total">
          <span><b>本轮实际合计</b>（以上各子引擎当轮实发总和）</span>
          <span><b>${totalChars} 字 · 约 ${totalTokens} Tokens</b></span>
        </div>
      </div>
    </details>`;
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
    buildCollapsibleTokenStatsHtml,
    renderTokenStatsBarHtml,
    bindTokenStatsToggle
  };
}

module.exports = {
  createTokenStatsHelper
};
