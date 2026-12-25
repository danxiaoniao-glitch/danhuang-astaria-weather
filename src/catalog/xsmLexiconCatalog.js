// This table is the only vocabulary shared by the forward and reverse compilers.
const { CALENDAR_PERIOD_TERMS, PERIODS, CALENDAR_OPENING_SEASONS } = require('./calendarCatalog');
const { WEATHER_TIER_ROWS, SKY_WEATHER_ROWS, SKY_JUST_CLEARED_LABEL, PHENO_SEVERITY_ROWS, PHENO_VALENCE_ROWS, PHENO_SLOT_ROWS, PHENO_SLOT_IDS } = require('./domainSignalCatalog');
const { CREATURE_RARITIES, CREATURE_RARITY_ALIASES } = require('./creatureEcologyCatalog');
const xsmYamlLexicon = (() => {
  const sections=Object.fromEntries(['环境条件','生态偏好','抽选调度','环境修正','伴生修正','跨槽余波'].map(k=>[k,k]));
  Object.assign(sections,{触发条件:'环境条件',出现门限:'环境条件'});
  const weatherDossier = {
    header: /^(?:自然|元素|星穹|魔力|神恩|尊位|灾厄|微观)天象[-－—]\s*\S.*$/,
    geo: ['出现大区','出现子区','出现城市/区域','排除大区','排除子区','排除城市/区域','排除地点'],
    fields: {
      天象层级: ['tier'], 气象层级: ['tier'], 气象图标: ['icon'], 图标: ['icon'],
      出现地貌: ['biomeIds'], 时令: ['time','months'], 触发时段: ['time','periods'],
      出现日期: ['time','appearDateText'], 星期: ['time','appearWeekdayText'], 时刻: ['time','appearClockText'], 出现时间: ['time','appearTimeText'],
      天色前提: ['sky','groups'], 三维约束: ['axes']
    }
  };
  const fields={weather:{},creature:{},phenology:{},plant:{},material:{}},enums={};
  const add=(d,p,n,kind,target,extra={})=>{
    const [label,...aliases]=n.split('|');const spec={key:label,label,kind,target:target?target.split('.'):[],status:'active',...extra};
    for(const k of [label,...aliases])(fields[d][p]??={})[k]=spec;
  };
  const e=(id,rows)=>{const read={},write={};for(const [names,value] of rows){const [label,...aliases]=names.split('|');for(const n of [label,...aliases])read[n]=value;if(!Array.isArray(value)&&value!=null)write[value]??=label;}enums[id]={read,write};};
  const pairs=(names,values)=>names.split('/').map((n,i)=>[n,values.split(' ')[i]]);
  const num=(min,max,integer=false)=>({range:[min,max],integer});
  const en=enumId=>({enumId});
  const reserved={status:'reserved'};
  const sharedRows=rows=>rows.map(({names,id})=>[names,id]);
  e('tier',sharedRows(WEATHER_TIER_ROWS));
  e('disaster',pairs('剧烈天象|L1|剧烈天象(L1)/自然天灾|L2|自然天灾(L2)/超常灾厄|L3|超常灾厄(L3)','L1 L2 L3'));
  e('icon',pairs('晴日|晴|晴朗/晴夜/间晴/阴云/浓雾|雾岚/风|风系/雨|降雨/雷暴/降雪|冰雪/沙暴/星穹|极光|流星/魔力/神恩/尊位/灾厄','sun moon partly cloudy fog wind rain thunder snow sand_heat celestial mana grace sovereign disaster'));
  const xsmPeriodAliases={morning:'morning|dawn|晨|清晨',noon:'noon|day|午|正午|白昼',dusk:'dusk|暮',night:'night|深夜|夜'};
  e('period',[...CALENDAR_PERIOD_TERMS.map(({id,label},i)=>[[label,PERIODS[i].label,xsmPeriodAliases[id]].filter(Boolean).join('|'),id]),['全天|不限|all',['all']],['白昼',['morning','noon','dusk']],['晨暮',['morning','dusk']]]);
  const xsmWeatherRows=sharedRows(SKY_WEATHER_ROWS.filter(row=>row.names));
  e('weather',[...xsmWeatherRows,['不限|任意',null]]);
  e('condition',[...pairs('极寒晴夜/降雪或严寒/任意|不限','clear_cold snow_or_cold any'),...xsmWeatherRows.filter(([,id])=>!id.includes(':'))]);
  e('climate',pairs('极地/副极地海洋/温带平原|大陆性/雾岸/高山/草原/火山地热/龙域荒野/魔法林海岸/热带雨林/死灵沼泽/干旱沙漠/热带海洋/暴风沙漠/高寒山地','arctic subarctic_maritime temperate_plain mist_coast high_alpine steppe volcanic_geothermal dragon_wild magical_forest_coast rainforest necrotic_swamp arid_desert tropical_marine storm_desert alpine_cold'));
  e('celestial',pairs('满月魔力涨潮|魔力涨潮/新月魔力落潮|魔力落潮/银月观测窗|弓与翼观测窗/流星雨极盛/天帷大彗最盛期|大彗最盛/大彗白昼可见/星钟归中','blueMoon.manaTide blueMoon.manaEbb silverMoon.bowAndWingsWindow meteorPeak cometPeak cometDaylight skyClockWindow'));
  e('reservedCelestial',pairs('青月满月/赤月朔暗/三轮同辉/流星雨窗口','blueMoon.isFull redMoon.isNew tripleMoon meteorWindow'));
  e('tag',pairs('海岸|沿海/海洋|远海/森林|密林/雨林/高山|山脉|峰岭/冰原/雪原/极寒/沙漠|沙海/草原/荒原/沼泽/湿地/火山/地热|温泉/峡谷/遗迹|废墟/古战场/亡灵地/城市|城邦/港口/学院/教堂|圣所/街巷/官道|商道/河流|溪流/湖泊/室内/高地/云海/高崖/矿区','coast ocean forest rainforest mountain glacier snowfield arctic desert steppe grassland swamp wetland volcano hotspring canyon ruins battlefield undead city port academy church alley road river lake indoor high_altitude cloudsea cliff mineral'));
  e('rarity',CREATURE_RARITIES.map(value=>[[value,...Object.keys(CREATURE_RARITY_ALIASES).filter(key=>CREATURE_RARITY_ALIASES[key]===value)].join('|'),value]));
  e('size',pairs('微型|小型/中型|常规/大型/巨型|超巨型','tiny medium large colossal'));
  e('trophic',pairs('草食|植食/掠食|肉食/食魔|吸魔/食岩|矿食/食腐|腐食/杂食','herbivore predator mana_feeder lithovore necrotic_scavenger omnivore'));
  e('social',pairs('独居/群居|集群/迁徙|洄游','solitary pack_herd migratory'));
  e('authority',pairs('普通|常规/霸主尊位|生态霸主','standard apex_sovereign'));
  e('channel',pairs('大区主池/局部微观池/局部稀世池/全陆常驻/自动','macro local_micro local_rare global_fixed auto'));
  e('calendar',pairs('任一满足|或/同时满足|且','or and'));
  e('schedule',[...pairs('昼行/夜行','day night'),['全天|不限',null]]);
  e('cold',pairs('极寒适应/酷热适应/干热生境/不限','extremeCold extremeHeat dryHabitat any'));
  e('water',pairs('深水/海岸海域/需有水/不限','deepWater marine aquatic any'));
  e('season',CALENDAR_OPENING_SEASONS.map(([short,label])=>[`${short}|${label}`,short]));
  e('affinity',pairs('晴朗|晴/雨|降雨|小雨/雷暴/暴风雪|暴雪/降雪|雪/雾|浓雾|起雾/风|大风/沙暴|沙尘暴/满月涨潮|满月魔力涨潮|魔力涨潮','clear rain thunder snowstorm snow mist wind sand tide'));
  e('valence',sharedRows(PHENO_VALENCE_ROWS));
  e('severity',sharedRows(PHENO_SEVERITY_ROWS));
  const axis={temp:'寒暑|寒暑轴|气温指数|温度指数',moist:'水汽|水汽轴|湿度|湿度轴|干湿',magic:'魔力|魔力浓度|魔力轴|灵气浓度|以太浓度',celsius:'摄氏温度|摄氏度|实际气温',safety:'安全度|安全|治安度|环境治安|动态安全度',habitatSafety:'生境安全|野外安全|栖息安全',intensity:'气候烈度|气候剧烈|天候烈度|环境烈度',food:'食物丰度|食物可得量'};
  e('axis',Object.entries(axis).map(([v,n])=>[n,v]));
  // Recognize legacy authoring text for diagnostics only; it is not a runtime axis.
  e('retiredAxis',[['人烟喧嚣度|人类活动度','unsupported']]);
  const slots=PHENO_SLOT_ROWS.map(({id,xsm,short})=>[`${xsm}|${short}`,id]);
  e('slot',slots);e('aftermath',[...slots.map(([n,v])=>[v==='mana'?n.split('|').slice(0,-1).join('|'):n,`slot.${v}`]),[axis.safety,'axis.safety']]);
  e('companion',[[axis.temp,'temperature'],[axis.moist,'moisture'],[axis.magic,'mana'],[axis.safety,'safety'],[axis.intensity,'intensity']]);
  for(const d of Object.keys(fields)){
    const A=(...x)=>add(d,...x),g='环境条件',p='生态偏好',q='抽选调度',m='环境修正';
    const geoNames=['适用大区','全域大区','排除大区','适用子区','排除子区'];
    const geoKeys=['regionIds','wholeRegionIds','excludedRegionIds','subRegionIds','excludedSubRegionIds'];
    const phenoKeys=['regions','wholeRegionIds','excludedRegions','subRegions','excludedSubRegions'];
    for(let i=0;i<5;i++)if(d!=='creature'||i!==1)A(g,geoNames[i],i<3?'region':'subregion',d==='weather'?`geo.${geoKeys[i]}`:(d==='phenology'?phenoKeys:geoKeys)[i]);
    if(d!=='creature'){
      A('', '全局显现','global','effects.globalScope',d==='phenology'?reserved:{});
      A(g,'适用月份','months',d==='weather'?'time.months':'months');
      A(g,'出现时段|触发时段|活动时段',d==='weather'?'enums':'phenoPeriod',d==='weather'?'time.periods':'nightOnly',en('period'));
    }
    const ax=(parent,k,to,opts={})=>A(parent,axis[k],'interval',to,{...num(...(k==='celsius'?[-60,60]:[0,100])),unit:k==='celsius'?'celsius':'index',...opts});
    const E=(parent,key,to,id)=>A(parent,key,'enum',to,en(id));
    const L=(parent,key,to,id)=>A(parent,key,'enums',to,en(id));
    if(d==='weather'){
      E('','天象层级|气象层级','tier','tier');E('','气象图标|图标','icon','icon');E('','灾厄等级','effects.disasterTier','disaster');
      for(const [name,key] of [['微观地貌','requiredMicroTags'],['场地标签','requiredSiteTags']])L(g,name,`geo.${key}`,'tag');
      A(g,'排除地点词','texts','geo.excludeLocationKeywords');A(g,'分大区月份','regionMap','time.regionMonthOverrides',{child:'months'});
      A(g,'大区地点词','regionMap','geo.locationInRegion',{child:'text'});A(g,'大区或微地貌','object','geo.regionOrMicroTags');
      A(g,'出现日期','scheduleDate','time.appearDateText');A(g,'星期','weekdays','time.weekdays');A(g,'时刻','scheduleClock','time.appearClockText');A(g,'出现时间','scheduleLegacy','time.appearTimeText');A(g,'节庆','festivals','time.festivals');E(g,'历法组合','time.weekdayOrFestivalMode','calendar');
      for(const k of ['temp','moist','magic','celsius'])ax(g,k,`axes.${k}`);
      A(g,'条件轴覆写','objects','axes.conditionalOverrides');L(`${g}.条件轴覆写`,'非天色','whenNotBaseKinds','weather');A(`${g}.条件轴覆写`,'月份','months','whenMonths');
      for(const k of ['temp','moist','magic'])ax(`${g}.条件轴覆写`,k,k);
      A(g,'前置天气','weatherPremise','sky.allowedBaseKinds');E(g,'天气前提','sky.weatherCondition','condition');L(g,'排除天气','sky.forbidBaseKinds','weather');A(g,SKY_JUST_CLEARED_LABEL,'bool','sky.requireJustCleared');L(g,'气候类型','sky.allowedClimates','climate');
      A(g,'任一天气触发','triggers','sky.anyOfTriggers');A(`${g}.任一天气触发`,SKY_JUST_CLEARED_LABEL,'bool','justCleared');A(`${g}.任一天气触发`,'暗夜','bool','darkSky');L(`${g}.任一天气触发`,'基础天色','baseKinds','weather');L(`${g}.任一天气触发`,'气候类型','climates','climate');A(`${g}.任一天气触发`,'天色与标签','object','baseAndTag');
      for(const [n,k,id] of [['基础天色','baseKinds','weather'],['大区标签','regionTags','tag'],['场地标签','siteTags','tag']])L(`${g}.任一天气触发.天色与标签`,n,k,id);
      A(`${g}.大区或微地貌`,'适用大区','region','regionIds');L(`${g}.大区或微地貌`,'微观地貌','microTags','tag');
      L(g,'星穹条件','celestial.allOfGates','celestial');L(g,'星穹任一','celestial.anyOfGates','celestial');
      for(const [n,k] of [['禁止永夜','forbidEternalNight'],['禁止白夜','forbidWhiteNight'],['要求暗夜','requireDarkSky'],['要求星环可见','requireRingVisible']])A(g,n,'bool',`celestial.${k}`);
      E(q,'抽选通道','pool.channel','channel');A(q,'权重倍率','number','pool.weightMultiplier',num(.05,10));A(q,'追猎别名','texts','chaseAliases');A(q,'与全局魔潮互斥','bool','pool.conflictWithGlobalMana');
      A(q,'优先检定','object','pool.priorityStep');const pr=`${q}.优先检定`;
      A(pr,'顺序','number','order',num(1,Number.MAX_SAFE_INTEGER,true));for(const [n,k] of [['基础概率','baseOdds'],['追猎概率','chasedOdds'],['降权概率','blockedOdds']])A(pr,n,'number',k,num(0,1));
      L(pr,'星穹前提','whenCelestialGates','celestial');A(pr,'适用大区','region','whenRegionIds');L(pr,'场地标签','whenSiteTags','tag');L(pr,'触发时段','whenPeriods','period');A(pr,SKY_JUST_CLEARED_LABEL,'bool','requireJustCleared');A(pr,'要求启用条目','entryRef','requiresEnabled');
      A(q,'星穹提率','object','pool.boostMacroGateOn');E(`${q}.星穹提率`,'星穹前提','celestialGate','celestial');A(`${q}.星穹提率`,'门控概率','number','gateProb',num(0,1));
      for(const [n,k] of [['寒暑','temp'],['水汽','moist'],['魔力','magic']])A(m,`${n}偏移`,'delta',`effects.axisDeltas.${k}`,num(-50,50));
      A(m,'安全度偏移','delta','effects.safetyDelta',num(-100,100));A(m,'槽位推力','pulses','effects.slotPulses');A(m,'覆写天色','object','effects.baseOverride');const b=`${m}.覆写天色`;
      E(b,'类型','kind','weather');E(b,'图标','icon','icon');A(b,'显示名','text','label');L(b,'仅当天色','onlyWhenBaseKindsIn','weather');L(b,'跳过天色','skipKinds','weather');A(b,'跳过同图标','bool','skipSameIcon');
      A(m,'保留原天色','bool','effects.suppressBaseOverride');A(m,'豁免晴空覆写','bool','effects.exemptClearOverride');A(m,'星穹横幅注记','text','effects.astroBannerNote');
    }else if(d==='creature'){
      for(const [n,k,id] of [['体型档位','sizeClass','size'],['食性角色','trophicRole','trophic'],['社会习性','sociality','social'],['生态位阶','authorityTier','authority']])E('',n,k,id);
      E('','生态频率|生态频度|罕见度|稀有度','rarityLabel','rarity');
      A('','稀有权重|基础权重','number','baseWeight',num(0,Number.MAX_VALUE));
      A(q,'稀有权重|基础权重','number','baseWeight',num(0,Number.MAX_VALUE));
      const ep='ecologicalProfile.';E(g,'活动作息',ep+'schedule','schedule');L(g,'休眠季节',ep+'dormantSeasons','season');
      A(g,'冷暖底限','flags',ep.slice(0,-1),en('cold'));A(g,'水域依赖','flags',ep.slice(0,-1),en('water'));
      ax(p,'habitatSafety',ep+'preferences.safety');ax(p,'magic',ep+'preferences.mana');ax(p,'intensity',ep+'preferences.intensity');
      A(p,'魔力依赖','bool',ep+'manaDependent');L(p,'偏好地貌',ep+'habitatTerrain','tag');L(p,'活跃天气',ep+'affinities.weather','affinity');L(p,'活跃时段',ep+'affinities.periods','period');
      A(p,'生态信号牵引','reserved','',reserved);A('伴生修正','目标','text','axis');A('伴生修正','偏移','delta','offset',num(-35,35));
    }else if(d==='plant'||d==='material'){
      const kind=d==='plant'?'植物分类':'材料分类';
      A('',kind,'text','category');
      A('', '品质与层级','text','grade');
      A('', '来源生物|关联来源','text','sourceCreature');
      A('', '影响','text','impactText');
      if(d==='plant'){
        E('','生态频率|生态频度|罕见度|稀有度','rarityLabel','rarity');
        A('','稀有权重|基础权重|权重','number','baseWeight',num(0,Number.MAX_VALUE));
        A(q,'稀有权重|基础权重|权重','number','baseWeight',num(0,Number.MAX_VALUE));
      }else {
        A('', '稀有权重|基础权重','number','baseWeight',num(0,Number.MAX_VALUE));
        A(q,'稀有权重|基础权重|权重','number','baseWeight',num(0,Number.MAX_VALUE));
      }
      A(g,'适用月份|时令','months','months');
      L(g,'出现时段|触发时段|活动时段|时段','periods','period');
      A(g,'天色前提','text','skyText');
      A(g,'适用大区|出现大区','region','regionIds');
      A(g,'适用子区|出现子区','subregion','subRegionIds');
      A(g,'出现城市-区域|出现城市/区域|常见地带|显现地带','text','locationInRegion');
      A(g,'出现地貌|栖息地貌|栖息地|常见地带','enums','terrainTags',en('tag'));
    }else{
      E('','现象分类|现象性质','valence','valence');E('','现象烈度','severity','severity');A('','现象归卷','text','volume');
      A(g,'出现日期','scheduleDate','appearDateText');A(g,'星期','scheduleWeekday','appearWeekdayText');A(g,'时刻','scheduleClock','appearClockText');A(g,'出现时间','scheduleLegacy','appearTimeText');
      A(q,'现象组','text','phenologyGroup');
      A(g,'允许结界内','bool','allowSanctuary');A(g,'仅限夜间','bool','nightOnly');ax(g,'safety','safetyMin');A(g,'槽位门限','slots','slotGates');
      L(g,'前置天气','conditions.weatherGroups','weather');A(g,'前置天象','entryRefs','conditions.weatherGroups');L(g,'排除天气','conditions.excludeWeatherKinds','weather');A(g,'互斥天象','entryRefs','conditions.excludeWeatherNames');A(g,'全陆安宁大区下限','number','conditions.minCalmRegions',num(1,13,true));
      A(q,'基础权重|稀有权重','number','weight',num(.05,20));A('跨槽余波','目标','text','axis');A('跨槽余波','偏移','delta','offset',{...num(-100,100),levels:'aftermath'});A('跨槽余波','持续','duration','duration');
    }
    for(const k of Object.keys(axis))if(d!=='weather'||!['temp','moist','magic','celsius'].includes(k)){
      if((d==='plant'||d==='material')&&k!=='food')ax(g,k,`plantAxisGate.axes.${({temp:'temperature',moist:'moisture',magic:'mana'})[k]||k}`);
      else if(d!=='phenology'||k!=='safety')ax(g,k,'',reserved);
      if(d==='creature'&&!['habitatSafety','magic','intensity'].includes(k))ax(p,k,'',reserved);
    }
  }
  const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
  return freeze({version:1,sections,fields,enums,weatherDossier,units:{celsius:['℃','°C'],index:['%','％'],duration:{时段:1,槽:1,天:4,日:4}},levels:{pulse:{微升:.08,中升:.16,强升:.28,微降:-.08,中降:-.16,强降:-.28},aftermath:{小幅抬升:6,明显抬升:12,剧烈抬升:20,小幅回落:-6,明显回落:-12,剧烈回落:-20},slot:{低谷:[0,18],低平稳定:[0,45],趋势渐浓:[45,88],积压爆发:[88]}}});
})();
const RULE_PREDICATE_OPERATORS = Object.freeze({ equal: '==', notEqual: '!=', greater: '>', greaterOrEqual: '>=', less: '<', lessOrEqual: '<=' });
const DOMAIN_SIGNAL_PRESETS = Object.freeze({
  '极简地域时令': Object.freeze(['geo.regions','time.seasons']),
  '气候三轴与晴雨': Object.freeze(['geo.regions','sky.weatherKinds','axis.temperature','axis.moisture','axis.mana']),
  '五槽现象与跨系统伴生': Object.freeze([...PHENO_SLOT_IDS.map(id=>`slot.${id}`),'upstream.weatherNames','upstream.phenomenaNames','context.chatKeywords'])
});
module.exports={xsmYamlLexicon, RULE_PREDICATE_OPERATORS, DOMAIN_SIGNAL_PRESETS};

