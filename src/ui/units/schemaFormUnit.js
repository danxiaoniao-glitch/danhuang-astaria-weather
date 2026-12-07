const { esc } = require('../host/domUtils');
const { getEffectiveGeo } = require('../../effectiveGeo');
const { AUTHORING_ALL_REGIONS_LABEL } = require('../../catalog/authoringCatalog');

// Offline Pinyin Syllable Index (derived from CC-CEDICT / Unihan public-domain / MIT pinyin readings).
// Zero network/CDN/npm dependencies; covers Astaria baseline, 53-subregion DLC patches, and common Chinese characters.
const SF_POLYPHONE_PHRASES = Object.freeze([
  ['白港', 'bai gang'],
  ['王庭', 'wang ting'],
  ['行省', 'xing sheng'],
  ['重镇', 'zhong zhen'],
  ['长城', 'chang cheng'],
  ['朝歌', 'zhao ge'],
  ['调律', 'tiao lv'],
  ['秘境', 'mi jing'],
  ['都城', 'du cheng'],
  ['帝都', 'di du'],
  ['藏书', 'cang shu'],
  ['乐土', 'le tu'],
  ['堡垒', 'bao lei'],
  ['高原', 'gao yuan'],
  ['海湾', 'hai wan'],
  ['海峡', 'hai xia'],
  ['瀑布', 'pu bu'],
  ['修道院', 'xiu dao yuan']
]);

