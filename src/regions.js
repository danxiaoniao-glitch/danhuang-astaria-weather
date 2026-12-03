// 15 Astaria Meteorological Macro-Regions, Sanctuary Barriers, Micro-Terrain Tags & 11-to-15 Disaster Mapping
// Pure module: works identically in Node tests and TavernHelper browser bundle.

const REGIONS = [
  {
    id: 'exile_frozen',
    name: '永冻冰原与放逐之地',
    shortName: '永冻冰原',
    adminRegions: ['诺斯加德', '阿斯塔利亚'],
    nx: 0.305,
    ny: 0.275,
    climateType: 'arctic',
    // [spring, summer, autumn, winter] -> [temp, moist, magic] in 0..100
    seasonal: [
      [14, 34, 46],
      [28, 38, 48],
      [16, 42, 47],
      [6, 46, 50]
    ],
    ringHidden: true,
    whiteNightRegion: true,
    coldBias: true,
    tags: ['arctic', 'snowfield', 'exile', 'ancient_ruin'],
    keywords: ['永冻冰原', '放逐之地', '绝东关', '血苔原', '废渣山', '毒麦原', '隐风关', '永冻冰港', '北部冻海', '深海大漩涡', '破冰船', '寒渊海峡'],
    subRegions: [
      { id: 'exile_ice_port', name: '永冻冰港与冻海', axisDelta: { temp: -2, moist: 8, magic: 0 }, tags: ['coast', 'arctic'], keywords: ['永冻冰港', '北部冻海', '深海大漩涡', '破冰船', '外苍白海'], notes: '浮冰与冰海交接的极寒航道。' },
      { id: 'exile_blood_tundra', name: '血苔原与绝东放逐带', axisDelta: { temp: 0, moist: -4, magic: 4 }, tags: ['arctic', 'snowfield', 'exile', 'battlefield'], keywords: ['血苔原', '废渣山', '毒麦原', '绝东关', '放逐之地'], notes: '干寒风雪与古战痕交错的荒原。' },
      { id: 'exile_hidden_wind', name: '隐风关与寒渊海峡', axisDelta: { temp: -4, moist: 2, magic: 2 }, tags: ['mountain', 'arctic', 'coast'], keywords: ['隐风关', '寒渊海峡', '永冻冰原'], notes: '凛风穿峡的冰原前沿关隘。' }
    ],
    notes: '极北酷寒，星环不可见；5至6月白夜整夜浅暮不见星穹与极光；受白霜之潮直接威胁。'
  },
  {
    id: 'nosgard',
    name: '诺斯加德联盟',
    shortName: '诺斯加德',
    adminRegions: ['诺斯加德'],
    nx: 0.635,
    ny: 0.365,
    climateType: 'subarctic_maritime',
    seasonal: [
      [28, 48, 48],
      [44, 52, 50],
      [30, 56, 49],
      [16, 62, 50]
    ],
    ringHiddenAreas: ['白港'],
    whiteNightAreas: ['白港', '长夜之境'],
    tags: ['arctic_edge', 'coast', 'snowfield', 'forest', 'hotspring'],
    keywords: ['诺斯加德', '苍白海', '内苍白海', '外苍白海', '白港', '凛风渡', '霜镜港', '雾凇海岸', '白曜城', '云息盆地', '鎏金沃土', '琥珀加德', '灰岩镇', '霜叶之森', '林歌城', '风切半岛', '风切堡', '龙吼堡垒', '长夜之境', '永夜长垣', '挽歌堡', '凛冬大学', '诸王陵寝', '北境内海船', '热泉坊'],
    subRegions: [
      { id: 'nosgard_whiteport', name: '白港（极北白夜圈）', axisDelta: { temp: -4, moist: 8, magic: 2 }, tags: ['coast', 'arctic_edge', 'city'], keywords: ['白港', '内苍白海', '挽歌堡'], notes: '极北不冻海港，星环不可见且盛夏有白夜。' },
      { id: 'nosgard_frostcoast', name: '霜镜与雾凇海岸', axisDelta: { temp: -2, moist: 6, magic: 0 }, tags: ['coast', 'snowfield', 'hotspring'], keywords: ['凛风渡', '霜镜港', '雾凇海岸', '热泉坊', '北境内海船'], notes: '湿寒多海雾与地热温泉的北境沿岸。' },
      { id: 'nosgard_valleys', name: '鎏金沃土与琥珀谷', axisDelta: { temp: 4, moist: -2, magic: 0 }, tags: ['forest', 'plain', 'hotspring'], keywords: ['鎏金沃土', '琥珀加德', '云息盆地', '灰岩镇', '霜叶之森', '林歌城', '白曜城', '凛冬大学'], notes: '受地热谷地温润调节的诺斯加德内陆。' },
      { id: 'nosgard_windcut', name: '风切半岛与长夜边塞', axisDelta: { temp: -6, moist: 0, magic: 4 }, tags: ['coast', 'mountain', 'snowfield'], keywords: ['风切半岛', '风切堡', '龙吼堡垒', '长夜之境', '永夜长垣', '诸王陵寝', '诺斯加德', '苍白海'], notes: '寒风呼啸、近接长夜幕线的北疆要塞。' }
    ],
    notes: '受苍白海调节较冰原温和，冬季多雪与海浩；白港北段属极北圈，星环不可见且盛夏有白夜。'
  },
  {
    id: 'frost_ridge',
    name: '碎冕冰脊与碧霜寒地',
    shortName: '碎冕·碧霜',
    adminRegions: ['诺斯加德', '奥古斯提姆'],
    nx: 0.510,
    ny: 0.420,
    climateType: 'alpine_cold',
    seasonal: [
      [26, 46, 46],
      [42, 48, 48],
      [28, 50, 47],
      [15, 58, 48]
    ],
    tags: ['mountain', 'snowfield', 'forest', 'cold'],
    keywords: ['碎冕冰脊', '低语针叶林', '碧霜省', '霜临城', '银溪镇', '圣日镇', '冰峨镇', '雪下小屋', '白石镇', '白石修道院'],
    subRegions: [
      { id: 'frost_ridge_spine', name: '碎冕高脊与低语针叶林', axisDelta: { temp: -4, moist: 0, magic: 2 }, tags: ['mountain', 'forest', 'snowfield'], keywords: ['碎冕冰脊', '低语针叶林', '冰峨镇', '雪下小屋'], notes: '高寒针叶林脊线，冬日多钻石尘。' },
      { id: 'frost_ridge_bishops', name: '碧霜省（霜临城/银溪）', axisDelta: { temp: 2, moist: 2, magic: 0 }, tags: ['snowfield', 'cold', 'city'], keywords: ['碧霜省', '霜临城', '银溪镇', '圣日镇'], notes: '碧霜城镇河谷，雪霁常现日晕。' },
      { id: 'frost_ridge_whitestone', name: '白石修道院山道', axisDelta: { temp: -2, moist: -4, magic: 4 }, tags: ['mountain', 'church', 'road'], keywords: ['白石镇', '白石修道院'], notes: '山道冷冽清肃，钟声透雪传远。' }
    ],
    notes: '高寒山脊与针叶林过渡带，干冷多风，冬季常有幻日、钻石尘与暴风雪。'
  },
  {
    id: 'augustium',
    name: '奥古斯提姆帝国腹地',
    shortName: '帝国腹地',
    adminRegions: ['奥古斯提姆'],
    nx: 0.535,
    ny: 0.565,
    climateType: 'temperate_plain',
    seasonal: [
      [50, 48, 50],
      [66, 52, 52],
      [48, 46, 50],
      [32, 44, 48]
    ],
    tags: ['plain', 'city', 'farmland', 'road', 'church', 'forge', 'battlefield'],
    keywords: ['奥古斯提姆', '艾瑟嘉德', '艾瑟尼亚', '辉光台地', '维里迪斯', '金谷城', '红丘省', '暮林城', '风车镇', '索莱尔', '翠庭城', '渡鸦港', '驰原省', '红叶镇', '铁炉堡', '熔铁城', '帝国'],
    subRegions: [
      { id: 'augustium_capital', name: '帝都辉光台地', axisDelta: { temp: 2, moist: 0, magic: 4 }, tags: ['city', 'church', 'plain'], keywords: ['艾瑟嘉德', '艾瑟尼亚', '辉光台地', '维里迪斯', '金谷城'], notes: '中心王都与台地城邦，气候平和繁华。' },
      { id: 'augustium_redhill', name: '红丘农垦与暮林带', axisDelta: { temp: 0, moist: 4, magic: 0 }, tags: ['plain', 'farmland', 'forest'], keywords: ['红丘省', '暮林城', '风车镇'], notes: '多晨露薄雾的丰饶农林丘陵。' },
      { id: 'augustium_chiyuan', name: '驰原商道与索莱尔', axisDelta: { temp: 2, moist: -4, magic: 0 }, tags: ['road', 'plain', 'battlefield'], keywords: ['索莱尔', '索莱尔省', '索莱尔沿海', '翠庭城', '驰原省', '红叶镇'], notes: '开阔官道、秋林古道与索莱尔东南缘沿海地带。' },
      { id: 'augustium_raven', name: '渡鸦港沿海', axisDelta: { temp: 0, moist: 10, magic: 2 }, tags: ['coast', 'port', 'city'], keywords: ['渡鸦港'], notes: '受海风调节、较腹地湿润的帝国商港。' },
      { id: 'augustium_forge', name: '铁炉堡与熔铁矿区', axisDelta: { temp: 8, moist: -8, magic: 2 }, tags: ['forge', 'mountain'], keywords: ['铁炉堡', '熔铁城'], notes: '炉火余温与燥风并存的工匠重镇。' }
    ],
    notes: '四季分明的大陆中心平原，官道与农垦繁盛；沿海渡鸦港偶受海风影响。'
  },
  {
    id: 'bernes_fog',
    name: '伯伦斯法环与雾晶港',
    shortName: '伯伦斯·雾晶',
    adminRegions: ['雾晶港'],
    nx: 0.678,
    ny: 0.558,
    climateType: 'mist_coast',
    seasonal: [
      [42, 66, 62],
      [56, 64, 65],
      [44, 68, 63],
      [30, 52, 66]
    ],
    tags: ['coast', 'port', 'mist', 'arcane', 'academy'],
    keywords: ['雾晶港', '伯伦斯', '伯伦斯法环', '伯伦斯枢纽', '汐潮学园区', '照雾台地', '雾晶学院'],
    subRegions: [
      { id: 'bernes_port', name: '雾晶港湾与照雾台地', axisDelta: { temp: 0, moist: 6, magic: 0 }, tags: ['coast', 'port', 'mist'], keywords: ['雾晶港', '照雾台地', '伯伦斯'], notes: '三色海雾常聚港湾，12月多澄澈极光。' },
      { id: 'bernes_academy', name: '汐潮学园区（雾晶学院）', axisDelta: { temp: 2, moist: 0, magic: 6 }, tags: ['academy', 'arcane', 'mist'], keywords: ['汐潮学园区', '雾晶学院'], notes: '受细雨结界护持的高阶魔导学园。' },
      { id: 'bernes_nexus', name: '伯伦斯法环与高空枢纽', axisDelta: { temp: -4, moist: -10, magic: 10 }, tags: ['arcane', 'mountain', 'holy'], keywords: ['伯伦斯法环', '伯伦斯枢纽'], notes: '公理结界稳定的高空浮枢魔力带。' }
    ],
    notes: '终年多雨雪与三色海雾，唯12月（星见之月）海雾散尽极易见极光；枢纽与雾晶学院受结界庇护。'
  },
  {
    id: 'vania_peaks',
    name: '神迹群山与梵尼亚',
    shortName: '梵尼亚云巅',
    adminRegions: ['梵尼亚'],
    nx: 0.403,
    ny: 0.495,
    climateType: 'high_alpine',
    seasonal: [
      [34, 52, 56],
      [48, 56, 58],
      [36, 50, 56],
      [20, 54, 55]
    ],
    tags: ['mountain', 'high_altitude', 'cliff', 'cloudsea', 'holy'],
    keywords: ['梵尼亚', '翼民圣国', '神迹群山', '圣都', '主峰圣域', '穹顶圣域', '群峰地带', '栖羽城', '净羽台', '光砾坪', '曙峰', '月岭', '浴羽屿', '群山空域', '泣歌云海', '泣空遗迹', '艾琉德雷姆', '山脚聚集地', '风切崖'],
    subRegions: [
      { id: 'vania_sanctum', name: '圣都主峰圣域', axisDelta: { temp: -2, moist: -4, magic: 8 }, tags: ['holy', 'mountain', 'high_altitude'], keywords: ['圣都', '主峰圣域', '穹顶圣域', '梵尼亚', '翼民圣国'], notes: '翼民圣都云顶，魔力圣辉较盛。' },
      { id: 'vania_peaks_high', name: '栖羽曙月群峰', axisDelta: { temp: -6, moist: 4, magic: 2 }, tags: ['mountain', 'high_altitude', 'cloudsea'], keywords: ['群峰地带', '栖羽城', '净羽台', '光砾坪', '曙峰', '月岭', '浴羽屿', '群山空域', '艾琉德雷姆'], notes: '陡峭高空群峰与浮岛，强风与云隙多。' },
      { id: 'vania_cloudsea', name: '泣歌云海与风切崖', axisDelta: { temp: -4, moist: 8, magic: 4 }, tags: ['cliff', 'cloudsea', 'ruin'], keywords: ['泣歌云海', '泣空遗迹', '山脚聚集地', '风切崖', '神迹群山'], notes: '雨后云瀑最易汇聚的山腰与悬崖。' }
    ],
    notes: '高海拔云巅圣域，垂直气候剧烈；雨后破晓黄昏极易生云海云瀑，高空慎防空层错位与乱流。'
  },
  {
    id: 'beast_steppe',
    name: '兽族大草原',
    shortName: '兽族大草原',
    adminRegions: ['兽族联盟'],
    nx: 0.255,
    ny: 0.585,
    climateType: 'steppe',
    seasonal: [
      [48, 42, 48],
      [64, 46, 50],
      [46, 36, 48],
      [26, 38, 46]
    ],
    tags: ['grassland', 'plain', 'wind', 'steppe'],
    keywords: ['兽族联盟', '卡拉什利亚斯', '风语草原', '恒风草原', '月隐谷原', '风痕草原', '风信子城', '石蒜城', '鼠族王国', '比比喇泊', '兽爪湖', '葱茵湖', '鹿鸣峡湾', '风泣雪原', '巨熊城', '天霜王国'],
    subRegions: [
      { id: 'beast_kalash', name: '风语与恒风大草原', axisDelta: { temp: 2, moist: -4, magic: 0 }, tags: ['grassland', 'wind', 'steppe'], keywords: ['卡拉什利亚斯', '风语草原', '恒风草原', '月隐谷原', '风痕草原', '风信子城', '石蒜城', '兽族联盟'], notes: '长风不息的开阔牧场与部落王庭。' },
      { id: 'beast_lakes', name: '河湖峡湾与鼠族谷', axisDelta: { temp: 0, moist: 10, magic: 0 }, tags: ['plain', 'grassland', 'coast'], keywords: ['鼠族王国', '比比喇泊', '兽爪湖', '葱茵湖', '鹿鸣峡湾'], notes: '水系滋养、雾露偏丰的河湖绿谷。' },
      { id: 'beast_frost', name: '风泣雪原与天霜北疆', axisDelta: { temp: -14, moist: 4, magic: 2 }, tags: ['snowfield', 'cold', 'steppe'], keywords: ['风泣雪原', '巨熊城', '天霜王国'], notes: '紧邻寒带的北疆雪原，常比草原更早降雪。' }
    ],
    notes: '风脉辽阔的长风草海，春多绒风、夏秋警惕旱季火风暴、初冬警惕冻灾封原。'
  },
  {
    id: 'storm_desert',
    name: '暴风沙漠',
    shortName: '暴风沙漠',
    adminRegions: ['兽族联盟'],
    nx: 0.239,
    ny: 0.525,
    climateType: 'storm_desert',
    seasonal: [
      [62, 22, 54],
      [78, 24, 55],
      [60, 20, 54],
      [42, 20, 52]
    ],
    fiveDayRainRule: true,
    tags: ['desert', 'wind', 'mineral'],
    keywords: ['暴风沙漠', '巡天王庭', '巡天巨兽', '啸风沙原', '沉沙砾谷', '巨兽背庭', '晶脉荒丘', '匿泉'],
    subRegions: [
      { id: 'storm_desert_sands', name: '啸风沙原与沉沙谷', axisDelta: { temp: 2, moist: -2, magic: 0 }, tags: ['desert', 'wind'], keywords: ['暴风沙漠', '啸风沙原', '沉沙砾谷'], notes: '黄沙与烈风肆虐的核心大漠，五日必雨。' },
      { id: 'storm_desert_behemoth', name: '巡天王庭（巨兽背庭）', axisDelta: { temp: -2, moist: 0, magic: 8 }, tags: ['desert', 'wind', 'holy'], keywords: ['巡天王庭', '巡天巨兽', '巨兽背庭'], notes: '巡天巨兽背甲王庭，易受巨兽地动余波。' },
      { id: 'storm_desert_crystal', name: '晶脉荒丘与匿泉', axisDelta: { temp: -2, moist: 10, magic: 6 }, tags: ['desert', 'mineral', 'oasis'], keywords: ['晶脉荒丘', '匿泉'], notes: '矿晶与地下匿泉润泽的绿洲微区。' }
    ],
    notes: '干燥多烈风与沙尘，严格遵循「每五日必降雨一次」特殊法则；巡天巨兽移步时偶发地动。'
  },
  {
    id: 'dragon_spine',
    name: '龙脊山脉与冬帷林海',
    shortName: '龙脊·冬帷',
    adminRegions: ['兽族联盟'],
    nx: 0.112,
    ny: 0.558,
    climateType: 'volcanic_geothermal',
    seasonal: [
      [54, 62, 56],
      [70, 68, 58],
      [52, 60, 56],
      [34, 58, 55]
    ],
    tags: ['volcano', 'mountain', 'forest', 'hotspring', 'wetland'],
    keywords: ['龙脊山脉', '龙眠之地', '冬帷林海', '冬帷林盘', '蒸云腹林', '烬骨谷', '龙眠余烬', '天镜湖', '龙渊京', '蝾螈王朝', '炽岭'],
    subRegions: [
      { id: 'dragon_winter_forest', name: '冬帷与蒸云腹林', axisDelta: { temp: 2, moist: 8, magic: 0 }, tags: ['forest', 'hotspring', 'wetland'], keywords: ['冬帷林海', '冬帷林盘', '蒸云腹林', '龙脊山脉'], notes: '热泉水汽升腾、四季常见暖雾的密林。' },
      { id: 'dragon_mirror_lake', name: '龙渊京与天镜湖', axisDelta: { temp: 0, moist: 4, magic: 6 }, tags: ['hotspring', 'city', 'mountain'], keywords: ['龙渊京', '天镜湖', '蝾螈王朝', '龙眠之地'], notes: '湖光映空、受古龙眠梦魔力余波浸润。' },
      { id: 'dragon_ember_ridge', name: '烬骨谷与炽岭火山带', axisDelta: { temp: 12, moist: -10, magic: 8 }, tags: ['volcano', 'hotspring', 'ash'], keywords: ['烬骨谷', '龙眠余烬', '炽岭'], notes: '地热炙烤与火山灰气交织的高温荒谷。' }
    ],
    notes: '活火山地热与湿热林海交织，温差大、多蒸汽热雾与暖雪；深处受曜日龙姬眠梦余波影响。'
  },
  {
    id: 'kemosh',
    name: '克摩什大陆',
    shortName: '克摩什大陆',
    adminRegions: ['克摩什大陆'],
    nx: 0.088,
    ny: 0.855,
    climateType: 'dragon_wild',
    seasonal: [
      [64, 46, 66],
      [82, 48, 70],
      [66, 44, 66],
      [48, 42, 64]
    ],
    tags: ['volcano', 'dragon', 'ash', 'ruin'],
    keywords: ['克摩什', '巨龙大陆', '龙头大陆', '绝望之巢', '巨龙之井', '尖刺山'],
    subRegions: [
      { id: 'kemosh_nest', name: '绝望之巢与灰烬荒岭', axisDelta: { temp: 4, moist: -4, magic: 4 }, tags: ['volcano', 'ash', 'dragon'], keywords: ['绝望之巢', '克摩什', '巨龙大陆', '龙头大陆'], notes: '炽灰漫空、巨龙气息盘桓的高热地段。' },
      { id: 'kemosh_well', name: '巨龙之井与尖刺山', axisDelta: { temp: -2, moist: 2, magic: 10 }, tags: ['volcano', 'ruin', 'dragon'], keywords: ['巨龙之井', '尖刺山'], notes: '魔力乱流最为活跃的险峻群峰与深井。' }
    ],
    notes: '极西巨龙盘踞之异土，多火山灰与燥热乱流；全大陆唯有此处可见上位奇观「蚀日」。'
  },
  {
    id: 'elven_court',
    name: '精灵王庭 · 卢森提亚',
    shortName: '精灵王庭',
    adminRegions: ['精灵王庭'],
    nx: 0.205,
    ny: 0.835,
    climateType: 'magical_forest_coast',
    seasonal: [
      [52, 56, 68],
      [66, 60, 70],
      [50, 54, 68],
      [38, 50, 66]
    ],
    tags: ['forest', 'coast', 'arcane', 'fairy', 'cliff'],
    keywords: ['精灵王庭', '卢森提亚', '卢泰西亚', '艾尔文海姆', '眠根谷', '星辰崖', '烁露林间', '白焰港', '星冕港', '暗澜群岛', '沉月城', '黑方舟', '西部海峡', '北部边境带', '东部山林区', '中央平原区', '南部沿海带', '东南山海区', '曙光瞭望'],
    subRegions: [
      { id: 'elven_capital', name: '卢森提亚王城与林间平原', axisDelta: { temp: 0, moist: 0, magic: 6 }, tags: ['forest', 'arcane', 'fairy'], keywords: ['精灵王庭', '卢森提亚', '卢泰西亚', '中央平原区', '烁露林间', '东部山林区'], notes: '世界树根脉拂润的常青古林王都。' },
      { id: 'elven_root_cliff', name: '眠根谷与星辰北崖', axisDelta: { temp: -4, moist: 4, magic: 4 }, tags: ['forest', 'cliff', 'fairy'], keywords: ['艾尔文海姆', '眠根谷', '星辰崖', '北部边境带', '曙光瞭望'], notes: '临崖星风凉爽、易赏夜空星辉的北缘谷地。' },
      { id: 'elven_ports', name: '白焰星冕沿海港带', axisDelta: { temp: 2, moist: 8, magic: 2 }, tags: ['coast', 'port', 'arcane'], keywords: ['白焰港', '星冕港', '南部沿海带', '东南山海区', '西部海峡'], notes: '暖湿海风与港口魔法灯火相映的海岸。' },
      { id: 'elven_dark_isles', name: '暗澜群岛与沉月黑方舟', axisDelta: { temp: -4, moist: 10, magic: 8 }, tags: ['coast', 'island', 'arcane'], keywords: ['暗澜群岛', '沉月城', '黑方舟'], notes: '魔流沉郁、海雾深锁的外海群岛。' }
    ],
    notes: '世界树与海洋滋养的丰沛魔力半岛，德鲁伊元素与星穹天象交融极盛，外海暗澜群岛暗流涌动。'
  },
  {
    id: 'endless_trees',
    name: '无尽树海与瓦伦蒂亚',
    shortName: '无尽树海',
    adminRegions: ['无尽树海', '奥古斯提姆'],
    nx: 0.390,
    ny: 0.770,
    climateType: 'rainforest',
    seasonal: [
      [52, 78, 62],
      [64, 84, 65],
      [52, 76, 62],
      [42, 70, 60]
    ],
    tags: ['rainforest', 'forest', 'river', 'ruin', 'academy'],
    keywords: ['无尽树海', '瓦伦蒂亚', '诺瓦·瓦伦蒂亚', '诺瓦尔河', '诺瓦尔峡谷', '永寂雷林', '永寂密林', '真菌洼地', '埋骨圣所', '第一前哨站', '黑色据点', '白色据点', '文明哨站', '生态瓶', '臭鱼窝', '无尽地城', '辰钟省', '时钟塔', '迷雾村', '边陲之国'],
    subRegions: [
      { id: 'trees_valencia', name: '瓦伦蒂亚与辰钟内城', axisDelta: { temp: 2, moist: -6, magic: 6 }, tags: ['academy', 'city', 'rainforest'], keywords: ['瓦伦蒂亚', '诺瓦·瓦伦蒂亚', '辰钟省', '时钟塔', '无尽地城'], notes: '结界法阵调律温湿的林海枢纽城邦。' },
      { id: 'trees_thunder_rot', name: '永寂雷林与真菌洼地', axisDelta: { temp: -2, moist: 8, magic: 6 }, tags: ['rainforest', 'ruin', 'swamp'], keywords: ['永寂雷林', '永寂密林', '真菌洼地', '埋骨圣所', '无尽树海'], notes: '终年闷湿多雷暴与菌雾的深邃原始雨林。' },
      { id: 'trees_outposts', name: '诺瓦尔河谷与前哨带', axisDelta: { temp: 0, moist: 4, magic: -2 }, tags: ['river', 'road', 'forest'], keywords: ['诺瓦尔河', '诺瓦尔峡谷', '第一前哨站', '黑色据点', '白色据点', '文明哨站', '生态瓶', '臭鱼窝', '迷雾村', '边陲之国'], notes: '河谷湿气与外围边陲营地聚落带。' }
    ],
    notes: '受渊脉龙姬影响终年湿冷多雨的巨型魔法雨林；瓦伦蒂亚内城与时钟塔内城有气候结界护持。'
  },
  {
    id: 'wailing_swamp',
    name: '悲鸣沼泽',
    shortName: '悲鸣沼泽',
    adminRegions: ['悲鸣沼泽'],
    nx: 0.468,
    ny: 0.848,
    climateType: 'necrotic_swamp',
    seasonal: [
      [46, 74, 58],
      [58, 76, 60],
      [44, 72, 58],
      [34, 68, 56]
    ],
    tags: ['swamp', 'undead', 'ruin', 'mist'],
    keywords: ['悲鸣沼泽', '骸响之都', '伯恩·瑞瑟喃斯', '永夜盟约', '诺克瓦罗斯', '黑沼镇', '龙骨丘陵', '亡灵帝国'],
    subRegions: [
      { id: 'swamp_resonance', name: '骸响之都（永夜盟约）', axisDelta: { temp: -2, moist: -4, magic: 6 }, tags: ['city', 'undead', 'swamp'], keywords: ['骸响之都', '伯恩·瑞瑟喃斯', '永夜盟约', '亡灵帝国', '悲鸣沼泽'], notes: '亡灵都会，阴凉魔导暗灯与冷雾交织。' },
      { id: 'swamp_blackmire', name: '黑沼镇与深沼雾区', axisDelta: { temp: 0, moist: 8, magic: 2 }, tags: ['swamp', 'mist'], keywords: ['黑沼镇'], notes: '湿泥重雾弥漫、多鬼火冷光的沼泽低地。' },
      { id: 'swamp_bonehills', name: '龙骨丘陵与诺克瓦罗斯', axisDelta: { temp: -4, moist: 0, magic: 8 }, tags: ['ruin', 'undead', 'swamp'], keywords: ['龙骨丘陵', '诺克瓦罗斯'], notes: '荒丘遗骸遍布、阴寒魔力凝聚之域。' }
    ],
    notes: '亡灵死气与阴冷浓雾终年徘徊的南境绝域，雾夜易生冷火鬼火与死霾。'
  },
  {
    id: 'sahra',
    name: '萨赫拉赤金沙海',
    shortName: '萨赫拉沙海',
    adminRegions: ['萨赫拉'],
    nx: 0.528,
    ny: 0.735,
    climateType: 'arid_desert',
    seasonal: [
      [70, 14, 44],
      [90, 10, 46],
      [74, 16, 45],
      [52, 18, 44]
    ],
    tags: ['desert', 'oasis', 'canyon', 'coast_east'],
    keywords: ['萨赫拉', '赤金沙海', '绿洲城邦区', '阿兹哈尔', '拜特·纳尔', '拜特纳尔', '达尔·苏克', '达尔苏克', '巴哈尔港', '鹰之山脉', '阿勒穆特', '金蚀荒海', '金砂旱坡'],
    subRegions: [
      { id: 'sahra_oasis', name: '阿兹哈尔绿洲城邦', axisDelta: { temp: -4, moist: 12, magic: 0 }, tags: ['oasis', 'city', 'desert'], keywords: ['绿洲城邦区', '阿兹哈尔', '拜特·纳尔', '拜特纳尔', '达尔·苏克', '达尔苏克'], notes: '坎儿井与棕榈荫蔽下的凉爽绿洲聚落。' },
      { id: 'sahra_dunes', name: '赤金与金蚀沙海腹地', axisDelta: { temp: 4, moist: -4, magic: 0 }, tags: ['desert', 'wind'], keywords: ['萨赫拉', '赤金沙海', '金蚀荒海', '金砂旱坡'], notes: '极旱炽日与流沙狂飙的核心荒漠。' },
      { id: 'sahra_coast', name: '巴哈尔港东岸', axisDelta: { temp: -2, moist: 16, magic: 2 }, tags: ['coast', 'port', 'desert'], keywords: ['巴哈尔港'], notes: '面临无尽东海、兼具海汽与热风的港口。' },
      { id: 'sahra_eagle', name: '鹰之山脉岩岭', axisDelta: { temp: -8, moist: -2, magic: 4 }, tags: ['mountain', 'canyon', 'desert'], keywords: ['鹰之山脉', '阿勒穆特'], notes: '高峻风化峡谷，日落后岩壁偶现归火石息。' }
    ],
    notes: '烈日炎烤的赤金汪洋，8月进入沙暴高发季；日落岩壁偶现归火石息，夜空星象澄澈。'
  },
  {
    id: 'solentis',
    name: '索伦蒂斯与碎星群岛',
    shortName: '索伦蒂斯',
    adminRegions: ['索伦蒂斯'],
    nx: 0.695,
    ny: 0.785,
    climateType: 'tropical_marine',
    seasonal: [
      [60, 58, 54],
      [76, 68, 56],
      [62, 60, 55],
      [48, 52, 52]
    ],
    tags: ['coast', 'ocean', 'port', 'island'],
    keywords: ['索伦蒂斯', '潮汐王座', '漂流环礁', '银月湾', '银帆城', '珍珠湾', '风暴堡', '怒涛海峡', '镇海坝', '琉璃镇', '香氛港', '冲积大平原', '赛瑞利亚', '苍籁剧场', '碎星群岛', '蓝泪岛', '星眠之岛', '落星之岛', '龙角港', '外海岛链', '东海航线', '无尽海', '商船', '魔导客船', '魔导战船'],
    subRegions: [
      { id: 'solentis_bay', name: '银月珍珠湾与内陆平原', axisDelta: { temp: 0, moist: 0, magic: 0 }, tags: ['coast', 'port', 'plain'], keywords: ['索伦蒂斯', '银月湾', '银帆城', '珍珠湾', '香氛港', '冲积大平原', '赛瑞利亚', '苍籁剧场', '琉璃镇'], notes: '气候温煦宜人的港湾都会与商贸平原。' },
      { id: 'solentis_throne', name: '潮汐王座与漂流环礁', axisDelta: { temp: -2, moist: 6, magic: 8 }, tags: ['ocean', 'island', 'arcane'], keywords: ['潮汐王座', '漂流环礁'], notes: '魔力涌潮强盛的环礁深海法阵区。' },
      { id: 'solentis_roaring', name: '怒涛海峡与风暴堡', axisDelta: { temp: -4, moist: 8, magic: 2 }, tags: ['ocean', 'coast', 'wind'], keywords: ['风暴堡', '怒涛海峡', '镇海坝'], notes: '风浪奔涌、夏秋多阵风与海涌的海峡前哨。' },
      { id: 'solentis_shattered', name: '碎星外海群岛与航线', axisDelta: { temp: 2, moist: 10, magic: 4 }, tags: ['ocean', 'island'], keywords: ['碎星群岛', '蓝泪岛', '星眠之岛', '落星之岛', '龙角港', '外海岛链', '东海航线', '无尽海', '商船', '魔导客船', '魔导战船'], notes: '星辉海面与零散群岛航道。' }
    ],
    notes: '温暖繁荣的海洋贸易带，盛夏至初秋沿海谨防台风；潮汐王座内环受深海法阵庇护。'
  }
];

