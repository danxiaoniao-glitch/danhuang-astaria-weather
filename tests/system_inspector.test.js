const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatVarVault, createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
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
const { SCRIPT_VERSION } = require('../src/versioning');
const { worldbook, worldbookHost } = require('./pack5in1_turn_fixture');

function fixture(rows = worldbook) {
  const vars = { astaria_weather_seed:'private-seed', stat_data:{ 世界:{ 时间:'489年5月5日 12:00', 地点:'白石镇-密文商店' },
    主角:{ 姓名:'密文主角', 背包:{密文背包:1} }, 事件:{密文事件:{ 状态:'密文' }} } };
  const messages = [{ role:'user', message:'密文发言' }];
  let writes = 0, reject = false, reads = 0;
  const host = { ...worldbookHost(rows), getLastMessageId:()=>messages.length-1, getChatMessages:()=>messages,
    getVariables(opts) { reads++; return opts.type === 'chat' ? vars : {}; },
    insertOrAssignVariables(patch) {
      if (reject) throw Error('host rejected commit');
      writes++;
      Object.assign(vars,patch);
    } };
  const values = new Map();
  const storage = { getItem:key=>values.get(key) ?? null, setItem:(key,value)=>values.set(key,value) };
  host.localStorage = storage;
  const prefsStore = createSharedPrefsStore(createUiLayoutVault(storage), {modCreature:{read:()=>true,write(){}}});
  const chatVars = createChatVarVault(host);
  const environmentExtensions = createEnvironmentExtensionRegistry();
  const phenologyExtensions = createPhenologyExtensions();
  const domains = createDomainRegistry();
  for (const spec of [createWeatherDomain(), createCreatureDomain(), createPhenologyDomain(phenologyExtensions,environmentExtensions),
    createMaterialDomain(), createBookDomain()]) domains.registerDomain(spec);
  const pools = createPoolCodexService(domains,storage);
  const injection = createInjectionRegistry(domains,id=>pools.getPoolPolicy(id).enabled);
  const coordinator = createTurnCoordinator({domains,pools,injection,estimateTokens:estimateTextTokens});
  const STATE = {creature:{entries:[]},lastSnapshot:null,bridgeResult:{ok:false,reason:'no_api'}};
  const runtime = createTurnRuntime({ h:chatVars.host, STATE, chatVars, domains, pools, injection, coordinator, prefsStore,
    readers:createHostReaders(chatVars.host), environmentExtensions, phenologyExtensions, isActive:()=>true });
  return { runtime, api:runtime.astariaApi, vars, messages, domains, injection, prefsStore, storage,
    io:()=>[reads,writes], reject:()=>{reject=true;} };
}
const value = (dto,label) => dto.sections.flatMap(s=>s.rows).find(r=>r.label===label)?.value;
const num = n => String(Number(n.toFixed(4)));
function verify(dto) {
  assert.deepEqual(Object.keys(dto),['sections']);
  assert.ok(Object.isFrozen(dto) && Object.isFrozen(dto.sections));
  for (const section of dto.sections) {
    assert.deepEqual(Object.keys(section),['stage','title','rows']);
    assert.ok(Object.isFrozen(section) && Object.isFrozen(section.rows));
    assert.ok(section.title && section.rows.length);
    for (const row of section.rows) {
      assert.deepEqual(Object.keys(row),['label','value']);
      assert.ok(Object.isFrozen(row));
      assert.equal(typeof row.label,'string');
      assert.equal(typeof row.value,'string');
      assert.ok(row.value.length);
    }
  }
  assert.doesNotMatch(JSON.stringify(dto),/密文|private|https?:|\.png|<|>|__proto__|NaN|undefined|\bnull\b|Infinity/);
}