const SF_PINYIN_BY_SYLLABLE = Object.freeze({
  a: '阿啊', ai: '艾隘埃矮哀爱碍', an: '岸暗安鞍庵按案', ang: '昂盎', ao: '奥傲凹敖熬澳',
  ba: '巴坝拔霸八疤跋吧罢', bai: '白拜百柏败摆', ban: '半板般斑搬伴拌坂', bang: '邦傍帮绑榜', bao: '暴堡抱薄瀑包宝保报豹',
  bei: '北背碑悲杯贝备倍辈', ben: '本奔笨', beng: '崩绷蹦', bi: '比碧庇壁必彼笔币闭弊秘', bian: '边遍变编辨辩便',
  biao: '表标彪飙', bie: '别憋', bin: '滨宾濒彬', bing: '并冰兵柄饼病', bo: '泊波伯驳薄博勃玻璃',
  bu: '部布步补捕不堡埔', ca: '擦', cai: '采彩材才财裁猜', can: '残参餐灿惨', cang: '苍藏舱沧仓',
  cao: '草槽操嘈糙', ce: '侧测策册', cen: '岑参', ceng: '层曾蹭', cha: '差叉查茶察岔刹沙',
  chai: '柴豺拆', chan: '缠产铲阐颤潺禅', chang: '常长场敞昌倡唱偿畅', chao: '潮朝巢超吵炒嘲', che: '车彻撤澈掣',
  chen: '沉辰尘晨臣陈趁衬', cheng: '城澄乘呈程承诚称撑成秤', chi: '驰炽池迟持尺赤齿斥翅', chong: '冲重虫崇宠充', chou: '臭愁稠筹酬丑',
  chu: '初处除厨础储楚触畜出', chuan: '穿船传川喘串', chuang: '创窗床闯疮', chui: '垂吹炊锤槌', chun: '春纯醇唇蠢',
  chuo: '绰戳', ci: '此刺次词祠慈磁赐', cong: '葱丛从匆聪囱', cou: '凑', cu: '粗促簇猝醋',
  cuan: '窜攒篡', cui: '翠脆催摧淬粹', cun: '村存寸忖', cuo: '错措挫搓撮', da: '大达答打搭塔',
  dai: '带待代袋歹逮戴殆', dan: '旦单担胆淡弹蛋诞丹耽', dang: '当挡党荡档', dao: '道倒岛刀导到祷盗稻', de: '的得德底地',
  deng: '灯登等瞪凳邓', di: '地低帝第底抵邸滴敌迪堤蒂', dian: '巅殿点店电垫淀奠颠典', diao: '雕吊钓调掉鸟', die: '叠蝶跌谍喋',
  ding: '顶定钉鼎订盯锭', diu: '丢', dong: '东动冬洞冻栋懂', dou: '都斗陡豆逗兜抖', du: '毒渡都独读堵赌度肚镀',
  duan: '段断端短锻缎', dui: '对队堆兑敦', dun: '盾顿蹲墩囤钝', duo: '多夺朵躲舵堕跺度', e: '峨恶厄扼鳄俄鹅饿额',
  en: '恩摁', er: '儿尔耳二饵迩', fa: '法发伐罚阀乏筏', fan: '帆繁凡烦反返犯泛范番翻', fang: '坊方舟房防妨仿访放',
  fei: '废沸飞非菲肥匪吠肺费', fen: '分氛纷坟焚粉份奋愤粪', feng: '风丰峰封枫疯锋蜂逢缝凤奉', fo: '佛', fou: '否缶',
  fu: '浮腹腐伏扶芙服俘福抚斧俯辅釜腐父付负附赴复副富赋覆幅肤敷', ga: '嘎噶', gai: '改概钙盖溉丐', gan: '干甘杆肝柑竿秆赶敢感赣',
  gang: '港岗刚纲缸钢冈扛', gao: '高膏羔糕搞稿告诰', ge: '歌隔戈割搁阁格葛蛤个各铬', gei: '给', gen: '根跟亘艮',
  geng: '更耕庚羹埂耿梗', gong: '工公宫弓功攻供恭拱共贡', gou: '沟钩狗苟构购垢够', gu: '古谷骨孤姑辜箍鹘鼓固故顾雇贾',
  gua: '刮瓜剐寡挂褂', guai: '乖拐怪', guan: '关官冠观管馆贯惯灌罐', guang: '光广逛恍', gui: '归鬼瑰规硅轨诡癸桂柜贵跪龟',
  gun: '滚棍辊', guo: '过果国锅郭裹聒', ha: '哈蛤虾', hai: '海骸亥骇害氦还', han: '寒罕汗旱喊汉瀚酣憨含函涵韩',
  hang: '航行杭肮巷夯', hao: '浩号毫豪嚎壕好郝耗昊', he: '河和合何核禾盒荷涸褐赫鹤贺壑', hei: '黑嘿', hen: '痕很狠恨',
  heng: '恒横衡哼亨', hong: '红洪虹鸿宏弘哄烘轰', hou: '后候喉猴吼厚侯', hu: '湖呼狐弧胡壶斛糊蝴虎唬互户护沪忽惚瑚',
  hua: '化花划华哗滑猾画话桦', huai: '怀徊淮槐坏', huan: '桓环还缓幻宦唤换涣患焕欢', huang: '荒皇黄凰惶煌蝗磺簧恍晃谎幌',
  hui: '灰辉汇会回徊毁悔晦慧惠绘徽恢挥晖秽', hun: '昏浑魂混婚荤', huo: '火活或货获祸惑霍豁伙',
  ji: '极集季霁寂姬脊迹激及吉级即急疾棘籍几己挤脊计记纪伎技际剂季既济继寂寄祭蓟冀籍机肌鸡奇祈齐旗骑起岂启契砌器',
  jia: '嘉甲加夹佳迦枷家笳荚颊贾钾价驾架假嫁稼挟', jian: '间尖坚兼监笺缄煎拣俭柬茧捡减剪检睑碱简见件建饯剑荐贱涧舰渐溅鉴键箭浅',
  jiang: '疆降将江姜浆僵疆讲奖桨匠酱强', jiao: '交接较角脚礁焦蕉椒胶教酵骄娇浇搅铰矫侥狡饺绞叫轿较酵觉嚼徼',
  jie: '接界结街阶节劫杰洁捷竭姐解介戒芥届界疥诫借藉', jin: '金近紧浸烬津襟仅谨锦尽劲进晋浸禁靳筋巾今斤',
  jing: '境镜京净晶鲸荆惊旌精兢井颈景警径痉竞竟敬靖静境镜像径茎', jiong: '迥炯窘', jiu: '酒旧久九灸玖韭救就舅咎揪',
  ju: '聚巨据踞居驹菊局矩举沮咀句巨拒具炬俱剧惧据距锯飓橘', juan: '卷捐鹃娟倦眷绢圈', jue: '绝觉决诀抉角脚嚼掘崛倔爵攫',
  jun: '军君均钧菌俊峻浚骏郡', ka: '卡喀咖咔', kai: '开揩凯慨楷铠', kan: '坎看刊勘堪砍槛瞰', kang: '康慷糠扛抗亢炕',
  kao: '烤考拷靠铐', ke: '克客可坷苛柯科棵颗磕壳咳渴课恪刻氪', ken: '垦肯啃恳', keng: '坑吭铿', kong: '空孔恐控穹',
  kou: '口扣寇抠叩', ku: '酷枯哭窟苦库裤喾', kua: '夸垮挎跨胯', kuai: '块快侩脍筷', kuan: '宽款髋',
  kuang: '矿旷狂匡筐眶况框诳邝', kui: '亏岿盔窥奎葵魁傀馈愧溃匮', kun: '昆坤捆困鲲', kuo: '阔扩括廓',
  la: '喇拉啦邋旯腊蜡辣落', lai: '莱籁来莱徕赖濑癞', lan: '蓝澜兰拦栏婪岚览揽缆榄懒烂滥', lang: '朗浪狼廊榔琅榔锒阆',
  lao: '老劳牢涝烙酪姥唠落', le: '勒乐肋了仂', lei: '雷垒泪类累擂蕾儡肋', leng: '冷棱愣塄',
  li: '里力历立丽利励砾例隶俐莉栗狸离梨犁厘黎篱礼李里理鲤力历厉立吏丽利励沥例隶俐俪栎郦璃离粒笠',
  lian: '连链联怜帘莲涟脸上炼练恋敛脸廉镰', liang: '凉两亮良梁粮粱辆量晾谅踉', liao: '辽瞭撩僚嘹寥潦了料理廖镣',
  lie: '冽列劣烈猎裂咧', lin: '临林邻琳淋霖鳞麟凛廪懔吝赁蔺', ling: '岭陵灵凌铃陵聆菱零龄领岭令另伶泠翎',
  liu: '流鎏琉留刘瘤柳六陆溜碌', long: '龙笼聋隆窿拢垄弄', lou: '楼娄搂篓陋漏露骷',
  lu: '卢鲁陆鹿路露炉庐芦颅轳卢卤虏掳鲁陆录赂鹿禄碌路戮璐鹭绿', lv: '律绿旅履屡缕侣虑滤驴吕铝榈',
  luan: '乱峦孪挛鸾卵', lue: '略掠', lun: '伦轮沦仑论囵', luo: '落罗络洛骆逻锣箩骡螺裸荦',
  ma: '马吗麻玛码蚂骂抹摩', mai: '麦脉埋买迈卖劢', man: '漫满蔓馒瞒蛮曼慢漫谩鳗', mang: '茫忙盲氓莽蟒芒',
  mao: '贸毛矛茅锚卯铆茂冒贸帽貌猫髦', me: '么麽', mei: '梅枚媒煤霉每美镁妹昧媚眉嵋没', men: '门闷们扪焖',
  meng: '梦蒙盟檬朦猛锰孟懵氓', mi: '迷密弥秘米靡谜醚糜迷祢觅秘密幂蜜谧', mian: '冕面眠绵棉免勉娩冕缅腼',
  miao: '苗描瞄秒渺藐妙庙缪', mie: '灭蔑篾咩', min: '民民主皿抿闽悯敏泯旻', ming: '鸣明名茗铭鸣冥命明暝',
  miu: '谬缪', mo: '魔摩抹末沫茉陌莫寞漠磨蘑模膜摩擦墨默脉没', mou: '谋眸某牟', mu: '穆木牧幕墓暮慕睦目沐苜母牡亩姆拇',
  na: '纳拿哪那呐娜钠捺', nai: '乃奶奈耐氖鼐', nan: '南喃难男楠腩', nang: '囊囔曩', nao: '脑恼闹挠瑙淖',
  ne: '呢哪呐', nei: '内馁', nen: '嫩恁', neng: '能', ni: '尼泥匿妮霓拟你昵逆溺腻猊',
  nian: '年念捻辇碾廿黏', niang: '娘酿', niao: '鸟尿袅茑', nie: '捏涅聂啮镊镍孽蘖', nin: '您',
  ning: '凝宁拧柠狞泞佞', niu: '牛扭纽扣拗', nong: '浓农脓弄侬', nu: '怒奴努弩驽', nv: '女钕恧',
  nuan: '暖', nue: '虐疟', nuo: '诺挪懦糯傩', o: '哦喔噢', ou: '偶欧殴鸥呕偶藕怄区',
  pa: '爬帕怕琶趴啪葩', pai: '徘派排牌迫拍湃', pan: '盘畔潘攀盘磐判叛盼泮', pang: '旁庞膀磅螃彷滂',
  pao: '咆抛泡炮袍跑疱', pei: '沛陪培赔裴佩配辔', pen: '盆喷湓', peng: '棚蓬鹏澎彭膨捧碰砰烹朋',
  pi: '偏劈批披坯砒噼皮毗疲啤琵脾匹痞屁僻譬辟否', pian: '偏篇片骗翩便', piao: '漂飘瓢票朴剽缥',
  pie: '撇瞥苤', pin: '贫频品聘拼姘', ping: '平坪凭瓶萍屏乒评苹', po: '破坡泊颇婆迫魄粕朴繁',
  pou: '剖裒', pu: '铺瀑扑铺噗匍菩葡蒲朴圃埔浦普谱曝堡暴',
  qi: '栖泣奇祈齐其奇歧祈祇崎骑琪琦棋旗企岂启起气讫迄弃汽泣契砌器憩期七妻凄栖戚漆欺蹊',
  qia: '卡掐洽恰髂', qian: '前浅潜迁钎牵铅谦签愆钱钳乾潜黔浅遣谴欠芡嵌歉纤茜',
  qiang: '强墙蔷枪腔羌戕强抢襁呛', qiao: '桥峭敲锹橇乔侨翘桥憔瞧巧俏峭窍翘撬鞘雀',
  qie: '切且怯窃茄砌惬锲伽', qin: '侵亲钦侵衾琴秦禽勤擒寝沁钦',
  qing: '清青轻倾卿清蜻情晴氰顷请庆磬', qiong: '穹穷琼蛩茕', qiu: '丘秋邱球求泅酋逑虬蚯',
  qu: '区曲驱屈蛆躯趋取娶龋去趣戌渠瞿觑', quan: '圈泉全权诠泉拳痊蜷颧犬劝券醛',
  que: '缺炔瘸却雀确鹊榷推', qun: '群裙逡麇', ran: '然燃冉染髯', rang: '壤攘嚷让禳', rao: '饶扰绕娆',
  re: '热惹喏', ren: '人仁壬忍刃认任纫妊韧稔', reng: '扔仍', ri: '日驲',
  rong: '融荣容溶榕熔融戎绒茸冗', rou: '柔揉肉蹂糅', ru: '如入儒濡孺茹蠕辱乳汝辱褥洳',
  ruan: '软阮朊', rui: '瑞蕊锐芮睿蚋', run: '润闰', ruo: '若弱偌箬',
  sa: '萨撒洒飒卅脎', sai: '赛塞腮鳃思', san: '三散伞叁霰', sang: '桑嗓丧搡颡', sao: '扫嫂骚臊埽',
  se: '色瑟涩塞啬铯', sen: '森', seng: '僧', sha: '沙砂杀刹纱砂莎傻啥煞厦杉鲨',
  shai: '筛晒色', shan: '山闪扇杉删珊煽衫栅山闪陕汕扇善缮擅膳赡鳝单',
  shang: '商上伤汤尚赏晌裳熵', shao: '哨烧梢稍捎芍勺韶少邵绍哨潲鞘',
  she: '设社舍蛇舌折奢赊赦摄慑涉射麝拾', shen: '深神身伸呻绅娠砷深神沈审婶肾甚渗慎椹参莘',
  sheng: '生盛省升声胜笙甥圣盛剩乘牲', shi: '石时室市世始湿失师诗虱狮施湿十石时识实拾蚀食史矢使始驶屎士氏世仕市示式事侍势视试饰室恃拭是柿适逝释嗜誓噬似殖',
  shou: '受手守首寿受狩兽售授瘦收熟', shu: '属树书枢叔淑殊梳舒疏输蔬赎孰熟暑黍署鼠蜀薯曙术戍束述树竖恕庶数漱塾熟',
  shua: '刷耍唰', shuai: '衰摔甩帅率', shuan: '栓拴涮闩', shuang: '霜双爽孀泷',
  shui: '水谁睡税说', shun: '顺吮瞬舜', shuo: '烁说烁朔硕数槊',
  si: '斯死肆丝司私思斯撕嘶死巳四寺似伺祀食饲驷俟', song: '凇松嵩怂耸讼宋诵送颂',
  sou: '搜艘擞嗽叟嗖馊薮', su: '苏肃素速宿粟塑溯诉俗酥稣夙愫', suan: '蒜算酸狻',
  sui: '碎邃随绥髓岁祟遂碎隧穗尿', sun: '损笋孙荪隼', suo: '索锁所缩梭蓑唆琐索锁莎',
  ta: '塔踏他它她塌塔獭挞踏榻拓沓', tai: '台泰胎苔抬台态太汰泰钛肽',
  tan: '滩坛谈弹坦毯叹炭探贪摊瘫檀痰潭', tang: '堂汤唐糖塘膛螳倘躺淌趟烫帑',
  tao: '涛逃桃陶萄淘讨套韬饕', te: '特忒忑铽', teng: '腾疼藤誊滕',
  ti: '提体替梯踢啼提题蹄体屉剃涕惕替嚏醍', tian: '天田添甜填腆舔掭阗',
  tiao: '调条迢调挑跳眺粜龆', tie: '铁帖贴餮萜', ting: '庭停听烃廷亭庭停挺艇汀莛霆',
  tong: '同通痛铜童酮瞳统捅桶筒痛恸潼', tou: '透头投偷透露钭',
  tu: '土图途徒涂荼屠土吐兔突秃凸钍', tuan: '团湍疃图案', tui: '推颓腿退蜕褪忒',
  tun: '吞屯囤豚臀褪暾', tuo: '托拖脱驮陀驼鸵妥椭拓唾魄箨',
  wa: '洼瓦挖哇蛙娃瓦袜娲', wai: '外歪崴', wan: '湾挽万完玩顽丸烷碗挽晚婉惋宛腕蔓莞',
  wang: '王望亡网往枉妄忘旺王望惘魍', wei: '维围危威微薇为韦围违唯惟维伟伪尾纬委萎卫未位味畏胃尉谓喂慰魏蔚帷隈',
  wen: '温文闻纹蚊温和吻紊稳问瘟阌', weng: '翁嗡瓮蓊蕹', wo: '沃窝涡蜗我沃卧握斡倭幄',
  wu: '雾无屋巫诬钨无毋吾吴梧武五捂午舞伍侮坞戊物务误悟雾恶乌污呜巫屋恶兀机',
  xi: '息溪西希昔析矽锡牺悉惜烯硒西吸汐希昔析膝席习袭媳檄洗玺徙喜戏系细隙夕兮吸汐栖溪嬉熹羲',
  xia: '峡下夏虾匣狭暇辖霞下吓夏厦唬洽', xian: '现险县先仙掀纤暹闲贤弦咸涎娴衔嫌显险县现线限宪陷馅羡献腺霰鲜',
  xiang: '香相象向乡相香厢湘箱襄骧详祥翔享响饷想向巷项象像橡降',
  xiao: '晓啸小消宵逍萧硝销潇箫淆小晓孝肖哮效校笑啸削嚣骁',
  xie: '胁些歇蝎协邪胁挟谐携鞋写泄泻卸屑械谢懈蟹血叶契颉',
  xin: '信新心辛欣新薪馨芯信衅忻昕鑫', xing: '星行省兴刑行形邢醒幸杏性姓腥猩惺硎',
  xiong: '凶兄匈汹胸雄熊芎', xiu: '修休羞朽秀袖绣臭宿嗅咻岫',
  xu: '墟需虚嘘墟徐许诩栩叙恤畜勖绪续酗婿絮蓄煦戌蓿',
  xuan: '漩悬轩宣喧揎玄旋悬选癣绚眩炫萱暄', xue: '雪血学穴雪血削靴薛谑噱',
  xun: '巡寻旬巡驯询荀循训讯汛迅逊殉熏薰曛醺蕈',
  ya: '鸦崖压呀押鸦鸭牙芽蚜崖涯衙哑雅亚讶娅氩砑',
  yan: '岩焰炎沿盐严言岩沿炎研阎蜒颜奄衍掩眼演厌彦砚唁宴艳验谚堰焰雁燕咽烟淹焉阉延严妍芫闫阎阽',
  yang: '洋央殃秧鸯扬羊阳杨佯疡养仰氧痒样漾徉炀恙',
  yao: '曜要腰邀尧肴姚窑谣摇遥瑶杳咬舀药要耀钥侥夭妖幺约',
  ye: '夜叶野业爷耶揶也冶野业叶页夜液谒腋咽哗曳晔',
  yi: '遗宜易一伊衣医依仪夷宜怡移遗颐疑彝乙已以矣蚁倚椅义亿弋艺忆议亦屹异役抑译邑易绎诣疫益谊逸意溢毅翼臆翌翳艾尾食',
  yin: '隐银茵阴因音姻茵荫殷吟寅淫银引饮隐印胤堙湮狺',
  ying: '映营鹰应英莺婴瑛缨樱鹦迎盈莹萤营蝇赢颖影映硬萦滢蓥郢',
  yo: '哟唷', yong: '涌永拥佣庸雍臃永咏泳勇涌恿蛹踊用俑壅墉慵邕',
  you: '幽由邮犹油铀游友有酉又右幼佑诱釉优忧悠尤由猷宥祐呦',
  yu: '域屿余浴郁雨与予于孟余妤盂鱼俞娱渔隅逾愉瑜榆虞愚舆与宇屿羽雨语玉驭芋育郁狱浴预域欲谕遇御裕愈誉豫鹬吁蔚谷熨',
  yuan: '原远缘垣渊冤鸳元园员圆原援缘源猿辕远苑怨院愿媛瑗塬螈',
  yue: '跃月约曰约月岳钥悦阅跃越粤刖瀹钺',
  yun: '云陨匀云耘允陨孕运晕酝韵蕴芸昀氲恽',
  za: '杂砸咋匝扎咱', zai: '灾在栽哉灾宰载再在崽载体', zan: '赞暂攒簪昝趱錾',
  zang: '葬脏赃藏奘臧', zao: '燥早遭糟凿早枣蚤澡藻灶皂造噪燥躁唣',
  ze: '泽则择泽责啧帻笮赜作侧', zei: '贼', zen: '怎谮', zeng: '增憎曾赠缯甑',
  zha: '渣扎札轧闸铡眨栅榨乍诈炸查吒哳揸楂痄', zhai: '寨摘斋宅窄债寨侧祭择',
  zhan: '战站占沾毡粘詹瞻斩展盏崭辗占战栈站绽湛蘸颤',
  zhang: '瘴障张章彰漳璋樟涨掌丈仗帐杖胀账障瘴长幛嶂',
  zhao: '照朝沼招昭找沼召兆诏照罩肇爪着棹钊',
  zhe: '这者折哲蛰辙者锗蔗这浙着褶鹧柘',
  zhen: '镇震阵真针侦珍诊枕疹阵振赈震镇臻桢祯箴轸榛',
  zheng: '整正争征怔挣峥狰蒸整正证郑政症丁帧诤钲',
  zhi: '之地直至织只支汁芝枝知织肢脂蜘蛛执侄直值职植殖止只旨址纸指趾至志制帜治炙质峙挚秩致掷痔窒智滞置雉栀祉轵贽踯',
  zhong: '中钟重忠终钟盅衷肿种仲众重中忪螽舯踵',
  zhou: '舟洲周州洲诌粥轴肘帚咒宙昼皱骤帚繇酎',
  zhu: '诸珠主朱诛株珠诸猪蛛竹烛逐主拄煮嘱瞩住助注贮驻柱祝著蛀筑铸竺箸翥躅麈',
  zhua: '爪抓挝', zhuai: '拽转', zhuan: '转专砖传转撰篆啭馔',
  zhuang: '庄装壮状桩妆装壮状撞幢戆', zhui: '坠追椎锥坠缀赘惴骓缒',
  zhun: '准谆屯肫窀', zhuo: '卓捉桌灼茁浊酌啄着琢缴擢浞濯镯',
  zi: '兹子自资姿滋淄孜紫籽子字自渍恣眦姊耔笫赀趑觜鲻',
  zong: '总踪宗综棕踪鬃总纵粽偬枞腙', zou: '走奏揍邹诹陬鲰',
  zu: '族足租足卒族诅阻组祖蹴', zuan: '钻纂赚攥缵',
  zui: '最罪嘴醉最蕞觜', zun: '尊遵樽鳟撙', zuo: '座做作坐座左佐作做凿撮怍胙阼'
});

