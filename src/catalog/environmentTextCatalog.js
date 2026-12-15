// Default presentation text only; overrides never change safety gates or pressure mechanics.
const SANCTUARIES = Object.freeze([
  { name: '雾晶学院结界', pattern: /雾晶学院|汐潮学园区|伯伦斯.*学院|(?:^|[-－—>＞/／,，、;；\s·])学院(?:区)?(?:$|[-－—>＞/／,，、;；\s·])/, regionId: 'bernes_fog', subRegionId: 'bernes_port', desc: '学院细雨结界隔绝外界浓毒海雾与严寒暴风' },
  { name: '瓦伦蒂亚内城', pattern: /瓦伦蒂亚(?!.*外环)|诺瓦·瓦伦蒂亚/, regionId: 'endless_trees', subRegionId: 'trees_valencia_city', desc: '大型气候法阵护持，城内免受极端暴雨与腐雨直袭' },
  { name: '时钟塔内城', pattern: /时钟塔(?!.*外)/, regionId: 'augustium', subRegionId: 'trees_valencia', desc: '时钟塔魔导结界稳固城内温湿与晴雨' },
  { name: '潮汐王座内环', pattern: /潮汐王座(?!.*(外环|漂流环礁))/, regionId: 'solentis', subRegionId: 'solentis_throne', desc: '深海潮汐结界庇护内环海域免受狂风巨浪侵袭' },
  { name: '伯伦斯枢纽', pattern: /伯伦斯枢纽|伯伦斯法环(?!.*(雾晶|外))/, regionId: 'bernes_fog', subRegionId: 'bernes_nexus', desc: '高空公理结界维持云巅枢纽恒温晴朗' },
  { name: '皇宫内院结界', pattern: /(?:帝国|艾瑟嘉德)?皇宫内院|圣殿内院/, regionId: 'augustium', subRegionId: 'augustium_capital', desc: '恒温常润魔导结界隔绝外界风雨严寒' }
].map(Object.freeze));

const SANCTUARY_TEXT_DEFAULTS = Object.freeze({
  weatherPrompt: '结界内: 恒温常润({name}庇护生效中; 城外:{outside})',
  phenologyCalmPrompt: '现象监测：[结界隔绝 · 外域诸槽平缓] 帷幕内外时序安稳，结界内维持恒温常润。',
  phenologyActivePrompt: '现象监测：[结界隔绝 · 外域{outside}] {cue}。',
  securityCue: '结界内平静'
});
const PHENOLOGY_SANCTUARY_PROJECTION_CUE = '结界外{cue}，帷幕内仍维持恒温静谧';
const CALM_PROJECTION_CUE = '当地自然节律平稳，暂未出现明显变化';
const COMPOUND_PROJECTION_RULES = Object.freeze({
  'drought+heat': '燥热彼此叠压，水汽消散尤快',
  'cold+imbalance': '寒潮伴随乱流，风雪侵袭更显凛冽',
  'heat+mana': '暖意牵引魔力活跃上浮',
  'cold+mana': '低温令游离魔力趋于凝练沉降',
  'imbalance+mana': '充沛魔力受乱流扰动而起伏不稳',
  'drought+imbalance': '久燥水土在乱风下愈发脆弱易扬'
});

