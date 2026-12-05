// Canonical biome vocabulary shared by W3 V2.1 parsers and runtime adapters.
const biomeLexTable = Object.freeze([
  ['forest','森林',['森林','密林','雨林','针叶林','树海','古林','林缘'],['forest','rainforest']],
  ['grassland','草原',['草原','草甸','平原','旷野','荒原','花丘','牧场'],['grassland','steppe','plain']],
  ['farmland','农田',['农田','麦田','耕地','果园','梯田','田垄'],['farmland']],
  ['mountain','山地',['山地','丘陵','山谷','峡谷','垭口','山道','矿丘'],['mountain','canyon','mineral']],
  ['alpine','高山',['高山','雪峰','峰顶','云巅','断崖','绝壁'],['high_altitude','cliff']],
  ['desert','沙漠',['沙漠','沙海','砾漠','沙丘','旱坡','绿洲'],['desert','arid']],
  ['snowfield','雪原',['雪原','冰原','冻土','苔原','冰川','雪坡'],['snowfield','arctic','glacier']],
  ['swamp','沼泽',['沼泽','湿地','泥沼','芦苇荡','菌洼','雾沼'],['swamp','wetland']],
  ['freshwater','河湖',['河湖','江河','溪涧','湖泊','泉眼','运河','峡湾','瀑布'],['river','lake','water']],
  ['coast','海岸',['海岸','海滩','礁石','盐田','浅湾','港口码头','海峡'],['coast','port']],
  ['ocean','海洋',['海洋','远洋','深海','外海','海沟','漩涡','孤岛'],['ocean','deep_sea','island']],
  ['volcano','火山',['火山','熔岩带','地热裂谷','温泉谷','火山灰岭'],['volcano','hotspring','lava','volcanic']],
  ['town','城镇',['城镇','城市','城邦','村镇','街道','广场','集市','酒馆','驿站','室内'],['city','citySquare','town','indoor','alley','road']],
  ['workshop','工坊',['工坊','锻造炉区','铁匠铺','炼金工坊','船坞','矿冶厂'],['forge','workshop']],
  ['cave','洞窟',['洞窟','矿洞','矿井','地下城','溶洞','地底通道','地下墓穴'],['cave','mine','underground']],
  ['ruin','遗迹',['遗迹','古神庙','废墟','石阵','祭坛','古堡','封库'],['ruin','ruins']],
  ['battlefield','战场',['战场','古战场','烽燧前线','关隘','埋骨地','旧坟场'],['battlefield','undead']],
  ['sanctum','圣地',['圣地','教堂','修道院','神殿','学院塔楼','结界圣域'],['holy','church','academy','sanctuary']],
  ['sky','空域',['空域','浮岛','云海','高空航道','浮空枢纽'],['cloudsea','sky']]
].map(([id,label,terms,legacyTags])=>Object.freeze({id,label,terms:Object.freeze(terms),legacyTags:Object.freeze(legacyTags)})));
const biomeLexByToken = Object.create(null);
for (const row of biomeLexTable) for (const token of [row.id,row.label,...row.terms,...row.legacyTags]) biomeLexByToken[String(token).normalize('NFKC').trim().toLowerCase()] = row.id;
const biomeLexNormalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
function biomeLexResolve(value) { return biomeLexByToken[biomeLexNormalize(value)] || null; }
function biomeLexScan(raw,tags=[]) {
  const text = [raw,...(Array.isArray(tags)?tags:[tags])].filter(Boolean).map(String).join(' ');
  const hits = [];
  for (const row of biomeLexTable) if ([row.label,...row.terms,row.legacyTags].some(term => text.includes(term))) hits.push(row.id);
  return hits;
}
function biomeLexAffinity(required,siteIds) {
  const wanted = [...new Set((Array.isArray(required)?required:[required]).map(biomeLexResolve).filter(Boolean))];
  if (!wanted.length) return 1;
  const have = new Set((Array.isArray(siteIds)?siteIds:[siteIds]).map(biomeLexResolve).filter(Boolean));
  return wanted.some(id=>have.has(id)) ? 1.5 : 0.75;
}
module.exports = { biomeLexTable, biomeLexResolve, biomeLexScan, biomeLexAffinity };
