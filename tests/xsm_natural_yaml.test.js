'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {compileXsmNaturalYaml,splitEntrySections,parseSafeNaturalYaml,serializeXsmNaturalYaml}=require('../src/xsmYamlCompiler');
const {getEffectiveGeo,applyEffectiveGeoPatches}=require('../src/effectiveGeo');
const {parseLoreEntries,readLoreDossier}=require('../src/loreScanner');
const {parseCreatureEntries,evaluateCreature}=require('../src/creatures');
const {parsePhenomenaEntries,evaluatePhenomenaRule}=require('../src/phenologyRuleEngine');
const {computeWorldWeather,evaluateEntryRadar,matchEntryCondition}=require('../src/engine');
const {buildBlackboardBase}=require('../src/envKernel');
const {readSite,evaluatePhenology}=require('../src/phenology');
const {computeCreaturePool,buildCreaturePrompt}=require('../src/creaturePool');
const {buildPromptResult}=require('../src/bridge');
const {createAuthoringRegistry}=require('../src/authoringRegistry');
const {REGION_BY_ID,resolveLocation}=require('../src/regions');
const raw=(d,n,content)=>({comment:`[DLC][${{weather:'天气',creature:'魔物',phenology:'现象'}[d]}][${n}]`,content});
const parse=(d,row)=>d==='weather'?parseLoreEntries([row]).all[0]:d==='creature'?parseCreatureEntries([row])[0]:parsePhenomenaEntries([row])[0];
const block=(d,r)=>`<%# astaria-${{weather:'rules',creature:'creature-rules',phenology:'phenology-rules'}[d]}:v1 ${JSON.stringify(r)} %>`;
const compile=(d,s)=>compileXsmNaturalYaml(s,d,getEffectiveGeo());
const view=(loc='风语草原',more={})=>computeWorldWeather({seed:'xsm-contract',worldTime:'复兴纪元489年-6月-8日-星期三-18:00',worldLocation:loc,...more});
const prose={weather:'自然天象-绯烬焚风:\n  天象层级: 大区\n  气象图标: 沙暴\n  预报简介: 日下散出热气。\n  荒原行商手记: 水囊像漏了一样。\n  景象: 天光如熔铜。\n  旅途钩子: 及时补水。',creature:'真名: 凛渊古龙\n生物分类: 自然魔物-龙族\n生命层级: 第六层级\n生态频度: 传说\n体型: 展翼四十米。\n外形: 幽蓝鳞甲。\n核心定义: 古老霜裔霸主。\n栖息地: 极北冰渊。\n生态与习性: 常年栖于极寒峰顶。\n能力:\n  凛冬龙威: 水汽凝结为霜霰。\n材料价值:\n  凛渊逆鳞: 御寒媒质。\n配图: https://example.com/dragon.png',phenology:'巡山人手记：雪化作白雾。\n现象归卷：自然\n现象分类：良性\n现象烈度：中度\n景象：泉边浮起暖雾。\n叙事钩子：泉眼边可以避寒。'};
const weatherYaml=`${prose.weather}
  环境条件:
    适用大区: [兽族大草原, 龙脊山脉]
    排除子区: [巡天王庭]
    适用月份: 4~8月
    触发时段: [午, 暮]
    寒暑: 20~100
    水汽: 0~100
    摄氏温度: -20~55℃
    前置天气: [晴朗, 大风, 多云, 间晴, 降雪, 雨, 小雨, 雾, 暴雨]
    禁止永夜: 是
  抽选调度:
    抽选通道: 大区主池
    权重倍率: 1.35
    追猎别名: [焚风, 赤砂风]
  环境修正:
    寒暑偏移: +12
    水汽偏移: -14
    魔力偏移: +6
    安全度偏移: -6
    槽位推力: {炽暖: 中升, 旱燥: 强升}
    覆写天色: {类型: 大风, 显示名: 赤砂焚风, 图标: 沙暴}`;
const creatureYaml=`${prose.creature}
体型档位: 巨型
食性角色: 掠食
社会习性: 独居
生态位阶: 霸主尊位
环境条件:
  适用大区: [诺斯加德, 西北大陆, 龙脊山脉]
  排除子区: [白港]
  活动作息: 全天
  休眠季节: [夏]
  冷暖底限: 极寒适应
生态偏好:
  生境安全: 0~35
  魔力浓度: 55~100
  魔力依赖: 是
  气候烈度: 60~100
  偏好地貌: [高山, 冰原]
  活跃天气: [暴风雪, 降雪, 满月涨潮]
  活跃时段: [暮, 夜]
伴生修正:
  - 目标: 寒暑
    偏移: -18`;
const phenoYaml=`${prose.phenology}
环境条件：
  适用大区：[诺斯加德, 龙脊山脉]
  适用月份：10~3月
  仅限夜间：是
  排除天气：[暴雨]
  安全度：25~80
  允许结界内：否
  槽位门限：
    严寒：45~120
    魔力：{区间: ">=88", 权重: 1.4}
抽选调度：{基础权重: 1.2}
跨槽余波：
  - 目标：安全度
    偏移：+8
    持续：8时段
  - {目标: 严寒槽, 偏移: -18, 持续: 2天}
  - {目标: 失衡槽, 偏移: 小幅回落, 持续: 6时段}`;