const SF_CHAR_TO_PINYIN = (() => {
  const map = new Map();
  for (const [syl, chars] of Object.entries(SF_PINYIN_BY_SYLLABLE)) {
    for (const ch of chars) {
      if (!map.has(ch)) map.set(ch, [syl]);
      else if (!map.get(ch).includes(syl)) map.get(ch).push(syl);
    }
  }
  return map;
})();

const SF_TONE_FOLD_MAP = Object.freeze({
  'ā': 'a', 'á': 'a', 'ǎ': 'a', 'à': 'a',
  'ē': 'e', 'é': 'e', 'ě': 'e', 'è': 'e',
  'ī': 'i', 'í': 'i', 'ǐ': 'i', 'ì': 'i',
  'ō': 'o', 'ó': 'o', 'ǒ': 'o', 'ò': 'o',
  'ū': 'u', 'ú': 'u', 'ǔ': 'u', 'ù': 'u',
  'ǖ': 'v', 'ǘ': 'v', 'ǚ': 'v', 'ǜ': 'v', 'ü': 'v'
});

function sfUnit_foldQuery(raw) {
  const s = String(raw || '').toLowerCase();
  let out = '';
  for (const ch of s) {
    if (SF_TONE_FOLD_MAP[ch]) out += SF_TONE_FOLD_MAP[ch];
    else if (!/[\s·\-_/,，、|｜()（）'"+]/.test(ch)) out += ch;
  }
  return out;
}

function sfUnit_buildPinyinTokens(rawText) {
  let working = String(rawText || '');
  if (!working) return '';
  for (const [phrase, py] of SF_POLYPHONE_PHRASES) {
    if (working.includes(phrase)) {
      working += ` ${py} ${py.replace(/\s+/g, '')} ${py.split(/\s+/).map(s => s[0]).join('')}`;
    }
  }
  const primaryFull = [];
  const primaryInit = [];
  const extraTokens = [];
  for (const ch of String(rawText || '')) {
    const syls = SF_CHAR_TO_PINYIN.get(ch);
    if (syls && syls.length) {
      primaryFull.push(syls[0]);
      primaryInit.push(syls[0][0]);
      if (syls.length > 1) {
        for (let i = 1; i < syls.length; i++) {
          extraTokens.push(syls[i]);
        }
      }
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      const lc = ch.toLowerCase();
      primaryFull.push(lc);
      primaryInit.push(lc);
    }
  }
  const fullJoined = primaryFull.join('');
  const fullU = fullJoined.replace(/v/g, 'u');
  const initJoined = primaryInit.join('');
  return `${fullJoined} ${fullU} ${initJoined} ${extraTokens.join(' ')}`;
}

function sfUnit_buildOptionSearchHaystack(opt) {
  const rawBase = `${opt.value || ''} ${opt.label || ''} ${opt.group || ''} ${opt.regionId || ''} ${opt.searchText || ''}`;
  const py = sfUnit_buildPinyinTokens(rawBase);
  const combined = `${rawBase.toLowerCase()} ${py}`;
  return `${combined} ${sfUnit_foldQuery(combined)}`;
}

function sfUnit_getByPath(obj, path) {
  if (!obj || !path) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, path)) return obj[path];
  const parts = String(path).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

function sfUnit_setByPath(obj, path, value) {
  if (!obj || !path) return;
  if (Object.prototype.hasOwnProperty.call(obj, path)) {
    obj[path] = value;
    return;
  }
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function sfUnit_hasByPath(obj, path) {
  if (!obj || !path) return false;
  if (Object.prototype.hasOwnProperty.call(obj, path)) return true;
  const parts = String(path).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) return false;
    cur = cur[p];
  }
  return true;
}

function sfUnit_flattenLeafFields(schemaFields, out = []) {
  if (!Array.isArray(schemaFields)) return out;
  for (const f of schemaFields) {
    if (!f) continue;
    const t = String(f.type || 'text').toLowerCase();
    if (t === 'grid' || t === 'details-group' || t === 'rule-box') {
      sfUnit_flattenLeafFields(f.fields || [], out);
    } else {
      out.push(f);
    }
  }
  return out;
}

function sfUnit_normOptions(options) {
  const rawList = typeof options === 'function' ? options() : options;
  if (!Array.isArray(rawList)) return [];
  return rawList.map(opt => {
    if (opt && typeof opt === 'object' && !Array.isArray(opt)) {
      const val = opt.value != null ? String(opt.value) : String(opt.id != null ? opt.id : '');
      const lbl = String(opt.label != null ? opt.label : (opt.name != null ? opt.name : val));
      return {
        value: val,
        label: lbl,
        group: opt.group != null && opt.group !== '' ? String(opt.group) : undefined,
        regionId: opt.regionId != null && opt.regionId !== '' ? String(opt.regionId) : undefined,
        searchText: opt.searchText != null ? String(opt.searchText) : ''
      };
    }
    if (Array.isArray(opt)) {
      const val = String(opt[0] != null ? opt[0] : '');
      const lbl = String(opt[1] != null ? opt[1] : opt[0] || '');
      const regionId = opt[2] != null && opt[2] !== '' ? String(opt[2]) : undefined;
      let group;
      if (regionId && typeof getEffectiveGeo === 'function') {
        try {
          const geo = getEffectiveGeo();
          group = geo && geo.regionById && geo.regionById[regionId] ? geo.regionById[regionId].shortName : undefined;
        } catch (e) { /* ignore */ }
      }
      return { value: val, label: lbl, group, regionId, searchText: '' };
    }
    const s = String(opt != null ? opt : '');
    return { value: s, label: s, group: undefined, regionId: undefined, searchText: '' };
  });
}

