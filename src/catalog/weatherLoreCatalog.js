// Pure data: shipping-worldbook compatibility layer, overridden by explicit rules.
const weatherLegacyPresets = {
  "流星雨": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true},"chaseAliases":["流星"]},
  "台风": {"tier":"region","sky":{"weatherCondition":"wind"},"time":{"months":[4,5,6,7,8]},"effects":{"baseOverride":{"label":"狂风暴雨","kind":"storm","icon":"thunder","skipKinds":["storm"],"skipSameIcon":false}}},
  "龙卷风": {"tier":"region","sky":{"weatherCondition":"wind"},"time":{"months":[3,4,5,6,7],"periods":["noon","dusk"]},"effects":{"baseOverride":{"label":"烈风骤卷","kind":"storm","icon":"wind","skipKinds":["storm"],"skipSameIcon":false}}},
  "沙尘暴": {"tier":"region","sky":{"weatherCondition":"wind","anyOfTriggers":[{"type":"baseKinds","baseKinds":["wind","storm"]},{"type":"climates","climates":["arid_desert","storm_desert"]}]},"axes":{"temp":[38,100],"moist":[0,42]},"effects":{"baseOverride":{"label":"沙暴蔽日","kind":"storm","icon":"sand_heat","skipKinds":[],"skipSameIcon":true}}},
  "暴风雪": {"tier":"region","sky":{"weatherCondition":"snow_or_cold"},"time":{"months":[1,2,3,10,11,12]},"effects":{"baseOverride":{"label":"暴风雪","kind":"storm","icon":"snow","skipKinds":["snow"],"skipSameIcon":true}}},
  "飓风": {"tier":"region","sky":{"weatherCondition":"any"},"effects":{"baseOverride":{"label":"狂风暴雨","kind":"storm","icon":"thunder","skipKinds":["storm"],"skipSameIcon":false}}},
  "干热风": {"tier":"region","sky":{"weatherCondition":"wind","forbidBaseKinds":["snow","rain"]},"time":{"months":[3,4,5,7,8],"allowedPeriods":["noon","dusk"]},"celestial":{"forbidEternalNight":true},"axes":{"temp":[52,100],"moist":[0,48]}},
  "雾天": {"tier":"region","sky":{"weatherCondition":"mist"},"time":{"months":[2,3,8,9,10,11],"periods":["morning","night"]},"effects":{"baseOverride":{"label":"浓雾弥漫","kind":"mist","icon":"fog","skipKinds":["mist"],"skipSameIcon":false}}},
  "太阳雨": {"tier":"micro","sky":{"weatherCondition":"rain_light","allowedBaseKinds":["clear","rain_light"]},"time":{"months":[3,4,5,6],"periods":["noon","dusk"]},"celestial":{"forbidEternalNight":true},"axes":{"conditionalOverrides":[{"whenNotBaseKinds":["rain_light"],"moist":[45,100]}]},"effects":{"exemptClearOverride":true}},
  "冻雨": {"tier":"region","sky":{"weatherCondition":"snow_or_cold"},"time":{"months":[10,11,12,1]}},
  "冰雹": {"tier":"region","sky":{"weatherCondition":"storm"},"time":{"months":[3,4,5,6],"periods":["noon","dusk"]},"effects":{"baseOverride":{"label":"暴雨","kind":"storm","icon":"rain","skipKinds":["storm","rain"],"skipSameIcon":false}}},
  "雷暴": {"tier":"region","sky":{"weatherCondition":"storm"},"time":{"months":[4,5,6,7,8],"periods":["dusk","night"]},"effects":{"baseOverride":{"label":"雷暴","kind":"storm","icon":"thunder","skipKinds":["storm","rain"],"skipSameIcon":false}}},
  "云海与云瀑": {"tier":"region","sky":{"weatherCondition":"any","anyOfTriggers":[{"type":"justCleared"},{"type":"baseAndTag","baseKinds":["clear"],"regionTags":["mountain"]}]},"time":{"periods":["morning","dusk"]},"pool":{"priorityStep":{"order":50,"baseOdds":0.6,"chasedOdds":0.78,"blockedOdds":0.03,"whenSiteTags":["mountain"],"requireJustCleared":true}}},
  "海浩": {"tier":"region","sky":{"weatherCondition":"snow_or_cold"},"time":{"months":[10,11,12,1,2],"periods":["morning","dusk"]}},
  "极光爆发": {"tier":"celestial","sky":{"weatherCondition":"clear_cold","allowedBaseKinds":["clear"]},"time":{"months":[1,2,10,11,12],"periods":["night"],"regionMonthOverrides":{"bernes_fog":[10,11,12,1,2]}},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true},"pool":{"priorityStep":{"order":30,"baseOdds":0.72,"chasedOdds":0.85,"blockedOdds":0.03,"whenRegionIds":["bernes_fog"]}},"chaseAliases":["极光"]},
  "幻日与日晕": {"tier":"region","sky":{"weatherCondition":"clear_cold","allowedBaseKinds":["clear"]},"time":{"months":[11,12,1,2],"periods":["morning","noon"],"allowedPeriods":["morning","noon"]},"celestial":{"forbidEternalNight":true},"axes":{"temp":[0,24]}},
  "钻石尘": {"tier":"micro","sky":{"weatherCondition":"clear_cold","allowedBaseKinds":["clear"]},"time":{"months":[11,12,1],"periods":["morning"],"allowedPeriods":["morning"]},"axes":{"temp":[0,18]}},
  "雾凇与雪卷": {"tier":"micro","sky":{"weatherCondition":"snow_or_cold"},"time":{"months":[10,11,12,1,2],"periods":["morning","noon"]},"effects":{"baseOverride":{"label":"漫天大雪","kind":"snow","icon":"snow","skipKinds":["snow"],"skipSameIcon":true}}},
  "海市蜃楼": {"tier":"region","sky":{"weatherCondition":"clear"},"time":{"periods":["noon","dusk"]}},
  "绿闪": {"tier":"micro","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["morning","dusk"],"allowedPeriods":["morning","dusk"]},"celestial":{"forbidEternalNight":true},"geo":{"requiredMicroTags":["coast"]}},
  "云海光环": {"tier":"micro","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["morning","dusk"]},"celestial":{"forbidEternalNight":true},"geo":{"requiredMicroTags":["mountain"]}},
  "霞光": {"tier":"region","sky":{"weatherCondition":"any","forbidBaseKinds":["snow","storm"],"requireJustCleared":true},"time":{"periods":["morning","dusk"],"allowedPeriods":["morning","dusk"]},"celestial":{"forbidEternalNight":true},"pool":{"priorityStep":{"order":40,"baseOdds":0.65,"chasedOdds":0.8,"blockedOdds":0.03,"whenPeriods":["dusk"],"requireJustCleared":true}},"effects":{"exemptClearOverride":true}},
  "花瓣雨与落叶暴": {"tier":"micro","sky":{"weatherCondition":"any","forbidBaseKinds":["snow"]},"time":{"months":[3,8,9],"periods":["morning","noon","dusk"]},"celestial":{"forbidEternalNight":true},"axes":{"temp":[38,100]}},
  "火山灰雨": {"tier":"region","sky":{"weatherCondition":"any"}},
  "白夜": {"tier":"celestial","sky":{"weatherCondition":"any"},"time":{"months":[5,6]}},
  "不落黄昏": {"tier":"sovereign","sky":{"weatherCondition":"any","forbidBaseKinds":["snow","storm"]},"celestial":{"forbidEternalNight":true},"time":{"allowedPeriods":["morning","noon","dusk"]}},
  "声浪": {"tier":"sovereign","sky":{"weatherCondition":"any"}},
  "沙寂夜": {"tier":"sovereign","sky":{"weatherCondition":"any"},"time":{"periods":["night"]}},
  "垂天": {"tier":"sovereign","sky":{"weatherCondition":"any","anyOfTriggers":[{"type":"darkSky"},{"type":"baseKinds","baseKinds":["cloudy","rain","storm","snow"]}]},"time":{"periods":["night"]}},
  "蚀日": {"tier":"sovereign","sky":{"weatherCondition":"any"},"geo":{"allowedRegions":["kemosh"]}},
  "眠霜": {"tier":"sovereign","sky":{"weatherCondition":"any"}},
  "焦梦": {"tier":"sovereign","sky":{"weatherCondition":"any"}},
  "地雨": {"tier":"sovereign","sky":{"weatherCondition":"rain"}},
  "彩影之夜": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true},"pool":{"priorityStep":{"order":20,"baseOdds":0.45,"chasedOdds":0.45,"blockedOdds":0.04,"whenCelestialGates":["blueMoon.manaTide"]}}},
  "火龙吐息之夜": {"tier":"celestial","sky":{"weatherCondition":"clear"},"time":{"months":[5,6,7,8,9],"periods":["night"]}},
  "弓与翼的霜辉": {"tier":"celestial","sky":{"weatherCondition":"clear_cold","allowedBaseKinds":["clear"]},"time":{"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true,"allOfGates":["silverMoon.bowAndWingsWindow"]}},
  "星环连闪": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"months":[3,4,5,6,7,8],"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true,"allOfGates":["ringVisible"]}},
  "金丝垂星": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["dusk"],"allowedPeriods":["dusk"]},"celestial":{"forbidEternalNight":true}},
  "夜之眼": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true},"axes":{"temp":[0,44]}},
  "魔力涨潮": {"tier":"mana","sky":{"weatherCondition":"clear"},"time":{},"pool":{"channel":"global_fixed"},"celestial":{"allOfGates":["blueMoon.manaTide"]},"effects":{"globalScope":"always","astroBannerNote":"满月·魔力涨潮"}},
  "魔力失衡": {"tier":"mana","sky":{"weatherCondition":"any"},"axes":{"magic":[56,100]},"pool":{"conflictWithGlobalMana":true}},
  "魔力落潮": {"tier":"mana","sky":{"weatherCondition":"any"},"pool":{"channel":"global_fixed"},"celestial":{"allOfGates":["blueMoon.manaEbb"]},"effects":{"globalScope":"always","astroBannerNote":"新月·魔力落潮"}},
  "暖雪": {"tier":"region","sky":{"weatherCondition":"snow_or_cold"}},
  "翠雷": {"tier":"region","sky":{"weatherCondition":"storm"}},
  "生之雨": {"tier":"region","sky":{"weatherCondition":"rain"}},
  "祝圣恩典日": {"tier":"grace","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"celestial":{"forbidEternalNight":true},"time":{"weekdays":["日"],"festivals":["神恩日"],"weekdayOrFestivalMode":"or"}},
  "地动": {"tier":"sovereign","sky":{"weatherCondition":"any"},"geo":{"allowedRegions":["beast_steppe"]}},
  "史莱姆雨": {"tier":"region","sky":{"weatherCondition":"rain","allowedBaseKinds":["rain","storm"]},"geo":{"excludeLocationKeywords":["艾瑟嘉德","伯伦斯枢纽"]},"celestial":{"allOfGates":["blueMoon.manaTide"]},"pool":{"priorityStep":{"order":10,"baseOdds":0.45,"chasedOdds":0.45,"blockedOdds":0.03,"whenCelestialGates":["blueMoon.manaTide"],"requiresEnabled":"魔力涨潮"}}},
  "蒲公英天": {"tier":"region","sky":{"weatherCondition":"wind","forbidBaseKinds":["snow","rain","storm"]},"time":{"months":[3,4,5]},"celestial":{"forbidEternalNight":true},"axes":{"temp":[40,100]}},
  "浮鲸云": {"tier":"region","sky":{"weatherCondition":"any"}},
  "兽祖的风息": {"tier":"region","sky":{"weatherCondition":"wind","forbidBaseKinds":["snow","storm"]},"geo":{"locationInRegion":{"augustium":"驰原"}},"axes":{"temp":[36,100]}},
  "银叶潮": {"tier":"region","sky":{"weatherCondition":"any","forbidBaseKinds":["snow","storm"]},"time":{"months":[1,2,3],"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true},"axes":{"conditionalOverrides":[{"whenMonths":[4,5,6,7,8,9,10,11,12],"magic":[52,100]}]}},
  "彩鳞风": {"tier":"region","sky":{"weatherCondition":"wind","forbidBaseKinds":["snow","rain","storm"]},"celestial":{"forbidEternalNight":true},"axes":{"temp":[40,100]}},
  "龙迹云": {"tier":"region","sky":{"weatherCondition":"any"}},
  "血色残阳": {"tier":"region","sky":{"weatherCondition":"any"},"time":{"months":[7,8,9],"periods":["dusk"],"allowedPeriods":["dusk"]},"celestial":{"forbidEternalNight":true},"geo":{"requiredMicroTags":["battlefield"]}},
  "紫梦晚风": {"tier":"grace","sky":{"weatherCondition":"any","allowedBaseKinds":["clear","cloudy"]},"time":{"periods":["dusk","night"],"allowedPeriods":["dusk","night"]},"axes":{"temp":[40,100]}},
  "虚海倒影": {"tier":"mana","sky":{"weatherCondition":"any"}},
  "焚天巨影": {"tier":"region","sky":{"weatherCondition":"any"},"time":{"months":[10,11,12,1,2],"periods":["night"]}},
  "旅者的金风": {"tier":"grace","sky":{"weatherCondition":"any"}},
  "铁火云幕群": {"tier":"micro","sky":{"weatherCondition":"any"},"geo":{"requiredMicroTags":["forge"]}},
  "彩绘色天穹": {"tier":"grace","sky":{"weatherCondition":"any"},"celestial":{"forbidEternalNight":true}},
  "天帷大彗": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"months":[3,4,5,6,7,8,9,10,11]},"celestial":{"allOfGates":["cometVisible"]},"chaseAliases":["天帷彗星","天帷星"],"pool":{"randomEligible":false},"effects":{"exemptClearOverride":true}},
  "星钟归中": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"celestial":{"allOfGates":["skyClockWindow"]}},
  "掩映双星之摆": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"celestial":{"allOfGates":["doubleStarAlign"]}},
  "映天": {"tier":"celestial","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"time":{"periods":["night"]},"celestial":{"requireDarkSky":true,"forbidWhiteNight":true}},
  "怜生之慈雨": {"tier":"grace","sky":{"weatherCondition":"rain"},"time":{"periods":["night"]}},
  "裂云之光瀑": {"tier":"grace","sky":{"weatherCondition":"any"},"time":{"periods":["morning","noon","dusk"]},"celestial":{"forbidEternalNight":true}},
  "海天回流": {"tier":"region","sky":{"weatherCondition":"any"}},
  "地震": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "海啸": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "三色海雾登陆": {"tier":"disaster","sky":{"weatherCondition":"mist"},"effects":{"baseOverride":{"label":"浓雾弥漫","kind":"mist","icon":"fog","skipKinds":["mist"],"skipSameIcon":false}}},
  "咆哮带南移": {"tier":"disaster","sky":{"weatherCondition":"any"},"effects":{"baseOverride":{"label":"烈风骤卷","kind":"storm","icon":"wind","skipKinds":["storm"],"skipSameIcon":false}}},
  "黑沙过境": {"tier":"disaster","sky":{"weatherCondition":"wind"},"effects":{"baseOverride":{"label":"沙暴蔽日","kind":"storm","icon":"sand_heat","skipKinds":[],"skipSameIcon":true}}},
  "魔力爆鸣": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "黑色地狱": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "蚀界魔力倒灌": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "腐雨": {"tier":"disaster","sky":{"weatherCondition":"storm"},"effects":{"baseOverride":{"label":"暴雨","kind":"storm","icon":"rain","skipKinds":["storm","rain"],"skipSameIcon":false}}},
  "绿瘴": {"tier":"disaster","sky":{"weatherCondition":"mist"},"effects":{"baseOverride":{"label":"浊雾笼罩","kind":"mist","icon":"fog","skipKinds":["mist"],"skipSameIcon":false}}},
  "火风暴": {"tier":"disaster","sky":{"weatherCondition":"storm"},"time":{"months":[7,8,9]},"effects":{"baseOverride":{"label":"灼风烈焰","kind":"storm","icon":"sand_heat","skipKinds":["storm","wind"],"skipSameIcon":true}},"geo":{"subRegionByRegion":{"augustium":"augustium_forge"},"excludedSubRegionIds":["storm_desert_behemoth"]}},
  "冻灾": {"tier":"disaster","sky":{"weatherCondition":"any"},"time":{"months":[10,11,12]}},
  "白霜": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "大雪灾": {"tier":"disaster","sky":{"weatherCondition":"snow_or_cold"},"time":{"months":[1,11,12]},"effects":{"baseOverride":{"label":"暴风雪","kind":"storm","icon":"snow","skipKinds":["snow"],"skipSameIcon":true}}},
  "空层错位": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "死霾": {"tier":"disaster","sky":{"weatherCondition":"mist"},"effects":{"baseOverride":{"label":"浊雾笼罩","kind":"mist","icon":"fog","skipKinds":["mist"],"skipSameIcon":false}}},
  "凝露": {"tier":"micro","sky":{"weatherCondition":"any","forbidBaseKinds":["snow"]},"time":{"allowedPeriods":["morning"]},"geo":{"requiredMicroTags":["forest"]}},
  "圣艾尔摩之火": {"tier":"micro","sky":{"weatherCondition":"storm"},"axes":{"conditionalOverrides":[{"whenNotBaseKinds":["storm"],"moist":[80,100]}]},"effects":{"baseOverride":{"label":"暴雨","kind":"storm","icon":"rain","skipKinds":["storm","rain"],"skipSameIcon":false}}},
  "游光": {"tier":"micro","sky":{"weatherCondition":"any","allowedBaseKinds":["clear"]},"celestial":{"forbidEternalNight":true},"time":{"allowedPeriods":["morning","noon","dusk"]}},
  "瞬霜": {"tier":"micro","sky":{"weatherCondition":"snow_or_cold"},"time":{"allowedPeriods":["morning"]},"axes":{"temp":[0,26]}},
  "纱虹": {"tier":"micro","sky":{"weatherCondition":"clear","allowedBaseKinds":["clear"]},"celestial":{"forbidEternalNight":true},"time":{"allowedPeriods":["noon","dusk"]},"geo":{"requiredMicroTags":["citySquare"]}},
  "地脉断裂": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "陨石坠落": {"tier":"disaster","sky":{"weatherCondition":"any"}},
  "蝗灾": {"tier":"disaster","sky":{"weatherCondition":"any"},"time":{"months":[3,4,5,6,7,8,9],"periods":["morning","noon","dusk"]}},
  "大旱": {"tier":"disaster","sky":{"weatherCondition":"any"},"time":{"months":[4,5,6,7,8,9]}},
  "魔力干涸": {"tier":"disaster","sky":{"weatherCondition":"any"},"pool":{"conflictWithGlobalMana":true}},
  "绚丽霞光": {"celestial":{"forbidEternalNight":true},"time":{"allowedPeriods":["morning","dusk"]},"sky":{"forbidBaseKinds":["snow","storm"]},"pool":{"priorityStep":{"order":40,"baseOdds":0.65,"chasedOdds":0.8,"blockedOdds":0.03,"whenPeriods":["dusk"],"requireJustCleared":true}},"effects":{"exemptClearOverride":true}},
};
// Structured weather/disaster effects. Kept as an additive overlay so legacy gates and
// pool tuning above remain untouched; explicit card rules can still replace these fields.
const weatherEffectOverlay = {
  '台风': { axisDeltas:{temp:-8,moist:18}, slotPulses:{cold:.08,drought:-.28,imbalance:.24}, safetyDelta:-10, disasterTier:'L1' },
  '龙卷风': { axisDeltas:{temp:-4,moist:8}, slotPulses:{imbalance:.26}, safetyDelta:-12, disasterTier:'L1' },
  '沙尘暴': { axisDeltas:{temp:10,moist:-18}, slotPulses:{heat:.22,drought:.36,imbalance:.26}, safetyDelta:-10, disasterTier:'L1' },
  '暴风雪': { baseOverride:{label:'暴风雪',kind:'storm',icon:'snow',skipKinds:[],skipSameIcon:true}, slotPulses:{cold:.52,imbalance:.26}, safetyDelta:-12, disasterTier:'L1' },
  '飓风': { baseOverride:{label:'狂风烈风',kind:'storm',icon:'wind',skipKinds:[],skipSameIcon:false}, axisDeltas:{moist:4}, slotPulses:{imbalance:.28}, safetyDelta:-14, disasterTier:'L1' },
  '冰雹': { slotPulses:{cold:.20,imbalance:.18}, safetyDelta:-8, disasterTier:'L1' },
  '雷暴': { slotPulses:{heat:-.18,drought:-.22,imbalance:.18}, safetyDelta:-8, disasterTier:'L1' },
  '干热风': { slotPulses:{heat:.28,drought:.22}, safetyDelta:-7, disasterTier:'L1' },
  '冻雨': { slotPulses:{cold:.28,imbalance:.20}, safetyDelta:-8, disasterTier:'L1' },
  '火山灰雨': { slotPulses:{heat:.24,drought:.24,imbalance:.24}, safetyDelta:-10, disasterTier:'L1' },
  '海天回流': { slotPulses:{drought:-.24,imbalance:.24}, safetyDelta:-8, disasterTier:'L1' },
  '龙迹云': { slotPulses:{heat:.22,drought:.18}, safetyDelta:-6, disasterTier:'L1' },
  '暖雪': { suppressBaseOverride:true, slotPulses:{cold:-.18}, safetyDelta:0, disasterTier:'L1' },
  '翠雷': { suppressBaseOverride:true, slotPulses:{mana:.06,imbalance:-.16}, safetyDelta:0, disasterTier:'L1' },
  '生之雨': { slotPulses:{drought:-.18,mana:.06,imbalance:-.18}, safetyDelta:0, disasterTier:'L1' },
  '魔力涨潮': { replacesCelestialPulse:'mana_tide', slotPulses:{mana:.28}, safetyDelta:0, disasterTier:'L1' },
  '魔力落潮': { replacesCelestialPulse:'mana_ebb', slotPulses:{mana:-.32}, safetyDelta:0, disasterTier:'L1' },
  '魔力失衡': { slotPulses:{mana:.24,imbalance:.30}, safetyDelta:-8, disasterTier:'L1' },
  '眠霜': { slotPulses:{cold:.24,mana:.10}, safetyDelta:-6, disasterTier:'L1' },
  '焦梦': { slotPulses:{heat:.24,drought:.18,mana:.10}, safetyDelta:-6, disasterTier:'L1' },
  '蚀日': { slotPulses:{heat:.22,mana:.10,imbalance:.20}, safetyDelta:-8, disasterTier:'L1' },
  '地动': { slotPulses:{imbalance:.26}, safetyDelta:-8, disasterTier:'L1' },
  '声浪': { slotPulses:{drought:-.10,imbalance:.12}, safetyDelta:-6, disasterTier:'L1' },
  '垂天': { slotPulses:{cold:-.12,imbalance:-.16}, safetyDelta:0, disasterTier:'L1' },
  '祝圣恩典日': { slotPulses:{mana:.08,imbalance:-.22}, safetyDelta:0, disasterTier:'L1' },
  '旅者的金风': { slotPulses:{mana:.08,imbalance:-.22}, safetyDelta:0, disasterTier:'L1' },
  '彩绘色天穹': { slotPulses:{mana:.08,imbalance:-.22}, safetyDelta:0, disasterTier:'L1' },
  '怜生之慈雨': { slotPulses:{mana:.08,imbalance:-.22}, safetyDelta:0, disasterTier:'L1' },
  '裂云之光瀑': { slotPulses:{mana:.08,imbalance:-.22}, safetyDelta:0, disasterTier:'L1' },
  '史莱姆雨': { suppressBaseOverride:true, slotPulses:{}, safetyDelta:0 },
  '瞬霜': { suppressBaseOverride:true, slotPulses:{}, safetyDelta:0 },
  '大雪灾': { baseOverride:{label:'暴风雪',kind:'storm',icon:'snow',skipKinds:[],skipSameIcon:true}, slotPulses:{cold:.58,imbalance:.34}, safetyDelta:-22, disasterTier:'L2' },
  '冻灾': { baseOverride:{label:'酷寒冰封',kind:'storm',icon:'snow',skipKinds:[],skipSameIcon:true}, slotPulses:{cold:.52,imbalance:.36}, safetyDelta:-22, disasterTier:'L2' },
  '大旱': { baseOverride:{label:'赤地千里',kind:'clear',icon:'sun',skipKinds:[],skipSameIcon:true}, slotPulses:{drought:.55,heat:.26,imbalance:.32}, safetyDelta:-18, disasterTier:'L2' },
  '腐雨': { baseOverride:{label:'暴雨',kind:'storm',icon:'rain',skipKinds:[],skipSameIcon:false}, slotPulses:{drought:-.60,imbalance:.42,mana:.08}, safetyDelta:-20, disasterTier:'L2' },
  '咆哮带南移': { baseOverride:{label:'烈风骤卷',kind:'storm',icon:'wind',skipKinds:[],skipSameIcon:false}, slotPulses:{cold:.30,imbalance:.38}, safetyDelta:-22, disasterTier:'L2' },
  '黑沙过境': { baseOverride:{label:'沙暴蔽日',kind:'storm',icon:'sand_heat',skipKinds:[],skipSameIcon:true}, slotPulses:{drought:.48,heat:.22,imbalance:.42}, safetyDelta:-24, disasterTier:'L2' },
  '火风暴': { baseOverride:{label:'灼风烈焰',kind:'storm',icon:'sand_heat',skipKinds:[],skipSameIcon:true}, slotPulses:{heat:.62,drought:.45,imbalance:.48}, safetyDelta:-28, disasterTier:'L2' },
  '绿瘴': { baseOverride:{label:'浊雾笼罩',kind:'mist',icon:'fog',skipKinds:[],skipSameIcon:false}, slotPulses:{heat:.15,imbalance:.40}, safetyDelta:-26, disasterTier:'L2' },
  '三色海雾登陆': { baseOverride:{label:'浓雾弥漫',kind:'mist',icon:'fog',skipKinds:[],skipSameIcon:false}, slotPulses:{mana:.28,imbalance:.38}, safetyDelta:-24, disasterTier:'L2' },
  '地震': { slotPulses:{imbalance:.55}, safetyDelta:-28, disasterTier:'L2' },
  '海啸': { baseOverride:{label:'暴雨',kind:'storm',icon:'rain',skipKinds:[],skipSameIcon:false}, slotPulses:{drought:-.50,imbalance:.55}, safetyDelta:-28, disasterTier:'L2' },
  '蝗灾': { slotPulses:{drought:.20,imbalance:.44}, safetyDelta:-22, disasterTier:'L2' },
  '黑色地狱': { baseOverride:{label:'黑霾压城',kind:'mist',icon:'fog',skipKinds:[],skipSameIcon:false}, slotPulses:{imbalance:.36}, safetyDelta:-32, disasterTier:'L2' },
  '蚀界魔力倒灌': { baseOverride:{label:'墨紫蚀风',kind:'storm',icon:'wind',skipKinds:[],skipSameIcon:false}, slotPulses:{mana:.68,imbalance:.82}, safetyDelta:-38, disasterTier:'L3' },
  '地脉断裂': { slotPulses:{mana:.75,heat:.30,imbalance:.85}, safetyDelta:-40, disasterTier:'L3' },
  '空层错位': { baseOverride:{label:'碎云冰棱',kind:'storm',icon:'snow',skipKinds:[],skipSameIcon:true}, slotPulses:{cold:.48,mana:.35,imbalance:.78}, safetyDelta:-38, disasterTier:'L3' },
  '陨石坠落': { slotPulses:{heat:.42,mana:.35,imbalance:.88}, safetyDelta:-40, disasterTier:'L3' },
  '白霜': { baseOverride:{label:'死白霜潮',kind:'storm',icon:'snow',skipKinds:[],skipSameIcon:true}, slotPulses:{cold:.80,mana:.30,imbalance:.75}, safetyDelta:-40, disasterTier:'L3' },
  '死霾': { baseOverride:{label:'死气浊霾',kind:'mist',icon:'fog',skipKinds:[],skipSameIcon:false}, slotPulses:{cold:.25,mana:.45,imbalance:.72}, safetyDelta:-38, disasterTier:'L3' },
  '魔力爆鸣': { slotPulses:{mana:.58,imbalance:.68}, safetyDelta:-34, disasterTier:'L3' },
  '魔力干涸': { slotPulses:{mana:-.80,imbalance:.68}, safetyDelta:-34, disasterTier:'L3' }
};
for (const [name, effects] of Object.entries(weatherEffectOverlay)) {
  const prior = weatherLegacyPresets[name] || (weatherLegacyPresets[name] = {});
  prior.effects = { ...(prior.effects || {}), ...effects };
  if (effects.suppressBaseOverride) delete prior.effects.baseOverride;
  if (effects.baseOverride) prior.effects.baseOverride = { ...(prior.effects.baseOverride || {}), ...effects.baseOverride };
}

