'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveLocation } = require('../src/regions');
const { parseCreatureEntries } = require('../src/creatures');
const { createTurnRuntime } = require('../src/turnCoordinator');
const { createInitialUiState } = require('../src/ui/host/domUtils');
const { createCreatureCodexPage } = require('../src/ui/pages/creatureCodexPage');
const { ensureWorkbenchShell, destroyWorkbenchShell } = require('../src/ui/units/splitShellUnit');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); }
  };
}

test('codexPresentationService: unevaluated wild monster projects probFrac === null instead of 0 and exposes radarProbabilityReason', () => {
  const entries = parseCreatureEntries([
    {
      uid: 101,
      comment: '[DLC][魔物][蓝伞活菇]',
      enabled: true,
      content: [
        '蓝伞活菇:',
        '  生物分类: 自然魔物',
        '  生命层级: 第一层级',
        '  出现大区: 无尽树海',
        '  出现子区: 无尽树海北部',
        '  核心定义: 伞盖泛着微弱冷光的林地活菇。'
      ].join('\n')
    },
    {
      uid: 102,
      comment: '[DLC][魔物][红斑毒菇]',
      enabled: true,
      content: [
        '红斑毒菇:',
        '  生物分类: 自然魔物',
        '  生命层级: 第一层级',
        '  出现大区: 无尽树海',
        '  出现子区: 无尽树海北部',
        '  核心定义: 散布红斑孢子的林地毒菇。'
      ].join('\n')
    }
  ]);
  const [unevaluatedWild, cooldownWild] = entries;
  const creatureState = {
    entries,
    rows: [
      {
        entry: cooldownWild,
        probability: 0,
        radarProbability: 0,
        radarProbabilityReason: '场景冷却，不重抽',
        weight: 0,
        eligibleHere: false
      }
    ],
    unlocked: {},
    fragmentLights: {}
  };
  const api = createTurnRuntime({
    h: {},
    STATE: { creature: creatureState, lastSnapshot: null },
    chatVars: { getSnapshot: () => ({}) },
    domains: {
      getCatalog: id => (id === 'creature' ? { all: entries } : { all: [] }),
      getEvaluatedState: () => null
    },
    pools: { readJournal: () => [], replay: () => ({ seen: [] }) },
    prefsStore: { get: () => false },
    readers: { getLatestMessageId: () => 0 },
    environmentExtensions: {},
    phenologyExtensions: {},
    injection: {},
    isActive: () => true,
    deferRuntimeAttachment: true
  }).astariaApi;

  const unevalPres = api.codex.getEntryPresentation({ domain: 'creature', entryId: unevaluatedWild.codexId });
  assert.equal(unevalPres.poolSource, 'wild');
  assert.equal(unevalPres.probFrac, null, 'unevaluated wild monster (!row) must return null rather than 0');
  assert.equal(unevalPres.radarProbabilityReason, null);

  const cooldownPres = api.codex.getEntryPresentation({ domain: 'creature', entryId: cooldownWild.codexId });
  assert.equal(cooldownPres.poolSource, 'wild');
  assert.equal(cooldownPres.probFrac, 0);
  assert.equal(cooldownPres.radarProbabilityReason, '场景冷却，不重抽');
});

