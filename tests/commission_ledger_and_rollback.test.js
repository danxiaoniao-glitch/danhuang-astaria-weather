'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  COMMISSION_LEDGER_KEY,
  COMMISSION_ENABLED_KEY,
  COMMISSION_DEFAULT_MAX,
  COMMISSION_MIN_MAX,
  COMMISSION_MAX_CAP,
  COMMISSION_TRADE_LABELS,
  commissionLedgerClampMax,
  normalizeCommissionTrade,
  createEmptyCommissionLedger,
  normalizeCommissionLedger,
  parseCommissionOffersFromText,
  ingestCommissionOffers,
  mutateCommissionItemStatus,
  setCommissionPendingRefresh,
  commissionLedgerHasStaleFloor,
  vaultRollbackCommissionLedger,
  getActiveCommissionMaterialSet
} = require('../src/commissionLedger');
const {
  readVisibleDossierText,
  extractNarrativeBodyForCodex,
  extractAcquiredItemsFromMessage
} = require('../src/dossierParser');

test('parseCommissionOffersFromText parses literal & HTML-escaped <commission_offer> and ignores thinking blocks', () => {
  assert.equal(COMMISSION_LEDGER_KEY, 'astaria_commission_ledger');
  assert.ok(COMMISSION_ENABLED_KEY.includes('commission'));
  assert.equal(COMMISSION_DEFAULT_MAX, 3);
  assert.equal(COMMISSION_MIN_MAX, 1);
  assert.equal(COMMISSION_MAX_CAP, 6);
  assert.equal(commissionLedgerClampMax(99), 6);
  assert.equal(commissionLedgerClampMax(0), 1);
  assert.equal(COMMISSION_TRADE_LABELS.forging, '锻造');
  assert.equal(normalizeCommissionTrade('神秘学', { occultEnabled: false }), 'alchemy');
  assert.equal(normalizeCommissionTrade('神秘学', { occultEnabled: true }), 'occult');

  const rawReply = [
    '<thinking><commission_offer>[{"trade":"forging","title":"思维草稿不应被解析","materials":["幽魂矿×1"]}]</commission_offer></thinking>',
    '<gametxt>冒险者推开酒馆木门，炉火正暖。</gametxt>',
    '&lt;commission_offer&gt;',
    '[{"trade":"forging","title":"北境恒温铁甲修缮","publisher":"铁砧工坊","materials":["熔岩火岩×2","铁矿×3"],"reward":"240银币","summary":"需掺入火岩重锻胸甲内衬"},',
    ' {"trade":"cooking","title":"秋收麦酒酿造","publisher":"丰穗酒馆","materials":["《丰收祝圣金麦》×4"],"reward":"90银币","summary":"酿造庆典甜麦酒"}]',
    '&lt;/commission_offer&gt;'
  ].join('\n');

  const offers = parseCommissionOffersFromText(rawReply, { floor: 4, regionKey: 'nosgard', dayKey: '488-3-15', occultEnabled: false });
  assert.equal(offers.length, 2);
  assert.equal(offers[0].title, '北境恒温铁甲修缮');
  assert.equal(offers[0].trade, 'forging');
  assert.deepEqual(offers[0].materials, ['熔岩火岩', '铁矿']);
  assert.equal(offers[0].materialSpecs[0].qty, '2');
  assert.equal(offers[1].trade, 'cooking');
  assert.deepEqual(offers[1].materials, ['丰收祝圣金麦']);

  // Also supports pipe-formatted lines inside literal <commission_offer>
  const pipeReply = '<commission_offer>\n- [裁缝] 航海防水斗篷印染 | 委托人：雾港染坊 | 材料：乌贼魔墨囊×2、亚麻布×3 | 报酬：160银币 | 说明：印染耐海风褪色夜行斗篷\n</commission_offer>';
  const pipeOffers = parseCommissionOffersFromText(pipeReply, { floor: 5 });
  assert.equal(pipeOffers.length, 1);
  assert.equal(pipeOffers[0].trade, 'tailoring');
  assert.equal(pipeOffers[0].publisher, '雾港染坊');
  assert.deepEqual(pipeOffers[0].materials, ['乌贼魔墨囊', '亚麻布']);

  // dossierParser must completely hide <commission_offer> from narrative body and acquired-item scanner!
  assert.equal(readVisibleDossierText(rawReply, true), '冒险者推开酒馆木门，炉火正暖。');
  assert.equal(extractNarrativeBodyForCodex(pipeReply), '');
  assert.deepEqual(extractAcquiredItemsFromMessage(rawReply), []);
  assert.deepEqual(extractAcquiredItemsFromMessage(pipeReply), []);
});

