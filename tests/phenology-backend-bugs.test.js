const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthoringRegistry } = require('../src/authoringRegistry');
const { parsePhenomenaEntries, evaluatePhenomenaRule, formatPhenomenonCue } = require('../src/phenologyRuleEngine');
const { computeWorldWeather, evaluateEntryRadar, isManaResonanceConflict } = require('../src/engine');
const { expandWorldbookPackRows, parseLoreEntries } = require('../src/loreScanner');
const { migrateChatVarsOnce } = require('../src/saveMigration');
const { buildPromptResult, getRealismTokenStats, estimateTextTokens, saveWeatherToChat } = require('../src/bridge');
const { REGIONS, SUBREGION_BY_ID } = require('../src/regions');
const directorBoundary = '现象仅作环境氛围，勿扭转主角情绪或打断主线。';
const packedWorldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);
const book = require('./historical-worldbooks').readHistoricalWorldbook('phenology');
const entries = parsePhenomenaEntries(book);
const byUid = uid => entries.find(e=>book.entries[uid].comment.endsWith(`[${e.name}]`));
const snapshot = computeWorldWeather({seed:'regression',worldTime:'复兴纪元488年-3月-15日-星期一-14:00',worldLocation:'诺斯加德-白港'});
const studio = host => createAuthoringRegistry(host,()=>{},()=>snapshot,()=>null);

test('canonical save migration is reference-preserving and empty scenes stay null',()=>{
  const history=[{msgId:1,snapshot:{},creaturePicked:[],creatureScene:null}];
  const journal=[{floor:1,msgId:1}];
  const result=migrateChatVarsOnce({astaria_weather_history:history,astaria_creature_journal:journal});
  assert.equal(result.changed,false);
  assert.deepEqual(result.changedKeys,[]);
  assert.equal(result.vars.astaria_weather_history,history);
  assert.equal(result.vars.astaria_creature_journal,journal);
  assert.equal(result.vars.astaria_weather_history[0].creatureScene,null);
});

test('legacy picked scenes are synthesized and normalized arrays retain identity',()=>{
  const snapshot={environment:{location:{regionId:'augustium',subRegionId:'augustium_redhill'},time:{periodId:'day',totalDays:0},seed:'s'}};
  const history=[{msgId:3,snapshot,creaturePicked:['x']}];
  const migrated=migrateChatVarsOnce({astaria_weather_history:history});
  assert.equal(migrated.changed,true);
  assert.deepEqual(migrated.vars.astaria_weather_history[0].creatureScene,{key:JSON.stringify(['s','augustium','augustium_redhill',0,'day']),turn:0,msgId:3,id:'x'});
  const normalized=migrated.vars.astaria_weather_history;
  const again=migrateChatVarsOnce({astaria_weather_history:normalized});
  assert.equal(again.changed,false);assert.equal(again.vars.astaria_weather_history,normalized);
});

test('global fixed legacy weather blocks mana resonance',()=>{
  assert.equal(isManaResonanceConflict({name:'魔力失衡',tier:'mana'}, {}, ['魔力落潮']),true);
});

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

