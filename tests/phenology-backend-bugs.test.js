const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { parsePhenomenaEntries, evaluatePhenomenaRule } = require('../src/phenologyRuleEngine');
const { computeWorldWeather } = require('../src/engine');
const { buildPromptResult, getRealismTokenStats, estimateTextTokens, saveWeatherToChat } = require('../src/bridge');
const { REGIONS, SUBREGION_BY_ID } = require('../src/regions');
const book = require('../worldbooks/[DLC][现象][世界现象].json');
const entries = parsePhenomenaEntries(book);
const byUid = uid => entries.find(e=>book.entries[uid].comment.endsWith(`[${e.name}]`));
const snapshot = computeWorldWeather({seed:'regression',worldLocation:'诺斯加德-白港'});
const studio = host => createAuthoringRegistry(host,()=>{},()=>snapshot,()=>null);

test('new non-weather entries use the same selective policy as weather; key and strategy agree',()=>{
  const a=studio({}); a.registerAdapter('custom_test',{entryPrefix:'[DLC][测试]'});
  for(const id of ['phenology','creature','custom_test']) for(const key of [undefined,[],[' ',' 自定 ']]) {
    const e=a.previewEntry(id,{name:' 样例 ',key}).entry;
    assert.equal(e.strategy.type,'selective');assert.deepEqual(e.key,key?.length?['自定']:['样例','蛋黄鸟派脚本托管中']);
    assert.deepEqual(e.key,e.strategy.keys);assert.equal(e.strategy.scan_depth,'same_as_global');assert.deepEqual(e.strategy.keys_secondary,{logic:'and_any',keys:[]});
    assert.equal(e.enabled,true);assert.equal(e.disable,false);assert.equal(e.constant,false);assert.equal(e.probability,100);
    for(const field of ['position','recursion','effect','extra']) assert.ok(e[field]);
  }
});

test('saving a body does not replace host policy, and repairs incomplete legacy policies',async()=>{
  const form={name:'样例',targetBook:'测试',fields:{景象:'改后'}};
  const title='[DLC][现象][样例]';
  const original={uid:19,comment:title,name:title,depth:7,order:321,role:'assistant',displayIndex:3,keysecondary:['甲'],selectiveLogic:2,
    scanDepth:3,vectorized:false,enabled:false,disable:true,extra:{opaque:[9]},probability:47,position:{type:'after_character_definition'},
    effect:{sticky:7},recursion:{prevent_incoming:false},thirdParty:{v:1}};
  let rows;
  const a=studio({getWorldbook:async()=>rows,createOrReplaceWorldbook:async(_,v)=>{rows=v;}});
  for(const policy of [{type:'constant',opaque:true},{type:'selective',keys:['自定'],scan_depth:8},{type:'vectorized',keys:[]}]) {
    rows=[{...original,strategy:policy}]; await a.saveEntry('phenology',form);
    for(const [k,v] of Object.entries(original))assert.deepEqual(rows[0][k],v,k);
    assert.deepEqual(rows[0].strategy,policy);assert.match(rows[0].content,/改后/);
  }
  for(const extra of [{},{constant:true},{strategy:{type:'selective',keys:[],scan_depth:4}}]) {
    rows=[{...original,...extra}];await a.saveEntry('phenology',form);
    assert.equal(rows[0].strategy.type,extra.constant?'constant':'selective');assert.ok(rows[0].strategy.keys.includes('样例'));
  }
  await a.saveEntry('phenology',{...form,key:['改词'],probability:0,position:{depth:2}});assert.deepEqual(rows[0].strategy.keys,['改词']);assert.equal(rows[0].probability,0);
  assert.deepEqual(rows[0].position,{...original.position,depth:2});
  const unreadable=studio({getWorldbook:async()=>{throw Error('read failed');},createOrReplaceWorldbook:()=>assert.fail('must not replace')});
  assert.equal((await unreadable.saveEntry('phenology',form)).ok,false);
});