test('compiled XSM special weather forecast matches the later actual slot',()=>{
  const spec = { tier:'region', icon:'sand_heat', geo:{regionIds:['nosgard']}, time:{periods:['night']}, sky:{weatherCondition:'any'}, pool:{channel:'macro',priorityStep:{order:1,baseOdds:1}}, effects:{baseOverride:{kind:'clear',icon:'sun',label:'XSM未来晴空'}} };
  const yaml = `自然天象-绯烬焚风:\n  天象层级: 大区\n  气象图标: 沙暴\n  预报简介: 日下散出热气。\n  景象: 天光如熔铜。\n${block('weather',spec)}`;
  const loreCatalog = parseLoreEntries([raw('weather', '绯烬焚风', yaml)]);
  let matched;
  for (let i = 0; i < 100 && !matched; i++) {
    const seed = `xsm-future-alignment-${i}`;
    const first = computeWorldWeather({ seed, worldTime: '复兴纪元488年-4月-7日-星期一-17:30', worldLocation: '白港', loreCatalog, chasedNames: ['绯烬焚风'] });
    const forecast = first.currentSubRegion.forecastNext.find(row => row.time.periodId === 'night');
    if (forecast?.special?.name === '绯烬焚风') matched = { seed, forecast };
  }
  assert.ok(matched, 'compiled XSM rule must hit within the deterministic seed fixture range');
  const { seed, forecast } = matched;
  const advanced = computeWorldWeather({ seed, worldTime: `复兴纪元${forecast.time.year}年-${forecast.time.month}月-${forecast.time.day}日 22:00`, worldLocation: '白港', loreCatalog, chasedNames: ['绯烬焚风'] });
  assert.equal(advanced.currentRegion.base.label, forecast.weather.label);
  assert.equal(advanced.currentRegion.special?.name, forecast.special.name);
});

test('weather C.1 compiled and equivalent EJS match real draws, radar, scopes and instantaneous effects',()=>{
  const d='weather',name='绯烬焚风',a=compile(d,weatherYaml);assert.deepEqual(a.diagnostics,[]);
  assert.deepEqual(a.patch.axes,{temp:[20,100],moist:[0,100],celsius:[-20,55]});
  const expected={tier:'region',icon:'sand_heat',geo:{regionIds:['beast_steppe','dragon_spine'],excludedSubRegionIds:['storm_desert_behemoth'],allowedRegions:['beast_steppe','dragon_spine']},time:{months:[4,5,6,7,8],periods:['noon','dusk'],allowedPeriods:['noon','dusk']},axes:a.patch.axes,sky:{allowedBaseKinds:['clear','wind','cloudy','partly','snow','rain','rain_light','mist','storm'],weatherCondition:'any'},celestial:{forbidEternalNight:true},pool:{channel:'macro',weightMultiplier:1.35},chaseAliases:['焚风','赤砂风'],effects:{axisDeltas:{temp:12,moist:-14,magic:6},safetyDelta:-6,slotPulses:{heat:.16,drought:.28},baseOverride:{kind:'wind',label:'赤砂焚风',icon:'sand_heat'}}};
  const cards=[raw(d,name,weatherYaml),raw(d,name,`${prose.weather}\n${block(d,expected)}`)],cats=cards.map(c=>parseLoreEntries([c]));
  assert.deepEqual(cats.map(c=>c.all[0].rule.effects),[expected.effects,expected.effects]);
  let picked;
  for(let i=0;i<40&&!picked;i++){
    const opts={seed:`yaml-winner-${i}`,chasedNames:[name]};
    const snaps=cats.map(loreCatalog=>view('风语草原',{...opts,loreCatalog}));
    const result=(s,j)=>[s.currentSubRegion.special?.name,s.environment.axes,s.environment.weatherEffects,evaluateEntryRadar(cats[j].all[0],s).probPct];
    assert.deepEqual(result(snaps[0],0),result(snaps[1],1));
    if(snaps[0].currentSubRegion.special?.name===name)picked=snaps[0];
  }
  assert.ok(picked);assert.equal(picked.environment.weatherSafetyDelta,-6);assert.equal(picked.environment.weatherEffects.find(x=>x.name===name).slotPulses.heat,.16);
  const blocked=view('巡天王庭',{loreCatalog:cats[0]});assert.equal(evaluateEntryRadar(cats[0].all[0],blocked).probPct,0);
});

