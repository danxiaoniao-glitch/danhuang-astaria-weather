const { renderUiIcon } = require('../../icons');
const { esc } = require('../host/domUtils');

function codexTriggerGuideBuildSpec(domain, entry, presentation) {
  const pres = presentation || {};
  const adm = pres.admission || entry?.admission || {};
  const isPlant = domain === 'plant' || entry?.subkind === 'plant';
  const channel = adm.channel || '';

  if (isPlant) {
    let status = '可点名引入';
    let liveLine = '当前现场：等待世界时间与地点确立后自动判定本地野外池；随时可直接点名引入。';
    if (adm.poolEligible === false || channel === 'codex_only') {
      status = '按需唤醒';
      liveLine = '当前现场：本条不进入日常野外随机池，可在对话中提及名称/别名或经伴生事件唤醒。';
    } else if (pres.randomPoolEligible || pres.activeHere) {
      status = '本地可偶遇';
      const mult = pres.terrainAffinity?.multiplier;
      const affNote = Number.isFinite(mult) && mult !== 1 ? `（当前地貌亲和 ×${mult}）` : '';
      liveLine = `当前现场：所在地与当月时令均已满足，已进入本地野外随机池${affNote}。`;
    } else {
      const reason = String(pres.probabilityReason || '');
      if (/indoor|town|sanctuary|outdoor|gate/i.test(reason)) {
        status = '室内/城镇可点名';
        liveLine = '当前现场：当前处于城镇、结界或室内环境，不触发荒野盲刷，但可直接作为花房盆栽、药圃或库存点名引入。';
      } else if (reason && reason !== 'standby') {
        status = '跨区可栽培/点名';
        liveLine = '当前现场：当前所在地或月份不在野生自然分布区，但仍可通过花房温室人工栽培、随身库存或对话点名自然引入。';
      }
    }
    return {
      status,
      lines: [
        { head: '野外偶遇', body: '户外荒野每轮按基础率随景远现（出现地貌仅影响 ×0.75~×1.5 亲和权重，并非死限制；靠近观察或点远景卡解盲）。' },
        { head: '人工栽培与随时引入', body: '不受荒野与产地限制！在城镇花房、工坊、温室或室内直接提及真名/别名，或点右上「告诉正文」，均可作为人工养殖、药材库存或见闻顺畅引入。' },
        { head: '本轮门控诊断', body: liveLine.replace(/^当前现场：/, '') }
      ]
    };
  }

  if (domain === 'material') {
    const status = pres.guaranteedHere ? '天象伴生必现' : (pres.activeHere ? '本地可采集' : '可点名/交易引入');
    const liveLine = pres.guaranteedHere
      ? '受当前活跃天象或现象伴生影响，本轮在当地直接进入必现候选。'
      : pres.activeHere
        ? '所在地与时令匹配，在行动中写出采集/勘探意图或直接点名即可登场。'
        : '当前不在本地自然产区，仍可作为随身库存、商铺交易、炼金配方或谈资点名唤醒。';
    return {
      status,
      lines: [
        { head: '不随走路盲刷', body: '材料默认不随日常赶路随机塞入正文，避免无关矿草刷屏。' },
        { head: '三条登场途径', body: '① 对应天象或现象触发伴生影响；② 玩家行动写出「采集 / 采摘 / 勘探 / 寻找材料」且产地时令匹配；③ 对话直接提及名称/别名（或点右上「告诉正文」）按需唤醒，或经城镇委托传闻获知。' },
        { head: '本轮门控诊断', body: liveLine }
      ]
    };
  }

  if (domain === 'creature') {
    const poolSource = pres.poolSource || (channel === 'codex_only' ? 'codex_only' : channel === 'companion' ? 'companion' : 'wild');
    let status = '可点名引述';
    let liveLine = '当前所在地、空间尺度或时段未满足自然出没门槛（可展开上方三维/地理栏核对，或直接提及名称作为传闻谈资引入）。';
    if (poolSource === 'codex_only') {
      status = '纯档案设定';
      liveLine = '本条为纯图鉴设定档案，不参与野外随机抽选，可点右上「告诉正文」或在对话中提及名称引入。';
    } else if (poolSource === 'companion') {
      status = pres.companionEligible ? '伴生可出没' : '伴生待机';
      liveLine = pres.companionEligible
        ? '当前环境满足伴生生灵随行条件，可按伴生轨道自然现身。'
        : '当前环境暂未激活该伴生生灵的随行出没条件，可直接点名互动。';
    } else if (pres.activeHere) {
      status = '本地可遭遇';
      liveLine = '所在地、体型空间、活动时段与水域冷暖四道门槛均已通过，处于本地自然遭遇候选池。';
    }
    return {
      status,
      lines: [
        { head: '野外四道硬门', body: '需同时满足所在地、体型空间（室内/窄巷不刷巨兽）、活动时段与水域冷暖；荒野基础率最高、城镇极低、结界内不刷野怪，同一场景抽签后驻留 5 轮。' },
        { head: '远景解盲与点名', body: '远景掠影不会直接揭开真名与原彩立绘，写出靠近观察/交锋或点远景卡「近前查看」即可解盲；对话点名唤醒后被动冷却 2 轮（主动点「告诉正文」不吃冷却）。' },
        { head: '本轮门控诊断', body: liveLine }
      ]
    };
  }

  if (domain === 'weather' || domain === 'phenology') {
    const status = pres.activeHere ? '本轮候选池内' : '可追逐/引导';
    const liveLine = pres.activeHere
      ? '当前大区/子区季节与三维环境轴已命中，处于本轮自然演化候选池。'
      : '当前区域季节或环境轴暂未进入本轮候选池，可通过剧情追逐观测或点右上「告诉正文」引导风向。';
    return {
      status,
      lines: [
        { head: '环境轴自然推演', body: '由当前大区与子区的温度、湿度、魔力及安全度按节律推演；随口提及天象名称不会触发被动蓝灯，防止闲聊意外篡改天气。' },
        { head: '主动追逐与引入', body: '在行动中描述追逐、观测该奇景，或点击右上「告诉正文」，即可在后续回合加权引导或作为见闻引入。' },
        { head: '本轮门控诊断', body: liveLine }
      ]
    };
  }

  if (domain === 'book') {
    const tier = String(entry?.infoTier || '').trim();
    const isLost = tier === '失传';
    const status = isLost ? '失传 · 需直呼书名' : '书肆流通 / 话题可唤';
    const liveLine = isLost
      ? '分级为「失传」孤本：不会出现在寻常书肆货架，且禁用泛关联词触发，必须在对话中直呼书名/外号或经遗迹剧情发掘。'
      : `分级为「${tier || '常规流通'}」：可在对应产地城镇书肆/图书馆刷出并点击「去买书 / 拾阅」，在当地聊及关联话题或跨区直呼书名均可唤醒。`;
    return {
      status,
      lines: [
        { head: '书肆上架与拾阅', body: '身处城镇书店、学府或图书馆时自动刷新当期书架（期刊报纸仅在城镇与结界流通），可点「去买书 / 拾阅」在下一轮自然入手。' },
        { head: '话题与书名唤醒', body: '普通书籍在产地聊到关联词即可唤醒；直呼书名可跨区引述；「失传」禁书孤本仅限直呼书名/外号唤醒。' },
        { head: '本条流通诊断', body: liveLine }
      ]
    };
  }

  if (domain && domain.startsWith('custom_')) {
    if (channel === 'codex_only' || entry?.admission?.poolEligible === false) return null;
    const status = pres.activeHere ? '当前条件命中' : '按规则抽选';
    return {
      status,
      lines: [
        { head: '拓展域抽选', body: '当本条目的环境与地域条件满足时自动参与每轮加权抽选，命中后向正文投递简报。' },
        { head: '本轮状态', body: pres.activeHere ? '当前环境信号已满足本条入池规则。' : '当前环境信号暂未命中本条入池规则。' }
      ]
    };
  }

  return null;
}

function renderCodexTriggerGuideHtml(opts = {}) {
  const { domain, entry, presentation } = opts;
  if (!domain || !entry) return '';
  const spec = codexTriggerGuideBuildSpec(domain, entry, presentation);
  if (!spec || !Array.isArray(spec.lines) || !spec.lines.length) return '';
  const rowsHtml = spec.lines.map(row =>
    `<div class="aw-trigger-guide-line"><strong>${esc(row.head)}：</strong><span>${esc(row.body)}</span></div>`
  ).join('');
  return `<details class="aw-trigger-guide-details" data-aw-trigger-guide="${esc(domain)}"><summary><span class="aw-trigger-guide-summary-left">${renderUiIcon('compass', 12)}<span>登场与唤醒途径</span></span><span class="aw-trigger-guide-status">${esc(spec.status)}</span></summary><div class="aw-trigger-guide-body">${rowsHtml}</div></details>`;
}

module.exports = {
  codexTriggerGuideBuildSpec,
  renderCodexTriggerGuideHtml
};