function sfUnit_normArray(val) {
  if (Array.isArray(val)) return val.map(v => String(v)).filter(Boolean);
  if (typeof val === 'string' && val.trim()) {
    return val.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

function sfUnit_normRangePair(val, field) {
  if (Array.isArray(val) && val.length >= 2) {
    return [val[0] === '' || val[0] == null ? '' : Number(val[0]), val[1] === '' || val[1] == null ? '' : Number(val[1])];
  }
  if (val && typeof val === 'object') {
    const lo = val.min != null ? Number(val.min) : (field && field.min != null ? Number(field.min) : '');
    const hi = val.max != null ? Number(val.max) : (field && field.max != null ? Number(field.max) : '');
    return [lo, hi];
  }
  const defMin = field && field.min != null ? Number(field.min) : 0;
  const defMax = field && field.max != null ? Number(field.max) : 100;
  return [defMin, defMax];
}

function sfUnit_setChipState(btn, isOn) {
  if (!btn) return;
  const isWarn = (btn.classList && btn.classList.contains('aw-chip--warn'))
    || (typeof btn.getAttribute === 'function' && btn.getAttribute('data-aw-sf-unresolved') === '1');
  const cls = isOn
    ? (isWarn ? 'aw-chip aw-chip--on aw-chip--warn' : 'aw-chip aw-chip--on')
    : (isWarn ? 'aw-chip aw-chip--warn' : 'aw-chip');
  btn.className = cls;
  if (typeof btn.setAttribute === 'function') {
    btn.setAttribute('class', cls);
    btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
  }
}

function sfUnit_resolveLegacySubRegionStatus(rawIds, optById, field) {
  let geo = (field && field.effectiveGeo) || null;
  if (!geo && typeof getEffectiveGeo === 'function') {
    try { geo = getEffectiveGeo(); } catch (e) { geo = null; }
  }
  const redirects = (geo && geo.subRegionRedirects) || {};
  const subTerms = (geo && geo.subTerms) || {};
  const effectiveSelected = new Set();
  const migratedNotes = [];
  const unresolvedItems = [];

  for (const rawId of rawIds) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    if (optById.has(id)) {
      effectiveSelected.add(id);
      continue;
    }
    const redirectedId = redirects[id];
    if (redirectedId && optById.has(redirectedId)) {
      effectiveSelected.add(redirectedId);
      const oldName = (Array.isArray(subTerms[id]) && subTerms[id][0]) || id;
      const targetOpt = optById.get(redirectedId);
      migratedNotes.push({
        fromId: id,
        fromName: oldName,
        toId: redirectedId,
        toLabel: targetOpt ? targetOpt.label : redirectedId
      });
      continue;
    }
    const oldName = (Array.isArray(subTerms[id]) && subTerms[id][0]) || id;
    unresolvedItems.push({
      id,
      label: oldName !== id ? `${oldName} (${id})` : id
    });
  }
  return { effectiveSelected, migratedNotes, unresolvedItems };
}

function sfUnit_renderMultiselectControl(field, key, label, opts, rawVal) {
  const rawArr = sfUnit_normArray(rawVal);
  const optById = new Map(opts.map(o => [o.value, o]));
  const hasGroup = opts.some(o => Boolean(o.group));
  const useEnhanced = Boolean(field.enhancedGroupSearch || hasGroup || opts.length > 16);

  if (!useEnhanced) {
    const selectedSet = new Set(rawArr);
    const chipsHtml = opts.map(o => {
      const active = selectedSet.has(o.value);
      const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-chip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr}>${esc(o.label)}</button>`;
    }).join('');
    return `<div class="aw-sf-chips aw-chip-row" data-aw-sf-chips="${esc(key)}" data-aw-sf-enhanced="0">${chipsHtml}</div>`;
  }

  const { effectiveSelected, migratedNotes, unresolvedItems } = sfUnit_resolveLegacySubRegionStatus(rawArr, optById, field);

  // Group options preserving encounter order
  const groups = [];
  const groupMap = new Map();
  for (const o of opts) {
    const gName = o.group || '全部';
    if (!groupMap.has(gName)) {
      const bucket = { name: gName, regionId: o.regionId || '', items: [] };
      groupMap.set(gName, bucket);
      groups.push(bucket);
    }
    groupMap.get(gName).items.push(o);
  }

  const migratedHtml = migratedNotes.map(m =>
    `<span class="aw-tag-pill aw-tag-pill--warn" data-aw-sf-migrated="${esc(m.fromId)}" data-aw-sf-migrated-to="${esc(m.toId)}">已迁移：${esc(m.fromName)} → ${esc(m.toLabel)}</span>`
  ).join('');

  const unresolvedHtml = unresolvedItems.map(u => {
    const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(u.id)}"` : '';
    return `<button type="button" class="aw-chip aw-chip--on aw-chip--warn" data-aw-sf-chip="${esc(key)}" data-aw-sf-val="${esc(u.id)}" data-aw-sf-unresolved="1" aria-pressed="true" title="该子区在当前有效地理中已移除且无承接子区；点击可从草稿移除"${cAttr}>已移除：${esc(u.label)} ×</button>`;
  }).join('');

  const legacyBannerHtml = (migratedHtml || unresolvedHtml)
    ? `<div class="aw-sf-legacy-bar aw-chip-row" data-aw-sf-legacy="${esc(key)}" style="margin-bottom:5px;padding:4px 6px;border-radius:6px;background:rgba(217,119,6,0.08);border:1px dashed rgba(217,119,6,0.38)">${migratedHtml}${unresolvedHtml}</div>`
    : '';

  const groupsHtml = groups.map(g => {
    const selCount = g.items.filter(it => effectiveSelected.has(it.value)).length;
    const chipsHtml = g.items.map(o => {
      const active = effectiveSelected.has(o.value);
      const haystack = sfUnit_buildOptionSearchHaystack(o);
      const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-chip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" data-aw-sf-group-item="${esc(g.name)}" data-aw-sf-search="${esc(haystack)}" data-aw-sf-hidden="0" aria-pressed="${active ? 'true' : 'false'}"${cAttr}>${esc(o.label)}</button>`;
    }).join('');
    return `<details class="aw-sf-group" data-aw-sf-group="${esc(key)}" data-aw-sf-group-name="${esc(g.name)}" open style="border:1px solid rgba(139,115,85,0.22);border-radius:6px;padding:4px 6px;margin-bottom:4px">
      <summary class="aw-sf-group-head" style="display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;font-size:11px;font-weight:700">
        <span>${esc(g.name)} <span class="aw-note-muted" data-aw-sf-group-count="${esc(g.name)}">(${selCount}/${g.items.length})</span></span>
        <span class="aw-chip-row" style="gap:4px">
          <button type="button" class="aw-chip" data-aw-sf-group-all="${esc(key)}" data-aw-sf-group-target="${esc(g.name)}" title="全选本组当前可见子区">全选本组</button>
          <button type="button" class="aw-chip" data-aw-sf-group-clear="${esc(key)}" data-aw-sf-group-target="${esc(g.name)}" title="清空本组当前可见子区">清空本组</button>
        </span>
      </summary>
      <div class="aw-sf-chips aw-chip-row" style="margin-top:5px">${chipsHtml}</div>
    </details>`;
  }).join('');

  return `<div class="aw-sf-grouped-select" data-aw-sf-chips="${esc(key)}" data-aw-sf-enhanced="1">
    <div class="aw-sf-search-bar" style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:5px">
      <input type="search" class="aw-dev-inp aw-sf-search-inp" data-aw-sf-search-inp="${esc(key)}" placeholder="搜索汉字 / 拼音(如 baigang、bg) / ID / 别名…" aria-label="${esc(label)}搜索过滤" aria-describedby="aw-sf-search-note-${esc(key)}" style="flex:1;min-width:150px">
      <button type="button" class="aw-chip" data-aw-sf-search-clear="${esc(key)}">× 清空过滤</button>
    </div>
    <div id="aw-sf-search-note-${esc(key)}" class="aw-note-muted" data-aw-sf-search-note="${esc(key)}" aria-live="polite" style="font-size:10px;margin-bottom:4px">过滤仅改变当前视图，不会移除隐藏的已选项；组内全选/清空仅作用于当前可见项</div>
    ${legacyBannerHtml}
    <div class="aw-sf-groups-wrap" data-aw-sf-groups-wrap="${esc(key)}" style="max-height:220px;overflow-y:auto">${groupsHtml}</div>
  </div>`;
}

function sfUnit_isGatedRangeType(type) {
  return type === 'gated-range-group';
}

function sfUnit_isKvType(type) {
  return type === 'kv-lines' || type === 'kv-list';
}

function sfUnit_gatedRangeItems(field) {
  const items = Array.isArray(field && field.items) && field.items.length
    ? field.items
    : (field && field.minKey && field.maxKey ? [field] : []);
  return items.map((item, idx) => ({ ...item, key: String(item.key || `${field.key || 'range'}_${idx}`) }));
}

function sfUnit_rangeValue(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function sfUnit_formatGateLabel(field, item, values, enabledCount) {
  const g = {
    enabled: item.flagKey ? Boolean(sfUnit_getByPath(values, item.flagKey)) : true,
    min: sfUnit_getByPath(values, item.minKey),
    max: sfUnit_getByPath(values, item.maxKey)
  };
  if (typeof item.formatLabel === 'function') return String(item.formatLabel(g, values, enabledCount) || item.label || item.key);
  const unit = item.unit || '';
  return g.enabled
    ? `${item.label || item.key} [${g.min}${unit}–${g.max}${unit}]`
    : `${item.label || item.key} ${enabledCount > 0 ? '[不限]' : '[随默认]'}`;
}

function sfUnit_renderField(field, values) {
  if (!field) return '';
  const type = String(field.type || 'text').toLowerCase();

  if (sfUnit_isGatedRangeType(type)) {
    const items = sfUnit_gatedRangeItems(field);
    const enabledCount = items.filter(item => !item.flagKey || sfUnit_getByPath(values, item.flagKey)).length;
    const rowsHtml = items.map(item => {
      const defMin = item.min != null ? Number(item.min) : 0;
      const defMax = item.max != null ? Number(item.max) : 100;
      const min = sfUnit_rangeValue(sfUnit_getByPath(values, item.minKey), defMin, defMin, defMax);
      const max = sfUnit_rangeValue(sfUnit_getByPath(values, item.maxKey), defMax, defMin, defMax);
      const enabled = !item.flagKey || Boolean(sfUnit_getByPath(values, item.flagKey));
      const unit = item.unit || '';
      const extra = field.extraAttrs ? ` ${field.extraAttrs}` : '';
      const rowExtra = item.rowAttrs ? ` ${item.rowAttrs}` : '';
      const minExtra = item.minAttrs ? ` ${item.minAttrs}` : '';
      const maxExtra = item.maxAttrs ? ` ${item.maxAttrs}` : '';
      const numMinExtra = item.numMinAttrs ? ` ${item.numMinAttrs}` : '';
      const numMaxExtra = item.numMaxAttrs ? ` ${item.numMaxAttrs}` : '';
      const flagExtra = item.flagAttrs ? ` ${item.flagAttrs}` : '';
      const label = sfUnit_formatGateLabel(field, item, values, enabledCount);
      const labelCell = item.flagKey
        ? `<label class="aw-dev-gate-chk"><input type="checkbox" data-aw-sf-grflag="${esc(item.key)}"${enabled ? ' checked' : ''}${flagExtra}><span data-aw-sf-grlbl="${esc(item.key)}"${item.labelAttrs ? ` ${item.labelAttrs}` : ''}>${esc(label)}</span></label>`
        : `<span data-aw-sf-grlbl="${esc(item.key)}"${item.labelAttrs ? ` ${item.labelAttrs}` : ''}>${esc(label)}</span>`;
      const numberMin = item.showNumberInputs === false ? '' : `<input type="number" class="aw-dev-range-num" min="${defMin}" max="${item.minInputMax != null ? esc(item.minInputMax) : defMax}" value="${min}" data-aw-sf-grnum-min="${esc(item.key)}"${numMinExtra}>`;
      const numberMax = item.showNumberInputs === false ? '' : `<input type="number" class="aw-dev-range-num" min="${item.maxInputMin != null ? esc(item.maxInputMin) : defMin}" max="${defMax}" value="${max}" data-aw-sf-grnum-max="${esc(item.key)}"${numMaxExtra}>`;
      return `<div class="aw-dev-range-row${item.phenologyRow ? ' aw-dev-range-row--pheno' : ''}${enabled ? '' : ' is-disabled'}" data-aw-sf-gr-row="${esc(item.key)}"${rowExtra}${extra}>
        ${labelCell}
        ${numberMin}
        <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${min}" data-aw-sf-grmin="${esc(item.key)}"${minExtra}>
        <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${max}" data-aw-sf-grmax="${esc(item.key)}"${maxExtra}>
        ${numberMax}
      </div>`;
    }).join('');
    return `<div class="${esc(field.rowClass || 'aw-dev-range-grid')}" data-aw-sf-gr-group="${esc(field.key || '')}">${rowsHtml}</div>`;
  }

  if (type === 'grid') {
    const cols = field.columns || `repeat(${(field.fields || []).length || 2}, 1fr)`;
    const inner = (field.fields || []).map(sub => sfUnit_renderField(sub, values)).join('');
    return `<div style="display:grid;grid-template-columns:${esc(cols)};gap:6px">${inner}</div>`;
  }

  if (type === 'details-group' || type === 'rule-box') {
    const inner = (field.fields || []).map(sub => sfUnit_renderField(sub, values)).join('');
    const bodyCls = field.bodyClass ? ` ${esc(field.bodyClass)}` : '';
    if (type === 'rule-box' || field.collapsible === false) {
      return `<div class="aw-dev-rule-box">
        ${field.summary ? `<div class="aw-sec-label">${esc(field.summary)}</div>` : ''}
        <div class="${bodyCls ? bodyCls.trim() : 'aw-dev-rule-body'}">${inner}</div>
      </div>`;
    }
    return `<details class="aw-dev-rule-box"${field.open ? ' open' : ''}>
      <summary>${esc(field.summary || field.label || '')}</summary>
      <div class="aw-dev-rule-body${bodyCls}">${inner}</div>
    </details>`;
  }

  if (type === 'checkbox-group') {
    const items = Array.isArray(field.items) ? field.items : [];
    const boxesHtml = items.map(it => {
      const checked = Boolean(sfUnit_getByPath(values, it.key));
      const extra = it.extraAttrs ? ` ${it.extraAttrs}` : '';
      return `<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" data-aw-sf-chkitem="${esc(it.key)}"${checked ? ' checked' : ''}${extra}> ${esc(it.label || it.key)}</label>`;
    }).join('');
    return `<div class="aw-chip-row" style="margin-top:4px;gap:10px">${boxesHtml}</div>`;
  }

  if (type === 'slider-range') {
    const lo = Number(sfUnit_getByPath(values, field.minKey));
    const hi = Number(sfUnit_getByPath(values, field.maxKey));
    const defMin = field.min != null ? Number(field.min) : 0;
    const defMax = field.max != null ? Number(field.max) : 100;
    const vMin = Number.isFinite(lo) ? lo : defMin;
    const vMax = Number.isFinite(hi) ? hi : defMax;
    const unit = field.unit || '';
    const minExtra = field.minAttrs ? ` ${field.minAttrs}` : '';
    const maxExtra = field.maxAttrs ? ` ${field.maxAttrs}` : '';
    const rangeKey = String(field.key || `${field.minKey}_${field.maxKey}`);
    let labelCell = `<span data-aw-sf-srlbl="${esc(rangeKey)}">${esc(field.label)} [${vMin}${esc(unit)}–${vMax}${esc(unit)}]</span>`;
    if (field.flagKey) {
      const flagOn = Boolean(sfUnit_getByPath(values, field.flagKey));
      const flagExtra = field.flagAttrs ? ` ${field.flagAttrs}` : '';
      labelCell = `<label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;cursor:pointer">
        <input type="checkbox" data-aw-sf-srflag="${esc(rangeKey)}"${flagOn ? ' checked' : ''}${flagExtra}>
        <span data-aw-sf-srlbl="${esc(rangeKey)}">${esc(field.label)} [${vMin}${esc(unit)}–${vMax}${esc(unit)}]</span>
      </label>`;
    }
    return `<div class="aw-dev-range-row" data-aw-sf-sr="${esc(rangeKey)}">
      ${labelCell}
      <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${vMin}" data-aw-sf-srmin="${esc(rangeKey)}"${minExtra}>
      <input type="range" class="aw-slider" min="${defMin}" max="${defMax}" value="${vMax}" data-aw-sf-srmax="${esc(rangeKey)}"${maxExtra}>
    </div>`;
  }

  if (!field.key) return '';
  const key = String(field.key);
  const label = String(field.label || key);
  const rawVal = sfUnit_hasByPath(values, key) ? sfUnit_getByPath(values, key) : field.default;
  const reqMark = field.required ? '<span class="aw-sf-req" aria-hidden="true">*</span>' : '';
  const hintHtml = field.hint || field.description
    ? `<div class="aw-note-muted aw-sf-hint">${esc(field.hint || field.description)}</div>`
    : '';
  const phAttr = field.placeholder ? ` placeholder="${esc(field.placeholder)}"` : '';
  const reqAttr = field.required ? ' required' : '';
  const minAttr = field.min != null ? ` min="${esc(field.min)}"` : '';
  const maxAttr = field.max != null ? ` max="${esc(field.max)}"` : '';
  const stepAttr = field.step != null ? ` step="${esc(field.step)}"` : '';
  const extraAttrs = field.extraAttrs ? ` ${field.extraAttrs}` : '';
  const rowCls = field.rowClass || 'aw-sf-row';

  if (type === 'toggle' || type === 'boolean') {
    const checked = Boolean(rawVal);
    return `<div class="${esc(rowCls)} aw-sf-row--toggle" data-aw-sf-row="${esc(key)}">
      <label class="aw-dev-check"><input type="checkbox" data-aw-sf-field="${esc(key)}"${checked ? ' checked' : ''}${extraAttrs}/> ${esc(label)}${reqMark}</label>
      ${hintHtml}
    </div>`;
  }

  if (sfUnit_isKvType(type)) {
    const rows = Array.isArray(rawVal) ? rawVal : [];
    const addAttrs = field.addAttrs ? ` ${field.addAttrs}` : '';
    const rowsHtml = rows.map((item, idx) => {
      const nm = (item && item.name) || '';
      const ds = (item && item.desc) || '';
      const nmExtra = field.nameAttrPrefix ? ` ${field.nameAttrPrefix}="${idx}"` : '';
      const dsExtra = field.descAttrPrefix ? ` ${field.descAttrPrefix}="${idx}"` : '';
      const delExtra = field.delAttrPrefix ? ` ${field.delAttrPrefix}="${idx}"` : '';
      return `<div class="aw-dev-kv-row">
        <input type="text" class="aw-dev-inp" placeholder="${esc(field.namePlaceholder || '名称')}" value="${esc(nm)}" data-aw-sf-kv-name="${esc(key)}" data-aw-sf-kv-idx="${idx}"${nmExtra}>
        <input type="text" class="aw-dev-inp" placeholder="${esc(field.descPlaceholder || '描述')}" value="${esc(ds)}" data-aw-sf-kv-desc="${esc(key)}" data-aw-sf-kv-idx="${idx}"${dsExtra}>
        <button type="button" class="aw-chip" data-aw-sf-kv-del="${esc(key)}" data-aw-sf-kv-idx="${idx}"${delExtra}>✕</button>
      </div>`;
    }).join('');
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label style="display:flex;justify-content:space-between;align-items:center"><span>${esc(label)}${reqMark}</span><button type="button" class="aw-chip" data-aw-sf-kv-add="${esc(key)}"${addAttrs}>${esc(field.addLabel || '+ 新增')}</button></label>
      ${rowsHtml}
      ${hintHtml}
    </div>`;
  }

  if (type === 'region-select') {
    const opts = sfUnit_normOptions(field.options);
    const allOn = field.allKey ? Boolean(sfUnit_getByPath(values, field.allKey)) : false;
    const selectedSet = new Set(sfUnit_normArray(rawVal));
    const allBtnHtml = field.allKey
      ? `<button type="button" class="aw-chip${allOn ? ' aw-chip--on' : ''}" data-aw-sf-regall="${esc(key)}" aria-pressed="${allOn ? 'true' : 'false'}"${field.allAttrs ? ` ${field.allAttrs}` : ''}>${esc(field.allLabel || AUTHORING_ALL_REGIONS_LABEL)}</button>`
      : '';
    const chipsHtml = opts.map(o => {
      const active = !allOn && selectedSet.has(o.value);
      const cAttr1 = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      const cAttr2 = field.extraChipAttr ? ` ${field.extraChipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-regchip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr1}${cAttr2}>${esc(o.label)}</button>`;
    }).join('');
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label>${esc(label)}${reqMark}</label>
      <div class="aw-chip-row">${allBtnHtml}${chipsHtml}</div>
      ${hintHtml}
    </div>`;
  }

  if (type === 'chip-select') {
    const opts = sfUnit_normOptions(field.options);
    const cur = rawVal != null ? String(rawVal) : '';
    const chipsHtml = opts.map(o => {
      const active = o.value === cur;
      const cAttr = field.chipAttr ? ` ${field.chipAttr}="${esc(o.value)}"` : '';
      return `<button type="button" class="aw-chip${active ? ' aw-chip--on' : ''}" data-aw-sf-onechip="${esc(key)}" data-aw-sf-val="${esc(o.value)}" aria-pressed="${active ? 'true' : 'false'}"${cAttr}>${esc(o.label)}</button>`;
    }).join('');
    if (field.bareChips) {
      return `<div class="aw-chip-row"${field.rowStyle ? ` style="${esc(field.rowStyle)}"` : ''}>${chipsHtml}</div>`;
    }
    return `<div class="aw-dev-row" data-aw-sf-row="${esc(key)}">
      <label>${esc(label)}${reqMark}</label>
      <div class="aw-chip-row">${chipsHtml}</div>
      ${hintHtml}
    </div>`;
  }

  let controlHtml = '';
  if (type === 'textarea') {
    const rows = Number.isFinite(Number(field.rows)) ? Math.max(1, Number(field.rows)) : 2;
    const styleAttr = field.controlStyle ? ` style="${esc(field.controlStyle)}"` : '';
    controlHtml = `<textarea class="${esc(field.controlClass || 'aw-dev-textarea')}" data-aw-sf-field="${esc(key)}" rows="${rows}"${styleAttr}${phAttr}${reqAttr}${extraAttrs}>${esc(rawVal != null ? String(rawVal) : '')}</textarea>`;
  } else if (type === 'number' || type === 'numeric-string') {
    const numStr = rawVal != null && rawVal !== '' && Number.isFinite(Number(rawVal)) ? String(rawVal) : '';
    controlHtml = `<input type="number" class="${esc(field.controlClass || 'aw-dev-input')}" data-aw-sf-field="${esc(key)}" value="${esc(numStr)}"${minAttr}${maxAttr}${stepAttr}${phAttr}${reqAttr}${extraAttrs}/>`;
  } else if (type === 'select') {
    const opts = sfUnit_normOptions(field.options);
    const cur = rawVal != null ? String(rawVal) : '';
    const optsHtml = opts.map(o =>
      `<option value="${esc(o.value)}"${o.value === cur ? ' selected' : ''}>${esc(o.label)}</option>`
    ).join('');
    controlHtml = `<select class="${esc(field.controlClass || 'aw-dev-select')}" data-aw-sf-field="${esc(key)}"${reqAttr}${extraAttrs}>${optsHtml}</select>`;
  } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags' || type === 'enum-multi') {
    const opts = sfUnit_normOptions(field.options);
    if (opts.length) {
      controlHtml = sfUnit_renderMultiselectControl(field, key, label, opts, rawVal);
    } else {
      const selectedSet = new Set(sfUnit_normArray(rawVal));
      controlHtml = `<input type="text" class="aw-dev-input" data-aw-sf-field="${esc(key)}" data-aw-sf-tags="1" value="${esc(Array.from(selectedSet).join(', '))}"${phAttr || ' placeholder="以逗号分隔多个标签"'}${reqAttr}${extraAttrs}/>`;
    }
  } else if (type === 'range-pair') {
    const [lo, hi] = sfUnit_normRangePair(rawVal, field);
    controlHtml = `<div class="aw-sf-range-pair" data-aw-sf-range="${esc(key)}">
      <input type="number" class="aw-dev-input" data-aw-sf-range-min="${esc(key)}" value="${esc(lo === '' ? '' : String(lo))}"${minAttr}${maxAttr}${stepAttr} aria-label="${esc(label)} 最小值"/>
      <span class="aw-sf-range-sep">~</span>
      <input type="number" class="aw-dev-input" data-aw-sf-range-max="${esc(key)}" value="${esc(hi === '' ? '' : String(hi))}"${minAttr}${maxAttr}${stepAttr} aria-label="${esc(label)} 最大值"/>
    </div>`;
  } else {
    const urlAttr = type === 'image-url' ? ' data-aw-sf-kind="image-url"' : '';
    controlHtml = `<input type="text" class="${esc(field.controlClass || 'aw-dev-input')}" data-aw-sf-field="${esc(key)}"${urlAttr} value="${esc(rawVal != null ? String(rawVal) : '')}"${phAttr}${reqAttr}${extraAttrs}/>`;
  }

  return `<div class="${esc(rowCls)}" data-aw-sf-row="${esc(key)}">
    ${field.hideLabel ? '' : `<label class="aw-sf-label">${esc(label)}${reqMark}</label>`}
    ${controlHtml}
    ${hintHtml}
  </div>`;
}

function renderSchemaFormHtml(schemaFields, values = {}, opts = {}) {
  const fields = Array.isArray(schemaFields) ? schemaFields.filter(Boolean) : [];
  const vals = values && typeof values === 'object' ? values : {};
  const extraClass = opts && opts.className ? ` ${esc(opts.className)}` : '';
  const extraAttrs = opts && opts.attrs ? ` ${opts.attrs}` : '';
  const inner = fields.length
    ? fields.map(f => sfUnit_renderField(f, vals)).join('')
    : `<div class="aw-note-muted">${esc((opts && opts.emptyText) || '暂无可编辑字段。')}</div>`;
  return `<div class="aw-schema-form${extraClass}" data-aw-schema-form="1"${extraAttrs}>${inner}</div>`;
}

function sfUnit_findFieldEl(containerEl, field, primaryAttr = 'data-aw-sf-field') {
  if (!containerEl || typeof containerEl.querySelector !== 'function' || !field) return null;
  if (field.key) {
    const primary = containerEl.querySelector(`[${primaryAttr}="${field.key}"]`);
    if (primary) return primary;
  }
  if (field.extraAttrs) {
    const re = /\b(data-aw-[a-z0-9-]+)="([^"]+)"/gi;
    let m;
    while ((m = re.exec(field.extraAttrs)) !== null) {
      const found = containerEl.querySelector(`[${m[1]}="${m[2]}"]`);
      if (found) return found;
    }
  }
  return null;
}