test('系统检查：组合根、ready 与宿主 SDK 共用已提交的深冻结视图，不挂载旧制作台', async t => {
  const { bootAstariaWeather } = require('../src/main');
  const vars = { astaria_weather_seed: 'private-seed' };
  const host = {
    ...worldbookHost(), getLastMessageId: () => 0,
    getChatMessages: () => [{ message_id: 0, role: 'user', message: '出发' }],
    getVariables: opt => opt.type === 'message'
      ? { stat_data: { 世界: { 地点: '白石镇', 时间: '489年5月5日 12:00' } } } : vars,
    insertOrAssignVariables: patch => Object.assign(vars, patch)
  };
  const state = bootAstariaWeather(host);
  t.after(() => host.__astariaWeatherTeardown?.());
  const { api } = await host.AstariaWeather.ready;
  assert.equal(api, host.AstariaWeather.api);
  assert.equal(api, state.api);
  assert.ok(Object.isFrozen(api) && Object.isFrozen(api.debug));
  for (const method of ['createDefaultDevForm', 'previewEntry', 'saveEntry', 'exportWorldbook', 'importWorldbook']) {
    assert.equal(Object.hasOwn(api.authoring, method), false, method);
  }
  const dto = api.debug.getSystemInspector();
  verify(dto);
  assert.equal(value(dto, '当前楼层'), '0');
  assert.equal(value(dto, '温度'), num(api.store.getSnapshot().environment.axes.temperature));
  host.__astariaWeatherTeardown();
  assert.equal(value(api.debug.getSystemInspector(), '推演'), '等待当前楼层同步');
});

test('系统检查：真实合并书、当前裁决与注入槽同源；审计关闭仍可读，不重演、不写宿主', async () => {
  const {runtime,api,vars,io,injection} = fixture();
  const original = structuredClone(vars.stat_data);
  assert.equal(value(api.debug.getSystemInspector(),'推演'),'等待当前楼层同步');
  await runtime.syncLatest(true);
  const before = io();
  const dto = api.debug.getSystemInspector();
  verify(dto);
  assert.equal(api.debug.getSystemInspector({browseAll:true,peek:true}),dto);
  assert.deepEqual(io(),before);
  assert.deepEqual(vars.stat_data,original);
  assert.equal(api.debug.getLastTurnReport(),null);
  assert.deepEqual([...new Set(dto.sections.map(s=>s.stage))],['In','Decide','Out']);
  assert.equal(value(dto,'脚本版本'),SCRIPT_VERSION);
  const snap = api.store.getSnapshot();
  assert.equal(value(dto,'温度'),num(snap.environment.axes.temperature));
  assert.equal(value(dto,'安全'),num(snap.environment.axes.safety));
  assert.equal(value(dto,'生境安全'),num(snap.environment.ecology.habitatSafety));
  assert.equal(value(dto,'世界日期'),'489年5月5日');
  assert.match(value(dto,'天气与现象'),/深度 0 · 顺序 504/);
  assert.equal(value(dto,'魔力稳定度'),'无独立读数');
  assert.match(value(dto,'硬门未过（可重叠）'),/体型空间/);
  assert.match(value(dto,'生态失衡'),/驱动 .*检定 .*结算/);
  assert.ok(Number(value(dto,'书架候选'))>=Number(value(dto,'书架抽中')));
  for (const label of ['天象','魔物','现象','植物','材料']) assert.match(value(dto,`${label}来源（可重叠）`),/档案层 [1-9]/);
  const slots = injection.getTokenBreakdown().slots;
  assert.equal(Number(value(dto,'令牌估算合计')),slots.reduce((n,s)=>n+estimateTextTokens(vars[s.varKey].text),0));
  const encoded = JSON.stringify(dto);
  for (const id of ['weather','creature','phenology','material','book']) {
    for (const entry of api.domains.getCatalog(id).all) {
      if (entry.name?.length >= 4) assert.ok(!encoded.includes(entry.name),id);
    }
  }
});