test('creatureCodexPage & geography: probFrac === null renders 本区概率 — (never 0%), 0% exposes 冷却中 / 近观优先, and 真菌洼地 resolves to endless_trees/trees_outposts', () => {
  const loc = resolveLocation('阿斯塔利亚大陆南部区域-无尽树海-浅层区域-真菌洼地-荧光树洞');
  assert.equal(loc.regionId, 'endless_trees');
  assert.equal(loc.subRegionId, 'trees_outposts');
  assert.equal(loc.explicitSubRegionId, 'trees_outposts');
  assert.equal(loc.isOutdoor, true);
  assert.equal(loc.sanctuary, null);

  const legacyLoc = resolveLocation('永寂雷林与真菌洼地');
  assert.equal(legacyLoc.regionId, 'endless_trees');
  assert.equal(legacyLoc.subRegionId, 'trees_thunder_rot');

  const { JSDOM } = (() => {
    try { return require('jsdom'); } catch { return { JSDOM: null }; }
  })();
  if (!JSDOM) return;

  const dom = new JSDOM('<!doctype html><html><body><div id="modal"></div></body></html>');
  try {
    const doc = dom.window.document;
    const modal = doc.getElementById('modal');
    const monsters = [
      { codexId: 'm_blue_shroom', name: '蓝伞活菇', category: '自然魔物', lifeLevel: { min: 1, max: 1 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] },
      { codexId: 'm_red_shroom', name: '红斑毒菇', category: '自然魔物', lifeLevel: { min: 1, max: 2 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] },
      { codexId: 'm_brown_shroom', name: '褐伞活菇', category: '自然魔物', lifeLevel: { min: 1, max: 1 }, admission: { channel: 'wild_encounter', poolEligible: true }, fragments: [] }
    ];
    const presById = {
      m_blue_shroom: { poolSource: 'wild', probFrac: null, radarProbabilityReason: null, admission: monsters[0].admission, activeHere: false },
      m_red_shroom: { poolSource: 'wild', probFrac: 0, radarProbabilityReason: '场景冷却，不重抽', admission: monsters[1].admission, activeHere: false },
      m_brown_shroom: { poolSource: 'wild', probFrac: 0, radarProbabilityReason: '本轮近观优先', admission: monsters[2].admission, activeHere: false }
    };
    const UI = createInitialUiState('《》');
    UI.codexHeroSeen = true;
    UI.codexOpen = true;
    UI.codexDomain = 'creature';
    UI.doc = doc;
    const api = {
      domains: {
        getCatalog: d => (d === 'creature' ? { all: monsters, entries: monsters } : { all: [], plants: [], materials: [] }),
        getEvaluatedState: d => (d === 'creature' ? { enabled: true, entries: monsters, rows: [], unlocked: {}, fragmentLights: {} } : {})
      },
      codex: {
        getDomainCodex: () => ({ unlocked: { m_blue_shroom: true, m_red_shroom: true, m_brown_shroom: true }, fragmentLights: {}, imageUnmasked: {} }),
        getEntryPresentation: ref => presById[ref?.entryId] || null,
        getDisclosureIndex: () => ({ rows: [] })
      },
      pool: {
        isDomainEnabled: () => true,
        setDomainEnabled: () => {},
        getItemPolicy: () => ({ mode: 'normal', muted: false }),
        getGlobalPolicy: () => ({ unlockedMode: 'downweight', hideSeenOnMap: false })
      },
      store: {
        getPrefs: () => ({ disclosureCardsEnabled: true, disclosureCardsMax: 2 }),
        getPureChassisMode: () => false
      }
    };
    const ctx = { UI, opts: { api }, host: { localStorage: createMemoryStorage() }, savePrefs() {}, renderAll() {} };
    const shell = ensureWorkbenchShell(modal, ctx);
    const creaturePage = createCreatureCodexPage(ctx);
    creaturePage.render(ctx, shell, { selectedId: 'm_blue_shroom', subkind: 'monster' }, { domainChanged: true });
    const creatureHtml = shell.bodyDiv.innerHTML;

    assert.ok(creatureHtml.includes('本区概率 —'), 'probFrac === null renders 本区概率 — instead of 0%');
    assert.ok(!creatureHtml.includes('蓝伞活菇</b></div><div class="aw-codex-item-sub">[自然魔物] · 第1层级</div></div><span class="aw-tag-pill" data-aw-admission-channel="wild">本区概率 0%'), 'null probFrac never shows 本区概率 0%');
    assert.ok(creatureHtml.includes('本区概率 0% · 冷却中'), 'locked cooldown 0% exposes 冷却中');
    assert.ok(creatureHtml.includes('本区概率 0% · 近观优先'), 'nearActive 0% exposes 近观优先');

    destroyWorkbenchShell(shell);
  } finally {
    dom.window.close();
  }
});