function extractSchemaFormValues(containerEl, schemaFields, baseValues = {}, activeEl = null) {
  const out = Object.assign({}, baseValues && typeof baseValues === 'object' ? baseValues : {});
  const fields = sfUnit_flattenLeafFields(schemaFields);
  if (!containerEl || typeof containerEl.querySelector !== 'function') return out;

  for (const field of fields) {
    const type = String(field.type || 'text').toLowerCase();
    if (type === 'checkbox-group') {
      (field.items || []).forEach(it => {
        const cb = sfUnit_findFieldEl(containerEl, it, 'data-aw-sf-chkitem');
        if (cb) sfUnit_setByPath(out, it.key, Boolean(cb.checked));
      });
      continue;
    }
    if (!field.key) continue;
    const key = String(field.key);

    if (sfUnit_isGatedRangeType(type)) {
      const items = sfUnit_gatedRangeItems(field);
      const enabledCount = items.filter(item => !item.flagKey || sfUnit_getByPath(out, item.flagKey)).length;
      for (const item of items) {
        const defMin = item.min != null ? Number(item.min) : 0;
        const defMax = item.max != null ? Number(item.max) : 100;
        const activeMinAttr = activeEl && item.key === (activeEl.getAttribute('data-aw-sf-grmin') || activeEl.getAttribute('data-aw-sf-grnum-min'));
        const activeMaxAttr = activeEl && item.key === (activeEl.getAttribute('data-aw-sf-grmax') || activeEl.getAttribute('data-aw-sf-grnum-max'));
        const minNumber = containerEl.querySelector(`[data-aw-sf-grnum-min="${item.key}"]`);
        const minRange = containerEl.querySelector(`[data-aw-sf-grmin="${item.key}"]`);
        const maxNumber = containerEl.querySelector(`[data-aw-sf-grnum-max="${item.key}"]`);
        const maxRange = containerEl.querySelector(`[data-aw-sf-grmax="${item.key}"]`);
        const pickControl = (numberEl, rangeEl, isActive, path) => {
          if (isActive) return activeEl;
          const base = sfUnit_getByPath(baseValues, path);
          const numberChanged = numberEl && Number(numberEl.value) !== Number(base);
          const rangeChanged = rangeEl && Number(rangeEl.value) !== Number(base);
          return numberChanged && !rangeChanged ? numberEl : (rangeChanged ? rangeEl : (numberEl || rangeEl));
        };
        const minEl = pickControl(minNumber, minRange, activeMinAttr, item.minKey);
        const maxEl = pickControl(maxNumber, maxRange, activeMaxAttr, item.maxKey);
        const flagEl = item.flagKey ? containerEl.querySelector(`[data-aw-sf-grflag="${item.key}"]`) : null;
        if (flagEl) sfUnit_setByPath(out, item.flagKey, Boolean(flagEl.checked));
        const enabled = !item.flagKey || Boolean(sfUnit_getByPath(out, item.flagKey));
        let lo = minEl ? sfUnit_rangeValue(minEl.value, sfUnit_getByPath(out, item.minKey), defMin, item.minInputMax != null ? Number(item.minInputMax) : defMax) : sfUnit_getByPath(out, item.minKey);
        let hi = maxEl ? sfUnit_rangeValue(maxEl.value, sfUnit_getByPath(out, item.maxKey), item.maxInputMin != null ? Number(item.maxInputMin) : defMin, defMax) : sfUnit_getByPath(out, item.maxKey);
        if (Number(lo) > Number(hi)) {
          if (activeEl === minEl) hi = lo;
          else lo = hi;
        }
        sfUnit_setByPath(out, item.minKey, lo);
        sfUnit_setByPath(out, item.maxKey, hi);
        if (maxEl && maxEl === activeEl && sfUnit_hasByPath(out, item.explicitMaxKey || '')) {
          sfUnit_setByPath(out, item.explicitMaxKey || '', false);
        }
        void enabled;
      }
      continue;
    }
    if (sfUnit_isKvType(type)) {
      const prevRows = sfUnit_getByPath(out, key);
      const rows = Array.isArray(prevRows) ? prevRows : [];
      const names = containerEl.querySelectorAll(`[data-aw-sf-kv-name="${key}"]`);
      const descs = containerEl.querySelectorAll(`[data-aw-sf-kv-desc="${key}"]`);
      const delButtons = containerEl.querySelectorAll(`[data-aw-sf-kv-del="${key}"]`);
      if (names.length || descs.length || delButtons.length) {
        const nextRows = rows.map(row => ({ ...(row && typeof row === 'object' ? row : {}) }));
        names.forEach(inp => {
          const idx = Number(inp.getAttribute('data-aw-sf-kv-idx'));
          if (nextRows[idx]) nextRows[idx].name = inp.value || '';
        });
        descs.forEach(inp => {
          const idx = Number(inp.getAttribute('data-aw-sf-kv-idx'));
          if (nextRows[idx]) nextRows[idx].desc = inp.value || '';
        });
        const deleted = (activeEl && activeEl.getAttribute('data-aw-sf-kv-del') === key ? [activeEl] : [])
          .map(btn => Number(btn.getAttribute('data-aw-sf-kv-idx')))
          .filter(idx => idx >= 0 && idx < nextRows.length).sort((a, b) => b - a);
        deleted.forEach(idx => nextRows.splice(idx, 1));
        sfUnit_setByPath(out, key, nextRows);
      }
      continue;
    }
    if (type === 'toggle' || type === 'boolean') {
      const cb = sfUnit_findFieldEl(containerEl, field);
      if (cb) sfUnit_setByPath(out, key, Boolean(cb.checked));
    } else if (type === 'number' || type === 'numeric-string') {
      const inp = sfUnit_findFieldEl(containerEl, field);
      if (inp) {
        const raw = String(inp.value != null ? inp.value : '').trim();
        sfUnit_setByPath(out, key, raw === '' ? '' : (type === 'numeric-string' ? raw : Number(raw)));
      }
    } else if (type === 'chip-select') {
      const chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-onechip="${key}"]`) : [];
      chips.forEach(btn => {
        const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
          || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
        if (isOn) sfUnit_setByPath(out, key, btn.getAttribute('data-aw-sf-val') || '');
      });
    } else if (type === 'region-select') {
      const allBtn = field.allKey
        ? (containerEl.querySelector(`[data-aw-sf-regall="${key}"]`) || (field.allAttrs ? sfUnit_findFieldEl(containerEl, { extraAttrs: field.allAttrs }) : null))
        : null;
      const allOn = allBtn
        ? ((allBtn.classList && allBtn.classList.contains('aw-chip--on')) || allBtn.getAttribute('aria-pressed') === 'true')
        : false;
      let chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`) : [];
      if ((!chips || !chips.length) && field.chipAttr && containerEl.querySelectorAll) {
        chips = containerEl.querySelectorAll(`[${field.chipAttr}]`);
      }
      const picked = [];
      if (!allOn) {
        chips.forEach(btn => {
          const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
            || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
          if (isOn) {
            const v = btn.getAttribute('data-aw-sf-val') || (field.chipAttr ? btn.getAttribute(field.chipAttr) : '');
            if (v) picked.push(v);
          }
        });
      }
      if (field.allKey) sfUnit_setByPath(out, field.allKey, allOn || picked.length === 0);
      sfUnit_setByPath(out, key, allOn ? [] : picked);
    } else if (type === 'multiselect' || type === 'multi-chips' || type === 'tags' || type === 'enum-multi') {
      let chips = containerEl.querySelectorAll ? containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`) : [];
      if ((!chips || !chips.length) && field.chipAttr && containerEl.querySelectorAll) {
        chips = containerEl.querySelectorAll(`[${field.chipAttr}]`);
      }
      if (chips && chips.length) {
        const picked = [];
        const seen = new Set();
        chips.forEach(btn => {
          const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
            || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
          if (isOn) {
            const v = btn.getAttribute('data-aw-sf-val') || (field.chipAttr ? btn.getAttribute(field.chipAttr) : '');
            if (v != null && v !== '' && !seen.has(v)) {
              seen.add(v);
              picked.push(v);
            }
          }
        });
        sfUnit_setByPath(out, key, picked);
      } else {
        const inp = sfUnit_findFieldEl(containerEl, field);
        if (inp) sfUnit_setByPath(out, key, sfUnit_normArray(inp.value));
      }
    } else if (type === 'range-pair') {
      const minEl = containerEl.querySelector(`[data-aw-sf-range-min="${key}"]`);
      const maxEl = containerEl.querySelector(`[data-aw-sf-range-max="${key}"]`);
      const prev = sfUnit_normRangePair(sfUnit_getByPath(out, key), field);
      const lo = minEl ? (String(minEl.value).trim() === '' ? '' : Number(minEl.value)) : prev[0];
      const hi = maxEl ? (String(maxEl.value).trim() === '' ? '' : Number(maxEl.value)) : prev[1];
      sfUnit_setByPath(out, key, [lo, hi]);
    } else {
      const el = sfUnit_findFieldEl(containerEl, field);
      if (el) sfUnit_setByPath(out, key, el.value != null ? String(el.value) : '');
    }
  }
  return out;
}

function sfUnit_refreshGroupCounts(containerEl, key) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;
  const groups = containerEl.querySelectorAll(`[data-aw-sf-group="${key}"]`);
  const allChips = containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`);
  groups.forEach(gEl => {
    const gName = gEl.getAttribute('data-aw-sf-group-name') || '';
    let total = 0, selected = 0;
    allChips.forEach(btn => {
      if (btn.getAttribute('data-aw-sf-group-item') !== gName) return;
      total++;
      const isOn = (btn.classList && btn.classList.contains('aw-chip--on'))
        || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
      if (isOn) selected++;
    });
    const cntEl = gEl.querySelector(`[data-aw-sf-group-count="${gName}"]`);
    if (cntEl) cntEl.textContent = `(${selected}/${total})`;
  });
}

