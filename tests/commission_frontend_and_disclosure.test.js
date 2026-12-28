'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Z_LAYER } = require('../src/hostResolver');
const { uiResolveCommissionEnabled } = require('../src/ui/host/domUtils');
const { createCommissionCodexPage } = require('../src/ui/pages/commissionCodexPage');
const { renderCommissionLimit } = require('../src/ui/units/masterFrequencyUnit');
const { stripCommissionOfferDomResiduals } = require('../src/ui/units/bookTagDomUnit');
const { textFloatUnclosedDisclosureTag } = require('../src/ui/units/textFloatStreamUnit');
const { buildPublicTermIndex } = require('../src/ui/units/textFloatTermIndexUnit');
const { distillBrief } = require('../src/textFloat');
const { bootAstariaWeather } = require('../src/main');
const { COMMISSION_LEDGER_KEY } = require('../src/commissionLedger');

function createMemoryStorage() {
  const bag = new Map();
  return {
    getItem: k => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => { bag.set(k, String(v)); return true; },
    removeItem: k => { bag.delete(k); return true; }
  };
}

test('commission is a native searchable directory + reader with shared limits and no separate layer', () => {
  assert.equal(Object.hasOwn(Z_LAYER, 'COMMISSION_POPOVER'), false);
  const page = createCommissionCodexPage();
  const item = { id: 'a', status: 'available', title: '工坊<新单>', materials: ['星砂'], summary: '<script>test</script>' };
  const board = { enabled: true, maxCount: 3, availableItems: [item], acceptedItems: [], abandonedItems: [] };
  const api = { commission: { getState: () => board, requestManualRefresh: () => { board.pendingRefresh = true; },
    cancelManualRefresh: () => { board.pendingRefresh = false; } },
    codex: { getDisclosureIndex: () => ({ rows: [{ kind: 'material', name: '星砂', brief: '未公开', unlocked: false }] }) } };
  const ctx = { opts: { api } };
  assert.equal(page.id, 'commission');
  assert.equal(page.isVisible(ctx), true);
  board.pureChassisMode = true;
  assert.equal(page.isVisible(ctx), false);
  board.pureChassisMode = false;
  const state = { search: '星砂' };
  const data = page.resolveContext(ctx, state);
  assert.equal(page.units.directory(data).groups[0].items[0].id, 'a');
  const article = page.units.article(data, state, ctx);
  assert.match(article.dossierHtml, /\?\?\?/);
  assert.doesNotMatch(article.dossierHtml, /未公开|<script>/);
  assert.match(article.extraChipHtml, /data-aw-comm-accept/);
  const header = () => page.units.header(data, state, ctx);
  header().actions[0].onClick();
  assert.equal(board.pendingRefresh, true);
  header().actions[0].onClick();
  assert.equal(board.pendingRefresh, false);
  assert.match(renderCommissionLimit(1), /disabled aria-label="减少委托上限"/);
  assert.match(renderCommissionLimit(6), /disabled aria-label="增加委托上限"/);
  state.search = '空结果';
  assert.equal(page.resolveContext(ctx, state).selected, undefined);
});