test('all real dossiers exclude UID 32 and expose only parsed narrative fields; 4a previews old and new labels',()=>{
  assert.equal(entries.length,48);assert.equal(byUid(32),undefined);
  assert.deepEqual(['good','neutral','bad'].map(v=>entries.filter(e=>e.rule.valence===v).length),[16,16,16]);
  assert.equal(entries.filter(e=>e.rule.severity==='extreme').length,4);
  for(const e of entries){assert.ok(e.summary&&e.hook&&e.travelerNote);assert.ok(!e.summary.includes(e.travelerNote));}
  assert.deepEqual(parsePhenomenaEntries([{comment:'[现象][普通]',constant:true},{comment:'[现象][总览]'}]),[]);
  const a=studio({});for(const fields of [{现象性质:'好',旅途钩子:'留步',常见地带:'全大陆',显现时机:'魔力-低'},
    {现象分类:'良性',叙事钩子:'留步',适用大区:'全大陆',关联趋势:'主趋势：魔力',显现时机:'低平稳定'}]) {
    const live=a.evaluateDraftLive('phenology',{name:'草案',fields:{...fields,旅人手记:'私密',景象:'可见'}},{slots:{mana:52}});
    assert.equal(live.rule.valence,'good');assert.equal(live.hook,'留步');assert.equal(live.summary,'可见');assert.doesNotMatch(live.cue,/私密/);
  }
});

test('studio cue matches the delivered worldbook fragment, even when optional fields are empty',()=>{
  for (const [summary, hook] of [['微雨','循光'],['','循光'],['微雨',''],['','']]) {
    const live=studio({}).evaluateDraftLive('phenology',{name:'微雨',fields:{现象分类:'良性',现象烈度:'轻度',景象:summary,叙事钩子:hook,旅人手记:'不公开的手记'}});
    const expected=['【现象】微雨（良性·轻度）',summary && `景象: ${summary}`,hook && `叙事钩子: ${hook}`].filter(Boolean).join('\n');
    assert.equal(live.cue,expected);
    const {text}=buildPromptResult(snapshot,{phenology:{active:[live]}});
    assert.ok(text.includes('\n'+live.cue+'\n[自由让步]'));
    assert.doesNotMatch(text,/旅人手记|不公开的手记/);
  }
});

test('season matrix probes real night, coastal subregion, weather prerequisites and fixed moon broadcasts',()=>{
  const rows=Object.values(require('../worldbooks/[DLC][拓展][世界天象拓展].json').entries);
  const catalog=require('../src/loreScanner').parseLoreEntries(rows);
  const snap=computeWorldWeather({seed:'astaria-default',worldLocation:'奥古斯提姆帝国',loreCatalog:catalog});
  const a=createAuthoringRegistry({},()=>{},()=>snap,()=>catalog);
  for(const [name,regions] of [['流星雨',[]],['雾天',[]],['沙尘暴',['sahra']],['极光爆发',[]],['绿闪',['augustium']],
    ['虚海倒影',['augustium','bernes_fog','vania_peaks','elven_court','solentis']],['魔力落潮',[]]]) {
    const raw=rows.find(r=>r.comment.endsWith(`[${name}]`));
    const {heatmap}=a.evaluateDraftLive('weather',{name,content:raw.content,comment:raw.comment});
    assert.ok(heatmap.some(r=>r.seasons.some(p=>p>0)),name);
    for(const id of regions)assert.ok(heatmap.find(r=>r.regionId===id).seasons.some(p=>p>0),name+'/'+id);
    if(name==='魔力落潮')assert.ok(heatmap.some(r=>r.seasons[3]===100));
    if(name==='雾天')assert.ok(heatmap.some(r=>r.seasons.some(p=>p>0)));
  }
});

test('shared month suffix retains every listed month without changing ranges or annual fallback',()=>{
  const {parseMonths}=require('../src/loreScanner');
  for (const [text,expected] of [['10/11/12月',[10,11,12]],['4、5、6月',[4,5,6]],['1,2,3月',[1,2,3]],
    ['1，2，3月',[1,2,3]],['10 11 12月',[10,11,12]],['4至8月',[4,5,6,7,8]],['12月除外',[12]],['全年',null],['全年（12月除外）',null]]) {
    assert.deepEqual(parseMonths(text),expected,text);
  }
});

