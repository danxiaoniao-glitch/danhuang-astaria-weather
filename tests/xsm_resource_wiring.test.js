const test = require('node:test');
const assert = require('node:assert/strict');
const { createMaterialDomain } = require('../src/floraMaterialPool');
const { impactSiteKey } = require('../src/impactBridge');
const { createAuthoringRegistry } = require('../src/authoringRegistry');

const natural = `环境条件:
  出现大区: augustium
  适用月份: [5]
  出现时段: 夜晚
  出现地貌: 森林
  天色前提: 雨
  魔力: [30, 45]
抽选调度:
  基础权重: 2`;
const legacy = { regionIds:['augustium'], months:[5], periods:['night'], terrainTags:['forest'],
  skyGroups:[[{kind:'weather',value:'雨'}]], plantAxisGate:{axes:{mana:[30,45]}}, baseWeight:2 };
const raw = (domain, rules, prefix='') => ({uid:42,comment:`[DLC][${domain==='plant'?'植物':'材料'}][试件]`,
  content:`核心定义: 一片青色薄片。\n${prefix}${rules}`});
const block = (id, rule) => `<%# astaria-${id}-rules:v1\n${JSON.stringify(rule)}\n%>`;
const env = {location:{regionId:'augustium',siteTags:['forest'],isOutdoor:true},axes:{mana:45},weather:{kind:'rain'},
  time:{month:5,periodId:'night',totalSlots:3},ecology:{gateMode:'wild'}};
for (const id of ['plant','material']) {
  for (const [format,rules] of [['yaml',natural],['ejs',block(id,legacy)]]) {
    test(`${id} ${format}: source-only rules control local gates and actual selection`, () => {
      const domain = createMaterialDomain();
      const catalog = domain.worldbook.parseEntries([raw(id,rules)]);
      const [entry] = catalog.all;
      assert.ok(entry); assert.deepEqual(entry.diagnostics,[]);
      const run = (envView=env, linked=true, msgId=1) => domain.evaluate({catalog,envView,turnCtx:{msgId},signalCtx:{
        activeImpacts: linked && id==='material' ? [{entryId:entry.id,domain:id,guaranteed:true,multiplier:1,
          sourceName:'试验',sourceId:'test',siteKey:impactSiteKey(envView.location),appliesAtSlot:3}] : [] }});
      const selected = run();
      assert.equal(selected.rows[0].weight,3);
      if (id==='material') {
        assert.deepEqual(selected.pickedIds,[entry.id]); assert.deepEqual(run(env,false).materials,[]);
      } else {
        assert.equal(selected.plantPoolSummary.totalWeight,3);
        assert.ok(Array.from({length:30},(_,i)=>run(env,false,i).plantFar).includes(entry));
      }
      for (const mismatch of [{location:{...env.location,regionId:'sahra'}},{time:{...env.time,month:4}},
        {time:{...env.time,periodId:'noon'}},{axes:{mana:46}},{weather:{kind:'clear'}}]) {
        const denied = run({...env,...mismatch});
        assert.equal(denied.rows[0].localGatePassed,false); assert.deepEqual(denied.pickedIds,[]);
        assert.equal(denied.plantFar,null); assert.deepEqual(denied.materials,[]);
      }
      assert.equal(run({...env,location:{...env.location,siteTags:['desert']}}).rows[0].weight,1.5);
    });
  }
  test(`${id}: mixed rules override W3 and inspect/preview preserve sources and diagnostics`, () => {
    const reg = createAuthoringRegistry();
    const source = raw(id,`${natural}\n${block(id,{baseWeight:1,months:[6]})}`,'出现大区: 全大陆\n时令: 10月\n');
    const info = reg.inspectEntry(id,source);
    assert.equal(info.sourceFormat,'mixed'); assert.equal(info.explicitRule.baseWeight,2);
    assert.equal(info.sources.baseWeight.layer,3); assert.match(info.narrativeContent,/一片青色薄片/);
    assert.doesNotMatch(info.narrativeContent,/环境条件|astaria-/);
    assert.ok(info.diagnostics.some(d=>d.code==='LEGACY_BLOCK_OVERRIDDEN'));
    const preview = reg.previewEntry(id,{name:'试件',sourceEntry:source,content:info.narrativeContent});
    assert.equal(preview.content,source.content); assert.equal(preview.canSave,true);
    const bad = reg.previewEntry(id,{name:'试件',content:'核心定义: 薄片。\n环境条件:\n  适用月份: 13月'});
    assert.equal(bad.canSave,false);
    const domain=createMaterialDomain(),catalog=domain.worldbook.parseEntries([source]);
    const run=envView=>domain.evaluate({catalog,envView,turnCtx:{msgId:1}}).rows[0];
    assert.equal(run(env).weight,3); assert.equal(run({...env,location:{...env.location,regionId:'sahra'}}).weight,0);
  });
}
test('an unavailable built-in cannot be inspected, previewed, imported, exported, evaluated or saved through an alias',async()=>{
  const available=new Set(['phenology','material']);
  const reg=createAuthoringRegistry(null,null,null,null,null,id=>available.has(id));
  for(const [alias,id] of [['phenomena','phenology'],['plant','material'],['material','material']]) {
    available.add(id); assert.ok(reg.getDomainMeta(alias)); available.delete(id);
    for(const op of [()=>reg.getDomainMeta(alias),()=>reg.inspectEntry(alias,{}),()=>reg.previewEntry(alias,{}),
      ()=>reg.importWorldbook(alias,{}),()=>reg.exportWorldbook(alias,[]),()=>reg.evaluateDraftLive(alias,{})]) assert.throws(op,/Unavailable authoring domain/);
    await assert.rejects(reg.saveEntry(alias,{}),/Unavailable authoring domain/);
  }
});