test('distillBrief & runtime disclosure projection expose only [name + core definition] for active commission materials without persistent unlock', async () => {
  const storage = createMemoryStorage();
  const chatVars = {
    stat_data: {
      世界: { 时间: '488年3月15日 09:00', 地点: '无尽树海·瓦伦西亚城' }
    }
  };
  const worldbooks = {
    '测试世界书': [
      {
        uid: 1,
        comment: '[DLC][材料] 乌贼魔墨囊',
        key: ['乌贼魔墨囊'],
        content: [
          '乌贼魔墨囊:',
          '  材料分类: 生物材料',
          '  品质与层级: 普通至优良',
          '  来源生物: 墨泡乌贼',
          '  出现大区: 无尽树海',
          '  外观特征: 呈暗紫黑色、表膜薄韧半透的梨形墨囊。',
          '  特性与用途:',
          '    幻术墨水主材: 可充当幻术卷轴与防篡改契约墨原料。',
          '    暗色防水染材: 耐日晒海风褪色，常用于港口染坊。'
        ].join('\n')
      },
      {
        uid: 2,
        comment: '[DLC][材料] 封存秘银锭',
        key: ['封存秘银锭'],
        content: [
          '封存秘银锭:',
          '  材料分类: 矿物',
          '  品质与层级: 稀有',
          '  出现大区: 无尽树海',
          '  核心定义: 高纯度导魔金属银锭。',
          '  外观特征: 泛着冷冽月白微光。'
        ].join('\n')
      },
      {
        uid: 3,
        comment: '[DLC][魔物] 深海蛇妖',
        key: ['深海蛇妖'],
        content: [
          '深海蛇妖:',
          '  生物分类: 自然魔物-深海蛇魔',
          '  生命层级: 第四层级',
          '  出现大区: 无尽树海',
          '  核心定义: 潜伏深海暗流的蛇形海兽。',
          '  材料价值:',
          '    蛇妖深海鳞: 墨蓝与暗银交织的坚韧鳞甲，用于打造海战防具。'
        ].join('\n')
      }
    ]
  };
  const chat = [
    {
      message_id: 0,
      is_user: false,
      role: 'assistant',
      message: '瓦伦西亚的清晨海风微凉。<commission_offer>[{"trade":"alchemy","title":"契约墨精炼","publisher":"商行书记官","materials":["乌贼魔墨囊×2","蛇妖深海鳞×1"],"reward":"180银币","summary":"调配防篡改契约墨并加固封匣"}]</commission_offer>'
    },
    {
      message_id: 1,
      is_user: true,
      role: 'user',
      message: '我去看看行情。'
    },
    {
      message_id: 2,
      is_user: false,
      role: 'assistant',
      message: '你在摊位前看到了记录。<commission_offer>[{"trade":"alchemy","title":"契约墨精炼","publisher":"商行书记官","materials":["乌贼魔墨囊×2","蛇妖深海鳞×1"],"reward":"180银币","summary":"调配防篡改契约墨并加固封匣"}]</commission_offer>'
    }
  ];

  const host = {
    localStorage: storage,
    getVariables: () => chatVars,
    insertOrAssignVariables: patch => Object.assign(chatVars, patch),
    replaceVariables: next => {
      for (const k of Object.keys(chatVars)) delete chatVars[k];
      Object.assign(chatVars, next);
    },
    getWorldbookNames: async () => ['测试世界书'],
    getCharWorldbookNames: async () => ({ primary: '测试世界书', additional: [] }),
    getGlobalWorldbookNames: async () => [],
    getWorldbook: async name => worldbooks[name] || [],
    getLastMessageId: () => chat.length - 1,
    getChatMessages: range => {
      const m = /^(\d+)-(\d+)$/.exec(String(range));
      if (!m) return chat;
      return chat.slice(Number(m[1]), Number(m[2]) + 1);
    }
  };

  bootAstariaWeather(host);
  try {
  await host.AstariaWeather.ready;
  const { api } = host.AstariaWeather;

  const commState = api.commission.getState();
  assert.equal(commState.counts.available, 1);
  assert.deepEqual(commState.availableItems[0].materials, ['乌贼魔墨囊', '蛇妖深海鳞']);

  // Verify runtime disclosure projection
  const disclosure = api.codex.getDisclosureIndex();
  const inkRow = disclosure.rows.find(r => r.name === '乌贼魔墨囊');
  const silverRow = disclosure.rows.find(r => r.name === '封存秘银锭');
  const scaleRow = disclosure.rows.find(r => r.name === '蛇妖深海鳞');
  const monsterRow = disclosure.rows.find(r => r.name === '深海蛇妖');

  assert.ok(inkRow, 'commission material found in disclosureIndex');
  assert.equal(inkRow.unlocked, false, 'MUST NOT write persistent unlocked=true');
  assert.equal(inkRow.imageUnmasked, false, 'MUST keep image masked/silhouette');
  assert.equal(inkRow.commissionPublic, true, 'projects commissionPublic=true');
  assert.match(inkRow.commissionDefinition, /幻术墨水主材.*暗色防水染材/, 'flattens 4-space 特性与用途');
  assert.doesNotMatch(inkRow.commissionDefinition, /\n|\s{4}/, 'zero multiline 4-space indent leak');

  assert.ok(scaleRow, 'main-book monster drop demanded by commission projected safely');
  assert.equal(scaleRow.unlocked, false);
  assert.equal(scaleRow.commissionPublic, true);
  assert.match(scaleRow.commissionDefinition, /墨蓝与暗银交织的坚韧鳞甲/);

  // Parent monster and unrelated locked material remain strictly ??? and unrevealed
  assert.equal(monsterRow.unlocked, false);
  assert.equal(monsterRow.displayName, '???');
  assert.equal(Boolean(monsterRow.commissionPublic), false);

  assert.equal(silverRow.unlocked, false);
  assert.equal(silverRow.displayName, '???');
  assert.equal(silverRow.commissionPublic, false);

  // Verify persistent journals have ZERO unlock entries for 乌贼魔墨囊
  assert.equal(Boolean(chatVars.astaria_domain_material_journal?.length), false, 'persistent material journal untouched');

  // Verify buildPublicTermIndex & distillBrief consume commissionPublic
  const pubIndex = buildPublicTermIndex({ api });
  const pubInk = pubIndex.byName.get('乌贼魔墨囊')?.[0];
  assert.equal(pubInk.commissionPublic, true);
  assert.equal(distillBrief(pubInk.entry), inkRow.commissionDefinition);

  // Abandoning the commission immediately revokes commissionPublic back to ???
  const commId = commState.availableItems[0].id;
  api.commission.abandonCommission(commId);
  const history = api.commission.getState();
  assert.equal(history.counts.total, 0);
  assert.equal(history.abandonedItems[0].ignored, true);
  assert.equal(Object.isFrozen(history.abandonedItems[0]), true);
  const page = createCommissionCodexPage();
  const ctx = { opts: { api } };
  const data = page.resolveContext(ctx, { search: '' });
  const archived = page.units.article(data, {}, ctx);
  assert.equal(archived.badge, '已忽略');
  assert.doesNotMatch(archived.extraChipHtml + archived.dossierHtml, /data-aw-comm-accept|data-aw-comm-abandon|幻术墨水主材/);
  const afterAbandon = api.codex.getDisclosureIndex();
  const inkAfter = afterAbandon.rows.find(r => r.name === '乌贼魔墨囊');
  assert.equal(inkAfter.commissionPublic, false);
  assert.equal(inkAfter.displayName, '???');
  assert.equal(afterAbandon.rows.find(r => r.name === '蛇妖深海鳞'), undefined);

  assert.equal(uiResolveCommissionEnabled(api, {}, {}), true);
  await api.commission.setEnabled(false);
  assert.equal(uiResolveCommissionEnabled(api, {}, {}), false);
  } finally {
    host.__astariaWeatherTeardown?.();
  }
});