test('creature C.2 consumes soft bands and scoped hard gates; single-axis apex works, multi-axis warns',()=>{
  const d='creature',name='凛渊古龙';const a=parse(d,raw(d,name,creatureYaml));assert.deepEqual(a.diagnostics,[]);
  const legacy={regionIds:['nosgard','exile_frozen','dragon_spine'],excludedSubRegionIds:['nosgard_whiteport'],sizeClass:'colossal',trophicRole:'predator',sociality:'solitary',authorityTier:'apex_sovereign',ecologicalProfile:{schedule:null,dormantSeasons:['夏'],extremeCold:true,extremeHeat:false,dryHabitat:false,manaDependent:true,habitatTerrain:['mountain','snowfield'],affinities:{weather:['snowstorm','snow','tide'],periods:['dusk','night']},preferences:{safety:[0,35],mana:[55,100],intensity:[60,100]}},companion_pull:{axis:'temperature',offset:-18}};
  const b=parse(d,raw(d,name,`${prose.creature}\n${block(d,legacy)}`));
  const s=view('永冻冰原南部-山谷',{worldTime:'复兴纪元489年-10月-8日-星期三-22:00'});
  assert.deepEqual(evaluateCreature(a,s),evaluateCreature(b,s));assert.equal(evaluateCreature(a,view('白港')).gates[0].ok,false);
  const high={...s,environment:{...s.environment,axes:{...s.environment.axes,mana:85}}},low={...high,environment:{...high.environment,axes:{...high.environment.axes,mana:20}}};
  const A=evaluateCreature(a,high),B=evaluateCreature(a,low);assert.ok(A.gates.every(g=>g.ok));assert.ok(A.weight>B.weight&&B.weight>0);
  let picked;for(let m=1;m<=50&&!picked;m++){const p=computeCreaturePool([a],high,{enabled:true,msgId:m,blackboard:{base:{environment:high.environment}}});if(p.selected)picked=p;}
  assert.deepEqual(picked?.environmentModifier,{axes:{temperature:Math.max(0,high.environment.axes.temperature-18)}});
  const bad=compile(d,creatureYaml+'\n  - {目标: 气候烈度, 偏移: 12}');assert.ok(bad.diagnostics.some(x=>x.code==='UNIMPLEMENTED_ENGINE_CAPABILITY'));assert.equal(bad.patch.companion_pull,undefined);
});

test('phenology C.3 effective conditions and cross-tick output match legacy; real storm veto',()=>{
  const d='phenology',name='地脉沸泉夜',a=parse(d,raw(d,name,phenoYaml));
  const legacy={valence:'good',severity:'moderate',volume:'自然',regions:['nosgard','dragon_spine'],months:[10,11,12,1,2,3],safetyMin:25,safetyMax:80,nightOnly:true,allowSanctuary:false,conditions:{nightOnly:true,excludeWeatherKinds:['storm'],excludeWeather:[]},weight:1.2,slotGates:[{slot:'cold',stage:'custom',min:45,max:120},{slot:'mana',stage:'high',min:88}],crossTickEffects:[{axis:'axis.safety',offset:8,duration:8},{axis:'slot.cold',offset:-18,duration:8},{axis:'slot.imbalance',offset:-6,duration:6}]};
  const b=parse(d,raw(d,name,`${prose.phenology}\n${block(d,legacy)}`));assert.deepEqual(a.crossTickEffects,legacy.crossTickEffects);assert.equal(a.diagnostics[0].code,'UNIMPLEMENTED_ENGINE_CAPABILITY');
  const s=view('永冻冰原南部',{worldTime:'复兴纪元489年-10月-8日-星期三-22:00'});
  const site=readSite({...s,environment:{...s.environment,axes:{...s.environment.axes,safety:50},weather:{kind:'clear'}}});
  const slots={cold:65,mana:100},project=(e,z)=>{const r=evaluatePhenomenaRule(e,z,slots);return [r.active,r.siteMatches,r.requirements,r.baseWeight,r.safetyGate];};
  assert.deepEqual(project(a,site),project(b,site));assert.equal(project(a,site)[0],true);
  assert.equal(project(a,{...site,view:{...site.view,weather:{kind:'storm',icon:'rain'}}})[0],false);
  const run=e=>evaluatePhenology(s,[],null,{all:[e]},{pickRoll:0});assert.deepEqual(run(a).slots,run(b).slots);assert.deepEqual(run(a).crossTickEffects,run(b).crossTickEffects);
  const eligible=`${prose.phenology}\n环境条件：{安全度: 0~100}\n跨槽余波：[{目标: 严寒槽, 偏移: -18, 持续: 2天}]`;
  const active=parse(d,raw(d,name,eligible)), eligibleSnap={...s,environment:site.view},sample=evaluatePhenology(eligibleSnap,[],null,{all:[active]},{pickRoll:0});
  assert.equal(sample.picked?.name,name);assert.equal(sample.crossTickEffects[0].offset,-18);
  const record={msgId:1,snapshot:s,crossTickEffects:sample.crossTickEffects};
  for(const [add,expected] of [[1,1],[9,0]]){
    const t={...s.time,totalSlots:s.time.totalSlots+add};const bb=buildBlackboardBase({snapshot:{...s,time:t,environment:{...s.environment,time:t}},history:[record],msgId:2});assert.equal(bb.activeCrossTickEffects.length,expected);
  }
});