test('mixed whole-region and specific sites are an exact union, exclusions take precedence',()=>{
  for(const e of entries){
    const subLine=/适用子区[：:]([^\n]+)/.exec(e.body)[1];
    const expected=Object.values(SUBREGION_BY_ID).filter(s=>subLine.includes(s.name)).map(s=>s.id);
    assert.deepEqual(e.rule.subRegions,expected,e.name);
  }
  const siteMatches=(e,regionId,subRegionId)=>evaluatePhenomenaRule({...e,rule:{...e.rule,valence:'neutral',severity:'moderate'}},
    {location:{regionId,subRegionId},tags:new Set(),view:{axes:{intensity:50},time:{month:6}}},{}).siteMatches;
  const mire=byUid(42);
  for(const r of REGIONS) for(const s of r.subRegions)assert.equal(siteMatches(mire,r.id,s.id),r.id==='wailing_swamp'||mire.rule.subRegions.includes(s.id));
  const [legacy]=parsePhenomenaEntries([{comment:'[现象][排除]',content:'常见地带：全大陆（除诺斯加德联盟外）'}]);
  assert.equal(siteMatches(legacy,'nosgard','nosgard_whiteport'),false);assert.equal(siteMatches(legacy,'solentis','solentis_bay'),true);
  const quake=byUid(15);assert.equal(siteMatches(quake,'vania_peaks','vania_cloudsea'),false);assert.equal(siteMatches(quake,'solentis','solentis_roaring'),false);assert.equal(siteMatches(quake,'solentis','solentis_bay'),true);
});

test('trend heads ignore aftermath prose; annual exclusions are hard, preferences are not',()=>{
  assert.deepEqual(byUid(14).rule.slotGates.map(g=>g.slot),['imbalance','mana']);
  for(const uid of [4,6]) assert.deepEqual(byUid(uid).rule.excludedMonths,[12]);
  assert.deepEqual(byUid(9).rule.months,[]);assert.deepEqual(byUid(9).rule.seasons,[]);assert.deepEqual(byUid(9).rule.preferredMonths,[3,4,5,6]);
  const gate=byUid(27).rule.slotGates[0];assert.deepEqual([gate.slot,gate.min,gate.max],['cold',0,45]);
  const site={location:{},tags:new Set(),view:{time:{},axes:{}}};
  for(const value of [0,44.99,45,64.99,65])assert.equal(evaluatePhenomenaRule(byUid(27),site,{cold:value}).requirements[0].met,value<45);
});

test('actual floor prompt and token slices: first full, next three continued, reroll full; no private fields',()=>{
  const ph=byUid(0), phenology={active:[ph]}, text=`【现象】${ph.name}（中性·中度）\n景象: ${ph.summary}\n叙事钩子: ${ph.hook}`;
  const host={getVariables:()=>vars,insertOrAssignVariables:p=>Object.assign(vars,p)},vars={};
  const turn={evaluate:()=>({outputs:{phenology}}),reduce:()=>({floors:{}}),project:(_,p)=>({astaria_weather_inject:p.weather})};
  for(const [n,full] of [[1,true],[2,false],[3,false],[4,false],[5,true],[1,true]]) {
    assert.ok(saveWeatherToChat(host,n,snapshot,null,null,null,turn));const prompt=vars.astaria_weather_inject.text;
    const block=full?text:`续效：【现象】『${ph.name}』仍在持续，沿用前文景象与设定。`;
    assert.ok(prompt.includes(block));assert.equal(prompt.includes(ph.hook),full);assert.ok(!prompt.includes(ph.travelerNote));assert.doesNotMatch(prompt,/旅人手记|适用子区|关联趋势|<%#/);
    const stats=getRealismTokenStats(snapshot,{weatherText:prompt});assert.deepEqual(stats.slices.phenology,{chars:block.length+1,tokens:estimateTextTokens(block+'\n')});assert.equal(stats.totalChars,prompt.length);
  }
  const [blank]=parsePhenomenaEntries([{comment:'[现象][空景象]',content:'景象：\n旅人手记：机密\n叙事钩子：线索<%# 秘密 %>'}]);
  const prompt=buildPromptResult(snapshot,{phenology:{active:[blank]}}).text;assert.doesNotMatch(prompt,/机密|秘密|旅人手记/);assert.match(prompt,/叙事钩子: 线索/);
});