const META_SKIP_NAMES = new Set(['世界天象总览','交融天象论','前端天象同步注入','随机灾厄调度器']);
const MICRO_NAMES = new Set(['雾凇与雪卷','花瓣雨与落叶暴','凝露','瞬霜','游光','纱虹','圣艾尔摩之火','铁火云幕群','绿闪','云海光环','太阳雨','钻石尘']);
const SOVEREIGN_NAMES = new Set(['不落黄昏','声浪','沙寂夜','垂天','蚀日','眠霜','焦梦','地雨','地动']);
const GRACE_NAMES = new Set(['紫梦晚风','祝圣恩典日','旅者的金风','彩绘色天穹','怜生之慈雨','裂云之光瀑']);
const CELESTIAL_NAMES = new Set(['极光爆发','白夜','流星雨','彩影之夜','火龙吐息之夜','弓与翼的霜辉','星环连闪','金丝垂星','夜之眼','天帷大彗','星钟归中','掩映双星之摆','映天']);
const MANA_NAMES = new Set(['魔力涨潮','魔力落潮','虚海倒影']);
const EXAMPLE_PAREN_RE = /[（(](?:如|例如|譬如|比如)[^）)]*[）)]/g;
const RHETORICAL_EXAMPLE_RE = /(?:^|[，。；\s）)])(?:尤以|常以|并以|其中以|而以|以)[^，。；\n]*?最为(?:显著|常见|动人|壮观)/g;
const MACRO_BROAD_ALIASES = {
  augustium: ['帝国', '帝国平原', '帝国腹地', '奥古斯提姆'],
  beast_steppe: ['兽族', '草原联盟', '兽族大草原'],
  sahra: ['萨赫拉', '赤金沙海', '沙海'],
  kemosh: ['克摩什', '巨龙大陆']
};
const DEFAULT_WEATHER_BRACKET = '『』';
const WEATHER_DIRECTORY_BRACKETS = Object.freeze(['「」', '【】']);
function resolveWeatherBracket(spec) {
  if (spec?.open && spec?.close) return { open:spec.open, close:spec.close, raw:`${spec.open}${spec.close}` };
  const chunks = String(spec ?? '').trim().split(/\s+/);
  if (chunks.length === 2 && chunks.every(chunk => Array.from(chunk).length <= 4)) {
    return { open:chunks[0], close:chunks[1], raw:chunks.join('') };
  }
  const chars = Array.from(chunks.join(''));
  if (chars.length >= 2 && chars.length <= 8 && chars.length % 2 === 0) {
    const half = chars.length / 2;
    return { open:chars.slice(0,half).join(''), close:chars.slice(half).join(''), raw:chars.join('') };
  }
  const [open, close] = DEFAULT_WEATHER_BRACKET;
  return { open, close, raw:DEFAULT_WEATHER_BRACKET };
}