test('vaultRollbackCommissionLedger strictly rolls back items, status transitions, supersession, and pendingRefresh to floor <= cutoff', () => {
  let ledger = createEmptyCommissionLedger(3);

  // Floor 2: initial 2 offers ingested
  const f2Offers = parseCommissionOffersFromText(
    '<commission_offer>[{"trade":"alchemy","title":"止血膏调配","publisher":"药师学徒","materials":["白桦树皮×2"]},{"trade":"forging","title":"炉温火岩补给","publisher":"老铁匠","materials":["熔岩火岩×1"]}]</commission_offer>',
    { floor: 2, regionKey: 'nosgard', dayKey: '488-3-15' }
  );
  ledger = ingestCommissionOffers(ledger, f2Offers, { floor: 2, regionKey: 'nosgard', dayKey: '488-3-15' }).ledger;
  assert.equal(ledger.items.length, 2);
  assert.equal(ledger.lastRefreshFloor, 2);

  // Floor 4: player accepts offer #1 and requests manual refresh
  const id1 = ledger.items[0].id;
  const id2 = ledger.items[1].id;
  ledger = mutateCommissionItemStatus(ledger, id1, 'accepted', 4).ledger;
  ledger = setCommissionPendingRefresh(ledger, true, 4, 'manual').ledger;
  assert.equal(ledger.items.find(i => i.id === id1).status, 'accepted');
  assert.equal(ledger.pendingRefresh.active, true);

  // Floor 6: manual refresh consumed and new offer generated (superseding unaccepted offer #2)
  const f6Offers = parseCommissionOffersFromText(
    '<commission_offer>[{"trade":"tailoring","title":"雪原皮靴缝制","publisher":"猎户行会","materials":["厚毛兽皮×2"]}]</commission_offer>',
    { floor: 6, regionKey: 'nosgard', dayKey: '488-3-16' }
  );
  ledger = ingestCommissionOffers(ledger, f6Offers, { floor: 6, regionKey: 'nosgard', dayKey: '488-3-16' }).ledger;
  assert.equal(ledger.pendingRefresh, null);
  assert.equal(ledger.items.find(i => i.id === id2).status, 'superseded');
  assert.equal(ledger.items.length, 3);

  // Floor 8: player abandons offer #1
  ledger = mutateCommissionItemStatus(ledger, id1, 'abandoned', 8).ledger;
  assert.equal(ledger.items.find(i => i.id === id1).status, 'abandoned');

  // Rollback to cutoff = 6: Floor 8 abandon undone -> offer #1 is accepted again, Floor 6 offer stays available
  assert.equal(commissionLedgerHasStaleFloor(ledger, 6), true);
  const at6 = vaultRollbackCommissionLedger(ledger, 6);
  assert.equal(at6.items.find(i => i.id === id1).status, 'accepted');
  assert.equal(at6.items.find(i => i.id === id2).status, 'superseded');
  assert.equal(at6.items.length, 3);

  // Rollback to cutoff = 4: Floor 6 refresh undone -> Floor 6 offer removed, offer #2 restored to available, pendingRefresh restored!
  const at4 = vaultRollbackCommissionLedger(at6, 4);
  assert.equal(at4.items.length, 2);
  assert.equal(at4.items.find(i => i.id === id1).status, 'accepted');
  assert.equal(at4.items.find(i => i.id === id2).status, 'available');
  assert.equal(at4.lastRefreshFloor, 2);
  assert.equal(at4.pendingRefresh?.active, true);
  assert.equal(at4.pendingRefresh?.requestedAtFloor, 4);

  // Rollback to cutoff = 2: Floor 4 acceptance & pendingRefresh undone -> both Floor 2 offers back to available!
  const at2 = vaultRollbackCommissionLedger(at4, 2);
  assert.equal(at2.items.length, 2);
  assert.equal(at2.items.every(i => i.status === 'available'), true);
  assert.equal(at2.pendingRefresh, null);
  assert.equal(commissionLedgerHasStaleFloor(at2, 2), false);

  const activeMats = getActiveCommissionMaterialSet(normalizeCommissionLedger(at2));
  assert.equal(activeMats.has('白桦树皮'), true);
  assert.equal(activeMats.has('熔岩火岩'), true);
});