const CLIMATE_PROJECTION_MATRIX = Object.freeze({
  cryo_alpine: Object.freeze({
    heat:      { elevated: '高寒积雪表层微融，冻土边缘渗出细碎冰水', critical: '积冰成片松动消融，山涧融水骤涨，雪坡暗藏滑塌' },
    cold:      { elevated: '霜气凝重贴地不散，露水与浅滩渐次结冰', critical: '酷寒彻骨封冻水脉，风雪所经处岩木覆满硬霜' },
    drought:   { elevated: '寒风干冽少雪，冻原表层浮冰风化起屑', critical: '空气干冷刺喉，背风坡积雪消瘦，冰裂声频传' },
    mana:      { elevated: '冰晶与高空云层折射微弱奥术辉光，气感清冽', critical: '寒地魔力高度凝滞回荡，金属与冰棱边缘隐现微芒' },
    imbalance: { elevated: '山地风向与气压起伏不定，林雪间静谧反常', critical: '高寒气流剧烈冲撞，冰谷回声紊乱，野外久留易耗体神' }
  }),
  arid_sand: Object.freeze({
    heat:      { elevated: '沙海蓄热不散，午后地气蒸腾使远景微晃', critical: '酷暑炙烤岩沙，日照下热浪灼喉，昼间露天难久留' },
    cold:      { elevated: '荒漠昼夜热量骤散，背阴岩隙透出干冷寒意', critical: '戈壁寒流贴地疾掠，浮沙凝霜，夜间寒气逼人' },
    drought:   { elevated: '地表水汽久匮，浮沙松散易扬，浅滩水线微敛', critical: '赤地燥烈生烟，风过处砂砾割面，浅层湿气近乎涸绝' },
    mana:      { elevated: '晶矿与沙丘表层游离魔力微振，干燥空气偶生静电', critical: '地脉魔力在矿砂间躁动汇聚，风沙摩擦隐带奥术微光' },
    imbalance: { elevated: '沙脊风向频变，流沙与乱流令旧路痕迹难辨', critical: '狂沙与乱压席卷荒原，地貌移易不定，野外行止险急' }
  }),
  geothermal_ash: Object.freeze({
    heat:      { elevated: '地脉余温上涌，岩缝与林间蒸起温热白气', critical: '地热炽盛烘烤地表，焦岩烫手，低洼处热气郁结' },
    cold:      { elevated: '高坡寒流压抑地热，温泉与裂隙白雾低垂凝霜', critical: '严寒封压外围山林，冷风与地脉余热交界处冰雾弥漫' },
    drought:   { elevated: '温燥山风加速水汽蒸发，灰壤干结起尘', critical: '焦土久旱龟裂，浮灰随热风翻卷，地表溪涧显著瘦减' },
    mana:      { elevated: '火山地脉与游离魔力共振，温热气流中灵气活跃', critical: '深层魔力随地热奔涌翻腾，岩脉裂隙间奥术波动剧烈' },
    imbalance: { elevated: '地气起伏不匀，温差与山风交错令周遭气场紧绷', critical: '地热、灰尘与乱流剧烈冲撞，山野震颤感与压迫感倍增' }
  }),
  arcane_mist: Object.freeze({
    heat:      { elevated: '海雾与林冠拢住暖意，潮湿空气略显温闷', critical: '暖湿热气滞留海湾与林间，雾气蒸腾久聚不散' },
    cold:      { elevated: '寒意渗入沿海浓雾，石阶与枝叶凝出冷露薄霜', critical: '冻雾锁住港湾与密林，湿冷寒气直透衣甲' },
    drought:   { elevated: '海风偏干吹散常雾，林表落叶与石岸渐趋干爽', critical: '常年水雾罕见消退，空气干涩，苔痕与浅溪明显萎缩' },
    mana:      { elevated: '雾晶与林间魔力充盈流转，潮声与叶影间气感敏锐', critical: '高浓魔力浸润海雾与树冠，空气凝重如带微弱共鸣' },
    imbalance: { elevated: '潮汐、雾流与魔力节律偶有错拍，视野深浅不定', critical: '乱流搅动浓雾与魔潮，方向感易失，周遭气机紊乱' }
  }),
  humid_mire: Object.freeze({
    heat:      { elevated: '密林与泽地湿热郁蒸，腐殖层散出温热潮气', critical: '暑湿闷热笼罩低地，水汽滚烫滞重，呼吸略感窒闷' },
    cold:      { elevated: '阴冷湿气贴附水面与树根，晨昏白雾寒凉', critical: '寒潮侵入沼泽与密林，泥水半凝，阴寒蚀骨' },
    drought:   { elevated: '雨势暂歇使表层泥沼收干，林间落叶微脆', critical: '湿地水位大幅回落，干裂泥滩裸露，林间水汽反常稀薄' },
    mana:      { elevated: '丰沛水汽吸纳游离魔力，古木与潭水间灵韵微漾', critical: '浓郁魔力淤积于林海深潭，湿雾中隐现微光与低鸣' },
    imbalance: { elevated: '林泽气压低沉，水文涨落与风声透出躁动不安', critical: '浊气、乱风与暴涨水脉交织翻涌，密林泽国步步暗藏险阻' }
  }),
  marine_archipelago: Object.freeze({
    heat:      { elevated: '洋面暖意蒸腾，海风温热湿润，礁石蓄温不退', critical: '烈日炙烤群岛浅海，热浪随潮风扑面，甲板与沙岸滚烫' },
    cold:      { elevated: '偏北冷流掠过海面，浪沫与夜风透出清寒', critical: '罕见寒潮南下压低海温，冷风急浪拍岸，水汽凄冷' },
    drought:   { elevated: '信风干爽少雨，岛礁表土风干，空气盐粒感明显', critical: '群岛久晴少云，淡水溪涧缩减，干热海风吹裂木石' },
    mana:      { elevated: '洋流与潮汐牵引水下魔力，夜海浪花偶泛微光', critical: '远洋魔潮随大浪翻涌汇聚，海天交界处奥术气感浩荡' },
    imbalance: { elevated: '近海风浪节律紊乱，潮位涨落失常，暗流渐急', critical: '狂浪、乱风与旋流在岛链间激烈冲撞，航道与海岸水文险急' }
  }),
  temperate_open: Object.freeze({
    heat:      { elevated: '旷野日照蓄足暖意，午后暖风拂过原野与城郭', critical: '盛暑热浪笼罩平原草场，地面热气升腾，旅途易生困乏' },
    cold:      { elevated: '原野北风转峭，晨昏草叶与屋瓦覆上白霜', critical: '凛冽寒潮横扫旷野，土脉冻硬，浅水河湾结起厚冰' },
    drought:   { elevated: '晴风连日带走表土湿气，官道起尘，草尖微黄', critical: '旷野久旱少雨，田畴与草场干裂扬尘，浅井溪流显著见底' },
    mana:      { elevated: '开阔天穹下地脉魔力平顺渐涨，风中气感清朗活跃', critical: '原野上空魔力潮汐奔涌充沛，旷野远眺可见微弱灵光流转' },
    imbalance: { elevated: '旷野气压与风向频频骤变，天际云势翻涌不定', critical: '强风与剧烈冷暖锋面在原野拉锯，地表和空气的变化加剧' }
  })
});
for (const family of Object.values(CLIMATE_PROJECTION_MATRIX)) for (const cell of Object.values(family)) Object.freeze(cell);

function formatEnvironmentText(template, fields) {
  return template.replace(/\{([a-z]+)\}/gi, (token, name) => Object.hasOwn(fields, name) ? String(fields[name] ?? '') : token);
}

module.exports = { SANCTUARIES, SANCTUARY_TEXT_DEFAULTS, PHENOLOGY_SANCTUARY_PROJECTION_CUE,
  CALM_PROJECTION_CUE, COMPOUND_PROJECTION_RULES, CLIMATE_PROJECTION_MATRIX, formatEnvironmentText };