test('closed axes, half-open slots, unbounded high, alias lines and runtime fallbacks',()=>{
  const d='weather',cs=parse(d,raw(d,'边界','环境条件:\n  气温指数：30~79\n  摄氏温度: -20~5℃\n景象: 清光。'));
  const r=REGION_BY_ID.augustium,dt={month:4,periodId:'noon'},loc=resolveLocation('红丘省');
  // Physical projection is tested separately; the target range here contains the midrange site's actual Celsius.
  const e={...cs,rule:{...cs.rule,axes:{temp:[30,79]}}};
  assert.deepEqual([29,30,79,80].map(effectiveTemp=>matchEntryCondition(e,r,dt,{kind:'clear'},{effectiveTemp,effectiveMoist:50,effectiveMagic:50},{},loc)),[false,true,true,false]);
  assert.deepEqual(cs.rule.axes.celsius,[-20,5]);
  const p=parse('phenology',raw('phenology','槽边界','环境条件:\n  槽位门限: {炽暖: 45~88, 魔力: ">=88"}\n景象: 光影。'));
  const S=readSite(view());const pass=(x,y,g=p)=>evaluatePhenomenaRule(g,S,{heat:x,mana:y}).active;
  assert.deepEqual([44.9,45,87.9,88].map(x=>pass(x,88)),[false,true,true,false]);assert.deepEqual([87.9,88,155].map(y=>pass(45,y)),[false,true,true]);assert.equal(p.rule.slotGates[1].stage,'high');
  const q=parse('phenology',raw('phenology','有限','环境条件: {槽位门限: {炽暖: [45,155)}}\n景象: 光影。'));assert.equal(pass(155,88,q),false);assert.equal(q.rule.slotGates[0].max,155);
  const invalid='环境条件：\r\n  寒暑: 80~30\r\n  水汽: 0~110\r\n  气温指数: 20~60\r\n  温度指数: 31~70\r\n  魔力: 30℃\r\n  寒暑度: 50\r\n  前置天气: [晴朗]\r\n  排除天气: [晴朗]';
  const v=compile(d,invalid);assert.deepEqual(v.diagnostics.map(x=>[x.line,x.code]),[[2,'INTERVAL_REVERSED'],[3,'VALUE_OUT_OF_RANGE'],[5,'DUPLICATE_AXIS_DECLARATION'],[6,'UNIT_MISMATCH'],[7,'UNKNOWN_RULE_FIELD'],[9,'CONTRADICTORY_GATES']]);
  assert.deepEqual(v.patch.axes,{moist:[0,100],temp:[20,60]});assert.ok(v.diagnostics.every(x=>x.message&&x.suggestion&&x.fieldPath&&x.severity==='error'));
  const unsafe=compile(d,'环境条件: {寒暑: [30,79], "constructor": {"prototype": {polluted: 1}}}\n环境修正: {安全度偏移: 0}');
  assert.equal(unsafe.diagnostics[0].code,'UNSAFE_YAML');assert.deepEqual(unsafe.patch,{effects:{safetyDelta:0}});assert.equal(({}).polluted,undefined);
  assert.equal(compile(d,'环境条件: '+ '['.repeat(30)+'1'+']'.repeat(30)).diagnostics[0].code,'YAML_LIMIT_EXCEEDED');
  assert.equal(compile(d,'环境条件: '+ '气'.repeat(65537)).diagnostics[0].code,'YAML_LIMIT_EXCEEDED');
  assert.equal(compile(d,'环境条件:\n\t寒暑: 20~50').diagnostics[0].code,'UNSAFE_YAML');
  for(const [n,code] of [['0时段','VALUE_OUT_OF_RANGE'],['33时段','VALUE_OUT_OF_RANGE'],['1.5天','DURATION_NOT_INTEGER']])assert.equal(compile('phenology',`跨槽余波: [{目标: 安全度, 偏移: 1, 持续: ${n}}]`).diagnostics[0].code,code);
});

test('new hard time and fail-closed geography, old redirects and geo revisions',()=>{
  const d='weather',r=REGION_BY_ID.augustium,loc=resolveLocation('红丘省'),base={kind:'clear'},axes={effectiveTemp:55,effectiveMoist:50,effectiveMagic:60};
  const gate=(s,l=loc)=>matchEntryCondition(parse(d,raw(d,'地点夹具',s)),REGION_BY_ID[l.regionId],{month:4,periodId:'noon'},base,axes,{eternalNight:true},l);
  assert.equal(gate(block(d,{time:{periods:['night']}})),true);
  assert.equal(gate('环境条件: {触发时段: [夜]}'),false);
  assert.equal(gate('环境条件: {触发时段: 全天, 适用大区: 全大陆}'),true);
  const [unknown,mixed,excluded]=['[并不存在]','[并不存在, 红丘省]','[并不存在]'].map((text,i)=>`环境条件: {${i===2?'排除':'适用'}子区: ${text}}`);
  assert.equal(gate(unknown),false);assert.equal(gate(mixed),true);assert.equal(gate(excluded),true);
  assert.equal(gate('环境条件: {适用大区: 碎冕冰脊与碧霜寒地}',resolveLocation('碧霜省')),true);
  assert.equal(gate('环境条件: {适用大区: 碎冕冰脊与碧霜寒地}'),false);
  const bare='环境条件: {适用子区: 审核专用别名}';assert.equal(compile(d,bare).geoDenied,true);
  try{applyEffectiveGeoPatches([{augustium_redhill:{extraTextKeywords:['审核专用别名']}}]);assert.equal(compile(d,bare).geoDenied,false);}finally{applyEffectiveGeoPatches([]);}
  for(const kind of ['creature','phenology']){
    const e=parse(kind,raw(kind,'关门','真名: 关门\n环境条件: {适用子区: 从未存在}\n景象: 测试。'));
    const g=e.geoScope||e.rule.geoScope;assert.deepEqual([g.restricted,g.wholeRegionIds,g.subRegionIds],[true,[],[]]);
  }
});