function sfUnit_applySearchFilter(containerEl, key, rawQuery) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;
  const qRaw = String(rawQuery || '').trim().toLowerCase();
  const qFold = sfUnit_foldQuery(qRaw);
  const tokens = qRaw ? qRaw.split(/\s+/).filter(Boolean) : [];
  const foldedTokens = tokens.map(sfUnit_foldQuery).filter(Boolean);

  const chips = containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`);
  const visByGroup = new Map();

  chips.forEach(btn => {
    if (btn.getAttribute('data-aw-sf-unresolved') === '1') return;
    const gName = btn.getAttribute('data-aw-sf-group-item') || '';
    const haystack = String(btn.getAttribute('data-aw-sf-search') || btn.textContent || '').toLowerCase();
    let matched = true;
    if (qRaw) {
      matched = tokens.every((tok, idx) => {
        const fTok = foldedTokens[idx] || tok;
        return haystack.includes(tok) || (fTok && haystack.includes(fTok));
      }) || (qFold && haystack.includes(qFold));
    }
    btn.setAttribute('data-aw-sf-hidden', matched ? '0' : '1');
    if (btn.style) btn.style.display = matched ? '' : 'none';
    if (matched && gName) {
      visByGroup.set(gName, (visByGroup.get(gName) || 0) + 1);
    }
  });

  const groups = containerEl.querySelectorAll(`[data-aw-sf-group="${key}"]`);
  groups.forEach(gEl => {
    const gName = gEl.getAttribute('data-aw-sf-group-name') || '';
    const vis = qRaw ? (visByGroup.get(gName) || 0) : 1;
    if (gEl.style) gEl.style.display = vis > 0 ? '' : 'none';
  });
}

function bindSchemaFormEvents(containerEl, schemaFields, values, onChange) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;
  const leafFields = sfUnit_flattenLeafFields(schemaFields);
  const fieldByKey = new Map();
  const grByKey = new Map();
  const srByKey = new Map();
  for (const f of leafFields) {
    if (sfUnit_isGatedRangeType(String(f.type || '').toLowerCase())) {
      grByKey.set(String(f.key || 'range'), f);
    } else if (String(f.type || '').toLowerCase() === 'slider-range') {
      srByKey.set(String(f.key || `${f.minKey}_${f.maxKey}`), f);
    } else if (f.key) {
      fieldByKey.set(String(f.key), f);
    }
  }
  const target = values && typeof values === 'object' ? values : {};
  const notify = (changedKey, meta) => {
    if (typeof onChange === 'function') onChange(target, changedKey, meta || { structural: false });
  };
  const emit = changedKey => {
    const next = extractSchemaFormValues(containerEl, schemaFields, target);
    Object.assign(target, next);
    sfUnit_refreshGroupCounts(containerEl, changedKey);
    if (grByKey.size) syncGateRows(changedKey);
    notify(changedKey, { structural: false });
  };

  const syncGateRows = activeKey => {
    const fields = grByKey.get(activeKey) ? [grByKey.get(activeKey)] : Array.from(grByKey.values());
    fields.forEach(f => {
      const items = sfUnit_gatedRangeItems(f);
      const enabledCount = items.filter(item => !item.flagKey || sfUnit_getByPath(target, item.flagKey)).length;
      items.forEach(item => {
        const defMin = item.min != null ? Number(item.min) : 0;
        const defMax = item.max != null ? Number(item.max) : 100;
        const lo = sfUnit_rangeValue(sfUnit_getByPath(target, item.minKey), defMin, defMin, defMax);
        const hi = sfUnit_rangeValue(sfUnit_getByPath(target, item.maxKey), defMax, defMin, defMax);
        const enabled = !item.flagKey || Boolean(sfUnit_getByPath(target, item.flagKey));
        const row = containerEl.querySelector(`[data-aw-sf-gr-row="${item.key}"]`);
        if (row && row.classList) row.classList.toggle('is-disabled', !enabled);
        ['data-aw-sf-grmin', 'data-aw-sf-grnum-min'].forEach(attr => {
          const el = containerEl.querySelector(`[${attr}="${item.key}"]`);
          if (el && Number(el.value) !== Number(lo)) el.value = String(lo);
        });
        ['data-aw-sf-grmax', 'data-aw-sf-grnum-max'].forEach(attr => {
          const el = containerEl.querySelector(`[${attr}="${item.key}"]`);
          if (el && Number(el.value) !== Number(hi)) el.value = String(hi);
        });
        const lbl = containerEl.querySelector(`[data-aw-sf-grlbl="${item.key}"]`);
        if (lbl) lbl.textContent = sfUnit_formatGateLabel(f, item, target, enabledCount);
      });
    });
  };

  const bindStandardControl = (el, key) => {
    if (!el || !key) return;
    const isCheckOrSelect = String(el.tagName || '').toUpperCase() === 'SELECT' || el.type === 'checkbox';
    if (isCheckOrSelect) {
      el.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        emit(key);
      };
    } else {
      const handleInput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        emit(key);
      };
      el.oninput = handleInput;
      el.onchange = handleInput;
    }
  };

  containerEl.querySelectorAll('[data-aw-sf-field]').forEach(el => {
    bindStandardControl(el, el.getAttribute('data-aw-sf-field') || '');
  });
  for (const f of leafFields) {
    if (f && f.key && f.extraAttrs) {
      const el = sfUnit_findFieldEl(containerEl, f);
      if (el && !el.oninput && !el.onchange) bindStandardControl(el, String(f.key));
    }
  }

  containerEl.querySelectorAll('[data-aw-sf-range-min], [data-aw-sf-range-max]').forEach(el => {
    const key = el.getAttribute('data-aw-sf-range-min') || el.getAttribute('data-aw-sf-range-max') || '';
    el.oninput = () => emit(key);
    el.onchange = () => emit(key);
  });

  containerEl.querySelectorAll('[data-aw-sf-chip]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-chip') || '';
    if (!fieldByKey.has(key)) return;
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const isUnresolved = btn.getAttribute('data-aw-sf-unresolved') === '1';
      const wasOn = (btn.classList && btn.classList.contains('aw-chip--on'))
        || (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-pressed') === 'true');
      if (isUnresolved && wasOn) {
        sfUnit_setChipState(btn, false);
        if (btn.style) btn.style.display = 'none';
      } else if (!isUnresolved) {
        sfUnit_setChipState(btn, !wasOn);
      }
      emit(key);
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-search-inp]').forEach(inp => {
    const key = inp.getAttribute('data-aw-sf-search-inp') || '';
    if (!fieldByKey.has(key)) return;
    const onSearch = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      sfUnit_applySearchFilter(containerEl, key, inp.value || '');
    };
    inp.oninput = onSearch;
    inp.onchange = onSearch;
  });

  containerEl.querySelectorAll('[data-aw-sf-search-clear]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-search-clear') || '';
    if (!fieldByKey.has(key)) return;
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const inp = containerEl.querySelector(`[data-aw-sf-search-inp="${key}"]`);
      if (inp) inp.value = '';
      sfUnit_applySearchFilter(containerEl, key, '');
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-group-all], [data-aw-sf-group-clear]').forEach(btn => {
    const isAll = Boolean(btn.getAttribute('data-aw-sf-group-all'));
    const key = btn.getAttribute(isAll ? 'data-aw-sf-group-all' : 'data-aw-sf-group-clear') || '';
    if (!fieldByKey.has(key)) return;
    const gName = btn.getAttribute('data-aw-sf-group-target') || '';
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
      const chips = containerEl.querySelectorAll(`[data-aw-sf-chip="${key}"]`);
      let changed = false;
      chips.forEach(chip => {
        if (chip.getAttribute('data-aw-sf-group-item') !== gName) return;
        if (chip.getAttribute('data-aw-sf-hidden') === '1') return;
        if (chip.getAttribute('data-aw-sf-unresolved') === '1') return;
        const wasOn = (chip.classList && chip.classList.contains('aw-chip--on'))
          || (typeof chip.getAttribute === 'function' && chip.getAttribute('aria-pressed') === 'true');
        if (wasOn !== isAll) {
          sfUnit_setChipState(chip, isAll);
          changed = true;
        }
      });
      if (changed) emit(key);
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-onechip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-onechip') || '';
      const val = btn.getAttribute('data-aw-sf-val') || '';
      containerEl.querySelectorAll(`[data-aw-sf-onechip="${key}"]`).forEach(b => {
        sfUnit_setChipState(b, b === btn);
      });
      sfUnit_setByPath(target, key, val);
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-regall]').forEach(allBtn => {
    allBtn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = allBtn.getAttribute('data-aw-sf-regall') || '';
      const f = fieldByKey.get(key);
      sfUnit_setChipState(allBtn, true);
      containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`).forEach(rb => sfUnit_setChipState(rb, false));
      if (f && f.allKey) sfUnit_setByPath(target, f.allKey, true);
      sfUnit_setByPath(target, key, []);
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-regchip]').forEach(btn => {
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const key = btn.getAttribute('data-aw-sf-regchip') || '';
      const val = btn.getAttribute('data-aw-sf-val') || '';
      const f = fieldByKey.get(key);
      const curArr = sfUnit_normArray(sfUnit_getByPath(target, key));
      const ix = curArr.indexOf(val);
      if (ix >= 0) curArr.splice(ix, 1);
      else curArr.push(val);
      const allOn = Boolean(f && f.allKey && curArr.length === 0);
      if (f && f.allKey) sfUnit_setByPath(target, f.allKey, allOn);
      sfUnit_setByPath(target, key, curArr);
      const allBtn = f && f.allKey ? containerEl.querySelector(`[data-aw-sf-regall="${key}"]`) : null;
      if (allBtn) sfUnit_setChipState(allBtn, allOn);
      containerEl.querySelectorAll(`[data-aw-sf-regchip="${key}"]`).forEach(rb => {
        const id = rb.getAttribute('data-aw-sf-val') || '';
        sfUnit_setChipState(rb, !allOn && curArr.includes(id));
      });
      notify(key, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-grflag]').forEach(chk => {
    const itemKey = chk.getAttribute('data-aw-sf-grflag') || '';
    chk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const next = extractSchemaFormValues(containerEl, schemaFields, target);
      Object.assign(target, next);
      syncGateRows('');
      notify(itemKey, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-grmin], [data-aw-sf-grmax], [data-aw-sf-grnum-min], [data-aw-sf-grnum-max]').forEach(inp => {
    const itemKey = inp.getAttribute('data-aw-sf-grmin') || inp.getAttribute('data-aw-sf-grmax')
      || inp.getAttribute('data-aw-sf-grnum-min') || inp.getAttribute('data-aw-sf-grnum-max') || '';
    const handle = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      let item = null;
      grByKey.forEach(f => { const found = sfUnit_gatedRangeItems(f).find(it => it.key === itemKey); if (found) item = found; });
      if (item && item.flagKey && item.autoEnableFlagOnSlide) {
        sfUnit_setByPath(target, item.flagKey, true);
        const flag = containerEl.querySelector(`[data-aw-sf-grflag="${itemKey}"]`);
        if (flag) flag.checked = true;
      }
      const next = extractSchemaFormValues(containerEl, schemaFields, target, inp);
      Object.assign(target, next);
      syncGateRows('');
      notify(itemKey, { structural: false });
    };
    inp.oninput = handle;
    inp.onchange = handle;
  });

  containerEl.querySelectorAll('[data-aw-sf-srmin], [data-aw-sf-srmax]').forEach(inp => {
    const isMin = Boolean(inp.getAttribute('data-aw-sf-srmin'));
    const srKey = inp.getAttribute(isMin ? 'data-aw-sf-srmin' : 'data-aw-sf-srmax') || '';
    const f = srByKey.get(srKey);
    if (!f) return;
    const handleSlider = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const defMin = f.min != null ? Number(f.min) : 0;
      const defMax = f.max != null ? Number(f.max) : 100;
      const raw = Number(inp.value);
      const v = Number.isFinite(raw) ? Math.max(defMin, Math.min(defMax, raw)) : defMin;
      const curLo = Number(sfUnit_getByPath(target, f.minKey));
      const curHi = Number(sfUnit_getByPath(target, f.maxKey));
      let nextLo = Number.isFinite(curLo) ? curLo : defMin;
      let nextHi = Number.isFinite(curHi) ? curHi : defMax;
      if (f.flagKey && f.autoEnableFlagOnSlide) {
        sfUnit_setByPath(target, f.flagKey, true);
        const flagChk = containerEl.querySelector(`[data-aw-sf-srflag="${srKey}"]`);
        if (flagChk) flagChk.checked = true;
      }
      if (isMin) {
        nextLo = Math.min(v, nextHi);
        sfUnit_setByPath(target, f.minKey, nextLo);
      } else {
        nextHi = Math.max(v, nextLo);
        sfUnit_setByPath(target, f.maxKey, nextHi);
      }
      const lbl = containerEl.querySelector(`[data-aw-sf-srlbl="${srKey}"]`);
      if (lbl) lbl.textContent = `${f.label} [${nextLo}${f.unit || ''}–${nextHi}${f.unit || ''}]`;
      notify(srKey, { structural: false });
    };
    inp.oninput = handleSlider;
    inp.onchange = handleSlider;
  });

  containerEl.querySelectorAll('[data-aw-sf-srflag]').forEach(chk => {
    const srKey = chk.getAttribute('data-aw-sf-srflag') || '';
    const f = srByKey.get(srKey);
    if (!f || !f.flagKey) return;
    chk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      sfUnit_setByPath(target, f.flagKey, Boolean(chk.checked));
      notify(f.flagKey, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-chkitem]').forEach(chk => {
    const itemKey = chk.getAttribute('data-aw-sf-chkitem') || '';
    chk.onchange = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      sfUnit_setByPath(target, itemKey, Boolean(chk.checked));
      notify(itemKey, { structural: false });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-name], [data-aw-sf-kv-desc]').forEach(inp => {
    const isName = Boolean(inp.getAttribute('data-aw-sf-kv-name'));
    const key = inp.getAttribute(isName ? 'data-aw-sf-kv-name' : 'data-aw-sf-kv-desc') || '';
    const idx = Number(inp.getAttribute('data-aw-sf-kv-idx'));
    const handleKv = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const arr = sfUnit_getByPath(target, key);
      if (Array.isArray(arr) && arr[idx]) {
        arr[idx][isName ? 'name' : 'desc'] = inp.value || '';
        notify(key, { structural: false });
      }
    };
    inp.oninput = handleKv;
    inp.onchange = handleKv;
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-add]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-kv-add') || '';
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      let arr = sfUnit_getByPath(target, key);
      if (!Array.isArray(arr)) {
        arr = [];
        sfUnit_setByPath(target, key, arr);
      }
      arr.push({ name: '', desc: '' });
      notify(key, { structural: true });
    };
  });

  containerEl.querySelectorAll('[data-aw-sf-kv-del]').forEach(btn => {
    const key = btn.getAttribute('data-aw-sf-kv-del') || '';
    const idx = Number(btn.getAttribute('data-aw-sf-kv-idx'));
    btn.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const arr = sfUnit_getByPath(target, key);
      if (Array.isArray(arr) && idx >= 0 && idx < arr.length) {
        const nextRows = arr.map(row => ({ ...(row && typeof row === 'object' ? row : {}) }));
        nextRows.splice(idx, 1);
        sfUnit_setByPath(target, key, nextRows);
        notify(key, { structural: true });
      }
    };
  });
}

