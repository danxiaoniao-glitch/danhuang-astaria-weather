'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { worldbook, worldbookHost, scanFixtureCatalog } = require('./pack5in1_turn_fixture');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { setMemoShare, clearMemoShare } = require('../src/memoStorage');
const { createHostReaders } = require('../src/hostResolver');
const { createWeatherDomain } = require('../src/engine');
const { createCreatureDomain } = require('../src/creaturePool');
const { createPhenologyDomain, createPhenologyExtensions } = require('../src/phenology');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { createBookDomain } = require('../src/bookPool');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { estimateTextTokens } = require('../src/bridge');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createTurnCoordinator, createTurnRuntime } = require('../src/turnCoordinator');

test('previewTurnTokenStats syncs live switches, memoShare, 24F->25F consumed near expiry, pendingNear, bookShopIntent, and 450-token custom summary fuse', async () => {
  const vars = {
    astaria_weather_seed: 'sync-audit-24f',
    stat_data: {
      世界: { 地点: '诺瓦·瓦伦蒂亚城-中心街区', 时间: '复兴纪元489年-4月-12日-星期六-12:00' },
      主角: { 背包: [] }
    }
  };
  const messages = [
    { role: 'user', message: '走进瓦伦蒂亚中心街区。' },
    { role: 'assistant', message: '晴风拂过树冠长廊。' }
  ];
  const host = {
    ...worldbookHost(worldbook),
    getLastMessageId: () => messages.length - 1,
    getChatMessages: range => {
      if (range === '0-0') return messages.slice(0, 1);
      if (typeof range === 'number') return messages[range] ? [messages[range]] : [];
      return messages.slice();
    },
    getVariables: opts => (!opts || opts.type === 'chat' ? vars : {}),
    insertOrAssignVariables: patch => Object.assign(vars, patch),
    replaceVariables: next => {
      for (const k of Object.keys(vars)) delete vars[k];
      Object.assign(vars, next);
    }
  };
  const storageMap = new Map();
  const storage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: k => storageMap.delete(k)
  };
  const chatVars = createChatVarVault(host);
  const domains = createDomainRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  for (const spec of [
    createWeatherDomain(),
    createCreatureDomain(),
    createPhenologyDomain(phenologyExtensions),
    createMaterialDomain(),
    createBookDomain()
  ]) {
    domains.registerDomain(spec);
  }
  await scanFixtureCatalog(host, domains);
  let pureChassisFlag = false;
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {
    pureChassisMode: { read: () => pureChassisFlag, write: v => { pureChassisFlag = Boolean(v); } }
  });
  const pools = createPoolCodexService(domains, storage);
  const injection = createInjectionRegistry(domains);
  const coordinator = createTurnCoordinator({ domains, pools, injection, estimateTokens: estimateTextTokens });
  const STATE = {
    creature: { entries: domains.getCatalog('creature').all },
    catalog: domains.getCatalog('weather'),
    lastScanAt: Date.now(),
    lastSnapshot: null,
    bridgeResult: { ok: false, reason: 'no_api' }
  };
  const runtime = createTurnRuntime({
    h: chatVars.host,
    STATE,
    chatVars,
    domains,
    pools,
    injection,
    coordinator,
    prefsStore,
    readers: createHostReaders(chatVars.host),
    environmentExtensions: createEnvironmentExtensionRegistry(),
    phenologyExtensions,
    isActive: () => true,
    deferRuntimeAttachment: true
  });

  await runtime.syncLatest(true);
  const api = runtime.astariaApi;

  // 1. Built-in bookShop / material slots are split out cleanly; customDomainsTokens is strictly 0 when no custom domain is mounted
  const basePreview = api.injection.previewTokenStats();
  const full = api.injection.getTokenBreakdown();
  const slotsOnly = api.injection.getTokenBreakdown({ slotsOnly: true });
  assert.deepEqual(slotsOnly, { slots: full.slots });
  assert.ok(Object.isFrozen(slotsOnly.slots));
  assert.equal(full.bookShopTokens, basePreview.bookShopTokens);
  assert.ok(basePreview.bookShopTokens > 0, 'Valencia city normal turn previews slim <world_book_shop> tokens');
  assert.equal(basePreview.extensionsMounted, false);
  assert.equal(basePreview.extensionsTruncated, false);
  assert.equal(basePreview.customDomainsTokens, 0, 'built-in bookShop/material must never inflate customDomainsTokens');
  assert.equal(basePreview.customDomainsChars, 0);

  // 2. Toggling book domain OFF immediately zeroes bookShopTokens & bookWakeTokens in preview without needing a new chat floor
  api.pool.setDomainEnabled('book', false);
  const bookOffPreview = api.injection.previewTokenStats();
  assert.equal(bookOffPreview.bookShopTokens, 0);
  assert.equal(bookOffPreview.bookWakeTokens, 0);
  api.pool.setDomainEnabled('book', true);
  assert.ok(api.injection.previewTokenStats().bookShopTokens > 0);

  // 3. Queuing bookShopIntent immediately updates previewTurnTokenStats to <book_shop_prompt> token count
  const targetBook = domains.getCatalog('book').books.find(b => b.name === '雨林搭档培育手记') || domains.getCatalog('book').books[0];
  assert.ok(targetBook);
  const slimTokensBeforeIntent = api.injection.previewTokenStats().bookShopTokens;
  assert.equal(api.codex.queueBookShopIntent({ entryId: targetBook.id, mode: 'buy' }).ok, true);
  const intentPreview = api.injection.previewTokenStats();
  assert.notEqual(intentPreview.bookShopTokens, slimTokensBeforeIntent, 'queuing bookShopIntent updates bookShopTokens live');
  api.codex.clearBookShopIntent();

  // 4. Sharing memo pages updates memoShareTokens live in previewTurnTokenStats
  assert.equal(api.injection.previewTokenStats().memoShareTokens, 0);
  setMemoShare(chatVars.host, { name: '冒险备忘', noteText: '记录瓦伦蒂亚树海北部的风向与草药采摘路线。' });
  assert.ok(api.injection.previewTokenStats().memoShareTokens > 0, 'previewTurnTokenStats must pass host to count <memo_page_shown> live');
  clearMemoShare(chatVars.host);

  // 5. Pending near encounter preview -> consumed on completed assistant reply -> next-turn preview expires the consumed near prompt!
  const wildCreature = domains.getCatalog('creature').all.find(e => e && !e.disabled && e.admission?.channel !== 'companion');
  assert.ok(wildCreature);
  const baselineCreatureTokens = api.injection.previewTokenStats().creatureTokens;
  const nearDto = await api.codex.triggerNearInspection(wildCreature.name, 1);
  assert.equal(nearDto?.status, 'pendingNear');
  const queuedNearPreview = api.injection.previewTokenStats();
  assert.ok(queuedNearPreview.creatureTokens > baselineCreatureTokens + 150, 'queued pendingNear immediately previews near creature prompt tokens');

  // User sends floor 2, AI finishes floor 3 consuming the near encounter
  messages.push({ role: 'user', message: '向前靠近观察那只生灵的动向。' }); // floor 2
  await runtime.syncLatest(false, { skipCodex: true });
  messages.push({ role: 'assistant', message: '那只生灵从林影间抬起头，随后隐入灌木深处。' }); // floor 3 (completed assistant!)
  await runtime.syncLatest(false);

  // Sitting on completed assistant floor 3, vars.astaria_creature_inject still holds floor 3's delivered near prompt,
  // BUT previewTurnTokenStats() previews floor 4 (nextMsgId = msgId + 1) and must drop the already-consumed near encounter!
  assert.match(vars.astaria_creature_inject?.text || '', /（近距遭遇）/, 'floor 3 committed var had the near encounter');
  const postEncounterNextTurnPreview = api.injection.previewTokenStats();
  assert.ok(
    postEncounterNextTurnPreview.creatureTokens < queuedNearPreview.creatureTokens - 150,
    `next-turn preview after completed near floor must drop consumed near prompt (${postEncounterNextTurnPreview.creatureTokens} vs ${queuedNearPreview.creatureTokens})`
  );

  // 6. pureChassisMode retains 1-line phenology chassis monitor while zeroing creature, material, bookWake, bookShop, memoShare
  prefsStore.patch({ pureChassisMode: true });
  const purePreview = api.injection.previewTokenStats();
  assert.ok(purePreview.phenologyTokens > 0 && purePreview.phenologyTokens < 80, 'pureChassisMode retains 1-line 现象监测 chassis line');
  assert.equal(purePreview.creatureTokens, 0);
  assert.equal(purePreview.materialTokens, 0);
  assert.equal(purePreview.bookWakeTokens, 0);
  assert.equal(purePreview.bookShopTokens, 0);
  assert.equal(purePreview.memoShareTokens, 0);
  prefsStore.patch({ pureChassisMode: false });

  // 7. Mounting a real custom domain into summary slot 'extensions' exceeding 200/450 tokens sets extensionsMounted=true & extensionsTruncated=true
  const longSummary = '星界裂隙观测记录：每次潮汐脉冲都会在晶石阵列上留下独特的谐振波纹。'.repeat(25);
  domains.registerDomain({
    id: 'astral_rift_custom',
    evaluate: () => ({ customSummary: longSummary })
  });
  injection.registerSummarySlot();
  await runtime.syncLatest(false, { skipCodex: true });
  const extPreview = api.injection.previewTokenStats();
  assert.equal(extPreview.extensionsMounted, true);
  assert.equal(extPreview.extensionsTruncated, true, 'real custom summary slot exceeding 450 tokens sets extensionsTruncated=true');
  assert.ok(extPreview.extensionsTokens > 0 && extPreview.extensionsTokens <= 450);
  assert.equal(extPreview.customDomainsTokens, extPreview.extensionsTokens);

  // 8. changeChat resets published breakdown so stale cross-chat slot counts never linger
  runtime.changeChat();
  assert.deepEqual(api.injection.getTokenBreakdown()?.slots || [], []);
  assert.deepEqual(api.injection.getTokenBreakdown({ slotsOnly: true }), { slots: [] });
});