test('reserved fields cannot crash a later card, and prose/ability/image/prompt boundaries stay nonempty',()=>{
  const sentinel='仅规则区绝密哨兵';
  const weather=raw('weather','绯烬焚风',`${weatherYaml}\n  环境条件: {不识别: ${sentinel}}`);
  const w=parse('weather',weather), p=parse('phenology',raw('phenology','地脉沸泉夜',`${phenoYaml}\n环境条件: {寒暑: ${sentinel}}`));
  const animals=parseCreatureEntries([raw('creature','凛渊古龙',`${creatureYaml}\n生态偏好: {寒暑: 20~70, 水汽: 10~90, 生态信号牵引: {信号: ${sentinel}}}`),raw('creature','旧制',`真名: 旧制\n栖息地: 奥古斯提姆\n${block('creature',{ecologicalProfile:{preferences:{temperature:[0,1],moisture:3,unknown:[50,60]}}})}`)]);
  assert.ok(animals[0].diagnostics.some(x=>x.code==='UNIMPLEMENTED_ENGINE_CAPABILITY'));assert.equal(animals[0].ecologicalProfile.preferences.temperature,undefined);
  for(const a of animals)assert.doesNotThrow(()=>evaluateCreature(a,view('红丘省')));
  assert.equal(w.travelerNoteLabel,'荒原行商手记');assert.match(w.travelerNote,/水囊/);assert.equal(p.travelerNoteLabel,'巡山人手记');
  const a=animals[0],s=view(),hit={name:w.name,kind:w.tier,entry:w,summary:w.summary};
  const snap={...s,currentRegion:{...s.currentRegion,special:hit},currentSubRegion:{...s.currentSubRegion,special:hit}};
  const prompt=buildPromptResult(snap,{phenology:{picked:p,sampled:true}}).text;
  const litKeys=['appearance','name','classification','definition','ecology','ability_0'];
  const near=buildCreaturePrompt(a,undefined,{revealed:true,litKeys}),blue=buildCreaturePrompt(null,undefined,{mentions:[{entry:a,litKeys}]});
  assert.match(prompt,/<weather_current>[\s\S]+天|<weather_current>[\s\S]+泉边/);assert.match(prompt,/<weather_lore>[\s\S]*天光如熔铜/);
  assert.match(near,/凛冬龙威|霜霰/);assert.ok(blue.length>0);assert.match(a.imageUrl,/dragon.png/);
  for(const text of [prompt,near,blue,w.content,p.body,a.body])assert.doesNotMatch(text,new RegExp(`${sentinel}|环境条件|生态偏好|槽位门限|跨槽余波|20~70|45~120`));
  const nested='能力:\n  环境条件: 非规则\n景象: 保留。';assert.equal(splitEntrySections(nested,'creature').hasNatural,false);
  const crlf='\r\n巡山人手记：手记。\r\n环境条件：\r\n  安全度: 5~90\r\n景象：泉。';const split=splitEntrySections(crlf,'phenology');
  assert.equal(split.rawContent,crlf);assert.equal(split.sections[0].line,3);assert.equal(split.narrativeBody,'\r\n巡山人手记：手记。\r\n景象：泉。');assert.equal(parseSafeNaturalYaml(split).ast[0].line,3);
  assert.equal(readLoreDossier(crlf,'phenology').travelerNote,'手记。');
});