function validateSchemaForm(schemaFields, values) {
  const fields = sfUnit_flattenLeafFields(schemaFields);
  const vals = values && typeof values === 'object' ? values : {};
  const issues = [];

  for (const field of fields) {
    if (!field || !field.key) continue;
    const key = String(field.key);
    const label = String(field.label || key);
    const type = String(field.type || 'text').toLowerCase();
    const val = sfUnit_getByPath(vals, key);

    if (field.required) {
      const empty = type === 'toggle' || type === 'boolean' || type === 'slider-range'
        ? false
        : (type === 'multiselect' || type === 'multi-chips' || type === 'tags' || type === 'enum-multi' || type === 'region-select'
          ? (field.allKey && sfUnit_getByPath(vals, field.allKey) ? false : sfUnit_normArray(val).length === 0)
          : (type === 'range-pair'
            ? (!Array.isArray(val) || val[0] === '' || val[0] == null || val[1] === '' || val[1] == null)
            : (val == null || String(val).trim() === '')));
      if (empty) {
        issues.push({ field: key, level: 'error', message: `「${label}」为必填项` });
        continue;
      }
    }

    if ((type === 'number' || type === 'numeric-string') && val !== '' && val != null) {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        issues.push({ field: key, level: 'error', message: `「${label}」必须是有效数字` });
      } else {
        if (field.min != null && n < Number(field.min)) {
          issues.push({ field: key, level: 'error', message: `「${label}」不能小于 ${field.min}` });
        }
        if (field.max != null && n > Number(field.max)) {
          issues.push({ field: key, level: 'error', message: `「${label}」不能大于 ${field.max}` });
        }
      }
    } else if (type === 'range-pair' && Array.isArray(val)) {
      const lo = val[0] === '' || val[0] == null ? null : Number(val[0]);
      const hi = val[1] === '' || val[1] == null ? null : Number(val[1]);
      if (lo != null && !Number.isFinite(lo)) {
        issues.push({ field: key, level: 'error', message: `「${label}」下限必须是有效数字` });
      }
      if (hi != null && !Number.isFinite(hi)) {
        issues.push({ field: key, level: 'error', message: `「${label}」上限必须是有效数字` });
      }
      if (lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi) && lo > hi) {
        issues.push({ field: key, level: 'error', message: `「${label}」下限不能大于上限` });
      }
      if (lo != null && field.min != null && lo < Number(field.min)) {
        issues.push({ field: key, level: 'warn', message: `「${label}」下限低于建议最小值 ${field.min}` });
      }
      if (hi != null && field.max != null && hi > Number(field.max)) {
        issues.push({ field: key, level: 'warn', message: `「${label}」上限高于建议最大值 ${field.max}` });
      }
    } else if (type === 'image-url' && val && !/^https?:\/\//i.test(String(val).trim())) {
      issues.push({ field: key, level: 'warn', message: `「${label}」建议使用 http:// 或 https:// 直链` });
    }
  }
  return issues;
}