test('系统检查：真实三层覆盖、规则拒入、清单模式、扩展与域修正，不透传任何自由文本', async () => {
  const manifest = { id:'custom_private',label:'密文清单',entryPrefix:'[DLC][密文]',fields:[],mode:'sampled' };
  const rows = [{ uid:0, comment:'[DLC][系统定义][密文]',disable:true,content:`<%# astaria-domain-manifest:v1 ${JSON.stringify(manifest)} %>` },
    { uid:1, comment:'[DLC][天气][密文天象]',content:`自然天象-密文天象:
  天象层级: 大区
  景象: 密文正文
  配图: https://private.example/image.png
  环境条件:
    寒暑: 0~100
  抽选调度:
    权重倍率: 1.35
<%# astaria-rules:v1 {"pool":{"weightMultiplier":1.5}} %>` },
    { uid:2,comment:'[DLC][天气][密文错误]',content:'自然天象-密文错误:\n  天象层级: 大区\n  环境条件:\n    寒暑: 65~12' }];
  const {runtime,api,domains} = fixture(rows);
  domains.registerDomain({id:'private_script',label:'密文脚本',modifierAxes:['axis.moisture','ecology.multiplier'],
    evaluate:()=>({name:'密文',pickedIds:['密文']}),applyModifiers:()=>({environmentPatch:{axes:{moisture:123}},ecologyMultiplier:1.25})});
  api.environment.registerDimension({id:'light',min:0,max:100,label:'密文光照',compute:()=>31});
  api.environment.registerDimension({id:'private_axis',min:0,max:100,label:'密文',compute:()=>42});
  api.environment.registerEnvironmentModifier({id:'private_effect',modify:()=>({axisDeltas:{temperature:7},safetyDelta:-2,
    weatherOverride:{kind:'rain',label:'密文覆写',icon:'密文'}})});
  await runtime.syncLatest(true);
  const dto = api.debug.getSystemInspector();
  verify(dto);
  assert.match(value(dto,'天象来源（可重叠）'),/显式规则块 1 · 自然 YAML 2/);
  assert.match(value(dto,'天象合并与准入'),/覆盖旧块 1 处.*规则拒入 1 条/);
  assert.match(JSON.stringify(dto),/清单：参与抽选/);
  assert.match(JSON.stringify(dto),/脚本注册/);
  assert.equal(value(dto,'光照'),'31');
  assert.equal(value(dto,'最终天色'),'雨');
  assert.match(value(dto,'环境扩展 1'),/温度 \+7.*安全 -2/);
  assert.equal(value(dto,'湿度'),'100');
  assert.match(value(dto,'扩展域覆写 · 湿度'),/指定 123 · 限幅后 100/);
  assert.match(value(dto,'扩展域覆写 · 生态倍率'),/1\.25/);
});

test('系统检查：被动总额、分域扣额与实际回执，不把主动或落选当成被动', async () => {
  const {runtime,api,messages,vars,prefsStore} = fixture();
  await prefsStore.setWakeQuotaConfig({greenLightMaxTotal:1,capMaterial:1});
  await runtime.syncLatest(true);
  const entries = api.domains.getCatalog('material').materials.filter(e=>!e.disabled && !e.occultExclusive && e.name.length>2);
  const mentions = entries.slice(0,8).map(e=>e.name).join('、');
  assert.ok(mentions);
  messages.push({role:'user',message:mentions},{role:'assistant',message:'密文回复'});
  await runtime.syncLatest(false);
  const dto=api.debug.getSystemInspector();
  verify(dto);
  const history = vars.astaria_weather_history;
  const keys = history.find(r=>r.msgId===2).wake.passiveKeys;
  assert.equal(keys.length,1);
  assert.equal(value(dto,'被动回执 / 有效总额'),`${keys.length} / 1`);
  assert.equal(value(dto,'材料扣额（含资源、必现）'),'1 / 1');
  assert.match(value(dto,'被动与资源增量令牌 / 预算'),/^[1-9]\d* \/ /);
  assert.match(value(dto,'命中后拦截'),/总额/);
  assert.equal(value(dto,'回执口径'),'本轮渲染并结算');
});

test('系统检查：宿主事件与星历仅返回枚举和聚合，不含名称、观测原文或脚本', async () => {
  const rows = [{ uid: 1, comment:'[俗名][阿斯塔利亚实时星历]', disable:false, content:`<% // 阿斯塔利亚全天体实时星历
const t = getvar('stat_data').世界.时间;
_%>
<阿斯塔利亚实时星历>
【基准时刻】<%= t %> | 观测地：密文地点 | 天幕：密文天幕
· 密文天体：密文方位
· 密文星环：密文亮度
</阿斯塔利亚实时星历>` },
    { uid:0,comment:'[DLC][系统定义][密文]',disable:true,content:`<%# astaria-domain-manifest:v1 ${JSON.stringify({
      id:'custom_private', label:'密文清单',entryPrefix:'[DLC][密文]',mode:'codex_only',fields:[],script:'密文脚本' })} %>` }];
  const {runtime,api,vars} = fixture(rows);
  vars.stat_data.世界.地点='萨赫拉-金蚀荒海';
  vars.stat_data.事件.随机灾厄={当前灾厄:'密文灾厄',状态:'爆发',所属地区:'萨赫拉'};
  await runtime.syncLatest(true);
  const dto = api.debug.getSystemInspector();
  verify(dto);
  assert.match(JSON.stringify(dto),/清单：仅图鉴/);
  assert.equal(value(dto,'识别灾厄事件'),'1');
  assert.equal(value(dto,'本地灾厄生效'),'是');
  assert.equal(value(dto,'本地阶段'),'爆发');
  assert.equal(value(dto,'局部抽选'),'灾厄占位');
  assert.match(value(dto,'大区天象增量'),/二级灾厄.*-22/);
  assert.equal(value(dto,'社区实时星历'),'已接入 · 俗名 · 2 项');
});