test('inspect, preview, export and host save share the same native format and preserve mixed leaves',async()=>{
  let writes=0,refresh=0,saved=[];
  const host={async getWorldbook(){return saved;},async createOrReplaceWorldbook(_,rows){writes++;saved=rows;}};
  const reg=createAuthoringRegistry(host,()=>refresh++,()=>view(),()=>null);
  for(const [domain,name,text,rule,path,change] of [
    ['weather','天气表单','景象: 风。\n环境条件: {寒暑: 30~79}',{axes:{temp:[40,80]}},'axes.temp',[40,80]],
    ['creature','魔物表单','真名: 魔物表单\n生态偏好: {魔力浓度: 30~79}',{ecologicalProfile:{preferences:{mana:[40,80]}}},'ecologicalProfile.preferences.mana',[40,80]],
    ['phenology','现象表单','景象: 光。\n环境条件: {安全度: 30~79}',{safetyMin:40,safetyMax:79},'safetyMin',40]
  ]){
    const row={...raw(domain,name,text),uid:4,key:['保留键'],strategy:{type:'selective',keys:['保留键']}},original=reg.inspectEntry(domain,row);
    assert.equal(original.sourceFormat,'yaml');assert.equal(original.sources[path].layer,3);
    const imported=reg.importWorldbook(domain,{entries:{4:row}}).entries[0];assert.deepEqual(imported.explicitRule,original.explicitRule);assert.equal(imported.sourceContent,text);
    const base={name,sourceEntry:row,targetBook:'假宿主',rule,dirtyPaths:[path]};
    const noop=reg.previewEntry(domain,{name,sourceEntry:row});assert.equal(noop.content,text);
    for(const format of ['preserve','yaml','ejs']){
      const form={...base,ruleFormat:format},draft=reg.previewEntry(domain,form);assert.ok(draft.canSave,JSON.stringify(draft.diagnostics));
      const item=reg.inspectEntry(domain,draft.entry);assert.equal(item.sourceFormat,format==='ejs'?'ejs':'yaml');
      const result=path.split('.').reduce((o,k)=>o[k],item.explicitRule);assert.deepEqual(result,change);
      const exported=reg.exportWorldbook(domain,[form]).entries[0];assert.equal(exported.content,draft.content);assert.deepEqual(exported.key,['保留键']);
      assert.equal((await reg.saveEntry(domain,form)).ok,true);assert.equal(saved.find(x=>x.comment===row.comment).content,draft.content);
    }
  }
  const mixed=raw('weather','混合','景象: 风。\n环境条件:\n  气温指数: 30~70 # 注释须留\n  触发时段: [午, 暮]\n'+block('weather',{axes:{temp:[1,3],magic:[8,10]},effects:{safetyDelta:0}}));
  const before=reg.inspectEntry('weather',mixed);assert.equal(before.sourceFormat,'mixed');assert.equal(before.diagnostics.filter(d=>d.code==='LEGACY_BLOCK_OVERRIDDEN').length,1);
  assert.deepEqual(before.explicitRule.axes,{temp:[30,70],magic:[8,10]});assert.equal(before.explicitRule.effects.safetyDelta,0);
  const edited=reg.previewEntry('weather',{name:'混合',sourceEntry:mixed,dirtyPaths:['axes.temp','axes.magic'],rule:{axes:{temp:[40,70],magic:[9,11]}}});
  assert.ok(edited.canSave,JSON.stringify(edited.diagnostics));assert.match(edited.content,/# 注释须留/);assert.match(edited.content,/触发时段: \[午, 暮\]/);assert.match(edited.content,/<%#/);
  assert.deepEqual(reg.inspectEntry('weather',edited.entry).explicitRule.axes,{temp:[40,70],magic:[9,11]});
  assert.equal(reg.previewEntry('weather',{name:'混合',sourceEntry:mixed,ruleFormat:'yaml'}).canSave,false);
  const missingEnd=reg.inspectEntry('weather',raw('weather','破块','景象: 云。\n<%# astaria-rules:v1 {"x":1}'));
  assert.equal(missingEnd.diagnostics[0].line,2);assert.equal(missingEnd.diagnostics[0].code,'INVALID_LEGACY_BLOCK');
  const clearSuppression=reg.previewEntry('weather',{name:'关闭覆写保护',ruleFormat:'yaml',content:'景象: 云。',rule:{effects:{suppressBaseOverride:false,safetyDelta:0}}});
  assert.ok(clearSuppression.canSave);assert.deepEqual(reg.inspectEntry('weather',clearSuppression.entry).explicitRule.effects,{suppressBaseOverride:false,safetyDelta:0});
  const invalid={name:'错误',targetBook:'假宿主',content:'环境条件: {寒暑: 100~0}'};
  assert.equal(reg.previewEntry('weather',invalid).canSave,false);assert.equal((await reg.saveEntry('weather',invalid)).ok,false);
  assert.throws(()=>reg.exportWorldbook('weather',[invalid]),{code:'INVALID_DRAFT'});assert.equal(writes,9);assert.equal(refresh,9);
  assert.doesNotMatch(reg.previewEntry('weather',{name:'纯文',content:'景象: 风。',rule:{}}).content,/<%#/);
  assert.match(reg.previewEntry('weather',{name:'旧高级',content:'景象: 风。',rule:{axes:{temp:[8,50]}}}).content,/<%# astaria-rules:v1/);
  for(const [d,head,body] of [['weather','rules','景象: 晴。'],['creature','creature-rules','真名: 旧制'],['phenology','phenology-rules','景象: 泉。']]){
    const r=raw(d,'旧制',`${body}\n<%# astaria-${head}:v1 {"无法转写":1} %>`);
    const out=reg.previewEntry(d,{name:'旧制',sourceEntry:r,ruleFormat:'yaml'});assert.equal(out.canSave,false);assert.equal(out.content,r.content);
  }
});

test('data-driven author field table: supported leaves project, reserved fields do not',()=>{
  const cases={
    weather:[
      ['环境条件',{全域大区:'诺斯加德'},'geo.wholeRegionIds',['nosgard']],['环境条件',{排除大区:'索伦蒂斯'},'geo.excludedRegionIds',['solentis']],
      ['环境条件',{微观地貌:'海岸',场地标签:'高地',排除地点词:'溶洞'},'geo',{requiredMicroTags:['coast'],requiredSiteTags:['high_altitude'],excludeLocationKeywords:['溶洞']}],
      ['环境条件',{分大区月份:{诺斯加德:'11~1月'},星期:['三','周日'],历法组合:'同时满足'},'time',{regionMonthOverrides:{nosgard:[11,12,1]},weekdays:['三','日'],weekdayOrFestivalMode:'and'}],
      ['环境条件',{条件轴覆写:[{非天色:['雪'],月份:'冬季',寒暑:'0~28',水汽:'50~80',魔力:'>=35'}]},'axes.conditionalOverrides',[{whenNotBaseKinds:['snow'],whenMonths:[10,11,12],temp:[0,28],moist:[50,80],magic:[35,100]}]],
      ['环境条件',{大区或微地貌:{适用大区:'诺斯加德',微观地貌:'海岸'},大区地点词:{诺斯加德:'风切堡'}},'geo',{regionOrMicroTags:{regionIds:['nosgard'],microTags:['coast']},locationInRegion:{nosgard:'风切堡'}}],
      ['环境条件',{任一天气触发:[{雨后初晴:'是'},{暗夜:'是'},{基础天色:['晴朗']},{气候类型:['高山']},{天色与标签:{基础天色:['雨'],场地标签:['海岸']}}]},'sky.anyOfTriggers',[{type:'justCleared'},{type:'darkSky'},{type:'baseKinds',baseKinds:['clear']},{type:'climates',climates:['high_alpine']},{type:'baseAndTag',baseKinds:['rain'],siteTags:['coast']}]],
      ['环境条件',{星穹条件:['满月魔力涨潮'],星穹任一:['流星雨极盛','大彗最盛'],要求暗夜:'是',禁止白夜:'否',要求星环可见:'是'},'celestial',{allOfGates:['blueMoon.manaTide'],anyOfGates:['meteorPeak','cometPeak'],requireDarkSky:true,forbidWhiteNight:false,requireRingVisible:true}],
      ['环境条件',{雨后初晴:'是',气候类型:'大陆性',前置天气:'极寒晴夜'},'sky',{requireJustCleared:true,allowedClimates:['temperate_plain'],weatherCondition:'clear_cold',allowedBaseKinds:null}],
      ['抽选调度',{优先检定:{顺序:1,基础概率:.45,追猎概率:.7,降权概率:.05,星穹前提:'大彗最盛',适用大区:'诺斯加德',场地标签:'高山',触发时段:'午',雨后初晴:'是',要求启用条目:'前置卡'}},'pool.priorityStep',{order:1,baseOdds:.45,chasedOdds:.7,blockedOdds:.05,whenCelestialGates:['cometPeak'],whenRegionIds:['nosgard'],whenSiteTags:['mountain'],whenPeriods:['noon'],requireJustCleared:true,requiresEnabled:'前置卡'}],
      ['抽选调度',{星穹提率:{星穹前提:'大彗最盛',门控概率:.5},与全局魔潮互斥:'否'},'pool',{boostMacroGateOn:{celestialGate:'cometPeak',gateProb:.5},conflictWithGlobalMana:false}],
      ['环境修正',{覆写天色:{类型:'暴雨',图标:'雨',显示名:'雨幕',仅当天色:['风'],跳过天色:['雨'],跳过同图标:'是'},保留原天色:'是',豁免晴空覆写:'否',星穹横幅注记:'横幅'},'effects',{baseOverride:{kind:'storm',icon:'rain',label:'雨幕',onlyWhenBaseKindsIn:['wind'],skipKinds:['rain'],skipSameIcon:true},suppressBaseOverride:true,exemptClearOverride:false,astroBannerNote:'横幅'}]
    ],creature:[
      ['环境条件',{水域依赖:'深水',冷暖底限:'不限',活动作息:'夜行'},'ecologicalProfile',{deepWater:true,marine:false,aquatic:false,extremeCold:false,extremeHeat:false,dryHabitat:false,schedule:'night'}],
      ['生态偏好',{偏好地貌:['草原','高山','学院'],活跃天气:['暴风雪','满月涨潮'],活跃时段:'晨暮'},'ecologicalProfile',{habitatTerrain:['grassland','mountain','citySquare'],affinities:{weather:['snowstorm','tide'],periods:['morning','dusk']}}]
    ],phenology:[
      ['环境条件',{前置天气:['晴朗'],前置天象:['甲','乙'],互斥天象:'丙',全陆安宁大区下限:8},'conditions',{weatherGroups:[['clear'],['name:甲','name:乙']],excludeWeatherNames:['丙'],minCalmRegions:8}],
      ['环境条件',{槽位门限:{热量槽:'低谷',严寒:'低平稳定',旱燥:'趋势渐浓',魔力:'积压爆发',失衡:'[0, 155)'}},'slotGates',[{slot:'heat',stage:'custom',min:0,max:18},{slot:'cold',stage:'custom',min:0,max:45},{slot:'drought',stage:'custom',min:45,max:88},{slot:'mana',stage:'high',min:88},{slot:'imbalance',stage:'custom',min:0,max:155}]]
    ]
  };
  for(const [domain,rows] of Object.entries(cases))for(const [section,text,path,want] of rows){
    const effectiveGeo=getEffectiveGeo(),content=`${section}: ${JSON.stringify(text)}`,v=compile(domain,content);
    assert.deepEqual(v.diagnostics,[],content);assert.deepEqual(path.split('.').reduce((o,k)=>o?.[k],v.patch),want,content);
    assert.equal(path.split('.').reduce((o,k)=>o?.[k],compile(domain,'景象: 对照。').patch),undefined);
    const serialized=serializeXsmNaturalYaml(domain,{content,rule:v.patch,effectiveGeo});assert.deepEqual(serialized.diagnostics,[],content);
  }
  for(const [d,text] of [['weather','环境条件: {星穹任一: [青月满月]}'],['creature','生态偏好: {寒暑: 20~80}'],['creature','环境条件: {魔力: 20~80}'],['phenology','环境条件: {触发时段: 白昼}'],['phenology','环境条件: {摄氏温度: -20~10℃}'],['phenology','跨槽余波: [{目标: 人烟喧嚣度, 偏移: 10, 持续: 1天}]'],['phenology','全局显现: 是']]){
    const v=compile(d,text);assert.ok(v.diagnostics.some(x=>x.code==='UNIMPLEMENTED_ENGINE_CAPABILITY'&&x.severity==='warning'),text);assert.deepEqual(v.patch,{},text);
  }
});


function readLegacyXsmCorpus(){
  const {readHistoricalWorldbook}=require('./historical-worldbooks');
  const books=['weather','creature','phenology'].map(readHistoricalWorldbook);
  return {books,w:parseLoreEntries(books[0].entries),c:parseCreatureEntries(books[1].entries),p:parsePhenomenaEntries(books[2])};
}
const sha=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const legacyPhenologyHash='9461f0cc1790e99ae4cc51a1c5d67fafb15cea619884368f0fbbc9b187d119b2';

test('all 267 historical source rows still produce 263 parsed / 262 enabled entries; phenology is byte-identical to 411587e',()=>{
  const {books,w,c,p}=readLegacyXsmCorpus();
  assert.deepEqual(books.map(x=>Object.keys(x.entries).length),[106,112,49]);
  assert.deepEqual([w.all.length,c.length,p.length],[103,112,48]);
  assert.deepEqual([w.enabled.length,c.filter(x=>!x.disabled).length,p.filter(x=>!x.disabled).length],[103,111,48]);
  assert.equal(sha(p),legacyPhenologyHash);
});

test('pinned 411587e engine replays the original DTO and 20 fixed-turn fingerprints',()=>{
  const {readHistoricalWorldbook,withHistoricalEngine}=require('./historical-worldbooks');
  withHistoricalEngine(load=>{
  const w=load('loreScanner').parseLoreEntries(readHistoricalWorldbook('weather').entries);
  const c=load('creatures').parseCreatureEntries(readHistoricalWorldbook('creature').entries);
  const p=load('phenologyRuleEngine').parsePhenomenaEntries(readHistoricalWorldbook('phenology'));
  const {computeWorldWeather}=load('engine');
  const {computeCreaturePool}=load('creaturePool');
  const {evaluatePhenology}=load('phenology');
  const {buildPromptResult}=load('bridge');
  assert.deepEqual([w,c,p].map(sha),[
  "2efe03a75c1f6fad5a04f167e7f25a493ce062bdf6a775467c681667b3d73447",
  "26221be176f2cf47a2a49df00fb9f13058a93a60565b8f18e0a980140fda74af",
  legacyPhenologyHash
]);
  const sites=['红丘省','白港','风蚀荒原','巡天王庭','黑沼镇','辰钟省','瓦伦蒂亚外环','萨赫拉','白焰港','群山大裂谷','铁炉堡','时钟塔','怒涛海峡','绝东关','深海大漩涡','诺瓦尔河','风切崖','冬帷林海','雾晶学院','碧霜省'];
  const turns=sites.map((worldLocation,i)=>{const s=computeWorldWeather({seed:`xsm-${i}`,worldTime:`复兴纪元489年-${i%12+1}月-${i+4}日-星期三-${[6,12,18,22][i%4]}:00`,worldLocation,loreCatalog:w});const creatures=computeCreaturePool(c,s,{enabled:true,msgId:i+20});const phenology=evaluatePhenology(s,[],null,{all:p},{sampled:true,msgId:i+20});return [s,creatures,phenology,buildPromptResult(s,{phenology})];});
  assert.deepEqual(turns.map(sha),[
  "69fd3bb13831d203d272751cc9c0a3f708a72df4cd6b1019be112c12bcca7bf0",
  "308daf4efa20d86604aecce82d1e5b429a901412ebb8a81743be082180a864d4",
  "a7b98b8489a2b911f926b8840c1f20a6db7cc8f7eab9fe21de58f7341626f1be",
  "014cc788d0f02568b954cd77a2e6ec8c86ee89c871a4c7a042446c6fee6115d6",
  "b60f0dbfa4d926187d47b96c4a06f7e62c1784eefa1884a263957fc93e4fd9d3",
  "60f931f3ba590d8efa876d5523521fc215800a8bced33c38ae8e18180871a616",
  "0eded75ca5e25a16934df676c4f3fa68a40a913b4526d98533a2c8e825cbb2ab",
  "b01483b64cf96dc5081eda46c2a270a173cffb400e7026816e8a675e097c4928",
  "05b9e29dfd286f79b967b27eff21e250fa28b7699eed00790c5a1d8242743d62",
  "b53556771170d9bcae1653cdaf50ffd7bf2518afd6068c8e37e618f2de12de5e",
  "b5f631cc6c3e1fd76c740305f44dc6ac3bb9afea34b4d6eab772e2450b257008",
  "ef5739a38b0422b2a41876a796e2d080fa40bab52b92e77a6d15f3f2b3563fae",
  "b9ee032cee610abfe64a5be5a7c0722e4751702bb3e631aa3a41604e652e8f64",
  "13c043bf74192a8b6b11e6a0eb5bc7d67b31a2692ec563386d7fed540a0eef50",
  "fcc2efb5d2b9bc4beaffc8c18092db35ac3db58e60f05a5e205dac151f320fbb",
  "1e4ad26d6a4ac58aad88e9b361b434d05dfa553fa1859a879a7054ad5ae6e990",
  "dc13919d2e614de5e20e4d03c3ddd4a091f9c56f9f24f1a57af68869668ddcfd",
  "1e7890574a8a2e160935b6ba24509d517d7c04b14be2269dbe547c15e0a3fadd",
  "706716f52ed3a7438f3cdf0817f3b2b6926f818fc889ce117c90a9120cd15471",
  "ba8986fd4567371dece6da72b43250b654127b9231fc5816d16a1f1e9bb98419"
]);
  });
});