test('all historical dossiers exclude UID 32 and expose only parsed narrative fields; 4a previews old and new labels',()=>{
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

test('phenomenon parser keeps authored rules separate from inferred and effective rules',()=>{
  const comment='[现象][区间样例]', content='显现时机：魔力-低\n稀有权重：0.2';
  const [plain]=parsePhenomenaEntries([{comment,content}]);
  assert.deepEqual(plain.explicitRule,{});
  assert.deepEqual(plain.rule.slotGates,[{slot:'mana',stage:'low'}]);
  assert.equal(plain.rule.weight,0.2);
  const authored={nightOnly:true,slotGates:[{slot:'mana',stage:'custom',min:70,max:95}],weight:0.12};
  const [entry]=parsePhenomenaEntries([{comment,content:`${content}\n<%# astaria-phenology-rules:v1 ${JSON.stringify(authored)} %>`}]);
  assert.deepEqual(entry.explicitRule,authored);
  assert.equal(entry.rule.nightOnly,true);
  assert.equal(entry.rule.weight,0.12);
  assert.deepEqual(entry.rule.slotGates,authored.slotGates);
  entry.rule.slotGates[0].min=75;
  assert.deepEqual(entry.explicitRule,authored);
});

test('phenomenon sandbox honors supercritical slots, unbounded custom ranges and draft weight',()=>{
  const a=studio({});
  const draft=(stage,min,max)=>({name:'超临界',rule:{slotGates:[{slot:'heat',stage,min,...(max===undefined?{}:{max})}],weight:0.06}});
  const run=(form,heat)=>a.evaluateDraftLive('phenology',form,{slots:{heat}});
  const high=draft('high',125), live=run(high,132);
  assert.equal(live.slots.heat.value,132);
  assert.equal(live.active,true);
  assert.equal(live.baseWeight,0.06);
  assert.equal(run(high,124).active,false);
  const custom=draft('custom',70), capped=run(custom,160);
  assert.equal(capped.slots.heat.value,155);
  assert.equal(capped.requirements[0].max,Infinity);
  assert.equal(capped.active,true);
  assert.equal(run(custom,70).active,true);
  assert.equal(run(draft('custom',70,95),95).active,false);
  assert.equal(run(custom,-2).slots.heat.value,0);
});

test('studio cue matches the delivered worldbook fragment, even when optional fields are empty',()=>{
  for (const [summary, hook] of [['微雨','循光'],['','循光'],['微雨',''],['','']]) {
    const live=studio({}).evaluateDraftLive('phenology',{name:'微雨',fields:{现象分类:'良性',现象烈度:'轻度',景象:summary,叙事钩子:hook,旅人手记:'不公开的手记'}});
    const expected=['【现象】微雨（良性·轻度）',summary && `景象: ${summary}`,hook && `叙事钩子: ${hook}`].filter(Boolean).join('\n');
    assert.equal(live.cue,expected);
    const {text}=buildPromptResult(snapshot,{phenology:{active:[live]}});
    assert.ok(text.includes('\n'+live.cue.replace('】微雨', '】『微雨』')+'\n'+directorBoundary+'\n玩家当楼明示'));
    assert.doesNotMatch(text,/旅人手记|不公开的手记/);
  }
});

test('first, continued and aftermath cues follow the same delimiters without changing evaluated data', () => {
  const picked = byUid(0);
  const plain = formatPhenomenonCue(picked);
  assert.equal(formatPhenomenonCue(picked, { open: '[' }), plain);
  assert.equal(formatPhenomenonCue(picked, { close: ']' }), plain);
  const aftermathCue = `余势牵动：${picked.name}过后，附近环境仍有余波。`;
  const phenology = Object.freeze({ picked, sampled: true, aftermathCue });
  for (const [open, close] of [['【','】'], ['[[',']]'], ['「','」']]) {
    for (const continued of [false, true]) {
      const result = buildPromptResult({ ...snapshot, specialWeatherEnabled: false }, {
        phenology, bracketPair: { open, close }, recentPhenomena: new Set(continued ? [picked.id] : []), auditInjection: true
      });
      const name = `${open}${picked.name}${close}`;
      assert.ok(result.text.includes(`天象与现象名用${open}精确全名${close}括起，普通词禁加。`));
      assert.ok(result.phenomenonCue.startsWith(`${continued ? '续效：' : ''}【现象】${name}`));
      assert.ok(result.text.includes(`余势牵动：${name}过后`));
      assert.ok(result.auditItems.find(row => row.domain === 'phenology').text.includes(result.phenomenonCue));
      assert.deepEqual(result.phenomenonFull, continued ? undefined : [picked.id]);
    }
  }
  assert.equal(formatPhenomenonCue(picked), plain);
  assert.equal(phenology.aftermathCue, aftermathCue);
});

test('neighbor weather remains a brief, not full lore, audit delivery or a change to the forecast', () => {
  const entry = { name: '隔岸日晕', content: '景象: 邻岸独有景象。\n旅途钩子: 邻岸独有钩子。' };
  const special = { name: entry.name, kind: 'region', entry, summary: '一圈彩光' };
  const here = { ...snapshot.currentSubRegion, id: 'here' };
  const neighbor = { id: 'next', name: '对岸', base: { label: '晴' }, special, forecastNext: [{ special }] };
  const site = { ...snapshot, currentSubRegion: here, globalPhenomena: [], localSurprise: null,
    location: { ...snapshot.location, sanctuary: null, subRegionId: here.id },
    currentRegion: { ...snapshot.currentRegion, special: null, subRegions: [here, neighbor] } };
  const before = JSON.stringify(site.currentRegion);
  for (const subRegionBrief of [true, false]) {
    const result = buildPromptResult(site, { subRegionBrief, auditInjection: true });
    assert.equal(result.text.includes('本区各子区实况:对岸:晴(隔岸日晕)'), subRegionBrief);
    assert.doesNotMatch(result.text, /邻岸独有|<weather_lore>/);
    assert.deepEqual(result.fullDeliveredNames, []);
    assert.ok(!result.auditItems.some(row => row.name === entry.name));
    assert.equal(JSON.stringify(site.currentRegion), before);
  }
  for (const source of [{ localSurprise: special }, { globalPhenomena: [special] },
    { currentRegion: { ...site.currentRegion, special } }]) {
    const result = buildPromptResult({ ...site, ...source }, { subRegionBrief: true, auditInjection: true });
    assert.deepEqual(result.fullDeliveredNames, [entry.name]);
    assert.equal(result.text.split('邻岸独有钩子').length, 2);
    assert.equal(result.auditItems.filter(row => row.name === entry.name).length, 1);
  }
});

test('season matrix probes real night, coastal subregion, weather prerequisites and fixed moon broadcasts',()=>{
  const rows=expandWorldbookPackRows(packedWorldbook);
  const catalog=parseLoreEntries(packedWorldbook);
  const snap=computeWorldWeather({seed:'astaria-default',worldLocation:'奥古斯提姆帝国',loreCatalog:catalog});
  const a=createAuthoringRegistry({},()=>{},()=>snap,()=>catalog);
  const legacySandstorm=Object.values(require('./historical-worldbooks').readHistoricalWorldbook('weather').entries)
    .find(r=>r.comment.endsWith('[沙尘暴]'));
  // The unified sandstorm's narrower weather/axis gates produce no positive
  // cells in this fixed matrix. Retain the original Sahra positive-control card.
  for(const [name,regions] of [['流星雨',[]],['雾天',[]],['沙尘暴',['sahra']],['极光爆发',[]],['绿闪',['augustium']],
    ['虚海倒影',['exile_frozen','bernes_fog','elven_court','wailing_swamp','solentis']],['魔力落潮',[]]]) {
    const raw=name==='沙尘暴'?legacySandstorm:rows.find(r=>r._isPackedBlock&&r.comment===`[DLC][天气][${name}]`);
    assert.ok(raw,`missing weather card: ${name}`);
    const {heatmap}=a.evaluateDraftLive('weather',{name,content:raw.content,comment:raw.comment});
    assert.ok(heatmap.some(r=>r.seasons.some(p=>p>0)),name);
    for(const id of regions)assert.ok(heatmap.find(r=>r.regionId===id).seasons.some(p=>p>0),name+'/'+id);
    if(name==='魔力落潮')assert.ok(heatmap.some(r=>r.seasons[3]===100));
    if(name==='虚海倒影')for(const id of ['augustium','vania_peaks'])assert.ok(heatmap.find(r=>r.regionId===id).seasons.every(p=>p===0),name+'/'+id);
  }
});

test('packed mana ebb broadcasts with 100% radar probability on new moon only',()=>{
  const name='魔力落潮', loreCatalog=parseLoreEntries(packedWorldbook);
  const entry=loreCatalog.byName[name];
  assert.ok(entry);
  assert.equal(entry.rule.pool.channel,'global_fixed');
  for(const [day,expected] of [[1,true],[2,false],[15,false],[30,true]]){
    const snap=computeWorldWeather({seed:'astaria-default',worldLocation:'奥古斯提姆帝国',
      worldTime:`488年11月${day}日 12:00`,loreCatalog});
    assert.equal(snap.globalPhenomena.some(row=>row.name===name),expected,`day ${day}`);
    assert.equal(evaluateEntryRadar(entry,snap).probPct,expected?100:0,`day ${day}`);
  }
});

test('severity controls rarity, not the weather or the author’s pressure stage',()=>{
  const site={view:{axes:{intensity:0,safety:80},time:{month:8}},location:{regionId:'augustium',subRegionId:'augustium_redhill'},tags:new Set()};
  const wheat=entries.find(e=>e.name==='麦浪成金');
  const run=(e,slots)=>evaluatePhenomenaRule(e,site,slots);
  assert.equal(run(wheat,{heat:40}).active,true);assert.equal(run(wheat,{heat:90}).active,false);
  site.view.axes.safety=20;assert.equal(run(wheat,{heat:40}).active,false);site.view.axes.safety=80;
  const draft=(extra='')=>parsePhenomenaEntries([{comment:'[现象][权重]',content:'现象烈度：极端剧烈\n显现时机：魔力-低\n'+extra}])[0];
  assert.equal(run(draft(),{mana:45}).active,true);assert.equal(run(draft(),{mana:65}).active,false);
  for(const [extra,expected] of [['',0.08],['稀有权重：0.2',0.2],['稀有权重：-1',0.08],['稀有权重：Infinity',0.08],
    ['稀有权重：0.2\n<%# astaria-phenology-rules:v1\n{"weight":0.4}\n%>',0.4]])assert.equal(run(draft(extra),{mana:50}).baseWeight,expected);
});

test('real outdoor good phenomena tolerate low shelter only while conditions stay calm',()=>{
  const {buildStandardEnvironment,buildSubRegionLocInfo}=require('../src/envKernel');
  const region=REGIONS.find(r=>r.id==='augustium');
  for(const [id,equilibrium] of [['augustium_redhill',80],['augustium_chiyuan',85]]){
    const loc=buildSubRegionLocInfo(region,SUBREGION_BY_ID[id]);
    const build=(kind='clear', overrides={})=>buildStandardEnvironment({location:loc,time:{month:8},base:{kind},...overrides});
    const good=build();const tags=new Set(good.location.siteTags);
    assert.equal(good.ecology.safetyEquilibrium,equilibrium);
    for(const [name,slots] of [['麦浪成金',{heat:40}],['林间露蜜',{mana:40}],['晒药的好时节',{drought:70}]]){
      const e=entries.find(e=>e.name===name);
      const run=(view,levels=slots)=>evaluatePhenomenaRule(e,{view,location:view.location,tags,season:2},levels);
      assert.equal(run(good).active,true,`${name}/${id} on a calm day`);
      for(const view of [build('storm'),build('storm',{axes:{safety:90,intensity:25}}),build('disaster'),build('clear',{hasDisaster:true}),
        build('clear',{axes:{intensity:80}}),build('clear',{axes:{safety:57.99}}),
        build('clear',{location:{...loc,isOutdoor:false},axes:{safety:57.99}})])assert.equal(run(view).siteMatches,false,`${name}/${id} under ${JSON.stringify(view.axes)}`);
      assert.equal(run(build('clear',{axes:{safety:58,intensity:64.99}}),{...slots,imbalance:72}).siteMatches,true);
      assert.equal(run(build('clear',{axes:{safety:58,intensity:65}}),slots).siteMatches,false);
      assert.equal(run(good,{...slots,imbalance:73}).siteMatches,false);
    }
  }
});

test('missing historical mana readings follow the symmetric 30-day lunar cycle; observed mana wins',()=>{
  const {rand01}=require('../src/poolKernel');const {evaluatePhenology}=require('../src/phenology');
  const ext={prototypes:()=>[],pulseRules:()=>[(r,slot)=>{seen.set(slot,r);return {};} ]},seen=new Map();
  // Day 1/15/16/30 as estimated history, not a hand-built reading or a pulse delta.
  for(const day of [0,7,14,15,29]){
    const slot=4*(day+60);evaluatePhenology({seed:'moon',time:{totalSlots:slot+1},axes:{mana:78}},[],ext);
    const phase=day===0||day===29?-12:day===14||day===15?12:0;
    assert.equal(seen.get(slot).mana,50+(2*rand01(`phenology|moon|||${day+60}|mana`)-1)*7+phase);
    assert.equal(seen.get(slot+1).mana,78);
  }
});

test('positional notes are available to codex without entering rules, scene, prompt or brief',()=>{
  const {readLoreDossier}=require('../src/loreScanner'); const {distillBrief}=require('../src/textFloat');
  const {formatWeatherLoreForPrompt}=require('../src/bridge');
  const note='我听见私语\n暴雨将至', fields='景象：\n旅途钩子：公开线索';
  for(const label of ['未知留名','街角传单','星象纪要']) {
    const [ph]=parsePhenomenaEntries([{comment:'[现象][试验]',content:`试验:\n  ${label}：${note}\n  现象分类：良性\n  ${fields.replace('\n','\n  ')}`}]);
    assert.equal(ph.travelerNoteLabel,label);assert.equal(ph.travelerNote,note);assert.equal(ph.summary,'');assert.equal(ph.hook,'公开线索');
    assert.doesNotMatch(buildPromptResult(snapshot,{phenology:{active:[ph]}}).text,/我听见私语|暴雨将至/);
    for(const title of ['天象分类：自然','自然天象-试验:']){
      const body=`${title}\n  ${label}：${note}\n  ${fields.replace('\n','\n  ')}`;
      const e=parseLoreEntries([{comment:'[DLC][天气][试验]',content:body}]).all[0];
      assert.equal(e.content,body);assert.equal(e.travelerNote,note);assert.equal(e.travelerNoteLabel,label);assert.equal(e.weatherCondition,'any');
      assert.equal(e.summary,'试验已降临');assert.equal(distillBrief(e),e.summary);assert.equal(distillBrief({...e,summary:'我听见私语'}),e.summary);assert.doesNotMatch(formatWeatherLoreForPrompt(e),/私语|暴雨将至/);
    }
  }
  for(const key of ['材料引路','跨槽改写','稀有权重','出现条件','景象','预报简介','源头与门槛']){
    for(const domain of ['phenology','weather']){const body=(domain==='weather'?'天象分类：自然\n':'')+`${key}：保留\n后面的陌生字段：不是首栏`;
      const d=readLoreDossier(body,domain,'试验');assert.equal(d.travelerNote,'');assert.equal(d.fields[key],'保留');}
  }
  assert.ok(!buildPromptResult(snapshot,{phenology:{active:[]}}).text.includes(directorBoundary));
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
    assert.ok(subLine && e.rule.geoScope?.subRegionIds.every(id=>SUBREGION_BY_ID[id]),e.name);
  }
  const siteMatches=(e,regionId,subRegionId)=>evaluatePhenomenaRule({...e,rule:{...e.rule,valence:'neutral',severity:'moderate'}},
    {location:{regionId,subRegionId},tags:new Set(),view:{axes:{intensity:50},time:{month:6}}},{}).siteMatches;
  const mire=byUid(42);
  for(const r of REGIONS) for(const s of r.subRegions)assert.equal(siteMatches(mire,r.id,s.id),r.id==='wailing_swamp'||mire.rule.subRegions.includes(s.id));
  const [legacy]=parsePhenomenaEntries([{comment:'[现象][排除]',content:'常见地带：全大陆（除诺斯加德联盟外）'}]);
  assert.equal(siteMatches(legacy,'nosgard','nosgard_whiteport'),false);assert.equal(siteMatches(legacy,'solentis','solentis_bay'),true);
  const quake=byUid(15);assert.equal(siteMatches(quake,'vania_peaks','vania_sanctum'),false);assert.equal(siteMatches(quake,'solentis','solentis_roaring'),false);assert.equal(siteMatches(quake,'solentis','solentis_bay'),true);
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
  const ph=byUid(0), phenology={active:[ph],picked:ph,sampled:true}, text=`【现象】『${ph.name}』（中性·中度）\n景象: ${ph.summary}\n叙事钩子: ${ph.hook}`;
  const host={getVariables:()=>vars,insertOrAssignVariables:p=>Object.assign(vars,p)},vars={};
  const turn={evaluate:()=>({outputs:{phenology}}),reduce:()=>({floors:{}}),project:(_,p)=>({astaria_weather_inject:p.weather})};
  for(const [n,full] of [[1,true],[2,false],[3,false],[4,false],[5,true],[1,true]]) {
    assert.ok(saveWeatherToChat(host,n,snapshot,null,null,null,turn));const prompt=vars.astaria_weather_inject.text;
    const block=(full?text:`续效：【现象】『${ph.name}』仍在持续，沿用前文景象与设定。`)+'\n'+directorBoundary;
    assert.equal(prompt.split(directorBoundary).length,2);
    assert.ok(prompt.includes(block));assert.equal(prompt.includes(ph.hook),full);assert.ok(!prompt.includes(ph.travelerNote));assert.doesNotMatch(prompt,/旅人手记|适用子区|关联趋势|<%#/);
    const stats=getRealismTokenStats(snapshot,{weatherText:prompt});assert.deepEqual(stats.slices.phenology,{chars:block.length+1,tokens:estimateTextTokens(block+'\n')});assert.equal(stats.totalChars,prompt.length);
  }
  const [blank]=parsePhenomenaEntries([{comment:'[现象][空景象]',content:'景象：\n旅人手记：机密\n叙事钩子：线索<%# 秘密 %>'}]);
  const prompt=buildPromptResult(snapshot,{phenology:{active:[blank],sampled:false}}).text;assert.doesNotMatch(prompt,/机密|秘密|旅人手记/);assert.match(prompt,/叙事钩子: 线索/);
  const emptyPrompt=buildPromptResult(snapshot,{phenology:{active:[ph],picked:null,sampled:true}}).text;assert.doesNotMatch(emptyPrompt,new RegExp(ph.name));
});