// Bind the legacy MVU event shape and astronomical calendar labels to data,
// never to names in the engine. These are calendar hints, not codex discoveries.
const WEATHER_HOST_DISASTER_EVENTS = Object.freeze([
  { key:'白霜之潮', stages:['持续中'], name:'白霜', adminRegion:'诺斯加德', regions:['exile_frozen','nosgard'] }
]);
const WEATHER_CELESTIAL_HIGHLIGHTS = Object.freeze([
  { name:'魔力涨潮', gate:'blueMoon.manaTide', label:'满月·魔力涨潮' },
  { name:'魔力落潮', gate:'blueMoon.manaEbb', label:'新月·魔力落潮' },
  { name:'弓与翼的霜辉', gate:'silverMoon.bowAndWingsWindow', label:'银月弓与翼窗口', requiresDarkSeason:true },
  { name:'流星雨', gate:'meteorStatus', requiresDarkSeason:true },
  { name:'天帷大彗', gate:'cometPeak', label:'天帷大彗最盛期', requiresDarkSeason:true }
]);
module.exports = { resolveWeatherBracket, WEATHER_DIRECTORY_BRACKETS, WEATHER_HOST_DISASTER_EVENTS, WEATHER_CELESTIAL_HIGHLIGHTS, weatherLegacyPresets, weatherEffectOverlay, META_SKIP_NAMES, MICRO_NAMES, SOVEREIGN_NAMES, GRACE_NAMES, CELESTIAL_NAMES, MANA_NAMES, EXAMPLE_PAREN_RE, RHETORICAL_EXAMPLE_RE, MACRO_BROAD_ALIASES, DEFAULT_WEATHER_BRACKET };