test('Streaming <commission_offer> detection and surgical local DOM stripping preserve .TH-render iframe identity', () => {
  assert.equal(textFloatUnclosedDisclosureTag('正文段落<commission_offer>[{"title":"半截"'), true);
  assert.equal(textFloatUnclosedDisclosureTag('正文段落&lt;commission_offer&gt;[{"title":"半截"'), true);
  assert.equal(textFloatUnclosedDisclosureTag('正文段落<commission_offer>[{"title":"完整"}]</commission_offer>'), false);

  // Build minimal mock DOM to verify .TH-render reference identity & no innerHTML rewrite
  const makeNode = (tag, text = '') => ({
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: [],
    classList: { contains: cls => tag === 'div.TH-render' && cls === 'TH-render' },
    querySelector: () => null,
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
    },
    get textContent() {
      return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.textContent || '')).join('');
    }
  });
  const makeText = val => ({ nodeType: 3, nodeValue: val, parentNode: null });

  const mesText = makeNode('div');
  let innerHtmlSetterCalled = false;
  Object.defineProperty(mesText, 'innerHTML', {
    get() { return this.textContent; },
    set() { innerHtmlSetterCalled = true; }
  });

  const pProse = makeNode('p');
  const tProse = makeText('工坊炉火正旺。');
  tProse.parentNode = pProse;
  pProse.childNodes.push(tProse);
  pProse.parentNode = mesText;

  const pOffer = makeNode('p');
  const tOffer = makeText('<commission_offer>[{"trade":"forging","title":"炉芯修补"}]</commission_offer>');
  tOffer.parentNode = pOffer;
  pOffer.childNodes.push(tOffer);
  pOffer.parentNode = mesText;

  const thRender = makeNode('div.TH-render');
  const iframe = makeNode('iframe');
  thRender.childNodes.push(iframe);
  thRender.parentNode = mesText;

  mesText.childNodes.push(pProse, pOffer, thRender);
  mesText.querySelectorAll = () => [];

  const mutated = stripCommissionOfferDomResiduals(mesText, {
    isNodeSkipped: node => Boolean(node?.classList?.contains?.('TH-render'))
  });

  assert.equal(mutated, true);
  assert.equal(innerHtmlSetterCalled, false, 'MUST NEVER overwrite mesText.innerHTML');
  assert.equal(mesText.textContent, '工坊炉火正旺。');
  assert.strictEqual(mesText.childNodes.includes(thRender), true, '.TH-render node identity preserved');
  assert.strictEqual(thRender.childNodes[0], iframe, 'iframe child inside .TH-render untouched');

  const start = makeText('前&lt;commission_offer&gt;隐藏');
  const end = makeText('片段&lt;/commission_offer&gt;后<commission_offer>第二条</commission_offer>。');
  start.parentNode = end.parentNode = mesText;
  mesText.childNodes.push(start, end);
  const skip = node => node === thRender;
  assert.equal(stripCommissionOfferDomResiduals(mesText, { isNodeSkipped: skip }), true);
  assert.equal(mesText.textContent, '工坊炉火正旺。前后。');
  assert.equal(stripCommissionOfferDomResiduals(mesText, { isNodeSkipped: skip }), false);
  assert.strictEqual(thRender.childNodes[0], iframe);
});