const REGION_BY_ID = {};
const SUBREGION_BY_ID = {};
REGIONS.forEach(r => {
  REGION_BY_ID[r.id] = r;
  (r.subRegions || []).forEach(sr => {
    sr.regionId = r.id;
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
  { name: '雾晶学院结界', pattern: /雾晶学院/, regionId: 'bernes_fog', desc: '学院细雨结界隔绝外界浓毒海雾与严寒暴风' },
  { name: '瓦伦蒂亚内城', pattern: /瓦伦蒂亚(?!.*外环)|诺瓦·瓦伦蒂亚/, regionId: 'endless_trees', desc: '大型气候法阵护持，城内免受极端暴雨与腐雨直袭' },
  { name: '时钟塔内城', pattern: /时钟塔(?!.*外)/, regionId: 'endless_trees', desc: '时钟塔魔导结界稳固城内温湿与晴雨' },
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
  '兽族联盟': ['beast_steppe', 'storm_desert', 'dragon_spine'],
  '诺斯加德': ['nosgard', 'exile_frozen', 'frost_ridge'],
  '梵尼亚': ['vania_peaks'],
  '奥古斯提姆': ['augustium', 'frost_ridge', 'endless_trees'],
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
  '大雪灾': ['nosgard', 'frost_ridge'],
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
    if (admin === '奥古斯提姆' && name === '冻灾') return ['augustium', 'frost_ridge'];
    if (admin === '诺斯加德' && name === '大雪灾') return ['nosgard'];
    if (admin === '奥古斯提姆' && name === '大雪灾') return ['frost_ridge'];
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
  return regionsGeoHooks.disasterRegions?.(ids) ?? ids;
}

function detectMaritimeFallback(loc) {
  if (/苍白海|内苍白海|外苍白海|北境内海船|破冰船/.test(loc)) {
    if (/外苍白海|破冰船/.test(loc)) return 'exile_frozen';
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

  const located = regionsGeoHooks.locate?.(loc, opts, matchedRegion);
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
  const isArcticSpot = region.id === 'exile_frozen' ||
    (region.ringHiddenAreas && region.ringHiddenAreas.some(a => loc.includes(a))) ||
    (region.whiteNightAreas && region.whiteNightAreas.some(a => loc.includes(a)));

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
    ringHidden: subRegion?.ringHiddenOverride ?? Boolean(region.ringHidden || (region.ringHiddenAreas && region.ringHiddenAreas.some(a => loc.includes(a)))),
    whiteNightPossible: subRegion?.whiteNightOverride ?? Boolean(region.whiteNightRegion || (region.whiteNightAreas && region.whiteNightAreas.some(a => loc.includes(a)))),
    ...(located ? (located.explicit ? { explicitSubRegionId: subRegion.id } : {geoScopeSubRegionId:null}) : matchedSub ? { explicitSubRegionId: matchedSub.id } : {}),
    ...(landmark ? { landmark, isCustomSettlement: landmark.kind === 'town' } : {}),
    microTags
  };
}

module.exports = {
  REGIONS,
  BASE_REGIONS,
  installGeoRuntimeHooks,
  REGION_BY_ID,
  SUBREGION_BY_ID,
  getSubRegionsForRegion,
  SANCTUARIES,
  ADMIN_TO_REGIONS,
  mapDisasterToRegions,
  resolveLocation
};
