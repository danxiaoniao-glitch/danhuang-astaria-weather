'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Z_LAYER } = require('../src/hostResolver');
const { uiResolveCommissionEnabled } = require('../src/ui/host/domUtils');
const { getAwCommissionCss } = require('../src/ui/styles/commissionStyles');
const {
  COMMISSION_POPOVER_ID,
  ensureCommissionSpineBookmark,
  syncCommissionHeaderBookmark,
  commissionSyncPopover,
  commissionClosePopover,
  commissionDestroyBookmark,
  stripCommissionOfferDomResiduals
} = require('../src/ui/units/commissionBookmarkUnit');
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

test('Z_LAYER.COMMISSION_POPOVER sits strictly above CODEX_MODAL and below TEXT_POPOVER, and CSS obeys visual baseline', () => {
  assert.ok(Z_LAYER.COMMISSION_POPOVER > Z_LAYER.CODEX_MODAL, 'COMMISSION_POPOVER > CODEX_MODAL');
  assert.ok(Z_LAYER.COMMISSION_POPOVER < Z_LAYER.TEXT_POPOVER, 'COMMISSION_POPOVER < TEXT_POPOVER');

  const css = getAwCommissionCss();
  assert.ok(css.includes(String(Z_LAYER.COMMISSION_POPOVER)), 'CSS uses Z_LAYER.COMMISSION_POPOVER');
  assert.doesNotMatch(css, /#8b3a2b/i, 'zero #8b3a2b regression');
  assert.doesNotMatch(css, /--theme-primary-bg/i, 'zero --theme-primary-bg regression');

  // Every font-size < 12px must use calc(Npx * var(--aw-font-scale, 1))
  const bareSmallFontRe = /font(?:-size)?\s*:\s*(?:[0-9]{3}\s+)?(?:[0-9]|1[01])(?:\.[0-9]+)?px/g;
  assert.equal(bareSmallFontRe.test(css), false, 'all < 12px font sizes must scale with var(--aw-font-scale, 1)');
  assert.equal(COMMISSION_POPOVER_ID, '__aw_commission_popover__');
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

  // Exercise bookmark anchor helpers cleanly
  const spineParent = {
    children: [],
    appendChild(el) { el.parentNode = this; this.children.push(el); },
    ownerDocument: {
      createElement: tag => ({
        tagName: tag.toUpperCase(),
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = String(v); },
        removeAttribute(k) { delete this.attrs[k]; },
        classList: { toggle() {} }
      })
    }
  };
  const closeBtn = { parentNode: null };
  const headActions = {
    children: [closeBtn],
    querySelector: () => null,
    insertBefore(el, ref) {
      el.parentNode = this;
      const i = this.children.indexOf(ref);
      this.children.splice(i, 0, el);
    }
  };
  closeBtn.parentNode = headActions;
  const headDiv = { ownerDocument: spineParent.ownerDocument, querySelector: () => headActions };
  const mockModal = { querySelectorAll: () => [...spineParent.children, ...headActions.children.filter(c => c !== closeBtn)] };
  const shell = { bookSpread: spineParent };
  const ctx = { UI: { codexModal: mockModal, commissionEnabled: true, commissionOpen: false }, opts: {} };

  const spineBtn = ensureCommissionSpineBookmark(shell, ctx);
  const headBtn = syncCommissionHeaderBookmark(shell, headDiv, closeBtn, ctx);
  assert.ok(spineBtn, 'desktop spine bookmark created inside bookSpread');
  assert.strictEqual(headActions.children[0], headBtn, 'mobile bookmark inserted immediately before close button');
  assert.strictEqual(headActions.children[1], closeBtn);
  commissionSyncPopover(ctx);
  commissionClosePopover(ctx.UI);
  commissionDestroyBookmark(ctx.UI);
});