function syncSchemaFormDom(rootEl, schema, values, activeControl) {
  if (!rootEl || typeof rootEl.querySelector !== 'function') return;
  const rawFields = Array.isArray(schema) ? schema : (schema && Array.isArray(schema.fields) ? schema.fields : []);
  const fields = sfUnit_flattenLeafFields(rawFields);
  for (const field of fields) {
    const type = String(field.type || 'text').toLowerCase();
    if (sfUnit_isGatedRangeType(type)) {
      if (activeControl != null) continue;
      const items = sfUnit_gatedRangeItems(field);
      const enabledCount = items.filter(item => !item.flagKey || sfUnit_getByPath(values, item.flagKey)).length;
      for (const item of items) {
        const defMin = item.min != null ? Number(item.min) : 0;
        const defMax = item.max != null ? Number(item.max) : 100;
        const min = sfUnit_rangeValue(sfUnit_getByPath(values, item.minKey), defMin, defMin, defMax);
        const max = sfUnit_rangeValue(sfUnit_getByPath(values, item.maxKey), defMax, defMin, defMax);
        const enabled = !item.flagKey || Boolean(sfUnit_getByPath(values, item.flagKey));
        const lbl = rootEl.querySelector(`[data-aw-sf-grlbl="${item.key}"]`);
        if (lbl) lbl.textContent = sfUnit_formatGateLabel(field, item, values, enabledCount);
        const row = rootEl.querySelector(`[data-aw-sf-gr-row="${item.key}"]`);
        if (row && row.classList) row.classList.toggle('is-disabled', !enabled);
        const flag = rootEl.querySelector(`[data-aw-sf-grflag="${item.key}"]`);
        if (flag) flag.checked = enabled;
        for (const attr of ['data-aw-sf-grmin', 'data-aw-sf-grnum-min']) {
          const el = rootEl.querySelector(`[${attr}="${item.key}"]`);
          if (el && Number(el.value) !== min) el.value = String(min);
        }
        for (const attr of ['data-aw-sf-grmax', 'data-aw-sf-grnum-max']) {
          const el = rootEl.querySelector(`[${attr}="${item.key}"]`);
          if (el && Number(el.value) !== max) el.value = String(max);
        }
      }
      continue;
    }
    if (!field.key) continue;
    const inp = rootEl.querySelector(`[data-aw-sf-field="${field.key}"]`);
    if (!inp) continue;
    if (field.placeholder != null) {
      if (typeof inp.setAttribute === 'function') inp.setAttribute('placeholder', String(field.placeholder));
      inp.placeholder = String(field.placeholder);
    }
    if (inp === activeControl) continue;
    const curVal = sfUnit_getByPath(values, field.key);
    if (type === 'toggle' || type === 'checkbox') inp.checked = Boolean(curVal);
    else {
      const nextStr = curVal == null ? '' : String(curVal);
      if (inp.value !== nextStr) inp.value = nextStr;
    }
  }
}

const SchemaFormUnit = Object.freeze({
  renderSchemaFormHtml,
  extractSchemaFormValues,
  bindSchemaFormEvents,
  validateSchemaForm,
  syncSchemaFormDom,
  sfUnit_buildOptionSearchHaystack,
  sfUnit_normOptions
});

module.exports = {
  renderSchemaFormHtml,
  extractSchemaFormValues,
  bindSchemaFormEvents,
  validateSchemaForm,
  syncSchemaFormDom,
  sfUnit_buildOptionSearchHaystack,
  sfUnit_normOptions,
  SchemaFormUnit
};