test('系统检查：扩展槽逐字不符不算回执，未知模式、域名和指令不能出站', async () => {
  const {runtime,api,domains,messages} = fixture([]);
  const entry = {id:'private_item',name:'密文遗物',summary:'密文档案'};
  domains.registerDomain({id:'private_relic',label:'密文扩展',manifest:{mode:'__proto__',script:'密文代码'},
    evaluate:()=>({}),worldbook:{parseEntries:()=>[entry]},
    vglDomain:{label:'密文标签',passive:true,cap:1,receiptSlot:'private_archive'}});
  let mismatch = true;
  api.injection.registerDeliverySlot({domainId:'private_relic',slotId:'private_archive',entryName:'密文标题',
    receiptSlotIds:['private_archive'],renderPrompt:({delivery})=>mismatch ? '密文错误内容' : delivery.slotTexts.private_archive});
  messages[0].message='密文遗物';
  await runtime.syncLatest(true);
  const rejected = api.debug.getSystemInspector();
  verify(rejected);
  assert.match(JSON.stringify(rejected),/清单：模式未识别/);
  assert.equal(value(rejected,'被动裁决通过（验槽前）'),'1');
  assert.equal(value(rejected,'被动回执 / 有效总额'),'0 / 4');
  mismatch = false;
  await runtime.syncLatest(false);
  const accepted = api.debug.getSystemInspector();
  verify(accepted);
  assert.equal(value(accepted,'被动回执 / 有效总额'),'1 / 4');
});

test('系统检查：零倍率与纯底盘不伪造唤醒，关域后不沿用旧评估', async () => {
  const {runtime,api,prefsStore,storage} = fixture();
  prefsStore.setTriggerFrequencyConfig({greenLightFreqMult:0});
  await runtime.syncLatest(true);
  const dto = api.debug.getSystemInspector();
  assert.equal(value(dto,'被动回执 / 有效总额'),'0 / 0');
  assert.equal(value(dto,'被动冷却'),'被动频率关闭');
  await api.pool.setDomainEnabled('plant',false);
  const changed = api.debug.getSystemInspector();
  assert.equal(value(changed,'植物启用'),'否');
  assert.equal(value(changed,'材料启用'),'是');
  assert.equal(value(changed,'随机分母'),undefined);
  storage.setItem('__astaria_weather_pure_chassis__','1');
  await runtime.syncLatest(false);
  const pure = api.debug.getSystemInspector();
  verify(pure);
  assert.equal(value(pure,'推演'),'纯底盘');
  assert.equal(value(pure,'被动回执 / 有效总额'),undefined);
  assert.equal(value(pure,'遭遇池'),undefined);
  assert.match(value(pure,'天气与现象'),/^启用/);
  assert.equal(value(dto,'植物启用'),'是');
});

test('系统检查：待机无虚拟气候；提交失败、截短、切聊均不泄漏其他楼层', async () => {
  const {runtime,api,vars,messages,reject} = fixture([]);
  delete vars.stat_data.世界.时间;
  await runtime.syncLatest(true);
  const standby = api.debug.getSystemInspector();
  verify(standby);
  assert.equal(value(standby,'推演'),'等待世界时间');
  assert.ok(standby.sections.every(s=>s.stage==='In'));
  vars.stat_data.世界.时间='489年1月1日 01:00';
  messages.push({role:'assistant',message:'密文'});
  await runtime.syncLatest(false);
  const dto = api.debug.getSystemInspector();
  assert.equal(value(dto,'世界日期'),'489年1月1日');
  reject();
  vars.stat_data.世界.时间='489年2月2日 03:00';
  await assert.rejects(runtime.syncLatest(false));
  assert.equal(api.debug.getSystemInspector(),dto);
  messages.pop();
  assert.equal(value(api.debug.getSystemInspector(),'世界日期'),undefined);
  runtime.changeChat();
  assert.equal(value(api.debug.getSystemInspector(),'世界日期'),undefined);
  assert.equal(value(dto,'世界日期'),'489年1月1日');
});