test('Commission detail styling aligns with codex paper sections and prevents parchment double-black currentColor borders', () => {
  const { getAwCodexCss } = require('../src/ui/styles/codexStyles');
  const css = getAwCodexCss();
  assert.doesNotMatch(
    css,
    /\[data-aw-comm-status\]\s+\.aw-lore-sec\s*\{[^}]*border:\s*0/,
    'must never reset .aw-lore-sec border shorthand to 0 (which resets top/right/bottom border-color to dark ink currentColor under .aw-codex-reader--parchment)'
  );
  const parchmentIdx = css.indexOf('.aw-codex-reader--parchment .aw-lore-sec');
  const commSecIdx = css.indexOf('#__aw_codex_modal__ [data-aw-comm-status] .aw-lore-sec');
  assert.ok(parchmentIdx > 0 && commSecIdx > parchmentIdx, 'commission .aw-lore-sec border-color guard follows parchment double-border rule');
  assert.match(css, /#__aw_codex_modal__\s+\[data-aw-comm-status\]\s+summary::-webkit-details-marker\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /#__aw_codex_modal__\s+\.aw-comm-mat-item\s*\{[\s\S]*?border-left:\s*2px solid color-mix\(in srgb,\s*var\(--aw-book-brass/);

  const page = createCommissionCodexPage();
  const item = {
    id: 'c1', status: 'available', grade: 'B', trade: 'alchemy', tradeLabel: '炼金',
    occult: true, occultTrait: '保留破晓定性', title: '安神饮', publisher: '艾琳',
    reason: '调理神思', materials: ['露蜜'], materialSpecs: [{ name: '露蜜', qty: '2', originHint: '树海北部采集' }],
    reward: '200银币', pickup: '前台面交'
  };
  const board = { enabled: true, occultEnabled: true, maxCount: 3, availableItems: [item], acceptedItems: [], abandonedItems: [] };
  const api = {
    commission: { getState: () => board },
    codex: { getDisclosureIndex: () => ({ rows: [{ kind: 'material', name: '露蜜', commissionPublic: true, commissionDefinition: '晨间微光甘露。', entryId: 'mat:lumi' }] }) },
    pool: { isDomainEnabled: () => true }
  };
  const ctx = { opts: { api } };
  const data = page.resolveContext(ctx, {});
  const article = page.units.article(data, {}, ctx);
  assert.match(article.summaryHtml, /class="aw-lore-meta aw-comm-paper-meta"/);
  assert.match(article.dossierHtml, /class="aw-lore-sec aw-comm-fold"\s+data-aw-comm-detail/);
  assert.match(article.dossierHtml, /class="aw-lore-sec aw-comm-mats-sec"/);
  assert.match(article.dossierHtml, /class="aw-comm-mat-item"\s+data-aw-comm-mat/);
  assert.match(article.dossierHtml, /data-aw-comm-occult-trait="1"/);
});

