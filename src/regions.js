// 15 Astaria Meteorological Macro-Regions, Sanctuary Barriers, Micro-Terrain Tags & 11-to-15 Disaster Mapping
// Pure module: works identically in Node tests and TavernHelper browser bundle.

// Formal default geography. Author-reviewed boundaries and microclimates are data, not runtime patches.
const REGIONS = [
  {
    id: "exile_frozen",
    name: "西北大陆",
    shortName: "西北大陆",
    adminRegions: ["诺斯加德","阿斯塔利亚"],
    nx: 0.295,
    ny: 0.27,
    climateType: "arctic",
    seasonal: [[14,34,46],[28,38,48],[16,42,47],[6,46,50]],
    coldBias: true,
    tags: ["arctic","snowfield","exile","ancient_ruin"],
    keywords: ["绝东关","血苔原","废渣山","毒麦原","隐风关","永冻冰港","北部冻海","深海大漩涡","寒渊海峡","永冻冰原与放逐之地","西北大陆"],
    notes: "极北酷寒，星环不可见；5至6月白夜整夜浅暮不见星穹与极光；受白霜之潮直接威胁。",
    subRegions: [
      {"id":"exile_ice_port","name":"深海大漩涡","regionId":"exile_frozen","axisDelta":{"temp":-2,"moist":8,"magic":0},"tags":["ocean","arctic"],"keywords":["深海大漩涡"],"polygon":[[0.3491,0.3215],[0.3518,0.3213],[0.3862,0.3164],[0.383,0.3229],[0.3853,0.3568],[0.3962,0.3975],[0.4097,0.4047],[0.3721,0.4558],[0.3595,0.4337],[0.3359,0.3931],[0.3235,0.3605],[0.3162,0.3505],[0.3303,0.3365]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"西北大陆外缘的极寒漩涡海域，暗流与碎冰使航行极度危险。","ringHiddenOverride":false,"whiteNightOverride":false,"safetyBaseOverride":10,"legacyNames":["永冻冰港与冻海"]},
      {"id":"exile_blood_tundra","name":"血苔原与绝东放逐带","regionId":"exile_frozen","axisDelta":{"temp":0,"moist":-4,"magic":4},"tags":["arctic","snowfield","exile","battlefield"],"keywords":["毒麦原","放逐之地","废渣山","绝东关","血苔原","隐风关"],"polygon":[[0.2415572525541756,0],[0.321597,0.229147],[0.319969,0.291938],[0.349091,0.321512],[0.285465,0.375057],[0.258955,0.416586],[0.239804,0.420165],[0.203781,0.423428],[0.170127,0.453661],[0.132881,0.464229],[0,0.33093512534894487],[0,0]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"干寒风雪与古战痕交错的血苔荒原，隐风关守望放逐带。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"exile_hidden_wind","name":"永冻冰原北部","regionId":"exile_frozen","axisDelta":{"temp":-4,"moist":2,"magic":2},"tags":["ocean","coast","arctic","snowfield"],"keywords":["北部冻海","永冻冰港","永冻冰原（北）","寒渊海峡"],"polygon":[[0.319969,0.291938],[0.321597,0.229147],[0.2415572525541756,0],[0.55175433687686,0],[0.516463,0.28157],[0.50314,0.238862],[0.477629,0.219769],[0.461119,0.247087],[0.41996,0.281337],[0.407403,0.310694],[0.403708,0.336366],[0.402055,0.336381],[0.386242,0.316402],[0.351827,0.321295],[0.338433,0.30962]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["永冻冰原北","永冻冰原（北）"],"notes":"西北大陆北缘的冻海、寒渊海峡与永冻冰港。","ringHiddenOverride":true,"whiteNightOverride":true,"legacyNames":["隐风关与寒渊海峡"]},
    ]
  },
  {
    id: "nosgard",
    name: "诺斯加德联盟",
    shortName: "诺斯加德",
    adminRegions: ["诺斯加德"],
    nx: 0.635,
    ny: 0.365,
    climateType: "subarctic_maritime",
    seasonal: [[28,48,48],[44,52,50],[30,56,49],[16,62,50]],
    tags: ["arctic_edge","coast","snowfield","forest","hotspring"],
    keywords: ["诺斯加德","内苍白海","外苍白海","白港","凛风渡","霜镜港","雾凇海岸","白曜城","云息盆地","鎏金沃土","琥珀加德","灰岩镇","霜叶之森","林歌城","风切半岛","风切堡","龙吼堡垒","长夜之境","永夜长垣","挽歌堡","凛冬大学","诸王陵寝","北境内海船","热泉坊","诺斯加德联盟"],
    notes: "受苍白海调节较冰原温和，冬季多雪与海浩；白港北段属极北圈，星环不可见且盛夏有白夜。",
    subRegions: [
      {"id":"nosgard_whiteport","name":"极北苍白海与白夜圈层","regionId":"nosgard","axisDelta":{"temp":-4,"moist":8,"magic":2},"tags":["coast","arctic_edge","city"],"keywords":["白港","破冰船"],"polygon":[[0.566276,0.275582],[0.577531,0.275484],[0.590719,0.27572],[0.664578,0.279233],[0.671575,0.287256],[0.682341,0.288435],[0.688242,0.286433],[0.845149,0.286773],[0.926925,0.287452],[1.0,0.289151],[1.0,0.0],[0.55175434,0.0],[0.516463,0.28157],[0.537711,0.29518],[0.56230992,0.36967571],[0.537991,0.292066],[0.5487609,0.27158102],[0.548738,0.27142],[0.54883362,0.27144269],[0.549018,0.271092],[0.5495292,0.27160776]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"极北不冻海港，星环不可见且盛夏有白夜。","ringHiddenOverride":true,"whiteNightOverride":true,"legacyNames":["白港（极北白夜圈）"]},
      {"id":"nosgard_frostcoast","name":"无尽海北海与风切半岛","regionId":"nosgard","axisDelta":{"temp":-6,"moist":6,"magic":4},"tags":["coast","snowfield","hotspring"],"keywords":["风切半岛","风切堡","龙吼堡垒","霜镜港","热泉坊"],"polygon":[[0.728968,0.473062],[0.724447,0.454374],[0.717665,0.443614],[0.719819,0.436207],[0.722062,0.411956],[0.701596,0.41212],[0.692999,0.373449],[0.679261,0.352639],[0.665244,0.345429],[0.654738,0.342437],[0.650126,0.343261],[0.65355,0.319117],[0.653125,0.308492],[0.657318,0.302364],[0.65933,0.27958],[0.664578,0.279233],[0.671575,0.287256],[0.682341,0.288435],[0.688242,0.286433],[0.845149,0.286773],[0.926925,0.287452],[1,0.289151],[1,0.443876],[0.907914,0.460316],[0.823196,0.433308],[0.730583,0.480424]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"风切半岛与东北海岸，寒风挟海雾，沿岸有地热温泉。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["霜镜与雾凇海岸"]},
      {"id":"nosgard_valleys","name":"鎏金沃土地带","regionId":"nosgard","axisDelta":{"temp":4,"moist":-2,"magic":0},"tags":["forest","plain","hotspring"],"keywords":["琥珀加德","灰岩镇","鎏金沃土"],"polygon":[[0.6184,0.455],[0.6221,0.4343],[0.6366,0.4331],[0.655431,0.38197],[0.657674,0.400158],[0.657768,0.419821],[0.665999,0.434263],[0.671318,0.437846],[0.673966,0.454294],[0.675991,0.469143],[0.695646,0.470352],[0.717665,0.443614],[0.724447,0.454374],[0.730583,0.480424],[0.725525,0.499356],[0.713899,0.506435],[0.702055,0.51823],[0.6955,0.5167],[0.6883,0.5218],[0.659,0.5241],[0.5995,0.46],[0.5897,0.4576],[0.6024,0.4552],[0.6182,0.4562]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["琥珀谷","林歌乡"],"notes":"受地热谷地温润调节的诺斯加德内陆。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["鎏金沃土与琥珀谷"]},
      {"id":"nosgard_windcut","name":"诺斯加德腹地","regionId":"nosgard","axisDelta":{"temp":-2,"moist":0,"magic":4},"tags":["city","forest","mountain","snowfield","coast"],"keywords":["白曜城","林歌城","凛冬大学","凛风渡","诺斯加德联盟","霜叶之森","挽歌堡","雾凇海岸","永夜长垣","云息盆地","长夜之境"],"polygon":[[0.617756,0.455042],[0.589681,0.457614],[0.568226,0.433408],[0.563,0.371878],[0.537991,0.292066],[0.549018,0.271092],[0.561458,0.283643],[0.572539,0.297409],[0.581633,0.320578],[0.593077,0.363088],[0.63558,0.367507],[0.647635,0.373898],[0.655431,0.38197],[0.637109,0.431485],[0.622038,0.434316]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["诺斯加德"],"notes":"诺斯加德腹地王都、森地与近长夜幕线的聚落。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["风切半岛与长夜边塞"]},
      {"id":"frost_ridge_spine","name":"永冻冰原南部","regionId":"nosgard","axisDelta":{"temp":-4,"moist":4,"magic":2},"tags":["mountain","forest","snowfield"],"keywords":["低语针叶林带","碎冕冰脊","雪下小屋","永冻冰原（南）","诸王陵寝"],"polygon":[[0.4097,0.4047],[0.4046,0.4122],[0.3962,0.3975],[0.3853,0.3568],[0.383,0.3229],[0.3862,0.3164],[0.4021,0.3364],[0.4074,0.3107],[0.42,0.2813],[0.4611,0.2471],[0.4776,0.2198],[0.5031,0.2389],[0.5165,0.2816],[0.5377,0.2952],[0.563,0.3718],[0.5662,0.406],[0.5682,0.4334],[0.5707,0.4373],[0.5657,0.4362],[0.5594,0.4222],[0.535,0.4217],[0.5307,0.4071],[0.5251,0.3986],[0.5224,0.3835],[0.5166,0.3701],[0.5025,0.359],[0.4913,0.351],[0.4696,0.3618],[0.4507,0.3649],[0.4089,0.4067]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["低语针叶林","永冻冰原南","永冻冰原（南）"],"notes":"永冻冰原南缘的高寒针叶林和碎冕冰脊，星环可见。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["碎冕高脊与低语针叶林"]},
      {"id":"nosgard_inner_pale_sea","name":"内苍白海","regionId":"nosgard","axisDelta":{"temp":-1,"moist":10,"magic":0},"tags":["ocean","coast","arctic_edge"],"keywords":["内苍白海"],"polygon":[[0.657042,0.343752],[0.662307,0.344239],[0.679261,0.352639],[0.692999,0.373449],[0.701596,0.41212],[0.722062,0.411956],[0.719819,0.436207],[0.717665,0.443614],[0.695646,0.470352],[0.675991,0.469143],[0.671318,0.437846],[0.665999,0.434263],[0.657768,0.419821],[0.655431,0.38197],[0.644893,0.371772],[0.651061,0.361285]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"白港以南较湿润的内海湾。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"nosgard_outer_pale_sea","name":"外苍白海","regionId":"nosgard","axisDelta":{"temp":-4,"moist":8,"magic":2},"tags":["ocean","arctic_edge"],"keywords":["北境内海船","苍白海","外苍白海"],"polygon":[[0.549018,0.271092],[0.566276,0.275582],[0.577531,0.275484],[0.590719,0.27572],[0.65933,0.27958],[0.660171,0.289248],[0.657318,0.302364],[0.653032,0.309147],[0.653499,0.318979],[0.652508,0.327591],[0.650126,0.343261],[0.654738,0.342437],[0.657042,0.343752],[0.651061,0.361285],[0.644893,0.371772],[0.639879,0.369638],[0.63558,0.367507],[0.593077,0.363088],[0.584008,0.328574],[0.572539,0.297409],[0.561458,0.283643]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"偏冷的北境外海与破冰航线。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "augustium",
    name: "奥古斯提姆帝国腹地",
    shortName: "帝国腹地",
    adminRegions: ["奥古斯提姆"],
    nx: 0.535,
    ny: 0.565,
    climateType: "temperate_plain",
    seasonal: [[50,48,50],[66,52,52],[48,46,50],[32,44,48]],
    tags: ["plain","city","farmland","road","church","forge","battlefield"],
    keywords: ["奥古斯提姆","艾瑟嘉德","艾瑟尼亚","辉光台地","维里迪斯","金谷城","红丘省","暮林城","风车镇","索莱尔","翠庭城","渡鸦港","驰原省","红叶镇","铁炉堡","熔铁城","帝国","奥古斯提姆帝国腹地","帝国腹地"],
    notes: "四季分明的大陆中心平原，官道与农垦繁盛；沿海渡鸦港偶受海风影响。",
    subRegions: [
      {"id":"augustium_capital","name":"王都中部腹地","regionId":"augustium","axisDelta":{"temp":2,"moist":0,"magic":4},"tags":["city","church","plain"],"keywords":["艾瑟嘉德","艾瑟尼亚省","奥古斯提姆帝国","白石修道院","白石镇","金谷城","维里迪斯省","辉光台地"],"polygon":[[0.5126,0.5758],[0.4946,0.5547],[0.4916,0.5292],[0.4856,0.5152],[0.482,0.4895],[0.4929,0.4926],[0.5043,0.4743],[0.5227,0.4562],[0.5388,0.4586],[0.5506,0.4569],[0.5611,0.4651],[0.5666,0.4809],[0.5706,0.4904],[0.5716,0.5033],[0.5718,0.554],[0.5681,0.5761],[0.5422,0.5714]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["艾瑟尼亚","维里迪斯","奥古斯提姆","艾瑟加德","皇宫内院","圣殿内院"],"notes":"中心王都与台地城邦，气候平和繁华。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["帝都辉光台地"]},
      {"id":"augustium_redhill","name":"帝国东部行省地区","regionId":"augustium","axisDelta":{"temp":0,"moist":4,"magic":0},"tags":["plain","farmland","forest"],"keywords":["风车镇","红丘省","暮林城"],"polygon":[[0.666239,0.572756],[0.66799,0.573222],[0.621954,0.615591],[0.587412,0.596911],[0.568131,0.576129],[0.571845,0.554043],[0.571583,0.503316],[0.570275,0.490208],[0.553337,0.45795],[0.573491,0.45761],[0.583761,0.45829],[0.593256,0.455911],[0.599486,0.459999],[0.659036,0.524069],[0.658382,0.537014],[0.65913,0.550286]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["红丘","红丘农垦与暮林带","暮林","农垦","风车丘","麦田"],"notes":"多晨露薄雾的丰饶农林丘陵。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["红丘农垦与暮林带"]},
      {"id":"augustium_chiyuan","name":"帝国东南部行省地区","regionId":"augustium","axisDelta":{"temp":2,"moist":-4,"magic":0},"tags":["road","plain","coast"],"keywords":["翠庭城","索莱尔省","索莱尔沿海"],"polygon":[[0.571729,0.703819],[0.550889,0.695401],[0.536954,0.665719],[0.517576,0.64839],[0.529397,0.645672],[0.536373,0.640575],[0.533079,0.629362],[0.524119,0.62152],[0.506719,0.623346],[0.506988,0.609897],[0.511966,0.598334],[0.508603,0.587717],[0.512564,0.575806],[0.542198,0.571402],[0.568131,0.576129],[0.587412,0.596911],[0.621954,0.615591],[0.617373,0.641254],[0.620496,0.65942],[0.609664,0.660881],[0.603372,0.673521],[0.583653,0.69245]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["索莱尔","索莱尔镇"],"notes":"开阔官道、秋林古道与索莱尔东南缘沿海地带。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["驰原商道与索莱尔"]},
      {"id":"augustium_raven","name":"帝国东南沿海地带","regionId":"augustium","axisDelta":{"temp":0,"moist":10,"magic":2},"tags":["coast","port","city"],"keywords":["东海航线区","帝国沿海地带","渡鸦港","魔导客船","商船"],"polygon":[[0.571729,0.703819],[0.583653,0.69245],[0.603372,0.673521],[0.609664,0.660881],[0.620496,0.65942],[0.617373,0.641254],[0.621954,0.615591],[0.66799,0.573222],[0.68452,0.607287],[0.674945,0.679952],[0.657667,0.720159],[0.664626,0.752071],[0.653726,0.759858],[0.64646,0.749475],[0.63704,0.744048],[0.62116,0.753015],[0.610994,0.742647],[0.60918,0.727733],[0.580476,0.722224]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["东海航线","渡鸦港沿海"],"notes":"受海风调节、较腹地湿润的帝国商港。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["渡鸦港沿海"]},
      {"id":"augustium_forge","name":"帝国西部行省地区","regionId":"augustium","axisDelta":{"temp":4,"moist":-5,"magic":2},"tags":["forge","mountain","road","plain","battlefield"],"keywords":["驰原省","红叶镇","铁炉堡","熔铁城"],"polygon":[[0.404964,0.527719],[0.415541,0.535636],[0.426449,0.522647],[0.441952,0.496484],[0.458035,0.484932],[0.471988,0.481534],[0.481952,0.489519],[0.485616,0.515174],[0.491614,0.52922],[0.494575,0.554703],[0.512564,0.575806],[0.508603,0.587717],[0.511966,0.598334],[0.506988,0.609897],[0.506719,0.623346],[0.499461,0.596815],[0.476921,0.582461],[0.458193,0.582854],[0.442269,0.598978],[0.435094,0.636214],[0.415557,0.662029],[0.400377,0.657333],[0.400704,0.602295],[0.407767,0.580318],[0.407487,0.559508],[0.403469,0.545744],[0.402534,0.540009],[0.403375,0.534929]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["驰原","赤原","古战场","索莱尔古战场"],"notes":"西部行省的驰原、古战场与铁炉城镇。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["铁炉堡与熔铁矿区"]},
      {"id":"frost_ridge_bishops","name":"帝国北部行省地区","regionId":"augustium","axisDelta":{"temp":-16,"moist":4,"magic":0},"tags":["snowfield","cold","city","mountain"],"keywords":["碧霜省","冰峨镇","霜临城","银溪镇"],"polygon":[[0.458,0.4849],[0.455,0.4714],[0.4478,0.4635],[0.4452,0.4478],[0.4395,0.4353],[0.4266,0.4287],[0.4124,0.4155],[0.4089,0.4067],[0.4507,0.3649],[0.4696,0.3618],[0.4913,0.351],[0.5025,0.359],[0.5166,0.3701],[0.5224,0.3835],[0.5251,0.3986],[0.5307,0.4071],[0.535,0.4217],[0.5594,0.4222],[0.5657,0.4362],[0.5874,0.4588],[0.5813,0.458],[0.5643,0.4578],[0.5227,0.457],[0.4932,0.4922],[0.482,0.4895],[0.472,0.4815]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["碧霜","冰峨","霜临","银溪"],"notes":"碧霜城镇河谷，雪霁常现日晕。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["碧霜省（霜临城/银溪）"]},
      {"id":"trees_valencia","name":"帝国西南行省地区","regionId":"augustium","axisDelta":{"temp":2,"moist":-6,"magic":6},"tags":["academy","city"],"keywords":["辰钟省","时钟塔城","迷雾村"],"polygon":[[0.5067,0.6233],[0.5241,0.6215],[0.5331,0.6294],[0.5364,0.6406],[0.5294,0.6457],[0.5176,0.6484],[0.4998,0.6521],[0.4822,0.6809],[0.4667,0.6985],[0.4693,0.6929],[0.4677,0.6896],[0.4646,0.6865],[0.4656,0.6763],[0.4439,0.6509],[0.4205,0.6577],[0.4169,0.6629],[0.4351,0.6362],[0.4423,0.599],[0.4582,0.5829],[0.4769,0.5825],[0.4995,0.5968]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["辰钟","时钟塔","时钟塔内城","迷雾村"],"notes":"帝国西南辰钟省的温带城镇，时钟塔内城受专属结界护持。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["瓦伦蒂亚与辰钟内城"]},
    ]
  },
  {
    id: "bernes_fog",
    name: "伯伦斯法环与雾晶港",
    shortName: "伯伦斯·雾晶",
    adminRegions: ["雾晶港"],
    nx: 0.688,
    ny: 0.547,
    climateType: "mist_coast",
    seasonal: [[42,66,62],[56,64,65],[44,68,63],[30,52,66]],
    tags: ["coast","port","mist","arcane","academy"],
    keywords: ["雾晶港","伯伦斯","伯伦斯法环","伯伦斯枢纽","汐潮学园区","照雾台地","雾晶学院","伯伦斯法环与雾晶港","伯伦斯·雾晶"],
    notes: "终年多雨雪与三色海雾，唯12月（星见之月）海雾散尽极易见极光；枢纽与雾晶学院受结界庇护。",
    subRegions: [
      {"id":"bernes_port","name":"雾晶港湾与照雾台地","regionId":"bernes_fog","axisDelta":{"temp":0,"moist":6,"magic":0},"tags":["coast","port","mist","city","academy"],"keywords":["雾晶港","照雾台地"],"polygon":[[0.702824,0.518648],[0.701889,0.519631],[0.701149,0.533969],[0.694701,0.548389],[0.692901,0.564441],[0.686576,0.563209],[0.6662,0.5728],[0.6591,0.5503],[0.6584,0.537],[0.659,0.5241],[0.6883,0.5218],[0.6955,0.5167],[0.702055,0.51823]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["雾晶学院","学院","学院区","汐潮学园区","伯伦斯"],"notes":"三色海雾常聚港湾，12月多澄澈极光。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"bernes_nexus","name":"伯伦斯法环与高空枢纽","regionId":"bernes_fog","axisDelta":{"temp":-4,"moist":-10,"magic":10},"tags":["arcane","mountain","holy"],"keywords":["伯伦斯法环","伯伦斯枢纽"],"polygon":[[0.666239,0.572756],[0.686576,0.563209],[0.692901,0.564441],[0.700588,0.57477],[0.701522,0.581325],[0.70093,0.588622],[0.693865,0.601225],[0.68452,0.607287],[0.66799,0.573222]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"公理结界稳定的高空浮枢魔力带。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "vania_peaks",
    name: "神迹群山与梵尼亚",
    shortName: "梵尼亚云巅",
    adminRegions: ["梵尼亚"],
    nx: 0.42,
    ny: 0.487,
    climateType: "high_alpine",
    seasonal: [[34,52,56],[48,56,58],[36,50,56],[20,54,55]],
    tags: ["mountain","high_altitude","cliff","cloudsea","holy"],
    keywords: ["梵尼亚","翼民圣国","神迹群山","圣都","主峰圣域","穹顶圣域","群峰地带","栖羽城","净羽台","光砾坪","曙峰","月岭","浴羽屿","群山空域","泣歌云海","泣空遗迹","艾琉德雷姆","山脚聚集地","风切崖","神迹群山与梵尼亚","梵尼亚云巅","艾琉德雷姆·尼尔","艾琉德雷姆尼尔"],
    notes: "高海拔云巅圣域，垂直气候剧烈；雨后破晓黄昏极易生云海云瀑，高空慎防空层错位与乱流。",
    subRegions: [
      {"id":"vania_sanctum","name":"圣都主峰区域","regionId":"vania_peaks","axisDelta":{"temp":-2,"moist":-4,"magic":8},"tags":["holy","mountain","high_altitude","cliff","cloudsea"],"keywords":["梵尼亚","山脚聚集地","圣日镇","翼民圣国","圣都","主峰圣域","穹顶圣域","云巢屿","月池屿","眠云岭","霜崖"],"polygon":[[0.3701,0.4975],[0.371431,0.462068],[0.3721,0.4558],[0.4097,0.4047],[0.4124,0.4155],[0.4266,0.4287],[0.4395,0.4353],[0.4452,0.4478],[0.4478,0.4635],[0.455,0.4714],[0.458,0.4849],[0.442,0.4965],[0.4272,0.522],[0.416101,0.535636],[0.404607,0.527443],[0.3879,0.5291],[0.379,0.5034]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["神迹群山","群峰地带","栖羽城","净羽台","光砾坪","曙峰","月岭","浴羽屿","群山空域","泣歌云海","泣空遗迹","泣空遗迹（艾琉德雷姆·尼尔）","风切崖","炽岭","艾琉德雷姆","艾琉德雷姆·尼尔","艾琉德雷姆尼尔"],"notes":"梵尼亚圣都主峰、翼民聚落与周边云海高崖。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["圣都主峰圣域"]},
    ]
  },
  {
    id: "beast_steppe",
    name: "兽族大草原",
    shortName: "兽族大草原",
    adminRegions: ["兽族联盟"],
    nx: 0.255,
    ny: 0.585,
    climateType: "steppe",
    seasonal: [[48,42,48],[64,46,50],[46,36,48],[26,38,46]],
    tags: ["grassland","plain","wind","steppe"],
    keywords: ["兽族联盟","卡拉什利亚斯","风语草原","恒风草原","月隐谷原","风痕草原","风信子城","石蒜城","鼠族王国","比比喇泊","兽爪湖","葱茵湖","鹿鸣峡湾","风泣雪原","巨熊城","天霜王国","兽族大草原"],
    notes: "风脉辽阔的长风草海，春多绒风、夏秋警惕旱季火风暴、初冬警惕冻灾封原。",
    subRegions: [
      {"id":"beast_kalash","name":"恒风草原南部","regionId":"beast_steppe","axisDelta":{"temp":2,"moist":-4,"magic":0},"tags":["grassland","wind","steppe"],"keywords":["葱茵湖","风信子城","兽爪湖","月隐谷原","风痕草原","兽族联盟"],"polygon":[[0.2686,0.6126],[0.2727,0.5551],[0.271273,0.576526],[0.298883,0.59316],[0.308975,0.581558],[0.3238,0.5692],[0.327975,0.553747],[0.3375,0.5479],[0.35271,0.549779],[0.358253,0.542277],[0.3878,0.5291],[0.404403,0.527883],[0.4022,0.5385],[0.4035,0.5457],[0.405898,0.554101],[0.407487,0.559508],[0.408,0.5824],[0.4006,0.6014],[0.400438,0.62769],[0.400377,0.657333],[0.387788,0.671421],[0.382554,0.683055],[0.3481,0.6753],[0.324284,0.68788],[0.267112,0.684717],[0.267919,0.672328],[0.276095,0.664363],[0.277609,0.645779],[0.27983,0.636752]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["卡拉什平原"],"notes":"长风不息的开阔牧场与部落王庭。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["风语与恒风大草原"]},
      {"id":"beast_lakes","name":"恒风草原北部","regionId":"beast_steppe","axisDelta":{"temp":0,"moist":4,"magic":0},"tags":["plain","grassland","wind","steppe"],"keywords":["恒风草原","石蒜城","鼠族王国"],"polygon":[[0.387756,0.529057],[0.358253,0.542277],[0.35271,0.549779],[0.337549,0.547884],[0.327975,0.553747],[0.323817,0.569174],[0.308975,0.581558],[0.298883,0.59316],[0.271273,0.576526],[0.272735,0.55508],[0.268623,0.612595],[0.27289480386417264,0.5520166649204741],[0.261159,0.51647],[0.284615,0.495332],[0.316201,0.483206],[0.346853,0.446502],[0.371431,0.462068],[0.37007,0.497515],[0.379368,0.503944]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"恒风草原北部的石蒜城与鼠族地带。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["河湖峡湾与鼠族谷"]},
      {"id":"beast_frost","name":"风泣雪原与北部地区","regionId":"beast_steppe","axisDelta":{"temp":-3,"moist":4,"magic":2},"tags":["snowfield","steppe","grassland","wind"],"keywords":["风泣雪原","巨熊城","天霜王国"],"polygon":[[0.203781,0.423428],[0.239804,0.420165],[0.249252,0.439705],[0.25592,0.472123],[0.284615,0.495332],[0.261159,0.51647],[0.231485,0.508912],[0.225161,0.524953],[0.219274,0.527903],[0.213204,0.533782],[0.210418,0.545463],[0.201091,0.564366],[0.176502,0.582844],[0.160997,0.584755],[0.14808,0.60714],[0.124766,0.549298],[0.133441,0.495493],[0.132881,0.464229],[0.170127,0.453661]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["风蚀荒原","啸风沙原","沉沙砾谷","沉沙谷","晶脉荒丘","匿泉","风泣雪原区域"],"notes":"较群山大裂谷温和的北部雪原，西侧兼有风蚀荒原与干燥砾谷。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["风泣雪原与天霜北疆"]},
      {"id":"storm_desert_behemoth","name":"巡天王庭区域","regionId":"beast_steppe","axisDelta":{"temp":-2,"moist":0,"magic":8},"tags":["desert","wind","holy"],"keywords":["暴风沙漠","卡拉什利亚斯","巡天巨兽/巡天王庭","巡天巨兽","巡天王庭","巨兽背庭"],"polygon":[[0.268623,0.612595],[0.263605,0.613398],[0.257243,0.614653],[0.256288,0.597684],[0.23956,0.598667],[0.231991,0.591621],[0.22358,0.590146],[0.196558,0.571945],[0.19617,0.569906],[0.201091,0.564366],[0.210418,0.545463],[0.213204,0.533782],[0.219274,0.527903],[0.225161,0.525117],[0.231485,0.508912],[0.261159,0.51647],[0.268074,0.537608],[0.27289480386417264,0.5520166649204742]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["巡天王庭","巡天巨兽","巨兽背庭"],"notes":"干燥沙暴与五日必雨并存；巨兽护持近域，背庭为安全城镇。","ringHiddenOverride":false,"whiteNightOverride":false,"climateTypeOverride":"storm_desert","fiveDayRainRule":true,"seasonalOverride":[[62,22,54],[78,24,55],[60,20,54],[42,20,52]],"safetyBaseOverride":64,"legacyNames":["巡天王庭（巨兽背庭）"]},
      {"id":"beast_windwhisper","name":"风语大草原","regionId":"beast_steppe","axisDelta":{"temp":2,"moist":-4,"magic":0},"tags":["grassland","wind","steppe","plain"],"keywords":["风语草原"],"polygon":[[0.14808,0.60714],[0.160997,0.584755],[0.176502,0.582844],[0.201091,0.564366],[0.196558,0.571945],[0.214328,0.583264],[0.232551,0.59244],[0.240214,0.599158],[0.255934,0.598267],[0.257243,0.614653],[0.26845,0.612039],[0.27983,0.636752],[0.277609,0.645779],[0.276095,0.664363],[0.267919,0.672328],[0.267112,0.684717],[0.224597,0.717193],[0.182357,0.729647],[0.178277,0.694634],[0.171334,0.67991],[0.166974,0.653294],[0.15357,0.63404],[0.147111,0.616484]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"长风掠过的开阔大草原。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"beast_rift_valley","name":"群山大裂谷","regionId":"beast_steppe","axisDelta":{"temp":-6,"moist":8,"magic":2},"tags":["mountain","canyon","river","grassland"],"keywords":["比比喇泊","鹿鸣峡湾"],"polygon":[[0.258955,0.416586],[0.285465,0.375057],[0.314177,0.350289],[0.32351,0.36049],[0.3359,0.3931],[0.372057,0.455848],[0.371431,0.462068],[0.346853,0.446502],[0.316201,0.483206],[0.295683,0.490645],[0.284615,0.495332],[0.274802,0.486811],[0.25592,0.472123],[0.249252,0.439705],[0.239804,0.420165]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"较风泣雪原更冷的北缘峡谷、河湖带。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "dragon_spine",
    name: "龙脊山脉与冬帷林海",
    shortName: "龙脊·冬帷",
    adminRegions: ["兽族联盟"],
    nx: 0.112,
    ny: 0.558,
    climateType: "volcanic_geothermal",
    seasonal: [[54,62,56],[70,68,58],[52,60,56],[34,58,55]],
    tags: ["volcano","mountain","forest","hotspring","wetland"],
    keywords: ["龙脊山脉","龙眠之地","冬帷林海","冬帷林盘","蒸云腹林","烬骨谷","龙眠余烬","天镜湖","龙渊京","蝾螈王朝","炽岭","龙脊山脉与冬帷林海","龙脊·冬帷"],
    notes: "活火山地热与湿热林海交织，温差大、多蒸汽热雾与暖雪；深处受曜日龙姬眠梦余波影响。",
    subRegions: [
      {"id":"dragon_winter_forest","name":"冬帷与沉眠之地","regionId":"dragon_spine","axisDelta":{"temp":2,"moist":8,"magic":0},"tags":["forest","hotspring","wetland"],"keywords":["冬帷林海","龙眠之地","冬帷林盘","蒸云腹林"],"polygon":[[0,0.577787],[0,0.33093512534894476],[0.132881,0.464229],[0.133441,0.495493],[0.124766,0.549298],[0.063671,0.556141]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"热泉水汽升腾、四季常见暖雾的密林。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["冬帷与蒸云腹林"]},
      {"id":"dragon_mirror_lake","name":"天镜湖湿地","regionId":"dragon_spine","axisDelta":{"temp":0,"moist":4,"magic":6},"tags":["hotspring","city","mountain","wetland"],"keywords":["龙渊京","蝾螈王朝","天镜湖湿地"],"polygon":[[0.059061,0.670916],[0.0828,0.6367],[0.118206,0.614219],[0.147111,0.616484],[0.15357,0.63404],[0.166974,0.653294],[0.171334,0.67991],[0.178277,0.694634],[0.182357,0.729647],[0.17918,0.771922],[0.13854,0.800191],[0.127996,0.776761],[0.069817,0.744573],[0.0592,0.7104],[0.0599,0.7005],[0.0586,0.6961],[0.053392,0.679327]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["天镜湖"],"notes":"湖光映空、受古龙眠梦魔力余波浸润。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["龙渊京与天镜湖"]},
      {"id":"dragon_ember_ridge","name":"烬骨谷与炽岭火山带","regionId":"dragon_spine","axisDelta":{"temp":12,"moist":-10,"magic":8},"tags":["volcano","hotspring","ash"],"keywords":["龙脊山脉","烬骨谷","龙眠余烬","炽岭"],"polygon":[[0.047417,0.687536],[0.08282,0.636658],[0.118206,0.614219],[0.147111,0.616484],[0.14808,0.60714],[0.124766,0.549298],[0.063671,0.556141],[0.0,0.577787],[0.0,0.646762],[0.0,0.694287],[0.026065,0.671171],[0.0407205,0.68848941]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"地热炙烤与火山灰气交织的高温荒谷。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "kemosh",
    name: "克摩什大陆",
    shortName: "克摩什大陆",
    adminRegions: ["克摩什大陆"],
    nx: 0.088,
    ny: 0.855,
    climateType: "dragon_wild",
    seasonal: [[64,46,66],[82,48,70],[66,44,66],[48,42,64]],
    tags: ["volcano","dragon","ash","ruin"],
    keywords: ["克摩什","巨龙大陆","龙头大陆","绝望之巢","巨龙之井","尖刺山","克摩什大陆"],
    notes: "极西巨龙盘踞之异土，多火山灰与燥热乱流；全大陆唯有此处可见上位奇观「蚀日」。",
    subRegions: [
      {"id":"kemosh_nest","name":"绝望之巢与灰烬荒岭","regionId":"kemosh","axisDelta":{"temp":4,"moist":-4,"magic":4},"tags":["volcano","ash","dragon"],"keywords":["绝望之巢","克摩什","巨龙大陆","龙头大陆"],"polygon":[[0.13854,0.800191],[0.13245517107291918,0.8154921846222939],[0,0.9293998495084488],[0,0.694287],[0.026065,0.671171],[0.059235,0.710368],[0.069817,0.744573],[0.127996,0.776761]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"炽灰漫空、巨龙气息盘桓的高热地段。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"kemosh_well","name":"巨龙之井与尖刺山","regionId":"kemosh","axisDelta":{"temp":-2,"moist":2,"magic":10},"tags":["volcano","ruin","dragon"],"keywords":["巨龙之井","尖刺山"],"polygon":[[0,0.9293998495084488],[0.13245517107291918,0.8154921846222939],[0.144009,0.845504],[0.144569,0.8827],[0.157279,0.912194],[0.147092,0.936773],[0.142046,0.994779],[0.15565135787793966,1],[0,1]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"魔力乱流最为活跃的险峻群峰与深井。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "elven_court",
    name: "精灵王庭 · 卢森提亚",
    shortName: "精灵王庭",
    adminRegions: ["精灵王庭"],
    nx: 0.205,
    ny: 0.835,
    climateType: "magical_forest_coast",
    seasonal: [[52,56,68],[66,60,70],[50,54,68],[38,50,66]],
    tags: ["forest","coast","arcane","fairy","cliff"],
    keywords: ["精灵王庭","卢森提亚","卢泰西亚","艾尔文海姆","眠根谷","星辰崖","烁露林间","白焰港","星冕港","暗澜群岛","沉月城","黑方舟","西部海峡","北部边境带","东部山林区","中央平原区","南部沿海带","东南山海区","曙光瞭望","精灵王庭 · 卢森提亚"],
    notes: "世界树与海洋滋养的丰沛魔力半岛，德鲁伊元素与星穹天象交融极盛，外海暗澜群岛暗流涌动。",
    subRegions: [
      {"id":"elven_capital","name":"卢泰西亚王庭与平原","regionId":"elven_court","axisDelta":{"temp":0,"moist":0,"magic":6},"tags":["forest","arcane","fairy","city","plain"],"keywords":["精灵王庭","卢泰西亚","中央平原区","卢森提亚"],"polygon":[[0.229748,0.837551],[0.218066,0.844761],[0.211058,0.862622],[0.19704,0.879171],[0.175255,0.867616],[0.139287,0.799863],[0.17918,0.771922],[0.223008,0.821244]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"世界树根脉拂润的常青古林王都。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["卢森提亚王城与林间平原"]},
      {"id":"elven_root_cliff","name":"世界树地区","regionId":"elven_court","axisDelta":{"temp":-4,"moist":4,"magic":4},"tags":["forest","cliff","fairy"],"keywords":["艾尔文海姆","北部边境带","东部山林区","眠根谷","曙光瞭望","烁露林间"],"polygon":[[0.182357,0.729647],[0.224597,0.717193],[0.267112,0.684717],[0.324284,0.68788],[0.308304,0.729827],[0.309986,0.755062],[0.290548,0.777518],[0.276418,0.782434],[0.25941,0.799313],[0.252539,0.817639],[0.245541,0.832799],[0.229748,0.837551],[0.223008,0.821244],[0.202542,0.797157],[0.191515,0.786014],[0.184319,0.777493],[0.17918,0.771922]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"世界树与眠根谷的古林，烁露林间延展至王庭东侧。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["眠根谷与星辰北崖"]},
      {"id":"elven_ports","name":"白焰星冕沿海港带","regionId":"elven_court","axisDelta":{"temp":2,"moist":8,"magic":2},"tags":["coast","port","arcane"],"keywords":["白焰港","南部沿海带","西部海峡","星冕港"],"polygon":[[0.19704,0.879171],[0.1862,0.918334],[0.157279,0.912194],[0.144569,0.8827],[0.144009,0.845504],[0.1324551710729192,0.815492184622294],[0.13854,0.800191],[0.139287,0.799863],[0.175255,0.867616]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"暖湿海风与港口魔法灯火相映的海岸。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"elven_dark_isles","name":"暗澜群岛外海与黑方舟","regionId":"elven_court","axisDelta":{"temp":-4,"moist":10,"magic":8},"tags":["coast","island","arcane"],"keywords":["暗澜群岛","沉月城","黑方舟"],"polygon":[[0.342469,1],[0.1556513578779396,1],[0.142046,0.994779],[0.147092,0.936773],[0.157279,0.912194],[0.1862,0.918334],[0.215489,0.939477],[0.233992,0.886583],[0.254921,0.849612],[0.254551,0.832905],[0.25371,0.81488],[0.25941,0.799313],[0.276418,0.782434],[0.290548,0.777518],[0.29195,0.784884],[0.296903,0.802417],[0.289875,0.828249],[0.285342,0.865735],[0.271784,0.902314],[0.297052,0.918502],[0.324367,0.936801]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"魔流沉郁、海雾深锁的外海群岛。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["暗澜群岛与沉月黑方舟"]},
      {"id":"elven_star_cliff","name":"星辰海崖地区","regionId":"elven_court","axisDelta":{"temp":-2,"moist":6,"magic":4},"tags":["coast","cliff","mountain","fairy","arcane"],"keywords":["东南山海区","星辰崖"],"polygon":[[0.218066,0.844761],[0.229748,0.837551],[0.245541,0.832799],[0.25371,0.81488],[0.254921,0.849612],[0.233054,0.887955],[0.215223,0.940455],[0.1862,0.918334],[0.19704,0.879171],[0.211058,0.862622]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"精灵东南临海高崖，星风掠过山海。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "endless_trees",
    name: "无尽树海与瓦伦蒂亚",
    shortName: "无尽树海",
    adminRegions: ["无尽树海","奥古斯提姆"],
    nx: 0.39,
    ny: 0.77,
    climateType: "rainforest",
    seasonal: [[52,78,62],[64,84,65],[52,76,62],[42,70,60]],
    tags: ["rainforest","forest","river","ruin","academy"],
    keywords: ["无尽树海","瓦伦蒂亚","诺瓦·瓦伦蒂亚","诺瓦尔河","诺瓦尔峡谷","永寂雷林","永寂密林","真菌洼地","埋骨圣所","黑色据点","文明哨站","生态瓶","臭鱼窝","无尽地城","边陲之国","无尽树海与瓦伦蒂亚"],
    notes: "受渊脉龙姬影响终年湿冷多雨的巨型魔法雨林；瓦伦蒂亚内城与时钟塔内城有气候结界护持。",
    subRegions: [
      {"id":"trees_thunder_rot","name":"无尽树海中部","regionId":"endless_trees","axisDelta":{"temp":-2,"moist":8,"magic":6},"tags":["rainforest","ruin","swamp"],"keywords":["臭鱼窝","生态瓶","无尽树海","永寂密林","埋骨圣所"],"polygon":[[0.290548,0.777518],[0.309986,0.755062],[0.345562,0.758177],[0.373934,0.777054],[0.41201107157536737,0.7820770647578997],[0.395241,0.820706],[0.383354,0.847645],[0.380326,0.850201],[0.37342,0.879963],[0.348814,0.85433],[0.332666,0.828571],[0.289875,0.828249],[0.296903,0.802417],[0.291763,0.784556]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"终年闷湿多雷暴与菌雾的深邃原始雨林。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["永寂雷林与真菌洼地"]},
      {"id":"trees_outposts","name":"无尽树海北部","regionId":"endless_trees","axisDelta":{"temp":0,"moist":4,"magic":-2},"tags":["river","road","forest"],"keywords":["黑色据点","诺瓦尔河","诺瓦尔河流域","诺瓦尔峡谷","文明哨站","真菌洼地"],"polygon":[[0.309986,0.755062],[0.308304,0.729827],[0.324284,0.68788],[0.348097,0.675323],[0.382554,0.683055],[0.391926,0.688268],[0.417905,0.698264],[0.4368,0.7265],[0.444069,0.73043],[0.444849,0.747237],[0.44489,0.748326],[0.423618,0.759675],[0.418149,0.773399],[0.414596,0.768811],[0.40936,0.770449],[0.41201107157536737,0.7820770647578998],[0.373934,0.777054],[0.345562,0.758177]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"河谷湿气与外围边陲营地聚落带。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["诺瓦尔河谷与前哨带"]},
      {"id":"trees_valencia_city","name":"瓦伦蒂亚区域","regionId":"endless_trees","axisDelta":{"temp":2,"moist":-6,"magic":6},"tags":["academy","city","rainforest"],"keywords":["诺瓦·瓦伦蒂亚城","瓦伦蒂亚公国","无尽地城"],"polygon":[[0.3919,0.6883],[0.382554,0.683055],[0.387788,0.671421],[0.400377,0.657333],[0.4169,0.6629],[0.4205,0.6577],[0.4439,0.6509],[0.4656,0.6763],[0.4646,0.6865],[0.4693,0.6929],[0.45321,0.735599],[0.4368,0.7265],[0.4179,0.6983]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["瓦伦蒂亚","诺瓦·瓦伦蒂亚","瓦伦蒂亚内城"],"notes":"无尽树海的瓦伦蒂亚独立城邦；内城结界隔绝极端风雨。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"trees_south_coast","name":"无尽树海南部与沿海","regionId":"endless_trees","axisDelta":{"temp":1,"moist":8,"magic":4},"tags":["rainforest","coast","forest","ruin"],"keywords":["边陲之国","永寂雷林"],"polygon":[[0.289875,0.828249],[0.332666,0.828571],[0.348814,0.85433],[0.37342,0.879963],[0.407498,0.917773],[0.395872,0.99898],[0.342469,1],[0.324367,0.936801],[0.297052,0.918502],[0.271708,0.902772],[0.285342,0.865735]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"无尽树海南缘的永寂雷林与潮湿沿海。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
  {
    id: "wailing_swamp",
    name: "悲鸣沼泽",
    shortName: "悲鸣沼泽",
    adminRegions: ["悲鸣沼泽"],
    nx: 0.468,
    ny: 0.848,
    climateType: "necrotic_swamp",
    seasonal: [[46,74,58],[58,76,60],[44,72,58],[34,68,56]],
    tags: ["swamp","undead","ruin","mist"],
    keywords: ["悲鸣沼泽","骸响之都","伯恩·瑞瑟喃斯","永夜盟约","诺克瓦罗斯","黑沼镇","龙骨丘陵","亡灵帝国"],
    notes: "亡灵死气与阴冷浓雾终年徘徊的南境绝域，雾夜易生冷火鬼火与死霾。",
    subRegions: [
      {"id":"swamp_resonance","name":"沼泽南部亡灵地带","regionId":"wailing_swamp","axisDelta":{"temp":-2,"moist":-4,"magic":6},"tags":["city","undead","swamp"],"keywords":["伯恩·瑞瑟喃斯（骸响之都）","诺克瓦罗斯","亡灵帝国","永夜盟约"],"polygon":[[0.395872,0.99898],[0.407498,0.917773],[0.37342,0.879963],[0.380326,0.850201],[0.382905,0.848628],[0.417535,0.839285],[0.46258,0.87365],[0.51308,0.880842],[0.52842,0.89901],[0.54726,0.887643],[0.559819,0.884497],[0.573052,0.897278],[0.587518,0.880958],[0.5681419682283647,1]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["伯恩·瑞瑟喃斯","骸响之都"],"notes":"亡灵都会，阴凉魔导暗灯与冷雾交织。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["骸响之都（永夜盟约）"]},
      {"id":"swamp_blackmire","name":"悲鸣沼泽西部地区","regionId":"wailing_swamp","axisDelta":{"temp":0,"moist":8,"magic":2},"tags":["swamp","mist"],"keywords":["白色据点","悲鸣沼泽","第一前哨站","黑沼镇"],"polygon":[[0.44489,0.748326],[0.455829,0.749801],[0.463204,0.78636],[0.480096,0.81099],[0.482765,0.837765],[0.461739,0.863654],[0.46258,0.87365],[0.417535,0.839285],[0.382905,0.848628],[0.41201107157536737,0.7820770647578997],[0.40936,0.770449],[0.414596,0.768811],[0.418149,0.773399],[0.423618,0.759675]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["深沼","深沼雾区","黑沼"],"notes":"湿泥重雾弥漫、多鬼火冷光的沼泽低地。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["黑沼镇与深沼雾区"]},
      {"id":"swamp_bonehills","name":"悲鸣沼泽东部地区","regionId":"wailing_swamp","axisDelta":{"temp":-4,"moist":0,"magic":8},"tags":["ruin","undead","swamp"],"keywords":["龙骨丘陵"],"polygon":[[0.58544,0.85523],[0.578098,0.862868],[0.587518,0.880958],[0.573052,0.897278],[0.559819,0.884497],[0.54726,0.887643],[0.52842,0.89901],[0.51308,0.880842],[0.46258,0.87365],[0.461739,0.863654],[0.482765,0.837765],[0.480096,0.81099],[0.521441,0.827953],[0.559569,0.834344]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"荒丘遗骸遍布、阴寒魔力凝聚之域。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["龙骨丘陵与诺克瓦罗斯"]},
    ]
  },
  {
    id: "sahra",
    name: "萨赫拉赤金沙海",
    shortName: "萨赫拉沙海",
    adminRegions: ["萨赫拉"],
    nx: 0.528,
    ny: 0.735,
    climateType: "arid_desert",
    seasonal: [[70,14,44],[90,10,46],[74,16,45],[52,18,44]],
    tags: ["desert","oasis","canyon","coast_east"],
    keywords: ["萨赫拉","赤金沙海","绿洲城邦区","阿兹哈尔","拜特·纳尔","拜特纳尔","达尔·苏克","达尔苏克","巴哈尔港","鹰之山脉","阿勒穆特","金蚀荒海","金砂旱坡","萨赫拉赤金沙海","萨赫拉沙海"],
    notes: "烈日炎烤的赤金汪洋，8月进入沙暴高发季；日落岩壁偶现归火石息，夜空星象澄澈。",
    subRegions: [
      {"id":"sahra_oasis","name":"沙漠绿洲地区","regionId":"sahra","axisDelta":{"temp":-4,"moist":12,"magic":0},"tags":["oasis","city","desert"],"keywords":["阿兹哈尔","拜特·纳尔","赤金沙海","达尔·苏克","绿洲城邦区","拜特纳尔","达尔苏克"],"polygon":[[0.531347,0.732423],[0.485462,0.751431],[0.45321,0.735599],[0.459427,0.719512],[0.466716,0.698473],[0.482196,0.680867],[0.499798,0.652068],[0.517576,0.64839],[0.536954,0.665719],[0.550889,0.695401]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"坎儿井与棕榈荫蔽下的凉爽绿洲聚落。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["阿兹哈尔绿洲城邦"]},
      {"id":"sahra_dunes","name":"沙漠腹地","regionId":"sahra","axisDelta":{"temp":4,"moist":-4,"magic":0},"tags":["desert","wind"],"keywords":["金蚀荒海","萨赫拉联邦","金砂旱坡"],"polygon":[[0.504261,0.782788],[0.485462,0.751431],[0.53172,0.732095],[0.550889,0.695401],[0.571729,0.703819],[0.580476,0.722224],[0.575273,0.751747],[0.564131,0.773833],[0.553831,0.801113]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["萨赫拉","赤金沙海腹地","萨赫拉沙海"],"notes":"极旱炽日与流沙狂飙的核心荒漠。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["赤金与金蚀沙海腹地"]},
      {"id":"sahra_coast","name":"沙漠东部沿海","regionId":"sahra","axisDelta":{"temp":-2,"moist":16,"magic":2},"tags":["coast","port","desert"],"keywords":["巴哈尔港","东部海岸区"],"polygon":[[0.580476,0.722224],[0.60918,0.727733],[0.610994,0.742647],[0.5907504430810744,0.8216309902348505],[0.59357,0.845398],[0.58544,0.85523],[0.559569,0.834344],[0.554257,0.801468],[0.504261,0.782788],[0.553831,0.801113],[0.564131,0.773833],[0.575273,0.751747]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"面临无尽东海、兼具海汽与热风的港口。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["巴哈尔港东岸"]},
      {"id":"sahra_eagle","name":"南部群山群","regionId":"sahra","axisDelta":{"temp":-8,"moist":-2,"magic":4},"tags":["mountain","canyon","desert"],"keywords":["阿勒穆特","鹰之山脉"],"polygon":[[0.45321,0.735599],[0.485462,0.751431],[0.504261,0.782788],[0.554257,0.801468],[0.559569,0.834344],[0.521441,0.827953],[0.480096,0.81099],[0.463204,0.78636],[0.455829,0.749801],[0.44489,0.748326],[0.444849,0.747237],[0.444069,0.73043]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"高峻风化峡谷，日落后岩壁偶现归火石息。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["鹰之山脉岩岭"]},
    ]
  },
  {
    id: "solentis",
    name: "索伦蒂斯与碎星群岛",
    shortName: "索伦蒂斯",
    adminRegions: ["索伦蒂斯"],
    nx: 0.695,
    ny: 0.785,
    climateType: "tropical_marine",
    seasonal: [[60,58,54],[76,68,56],[62,60,55],[48,52,52]],
    tags: ["coast","ocean","port","island"],
    keywords: ["索伦蒂斯","潮汐王座","漂流环礁","银月湾","银帆城","珍珠湾","风暴堡","怒涛海峡","镇海坝","琉璃镇","香氛港","冲积大平原","赛瑞利亚","苍籁剧场","碎星群岛","蓝泪岛","星眠之岛","落星之岛","龙角港","外海岛链","无尽海","魔导战船","索伦蒂斯与碎星群岛"],
    notes: "温暖繁荣的海洋贸易带，盛夏至初秋沿海谨防台风；潮汐王座内环受深海法阵庇护。",
    subRegions: [
      {"id":"solentis_bay","name":"大陆内海岸线地区与平原","regionId":"solentis","axisDelta":{"temp":0,"moist":0,"magic":0},"tags":["coast","port","plain","city"],"keywords":["冲积大平原","琉璃镇","香氛港","银帆城","银月湾核心区"],"polygon":[[0.5907504430810744,0.8216309902348505],[0.610994,0.742647],[0.62116,0.753015],[0.63704,0.744048],[0.64646,0.749475],[0.653726,0.759858],[0.664626,0.752071],[0.670547,0.763397],[0.686802,0.779841],[0.67968,0.799593],[0.664207,0.808389],[0.657016,0.814145],[0.645122,0.815154],[0.633154,0.833836],[0.62223,0.847041],[0.60942,0.838355]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["银月湾"],"notes":"气候温煦宜人的港湾都会与商贸平原。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["银月珍珠湾与内陆平原"]},
      {"id":"solentis_throne","name":"大陆外海岸线地区与近海","regionId":"solentis","axisDelta":{"temp":-2,"moist":6,"magic":8},"tags":["ocean","island","arcane"],"keywords":["潮汐王座","魔导战船","索伦蒂斯王国","漂流环礁"],"polygon":[[0.733186,0.782342],[0.747458,0.801221],[0.733413,0.845876],[0.711932,0.874714],[0.691835,0.941775],[0.69558,0.974398],[0.697762078820168,1],[0.638921,0.877546],[0.626371,0.873211],[0.625562,0.859098],[0.62223,0.847041],[0.633154,0.833836],[0.645122,0.815154],[0.657016,0.814145],[0.664207,0.808389],[0.67968,0.799593],[0.686802,0.779841],[0.705335,0.780266]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["索伦蒂斯","潮汐王座内环"],"notes":"魔力涌潮强盛的环礁深海法阵区。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["潮汐王座与漂流环礁"]},
      {"id":"solentis_roaring","name":"怒涛海峡与风暴堡","regionId":"solentis","axisDelta":{"temp":-4,"moist":8,"magic":2},"tags":["ocean","coast","wind"],"keywords":["风暴堡","怒涛海峡防线","镇海坝"],"polygon":[[0.5681419682283648,1],[0.587518,0.880958],[0.578098,0.862868],[0.58544,0.85523],[0.59357,0.845398],[0.5907504430810744,0.8216309902348505],[0.60942,0.838355],[0.62223,0.847041],[0.625562,0.859098],[0.626371,0.873211],[0.638921,0.877546],[0.697762078820168,1]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["怒涛海峡"],"notes":"风浪奔涌、夏秋多阵风与海涌的海峡前哨。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"solentis_shattered","name":"无尽海中部与外海群岛","regionId":"solentis","axisDelta":{"temp":2,"moist":10,"magic":4},"tags":["ocean","island"],"keywords":["蓝泪岛","龙角港","落星之岛","碎星群岛","星眠之岛","无尽海"],"polygon":[[0.731984,0.480953],[0.725532,0.498821],[0.713851,0.506031],[0.702055,0.51823],[0.701149,0.533969],[0.694701,0.548389],[0.692901,0.564441],[0.700588,0.57477],[0.701522,0.581325],[0.70093,0.588622],[0.696108,0.600897],[0.68452,0.607287],[0.674945,0.679952],[0.706208,0.71243],[0.710515,0.743813],[0.704997,0.78015],[0.733186,0.782342],[0.747458,0.801221],[0.763324,0.78008],[0.780016,0.810424],[0.798731,0.840158],[0.847155,0.83113],[0.931536,0.779752],[1.0,0.779323],[1.0,0.443876],[0.907914,0.460316],[0.823196,0.433308],[0.75061537,0.47023272]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"星辉海面与零散群岛航道。","ringHiddenOverride":false,"whiteNightOverride":false,"legacyNames":["碎星外海群岛与航线"]},
      {"id":"solentis_pearl_isles","name":"珍珠湾岛屿","regionId":"solentis","axisDelta":{"temp":1,"moist":8,"magic":2},"tags":["ocean","island","coast","port"],"keywords":["外海岛链区","珍珠湾"],"polygon":[[0.657667,0.720159],[0.674945,0.679952],[0.706208,0.71243],[0.710515,0.743813],[0.704997,0.78015],[0.686802,0.779841],[0.670547,0.763397],[0.664626,0.752071]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":["外海岛链"],"notes":"温湿海风环绕的珍珠湾近岸岛链。","ringHiddenOverride":false,"whiteNightOverride":false},
      {"id":"solentis_south_ocean","name":"无尽海南部海域岛屿区","regionId":"solentis","axisDelta":{"temp":2,"moist":10,"magic":4},"tags":["ocean","island","coast"],"keywords":["苍籁剧场","赛瑞利亚"],"polygon":[[0.763324,0.78008],[0.780016,0.810424],[0.798731,0.840158],[0.847155,0.83113],[0.931536,0.779752],[1,0.779323],[1,1],[0.69829,1],[0.691835,0.941775],[0.711932,0.874714],[0.733413,0.845876],[0.747458,0.801221]],"excludedMarkers":[],"excludedTextKeywords":[],"extraTextKeywords":[],"notes":"索伦蒂斯南端温暖外海与剧场岛屿。","ringHiddenOverride":false,"whiteNightOverride":false},
    ]
  },
];

// Narrow compatibility for old worldbooks, drafts and manual map pins.
const LEGACY_GEO_REDIRECTS = {
  "frost_ridge": [
    "frost_ridge_spine",
    "frost_ridge_bishops"
  ],
  "storm_desert": [
    "storm_desert_behemoth"
  ]
};
const LEGACY_REGION_TERMS = {
  "frost_ridge": [
    "碎冕冰脊与碧霜寒地",
    "碧霜寒地"
  ],
  "storm_desert": [
    "暴风沙漠"
  ]
};
const LEGACY_SUBREGION_REDIRECTS = {
  "frost_ridge_whitestone": "augustium_capital",
  "bernes_academy": "bernes_port",
  "vania_peaks_high": "vania_sanctum",
  "vania_cloudsea": "vania_sanctum",
  "storm_desert_sands": "beast_frost",
  "storm_desert_crystal": "beast_frost",
  "nosgard_custom_1": "nosgard_inner_pale_sea",
  "nosgard_custom_2": "nosgard_outer_pale_sea",
  "beast_steppe_custom_1": "beast_windwhisper",
  "beast_steppe_custom_2": "beast_rift_valley",
  "beast_steppe_custom_3": "beast_frost",
  "endless_trees_custom_1": "trees_valencia_city",
  "endless_trees_custom_2": "trees_south_coast",
  "elven_court_custom_1": "elven_star_cliff",
  "solentis_custom_1": "solentis_pearl_isles",
  "solentis_custom_2": "solentis_south_ocean"
};
const LEGACY_SUBREGION_TERMS = {
  "frost_ridge_whitestone": [
    "白石修道院山道"
  ],
  "bernes_academy": [
    "汐潮学园区（雾晶学院）"
  ],
  "vania_peaks_high": [
    "栖羽曙月群峰"
  ],
  "vania_cloudsea": [
    "泣歌云海与风切崖"
  ],
  "storm_desert_sands": [
    "啸风沙原与沉沙谷"
  ],
  "storm_desert_crystal": [
    "晶脉荒丘与匿泉"
  ]
};

const REGION_BY_ID = {};
const SUBREGION_BY_ID = {};
REGIONS.forEach(r => {
  REGION_BY_ID[r.id] = r;
  (r.subRegions || []).forEach(sr => {
    sr.regionId = r.id;
    sr.keywords=[...new Set([...sr.keywords,...sr.extraTextKeywords,...(sr.legacyNames||[]),sr.name])]
      .filter(key=>![...sr.excludedMarkers,...sr.excludedTextKeywords].includes(key));
    SUBREGION_BY_ID[sr.id] = sr;
  });
});

function regionsFreezeBase(value) {
  if (!value || typeof value !== 'object') return value;
  return Object.freeze(Array.isArray(value) ? value.map(regionsFreezeBase) :
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, regionsFreezeBase(item)])));
}
const BASE_REGIONS = regionsFreezeBase(REGIONS);
let regionsGeoHooks = {};
function installGeoRuntimeHooks(hooks) { regionsGeoHooks = { ...regionsGeoHooks, ...hooks }; }

function getSubRegionsForRegion(regionId) {
  const reg = REGION_BY_ID[regionId];
  return (reg && Array.isArray(reg.subRegions)) ? reg.subRegions : [];
}

// Five climate barrier sanctuaries defined in [DLC][天气][世界天象总览]
const SANCTUARIES = [
  { name: '雾晶学院结界', pattern: /雾晶学院|汐潮学园区|伯伦斯.*学院|^学院(?:区)?(?:$|[-－·])/, regionId: 'bernes_fog', desc: '学院细雨结界隔绝外界浓毒海雾与严寒暴风' },
  { name: '瓦伦蒂亚内城', pattern: /瓦伦蒂亚(?!.*外环)|诺瓦·瓦伦蒂亚/, regionId: 'endless_trees', desc: '大型气候法阵护持，城内免受极端暴雨与腐雨直袭' },
  { name: '时钟塔内城', pattern: /时钟塔(?!.*外)/, regionId: 'augustium', desc: '时钟塔魔导结界稳固城内温湿与晴雨' },
  { name: '潮汐王座内环', pattern: /潮汐王座(?!.*(外环|漂流环礁))/, regionId: 'solentis', desc: '深海潮汐结界庇护内环海域免受狂风巨浪侵袭' },
  { name: '伯伦斯枢纽', pattern: /伯伦斯枢纽|伯伦斯法环(?!.*(雾晶|外))/, regionId: 'bernes_fog', desc: '高空公理结界维持云巅枢纽恒温晴朗' },
  { name: '皇宫内院结界', pattern: /(?:帝国|艾瑟嘉德)?皇宫内院|圣殿内院/, regionId: 'augustium', desc: '恒温常润魔导结界隔绝外界风雨严寒' }
];

// Explicit mapping from uid=105 11 admin regions + disaster name -> exact meteorological region IDs
const ADMIN_TO_REGIONS = {
  '雾晶港': ['bernes_fog'],
  '索伦蒂斯': ['solentis'],
  '萨赫拉': ['sahra'],
  '精灵王庭': ['elven_court'],
  '无尽树海': ['endless_trees'],
  '悲鸣沼泽': ['wailing_swamp'],
  '兽族联盟': ['beast_steppe', 'dragon_spine'],
  '诺斯加德': ['nosgard', 'exile_frozen'],
  '西北大陆': ['exile_frozen'],
  '梵尼亚': ['vania_peaks'],
  '奥古斯提姆': ['augustium'],
  '克摩什大陆': ['kemosh'],
  '阿斯塔利亚': ['augustium']
};

const DISASTER_REGION_OVERRIDES = {
  '火风暴': ['beast_steppe'],
  '黑沙过境': ['sahra'],
  '三色海雾登陆': ['bernes_fog'],
  '咆哮带南移': ['solentis'],
  '蚀界魔力倒灌': ['elven_court'],
  '腐雨': ['endless_trees'],
  '绿瘴': ['endless_trees'],
  '空层错位': ['vania_peaks'],
  '死霾': ['wailing_swamp'],
  '白霜': ['exile_frozen', 'nosgard'],
  '大雪灾': ['nosgard', 'frost_ridge_bishops'],
  '冻灾': ['beast_steppe', 'augustium']
};

function regionsDisasterSourceIds(disasterName, adminRegion, playerLocation) {
  const name = String(disasterName || '').trim();
  const admin = String(adminRegion || '').trim();
  const loc = String(playerLocation || '').trim();

  if (name === '白霜') return ['exile_frozen', 'nosgard'];
  if (name === '火风暴' && /驰原/.test(admin)) return ['augustium'];
  if (name === '火风暴' && /奥古斯提姆|帝国/.test(admin)) return ['augustium'];

  // If disaster is strictly bound to one meteorological zone, do not spill into unrelated sub-zones (e.g. 火风暴 != 暴风沙漠)
  if (DISASTER_REGION_OVERRIDES[name]) {
    const base = DISASTER_REGION_OVERRIDES[name];
    // For multi-zone disasters (like 冻灾 / 大雪灾), narrow by adminRegion when possible
    if (admin === '兽族联盟' && name === '冻灾') return ['beast_steppe'];
    if (/奥古斯提姆|帝国|碧霜/.test(admin) && name === '冻灾') return ['frost_ridge_bishops'];
    if (admin === '诺斯加德' && name === '大雪灾') return ['nosgard'];
    if (/奥古斯提姆|帝国|碧霜/.test(admin) && name === '大雪灾') return ['frost_ridge_bishops'];
    return base;
  }

  // Generic continental disasters (地震, 海啸, 黑色地狱, 地脉断裂, 陨石坠落, 蝗灾, 大旱, 魔力干涸, 魔力爆鸣)
  if (loc) {
    const resolved = resolveLocation(loc);
    if (resolved && resolved.region) {
      const candidates = ADMIN_TO_REGIONS[admin] || [];
      if (!candidates.length || candidates.includes(resolved.regionId)) {
        return [resolved.regionId];
      }
    }
  }
  const list = ADMIN_TO_REGIONS[admin];
  if (list && list.length) return [list[0]];
  return ['augustium'];
}

function mapDisasterToRegions(disasterName, adminRegion, playerLocation, options = {}) {
  const ids=regionsDisasterSourceIds(disasterName,adminRegion,playerLocation);
  if(options.rawIds)return ids;
  return regionsGeoHooks.disasterRegions?.(ids) ?? [...new Set(ids.map(id=>SUBREGION_BY_ID[id]?.regionId||id))];
}

function detectMaritimeFallback(loc) {
  if (/苍白海|内苍白海|外苍白海|北境内海船|破冰船/.test(loc)) {
    return 'nosgard';
  }
  if (/西部海峡/.test(loc)) return 'elven_court';
  if (/无尽海|东海航线|远洋|大洋|商船|魔导客船|魔导战船/.test(loc)) {
    if (/巴哈尔/.test(loc)) return 'sahra';
    if (/渡鸦/.test(loc)) return 'augustium';
    if (/白焰|星冕|精灵/.test(loc)) return 'elven_court';
    return 'solentis';
  }
  return null;
}

// The base module also resolves formal text locations when imported on its own.
function regionsDefaultTextLocation(text,segments,parent){
  const matches=[];
  function add(words,region,subRegion){
    for(const word of words){
      const part=segments.findLastIndex(s=>s===word||word.length>1&&s.includes(word));
      if(part>=0||word.length>1&&text.includes(word))matches.push({region,subRegion,explicit:Boolean(subRegion),part:part<0?segments.length-1:part,n:word.length});
    }
  }
  for(const r of REGIONS){
    const broad=[r.id,r.name,r.shortName,...r.adminRegions,...r.keywords];
    add(broad,r,null);
    for(const sr of r.subRegions)add([sr.id,sr.name,...sr.keywords.filter(k=>!broad.includes(k)||sr.extraTextKeywords.includes(k))],r,sr);
  }
  for(const [id,terms] of Object.entries(LEGACY_REGION_TERMS)){
    const sr=SUBREGION_BY_ID[LEGACY_GEO_REDIRECTS[id][0]];
    if(sr)add([id,...terms],REGION_BY_ID[sr.regionId],sr);
  }
  for(const [id,target] of Object.entries(LEGACY_SUBREGION_REDIRECTS)){
    const sr=SUBREGION_BY_ID[target];
    if(sr)add([id,...(LEGACY_SUBREGION_TERMS[id]||[])],REGION_BY_ID[sr.regionId],sr);
  }
  return matches.sort((a,b)=>b.part-a.part||b.n-a.n||Number(b.region===parent)-Number(a.region===parent)||Number(b.explicit)-Number(a.explicit))[0];
}

/**
 * Resolve `stat_data.世界.地点` into a meteorological region + sanctuary + micro-environment tags.
 */
function resolveLocation(rawLocation, opts = {}) {
  const loc = String(Array.isArray(rawLocation) ? rawLocation.join('-') : (rawLocation || '')).trim();
  const segments = loc.split(/[-－—>＞/／,，、;；\s]+/).filter(Boolean);

  // Match from most-specific segment (rightmost) to broadest (leftmost)
  let matchedRegion = null;
  for (let i = segments.length - 1; i >= 0 && !matchedRegion; i--) {
    const seg = segments[i];
    for (const r of REGIONS) {
      if (r.keywords.some(kw => seg.includes(kw) || kw.includes(seg) && seg.length >= 2)) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    for (const r of REGIONS) {
      if (r.keywords.some(kw => loc.includes(kw))) {
        matchedRegion = r;
        break;
      }
    }
  }
  if (!matchedRegion && loc) {
    const seaId = detectMaritimeFallback(loc);
    if (seaId) matchedRegion = REGION_BY_ID[seaId];
  }

  const located = regionsGeoHooks.locate?.(loc, opts, matchedRegion) ?? regionsDefaultTextLocation(loc,segments,matchedRegion);
  const region = located?.region || matchedRegion || REGION_BY_ID.augustium || REGIONS[0];

  // Resolve fine-grained subRegion within the matched region
  const subList = region.subRegions || [];
  let matchedSub = null;
  for (let i = segments.length - 1; i >= 0 && !matchedSub; i--) {
    const seg = segments[i];
    for (const sr of subList) {
      if (sr.keywords.some(kw => seg.includes(kw) || (kw.includes(seg) && seg.length >= 2))) {
        matchedSub = sr;
        break;
      }
    }
  }
  if (!matchedSub && loc) {
    for (const sr of subList) {
      if (sr.keywords.some(kw => loc.includes(kw))) {
        matchedSub = sr;
        break;
      }
    }
  }
  const subRegion = located?.subRegion || matchedSub || subList[0] || null;
  const landmark = located?.landmark;

  // Sanctuary check
  let sanctuary = null;
  for (const s of SANCTUARIES) {
    if (s.pattern.test(loc)) {
      sanctuary = s;
      break;
    }
  }

  if (regionsGeoHooks.sanctuary) sanctuary = regionsGeoHooks.sanctuary(loc, region, subRegion, sanctuary);
  if (landmark?.sanctuary) sanctuary = { name: landmark.name, desc: landmark.notes || '', regionId: region.id };

  const isIndoor = /(?:室内|屋内|房间|酒馆内|旅馆内|宫殿内|大殿|教堂内|书房|地窖|密室|工坊内|帐篷内|石屋|木屋|地下城|矿坑深处)/.test(loc);
  const isMaritime = /(?:无尽海|苍白海|海峡|远洋|大洋|海面|甲板|商船|客船|战船|破冰船|海船|船上)/.test(loc);
  const poisonPlain=subRegion?.id==='exile_blood_tundra'&&/毒麦原/.test(loc);
  const ringHidden=poisonPlain || Boolean(subRegion?.ringHiddenOverride);
  const whiteNightPossible=poisonPlain || Boolean(subRegion?.whiteNightOverride);
  const isArcticSpot=ringHidden||whiteNightPossible;
  const isolatedSky=subRegion?.id==='vania_sanctum'&&/艾琉德雷姆[·・．.\s-]?尼尔/.test(loc);

  const subTags = (subRegion && Array.isArray(subRegion.tags)) ? subRegion.tags : [];
  const microTags = {
    forest: /林|树海|森|花丘|果园|溪谷|营地/.test(loc) || subTags.includes('forest') || subTags.includes('rainforest') || region.tags.includes('forest') || region.tags.includes('rainforest'),
    coast: isMaritime || /港|海|湾|岸|岛|礁|峡湾/.test(loc) || subTags.includes('coast') || subTags.includes('ocean') || region.tags.includes('coast'),
    mountain: /山|崖|峰|谷|脊|圣都|梵尼亚|浮岛/.test(loc) || subTags.includes('mountain') || region.tags.includes('mountain'),
    desert: /沙|绿洲|戈壁|旱坡/.test(loc) || subTags.includes('desert') || region.tags.includes('desert'),
    swamp: /沼泽|湿地|坟|墓|泥/.test(loc) || subTags.includes('swamp') || region.tags.includes('swamp'),
    forge: /熔铁|铁炉|工坊|锻造|炉|矮人/.test(loc) || subTags.includes('forge'),
    battlefield: /古战场|战痕|废墟|残垣|埋骨|裂隙|放逐之地/.test(loc) || subTags.includes('battlefield'),
    church: /教堂|修道院|圣殿|神殿|圣都|梵尼亚|圣日镇/.test(loc) || subTags.includes('church') || subTags.includes('holy'),
    road: /官道|驿道|商道|驿站|大道|石桥|荒野|旷野/.test(loc) || subTags.includes('road'),
    citySquare: /城|镇|广场|喷泉|集市|学院/.test(loc) || subTags.includes('city') || subTags.includes('academy'),
    hotspring: /热泉|温泉|火山|地热|冬帷/.test(loc) || subTags.includes('hotspring') || subTags.includes('volcano')
  };

  return {
    raw: loc,
    regionId: region.id,
    region,
    subRegionId: subRegion ? subRegion.id : '',
    subRegion,
    sanctuary,
    isOutdoor: !isIndoor,
    isMaritime,
    isArcticSpot,
    ringHidden,
    whiteNightPossible,
    ...(isolatedSky?{isolatedSky:true}:{}),
    ...(located ? (located.explicit ? { explicitSubRegionId: subRegion.id } : {geoScopeSubRegionId:null}) : matchedSub ? { explicitSubRegionId: matchedSub.id } : {}),
    ...(located?.ambiguousLocation ? { ambiguousLocation: true } : {}),
    ...(landmark ? { landmark, isCustomSettlement: landmark.kind === 'town' } : {}),
    microTags
  };
}

module.exports = {
  REGIONS,
  BASE_REGIONS,
  LEGACY_GEO_REDIRECTS, LEGACY_REGION_TERMS, LEGACY_SUBREGION_REDIRECTS, LEGACY_SUBREGION_TERMS,
  installGeoRuntimeHooks,
  REGION_BY_ID,
  SUBREGION_BY_ID,
  getSubRegionsForRegion,
  SANCTUARIES,
  ADMIN_TO_REGIONS,
  mapDisasterToRegions,
  resolveLocation
};
