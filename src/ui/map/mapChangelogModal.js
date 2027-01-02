// Built-in changelog content, version-synced changelog modal, and player feedback markdown formatter.

const {
  esc,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  getUiStorage
} = require('../host/domUtils');
const { resolveCodexOwnerDoc, mountOverlayPortal } = require('../host/docBridge');

const BUILT_IN_CHANGELOG_V155 = [
  '# 【版本安装须知】',
  '本拓展的所有前端视觉与交互模块均采用完全独立解绑设计：你可以随时在总控关闭任意或全部前端界面（地图世界视图、正文世界浮窗、掌中星轨典籍、手账本）。',
  '',
  '关闭视觉界面不会影响世界书同步、六大类生态推演、关键词联动与剧情运行。即便把前端界面全部关掉，后台也会照常运转一切核心内容。请根据设备性能与个人阅读习惯按需开启。',
  '',
  '升级提示：脚本与《世界的世界书.json》同步升至 2.2.7。2.0.0 至 2.2.6 版世界书仍可正常使用。如需体验新增的北境八种生灵与新材料铁蜜，请先停用旧版同名世界书，再导入并绑定新版 2.2.7 世界书。',
  '',
  '---',
  '# 欢迎来到《阿斯塔利亚 · 世界 2.2.7》',
  '无额外 API 调用，日常 Token 稳居 1000 以内。单脚本日常静态底色实测约 300 至 400 Tokens，连同常驻世界天象总览日常合计约 580 至 680 Tokens；按需唤醒默认 800 Tokens 封顶护栏，最高支持开放至 4000 Tokens。',
  '',
  '从单一气象蜕变为六大类活世界底座（天象、现象、魔物、植物、材料、书籍；图鉴合编为五大内容分页外加总控）：主世界书总集已内置 6 条独立前端同步槽位并涵盖丰富生态与典籍条目，配合可选独立拓展条目，支持单条散装世界书与总集世界书双轨无缝运行，覆盖 13 大区、53 子区与 19 类标准地貌。',
  '',
  '四大独立前端模块：掌中星轨典籍（图鉴、XSM 系统与总控）、地图世界视图、正文随文浮窗、旅途手账本。',
  '',
  '---',
  '## v2.2.7 世界包切换画廊、北境生灵扩充、Discord 反馈直链与推理思考块兼容',
  '',
  '一、多世界包无框切换画廊与三档扉页：挂载多套世界拓展包时，点击图鉴左上角包名即可打开深色虚化无边框画廊切换当前世界包；原生世界包配备暮蓝星典矢量徽标，第三方只读设定包与拓展包独立成卷且默认隔离五域条目，同时支持开屏与分域三档扉页展示。',
  '',
  '二、区域生态名录近楼去重与风闻概率提示：区域生态名录补齐近楼已出植物避重与客观背景防复读约束，修复远景植物抽签重骰哈希；仅进入风闻名录而不占野外随机池的植物，在图鉴 0% 概率旁直接标明原因。',
  '',
  '三、配套世界书 v2.2.7 北境生态扩充：新增 079 雪绒蛾、080 棉铃蝠、081 暖袋蝠、082 雪原铃鹿、083 啄铁鸟、084 铁木蜂、085 照夜乌鸦、086 雪原盲虫共 8 种魔物与生灵（魔物共 86 种），新增关联材料 044「铁蜜」（材料共 44 种），并继续保留内置工坊委托条目。需同步导入新版 2.2.7 世界书方可遇见上述新内容。',
  '',
  '四、总控反馈直达 Discord 反馈帖：问题反馈窗口移除 GitHub 提交按钮，统一引导复制规范报告后前往作者 Discord 反馈帖粘贴；在酒馆内嵌窗口、桌面客户端或手机浏览器拦截弹窗时，自动复制帖子直链并在原地回显可手动选中的完整网址。',
  '',
  '五、DeepSeek 等推理模型思考块兼容加固：全面兼容预填前缀产生无起始标签的闭合思考块、思考过程中提及未闭合系统标签或披露标签，以及未折叠原生思考节点等场景，避免思考草稿误点亮图鉴、误渲染正文卡片或阻塞随文高亮。',
  '',
  '---',
  '## v2.2.6 图鉴画廊、章节原文与工坊委托整合',
  '',
  '一、图鉴支持命名多图组，每张图可附简介。点轻量单色 SVG 箭标即可翻页，放大后在无边框画廊灯箱中查看，角标以 1 / N 显示进度。周期刷新会保留当前图片，图片元数据块不会混入正文或模型提示词。',
  '',
  '二、书籍保留多行章节的段落与换行。书店与按需阅读两个槽位按购阅授权和各自的预算投递章节原文，篇幅超限时标明节选，不再让模型凭目录补写。',
  '',
  '三、世界书可以声明自己的图鉴页。撤回手动补录时，回滚范围仅限对应的自定义域，不会连带撤销内置图鉴的记录。',
  '',
  '四、XSM 板块由创作者工坊改为轻量只读系统检视器。可依次查看宿主输入与世界书、环境修正与候选抽选、注入槽与蓝灯回执，不再在此编辑世界书。',
  '',
  '五、散装条目和总集支持 [世界拓展-类别] 与 [世界扩展-类别] 分组标题。总集和工坊条目按标题段精准匹配，管理行的修订号不再干扰世界书版本判断。工坊各域统一使用同一套准入与扫描诊断规则，无效定义会给出警告。',
  '',
  '六、配套世界书 v2.2.6 修正各卷文风。材料 002「山泉活水」修订为「矿泉水」（俗称山泉水），相关现象与委托同步改名；新增 043「纯水」（蒸馏水），材料共 43 种。',
  '',
  '七、主世界书内置《工坊委托 v0.1.0》。剧情引导与变量更新两条默认开启，使用说明默认关闭。需启用 MVU 变量体系与酒馆助手 EJS；不使用委托时，可在命定之诗 DLC 面板关闭「工坊委托」。',
  '',
  '---',
  '## v2.2.5 生态频率自选、开局背包收录与随文书卡升级',
  '',
  '一、总控新增「触发频率」：可选克制、均衡、丰富、密集四档，也可在「六域倍率与上限」中细调天象、现象、野外遭遇、区域传闻和书单。书店与野外书单可分别限量，材料仍按需联动，不参与随机抽取。切换档位保留自定上限，并减少总控重复刷新。',
  '',
  '二、开局背包也能点亮图鉴：从第 0 层起，背包里的魔物、植物、材料和书籍都可自动收录，带有修饰前缀的物品也能识别。六域有编号的条目以编号作为稳定身份 ID，改名后仍能对上原有记录。',
  '',
  '三、沿途草木独立描写：日常植物会随当地生境和时段出现在环境描述中，不占野外遭遇名额，也不会仅因充当背景就点亮图鉴。',
  '',
  '四、正文卡片可单独关闭。远景、点亮、书单和展卷四类卡片逐楼共用上限，默认每楼 2 张，可调为 1 至 6 张。少显示或不显示卡片都不影响后台推演与图鉴收录。书架与展卷跟随图鉴皮肤，只显示当楼已获授权的封面，翻看旧楼不会提前看到后来解锁的插画。',
  '',
  '五、启动时只读检查世界书，不自动建书、改写条目或挂载同步书。识别到主世界书内置同步槽位后，静默解绑旧版全局同步书，失败时才提示重试。未进卡时保持待机。',
  '',
  '六、修正跨午夜的夜间时段：00:00 至 04:59 仍接续前一晚，05:00 才进入晨间，避免午夜多跳一个时段。精简图鉴顶栏，统一使用「关键词联动」文案；修复酒馆样式给 Token 栏叠加边框的问题，野生生物概率未评估时显示「—」而非 0%。',
  '',
  '七、为外部调剂台与工坊委托提供只读地域资源摘要接口 pool.getRegionalResourceDigest，可查询当地材料、植物、魔物和书籍。只有特定天气下才能采集的材料，须当轮实际触发才会列出；判断聚落时不再把子区、台地等泛称当作城镇线索。',
  '',
  '---',
  '## v2.2.4 主世界书同步槽位合并、百楼唯一与转区必现声明式规则、全图鉴「当前地区」大区筛选',
  '',
  '一、主世界书内置「阿斯塔利亚同步」6 条 EJS 槽位与防双注入保护：《世界的世界书》现已直接内置 6 条前端同步注入占位槽（order 504 至 509），新安装只需绑定一本主世界书即可开箱即用且全程零改写主书；同时完整兼容旧名「阿斯塔利亚天象同步」，自动解绑残留独立同步书并在总控提供防双注入提醒与一键解绑按钮。',
  '',
  '二、新增通用声明式「条件必现·百楼唯一」与「转区必现」机制：天象与现象支持声明「刷新模式: 条件必现·百楼唯一」，达成时空与环境条件必现一次后在 120 楼唯一窗口内不再重复刷屏；新增私有调度字段「转区必现: 进入、离开」（自动剥离不进正文与图鉴），按前后楼层进出条目地理范围触发迎送天象。',
  '',
  '三、全部图鉴页统一新增「当前地区」大区筛选开关：在天象、生物（含魔物与植物全子页）、现象、材料、书籍五大图鉴顶栏「全览」按钮旁统一新增「当前地区」开关，按玩家当前所在大区（自动囊括该大区下属全部子区、地点及全大陆通用条目）跨页同步筛选，直观展示本大区可遇条目数量与目录，同时严守未解锁黑影防剧透遮罩与待机无位置温和提示。',
  '',
  '---',
  '## v2.2.3 工坊 [WS][DLC][扩展] 前缀修复、大型合并世界书 3 倍提速与《冒险手记》生态名录桥接',
  '',
  '一、新创意工坊 [WS][DLC][扩展] 合并前缀全面兼容：修复新创意工坊合并器将条目前缀重写为 [WS][DLC][扩展/拓展] 后误报「双条目缺失 / 旧版(未标版本)」及神秘学总则无法联动启停的问题；白名单精准还原《世界》专属规则与总集，严格放行同书内其他作者的第三方 [DLC][扩展] 词条。',
  '',
  '二、大型工坊合并世界书扫描提速 3 倍以上：消除首次启动时的冗余双扫，引入地理节点哈希索引、轻量文本指纹与五大域共享冻结快照，并对非托管原卡条目实施入口级短路跳过；实测 600+ 条、近 4 MB 合并主世界书首屏扫描耗时缩减至原来的三分之一。',
  '',
  '三、《冒险手记》单向只读生态委托桥接与条件 Token 公示：当检测到玩家同时挂载任务助手世界书时，仅在首次进城建榜、跨城换图、缺口补榜或点击手记重扫（含无尽树海等野外免费探索）的当轮，按需投递精炼本地/城外魔物、当季植物与适格材料名录（平时待命回合 0 字）；并在「下一轮 Token 上传公示」中按协议检出状态动态显隐专属公示行，未搭载时自动隐去。',
  '',
  '---',
  '## v2.2.2 创意工坊改名防冲毁兼容与「条件必现」史诗奇景',
  '',
  '一、新版创意工坊改名防冲毁兼容：全面兼容新版创意工坊强制覆写的 [工坊][DLC][玩法机制] 条目前缀，支持通过总集正文首行标头与脚本托管关键词精准解包六大域总集、世界天象总览、七曜总则及灾厄调度器，同时严格隔离非托管外人词条防误抓，混装多本工坊世界书亦互不干扰。',
  '',
  '二、天象与现象「条件必现」史诗奇景机制与图鉴紫字提示：天象与现象域新增「刷新模式: 条件必现」（兼容固定显现、达成必现），平时严格 0% 不稀释随机池，当时间、地理与天色前提全部契合时 100% 确定性显现史诗景观；未收录时在图鉴目录仅将 ??? 标题字色微染为古雅紫调作未知悬念提示，收录后自动恢复常规墨色。',
  '',
  '---',
  '## v2.2.1 植物材料物品卡解锁、免按钮近观修复与世界书基线同步',
  '',
  '一、植物与材料图鉴识别及免按钮近观修复：支持自动识别正文绿色物品卡与背包新增物品，直接解锁对应植物或材料的外观、生长与出处段落及原彩插画；补齐植物免按钮近观桥接，靠近、采摘或细看即可自动带出真名，并将全仓旧植物远景交互与探查文案统一调整为更贴合场景的「上前细看 / 上前靠近查看」。',
  '',
  '二、世界书版本基线同步：脚本内置配套世界书基准正式升至 v2.2.0（最低兼容仍为 v2.0.0），在保留旧版 2.0.0 与 2.1.x 世界书兼容运行的同时，可在总控直观核对当前世界书是否已升级至最新 v2.2.0 版本。',
  '',
  '---',
  '## v2.2.0 书籍图鉴上线、生态名录轮换与全链路精简加固',
  '',
  '一、公会委托与区域生态名录：支持瓦伦蒂亚冒险者公会委托语境混抽本地与城外无尽树海魔物；生态名录改为两日轮换客观背景（本地魔物可附公开关联材料，搭配真名植物），配合三轨去重与防剧透护栏，减少日常 Token 占用。',
  '',
  '二、书籍图鉴与防幻觉阅读闭环：正式上线书籍域与书籍图鉴（含分级筛选、配图与关联词按需唤醒、小时级今日新刊与野外地貌筛选）；逛书店或翻藏书时通过楼层书架卡展示可用书目，购书、问刊或拾取后在对应段落随文输出阅读横幅点亮图鉴，固定章节书用标题锚点防幻觉，阅读收获按首读与已读双态结算且不越权修改状态栏，失传书支持直呼本名或外号唤醒，并修复楼层书单锁与账本回滚。',
  '',
  '三、现象、地理与总控开关升级：现象新增出现日期、星期、时刻三段独立时间条件与现象组权重封顶归一化，名称高亮同步跟随玩家自选括号；隔壁子区天象改留简况；加固多段地名消歧与结界大区子区双向核对；移除神秘学按词表整句过滤；总控拆出六域独立开关与天象软开关。',
  '',
  '四、图鉴排版、实时公示与开发整备：各分域图鉴统一临时偷看与遮罩交互，精简重复胶囊并采用衬线排版与两行筛选；下一轮 Token 上传公示改按槽位实时拆行统计，日常提示词去重瘦身；兼容工坊 [WS] 前缀，并新增总控每轮注入审计报告。',
  '',
  '---',
  '## v2.1.9 地图视效性能优化与图鉴全域一二级搜索修复',
  '',
  '一、地图与前端性能优化：移除移动区域徽章与顶部横幅的逐帧背景模糊，改用合成层位移与伪元素脉冲动画；精简 Canvas 每帧裁剪并实现离屏/隐藏页自动休眠，优化缩放自适应计算与子区矢量描边；冻结快照并按主题精确订阅重绘，明显改善桌面端与移动端地图拖拽缩放流畅度。',
  '',
  '二、图鉴全域一二级搜索引擎升级：修复开启「全览」或单条「偷偷看」时可见真名搜不到、生物页切换全览误清空搜索词等索引脱节问题；统一实现一二级匹配排序，1 级优先匹配已揭晓真名、外号与分类标题（支持全半角与标点归一化，并在命中时突破仅图鉴条目压底遮蔽），2 级支持按大区、子区、地点与地貌检索并将子区/城邦自动归并至父大区（同时隔离全大陆广域条目）。',
  '',
  '三、防剧透门控与输入体验加固：严守未解锁条目禁搜真名、外号、含真名内部编号、未曝光地区与未点亮档案小节的防剧透边界；加固搜索框在实时过滤与周期刷新下的 DOM 稳定性、焦点与光标选区保持。',
  '',
  '---',
  '## v2.1.8 地图坐标统一、图鉴阅读优化与世界书神秘学联动修复',
  '',
  '一、地图与坐标修复：拆离地图 canvas 内外双坐标系，补齐画布偏移与无 viewer 锚点同步，天气卡随地图缩放联动，解决缩放、平移时的图标漂移与子区边界错位；通过同步定位、零重排读取、SVG 原位变换与移除徽章 transform 过渡，消除拖拽缩放抖动，并清理手机端底栏遮挡。',
  '',
  '二、图鉴与阅读体验：优化图鉴左栏目录可读性与双行间距，修复植物与材料长缩进用量字段吞行、枚举本地化、生物笔记显示与字体缩放问题，让移动端和桌面端的条目阅读更加稳定清晰。',
  '',
  '三、世界书与神秘学联动：修复 uid 38 默认禁用条目在开启神秘学开关后无法同步生效的问题；配套更新 v2.1.4 世界书与《七曜星辰与群星司职总则》总控，明确活体魔物不写入材料定性字段，仅魔物素材、植物与超凡材料在「效果.性质与神秘学定性」中规范写入。',
  '',
  '四、版本说明：本次直接发布 v2.1.8，跳过 v2.1.7，修复热更新与远端标签版本对齐问题。',
  '',
  '---',
  '## v2.1.4 性能大跃迁、远景交互完善与全链路解耦加固',
  '',
  '一、图鉴与点亮卡响应大幅提升：复用对外冻结 DTO 与共享引用，结合世界书扫描和披露索引缓存，避免点击图鉴点亮条时重复全量深拷贝与同步重绘整页 HUD；移除易被浏览器扩展悬停误触的卡片内联事件，改用统一委托与轻路径跳转，点开图鉴从十余秒降至毫秒级。',
  '',
  '二、远景发现卡交互全面补全：修复翻面读取远景钩子时意外显示 [object Object] 的问题，翻面时会按当前天气与现场事件动态刷新远景描述；循迹近观与上前细看不再提前掀开立绘剪影，改为可随时二次点击撤销的下轮近观预约；预约后自动将防剧透行动引导短句写入酒馆输入框，未解锁绝不泄露真名，撤销时精准撤回引导句并完整保留玩家自写文字。',
  '',
  '三、生态披露、地理与资源制作台统一升级：统一生态、魔物雷达与近郊定位呈现，完善 V2.2 地理规范中的 13 大区、53 子区与 208 细分节点，并加固启动期版本检查与更新红点检测；补全植物与材料制作台的结构化 XSM 规则编辑与校验，统一五大域声明式注册和快插拔架构，收紧关键词联动、伴生轨门控与披露账本回滚一致性。',
  '',
  '四、双页图鉴细节与内存泄漏彻底收口：修复图鉴页脚被书页边阴影压住与外扩阴影视觉瑕疵；全面清理图鉴、浮层、HUD 挂件与制作台在卸载或切换时的 DOM、定时器与事件监听残留，杜绝重复挂载和长时间游玩后的持续卡顿。',
  '',
  '---',
  '## v2.1.3 体验与引擎修复',
  '',
  '一、修复流式输出期间 <world_appear> 与 <books_info> 卡片随分片反复闪刷问题：流式期间冻结渲染，结束后等待 500ms 稳态期一次性出卡。',
  '二、允许在聊天正文点名「仅图鉴」条目时触发关键词联动，同时保持其严格不进入随机遭遇/刷新池。',
  '三、统一植物本区概率与伴生概率显示，支持伴生概率优先排序，仅图鉴条目统一压底，并补全渐进式披露 {解锁状态} 标记。',
  '四、解除脚本与世界书版本上限强绑校验，保留最低兼容下限；本地更高版本世界书不再误报过旧或弹出红点，并完善五档权重区间稀有度推导。',
  '',
  '---',
  '## v2.1.2 手机端图鉴显示热修复',
  '',
  '修复正式包 CSS 压缩器吞掉模板后代选择器空格，导致手机端图鉴全部分区书页高度塌陷、Token 栏下方透出聊天背景的问题。',
  '',
  '加固手机端浏览器地址栏偏移（visualViewport）与变换祖先下的全屏兜底判定，并新增正式产物选择器完整性与多视口回归守卫。',
  '',
  '---',
  '## v2.1.1 双线披露体验升级 · 3D 翻面远景卡与原位状态栏保护 · 植物逐项解锁与热更安全加固',
  '',
  '### 1. 远景发现卡片 3D 翻面重设 · 原位渲染不伤状态栏',
  '远景发现卡片升级为羊皮卷 3D 立体翻面交互，未揭晓外观时保持黑影轮廓与未知封印，点击即可平滑翻面查看目击描述；正文卡片与图鉴点亮横幅改用局部节点挂载，全程不覆写消息容器，彻底解决与酒馆前端状态栏及折叠代码块的冲突，并在流式生成期间保持静默不抢跑。',
  '',
  '### 2. 魔物与植物双线渐进解锁统一 · 全览与临时偷看随时可用',
  '植物与魔物统一遵循双线渐进披露：野外远景发现与传闻提及均实行逐小标题解锁，未观察到外观前立绘保持黑影遮罩，不会提前剧透未解锁档案；同时完整保留图鉴顶部「全览」与单条/单小标题「偷偷看」功能，方便随时临时查阅且绝不篡改存档进度。',
  '',
  '### 3. 植物生态门槛对齐与云端热更安全加固',
  '补齐植物在大区、子区、具体地貌、时令、时段、天色与环境维度上的生态准入判断；云端热更新改为先校验加载新版再平稳接管旧实例，若拉取失败或版本标签缺失则完整保留当前运行环境，不乱退回主分支。',
  '',
  '---',
  '## v2.1.0 植物入池与渐进揭露双卡片 · 推荐搭配菲欧娜实时星历 · 材料静态化与随文小窗回归 · 热更新防回退（兼容散装与 5 合 1 总集世界书）',
  '',
  '### 1. 植物并入随机刷新池 · 远景发现卡片与图鉴渐进解锁双卡片',
  '植物正式与魔物一同加入野外随机刷新池。旅途中偶遇未曾谋面的魔物或奇异植物时，正文只会出现自然的远景掠影，并在聊天界面呈现一张羊皮卷发现卡片：未揭晓真容的配图以黑影遮罩展示，点击卡片即可翻面阅读世界书原汁原味的远景描述，点击下方的循迹近观或上前细看按钮即可在下一轮靠近细看并揭开黑影。',
  '',
  '当你在剧情中真正接触、观察或交手并了解到某只魔物或植物的外观特征、习性或能力时，正文中会浮现精巧的图鉴记录更新条幅，逐项点亮对应图鉴小标题；发现卡片与解锁条幅仅在画面显示层呈现，绝不污染后续对话记录，删楼或重骰时全图鉴进度也会分毫不差地自动回退。',
  '',
  '### 2. 推荐搭配菲欧娜实时星历拓展 · 左下角星象日历与大型现象横幅回归',
  '全面移除旧版自造的硬编码星穹提示词，星穹天象转为仅图鉴静态典藏，不再乱入随机池抢占天气名额，预报面板也不再显示误导性的抽签概率。强烈推荐搭配社区菲欧娜制作的阿斯塔利亚实时星历世界书一同游玩，地图左下角会自动只读识别并同步展示二十二项天体实时星历。',
  '',
  '若未挂载实时星历世界书，地图左下角也会自动保底呈现经典的阿斯塔利亚星象历小窗；遇到魔力涨潮、世界树盛放等大型显著现象时，左下角主横幅按经典样式直接展示现象名称与持续时间。',
  '',
  '### 3. 材料回归纯静态百科 · 正文随文小浮窗回归 · 5 合 1 总集双轨兼容',
  '材料回归纯粹的静态百科图鉴，不再每轮随机刷屏，完整支持自动只读扫描状态栏主角背包并识别外号别名点亮图鉴，跨大区旅行时还会提供轻量的地域物产速览胶囊；天象、现象、魔物、植物、材料之间支持通过影响字段顺藤摸瓜联动唤醒。',
  '',
  '修复此前正文随文高亮与小浮窗失效以及字数硬截断问题，点击正文词条或外号别名即可弹出浮窗并上下滚动阅读完整正文；双页图鉴全程对齐整数像素告别小字发虚，未收录魔物严格锁定纯黑剪影防剧透；完整兼容阿斯塔利亚世界书 5 合 1 互转工具，散装世界书与 5 合 1 总集世界书均可零配置无缝运行。',
  '',
  '### 4. 根治热更新刷新回退 · 后台提示词大瘦身与大量问题修复',
  '彻底修复云端热更新后刷新网页又退回旧版或版本锁死的问题：热更新通过校验后会直接把新版安全写回酒馆助手脚本库并保留原有文件夹层级，启动阶段保持只读不乱刷页面；升级红点仅在有明确可用补丁时提醒，总控高级折叠栏不再于刷新时自动合拢。',
  '',
  '全面精简后台提示词体积与内部冗余规则，删去三楼内续效缩写与相邻子区天气注入，收紧霞光的雨后初晴触发门槛，修复普通天象改写天气时的当日预报同步，新开局首楼尚未产生真实世界时间前保持静默待命不乱摇假天气，神秘学默认设为关闭，让每一轮对话更加干净稳定。',
  '',
  '---',
  '## v2.0.1 性能跃迁与双端交互全面修缮',
  '',
  '重构聊天变量读取为脚本级增量缓存，图鉴展开与多域切换响应大幅提速；图鉴在手机浏览器与桌面窄窗下改用真全屏自适应布局与全屏遮罩；天象、生物、植物、现象、材料偷偷看行为统一，仅临时揭示当前所选单条。',
  '',
  '---',
  '## v2.0.0 五域生态合闸 · 物理权威与时光回溯 · 关键词联动 · 开卷典籍与通用制作台',
  '',
  '四时余弦平滑过渡与连续摄氏度体感由底层确定性演算；炽暖、严寒、旱燥、魔力、生态失衡五道 0 至 155 趋势槽随每轮天色蓄压流转；关键词联动按需递交精炼卡片；圣域结界 0% 刷怪、城邦街巷 4% 低频且独立分流市井伴生小生灵；侧边掌中星轨典籍支持跨窗拖拽与内置通用制作台。',
  '',
  '---',
  '### 常见疑问速查',
  '问：手机或低配设备觉得界面多，关掉前端后生态和关键词联动还会生效吗？',
  '答：100% 照常生效。所有前端窗口仅作视觉呈现与便捷操作，全部关闭后后台推演与世界书注入依然完整运行。',
  '',
  '问：散装世界书和 5 合 1 总集世界书需要改脚本设置吗？',
  '答：无需任何额外设置，脚本会自动识别散装条目与 5 合 1 总集容器，并在总控世界书体检中显示匹配状态。'
].join('\n');

function createMapChangelogModal(ctx) {
  const c = ctx || {};
  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);

  function renderMiniMarkdown(md) {
    const inlineFmt = raw => {
      let s = esc(raw);
      s = s.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
      s = s.replace(/\*\*([^*]+)\*\*/g, (_, bold) => `<strong>${bold}</strong>`);
      return s;
    };
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inUl = false;
    const closeUl = () => { if (inUl) { out.push('</ul>'); inUl = false; } };
    for (const line of lines) {
      const t = line.trim();
      if (!t) { closeUl(); continue; }
      if (/^---+$/.test(t)) { closeUl(); out.push('<hr>'); continue; }
      if (t.startsWith('### ')) { closeUl(); out.push(`<h3>${inlineFmt(t.slice(4))}</h3>`); continue; }
      if (t.startsWith('## ')) { closeUl(); out.push(`<h2>${inlineFmt(t.slice(3))}</h2>`); continue; }
      if (t.startsWith('# ')) { closeUl(); out.push(`<h1>${inlineFmt(t.slice(2))}</h1>`); continue; }
      if (t.startsWith('> ')) { closeUl(); out.push(`<blockquote>${inlineFmt(t.slice(2))}</blockquote>`); continue; }
      if (t.startsWith('- ') || t.startsWith('* ')) {
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${inlineFmt(t.slice(2))}</li>`);
        continue;
      }
      closeUl();
      out.push(`<p>${inlineFmt(t)}</p>`);
    }
    closeUl();
    return out.join('');
  }

  function getChangelogStorage() {
    const UI = getUI();
    const host = getHost();
    try {
      return getUiStorage(host) || (resolveCodexOwnerDoc(host, UI)?.defaultView?.localStorage) || null;
    } catch (e) { return null; }
  }

  function syncBuiltInChangelog(curVer) {
    try {
      const st = getChangelogStorage();
      if (!st || typeof st.getItem !== 'function' || typeof st.setItem !== 'function') return false;
      const v = String(curVer || '').trim();
      if (!v) return false;
      const prevBuiltVer = st.getItem(AW_CHANGELOG_BUILT_VER_KEY);
      if (prevBuiltVer === v) return false;
      const oldCur = st.getItem(AW_CHANGELOG_CUR_KEY);
      if (oldCur && String(oldCur).trim() && String(oldCur) !== BUILT_IN_CHANGELOG_V155) {
        st.setItem(AW_CHANGELOG_PREV_KEY, String(oldCur));
      }
      if (typeof st.removeItem === 'function') st.removeItem(AW_CHANGELOG_CUR_KEY);
      else st.setItem(AW_CHANGELOG_CUR_KEY, '');
      st.setItem(AW_CHANGELOG_BUILT_VER_KEY, v);
      return Boolean(prevBuiltVer);
    } catch (e) { return false; }
  }

  function readChangelogStore(key, fallback) {
    try {
      const st = getChangelogStorage();
      const v = st && st.getItem(key);
      return v && String(v).trim() ? String(v) : fallback;
    } catch (e) { return fallback; }
  }

  function writeChangelogStore(key, val) {
    try {
      const st = getChangelogStorage();
      if (st && typeof st.setItem === 'function') st.setItem(key, String(val));
    } catch (e) { /* ignore */ }
  }

  function checkAutoPopupChangelog() {
    const opts = getOpts();
    return syncBuiltInChangelog(opts.scriptVersion || opts.api?.cdn?.getVersionInfo?.().scriptVersion || '1.6.2');
  }

  function formatFeedbackMarkdown(curVer) {
    const UI = getUI();
    const host = getHost();
    const catLabels = {
      bug: '使用 Bug 反馈',
      opt: '功能优化建议',
      idea: '天象灵感投递',
      auth: '授权 / 合作联系',
      other: '其他综合反馈'
    };
    const catText = catLabels[UI.feedbackCategory] || '问题反馈';
    const ownerDoc = resolveCodexOwnerDoc(host, UI);
    const Win = (ownerDoc && ownerDoc.defaultView) || host;
    const vw = (Win && Win.innerWidth) || 0;
    const devSide = vw && vw <= 640 ? `手机端 (${vw}px)` : `桌面端 (${vw || '?'}px)`;
    const lines = [
      `## [${catText}] 《阿斯塔利亚 · 世界》 v${curVer}`,
      `- 运行环境：${devSide}`,
      `- 反馈分区：${catText}`,
      UI.feedbackContact ? `- 反馈称呼/联系：${UI.feedbackContact}` : '',
      `- 现象 / 内容描述：\n${UI.feedbackBody || '（未填写）'}`,
      UI.feedbackExpect ? `- 补充说明 / 期待效果：\n${UI.feedbackExpect}` : ''
    ].filter(Boolean);
    return lines.join('\n');
  }

  function renderChangelogModal() {
    const UI = getUI();
    const opts = getOpts();
    const doc = resolveCodexOwnerDoc(getHost(), UI);
    if (!doc) return;
    let cm = UI.changelogModal && UI.changelogModal.isConnected ? UI.changelogModal : doc.getElementById('__aw_changelog_modal__');
    if (!UI.changelogOpen) {
      if (cm && cm.style) cm.style.display = 'none';
      if (cm && typeof cm.remove === 'function') cm.remove();
      UI.changelogModal = null;
      return;
    }
    if (!cm) {
      cm = mountOverlayPortal(doc, getHost(), {
        id: '__aw_changelog_modal__',
        zLayer: 'CHANGELOG_MODAL',
        attrs: {
          'data-aw-ignore': '1',
          ...(doc !== UI.doc ? { 'data-aw-top-portal': '1' } : {})
        },
        sourceDoc: UI.doc || doc
      });
    }
    cm.onclick = ev => {
      if (ev && ev.target === cm) {
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      }
    };
    UI.changelogModal = cm;
    syncBuiltInChangelog(opts.scriptVersion || opts.api?.cdn?.getVersionInfo?.().scriptVersion || '1.6.2');
    const curMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
    const prevMd = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
    const trimmedCur = curMd.trim();
    const firstHr = trimmedCur.search(/\n---+\s*\n/);
    let pinMd = '';
    let bodyMd = trimmedCur;
    if (firstHr > 0 && /^#\s*【?版本安装须知/.test(trimmedCur)) {
      pinMd = trimmedCur.slice(0, firstHr).trim();
      bodyMd = trimmedCur.slice(firstHr).replace(/^\n---+\s*\n/, '').trim();
    }
    const pinHtml = pinMd ? `<div class="aw-notice-pin aw-md-view">${renderMiniMarkdown(pinMd)}</div>` : '';
    const contentHtml = UI.changelogEditMode
      ? `<textarea class="aw-fb-ta" data-aw-cl-editor="1" style="width:100%;box-sizing:border-box;min-height:240px;font-family:Consolas,'Noto Sans SC',monospace" placeholder="支持标准 Markdown 语法（# 【版本安装须知】、## 标题、- 列表、**加粗**、> 引用，可用 --- 分割顶部须知与正文）">${esc(UI.changelogDraft)}</textarea>`
      : `<div class="aw-md-view" data-aw-cl-rendered="1">${renderMiniMarkdown(bodyMd)}</div>`;
    const footBtns = UI.changelogEditMode
      ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cl-save="1">确定并设为当前公告母版</button><button type="button" class="aw-chip" data-aw-cl-cancel="1">取消</button>'
      : `<button type="button" class="aw-chip" data-aw-cl-edit="1">编辑公告</button>${prevMd ? '<button type="button" class="aw-chip" data-aw-cl-restore="1">还原上一次公告</button>' : ''}<button type="button" class="aw-chip" data-aw-cl-copy="1">复制公告 Markdown</button>`;
    cm.innerHTML = `<div class="aw-changelog-card" data-aw-cl-card="1">
      <div class="aw-changelog-head">
        <span style="font-weight:800;font-size:13px">版本更新公告</span>
        <button type="button" class="aw-close-btn" data-aw-cl-close="1">✕</button>
      </div>
      <div class="aw-changelog-body">${pinHtml}${contentHtml}</div>
      <div class="aw-changelog-foot">${footBtns}${UI.changelogStatusMsg ? `<span class="aw-note-muted" style="margin-left:auto">${esc(UI.changelogStatusMsg)}</span>` : ''}</div>
    </div>`;
    cm.style.display = 'flex';

    const cBtn = cm.querySelector('[data-aw-cl-close]');
    if (cBtn) {
      cBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      };
    }
    const edTa = cm.querySelector('[data-aw-cl-editor]');
    if (edTa) {
      edTa.onclick = ev => ev.stopPropagation();
      edTa.oninput = () => { UI.changelogDraft = edTa.value; };
    }
    const edBtn = cm.querySelector('[data-aw-cl-edit]');
    if (edBtn) {
      edBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogDraft = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        UI.changelogEditMode = true;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const cancelBtn = cm.querySelector('[data-aw-cl-cancel]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const saveBtn = cm.querySelector('[data-aw-cl-save]');
    if (saveBtn) {
      saveBtn.onclick = ev => {
        ev.stopPropagation();
        const nextMd = String(UI.changelogDraft || '').trim();
        if (!nextMd) {
          UI.changelogStatusMsg = '公告内容不能为空';
          renderChangelogModal();
          return;
        }
        const beforeMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        if (beforeMd !== nextMd) writeChangelogStore(AW_CHANGELOG_PREV_KEY, beforeMd);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, nextMd);
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '已保存并设为当前公告母版';
        renderChangelogModal();
      };
    }
    const restoreBtn = cm.querySelector('[data-aw-cl-restore]');
    if (restoreBtn) {
      restoreBtn.onclick = ev => {
        ev.stopPropagation();
        const backup = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
        if (!backup) return;
        const current = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, backup);
        writeChangelogStore(AW_CHANGELOG_PREV_KEY, current);
        UI.changelogStatusMsg = '已还原为上一次保存的公告版本';
        renderChangelogModal();
      };
    }
    const copyBtn = cm.querySelector('[data-aw-cl-copy]');
    if (copyBtn) {
      copyBtn.onclick = ev => {
        ev.stopPropagation();
        const mdTxt = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        try {
          const nav = (doc && doc.defaultView && doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
            nav.clipboard.writeText(mdTxt);
            UI.changelogStatusMsg = '已复制当前公告 Markdown';
          } else {
            UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码';
          }
        } catch (e) { UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码'; }
        renderChangelogModal();
      };
    }
  }

  return {
    syncBuiltInChangelog,
    syncChangelogVersion: syncBuiltInChangelog,
    renderChangelogModal,
    checkAutoPopupChangelog,
    formatFeedbackMarkdown
  };
}

module.exports = {
  BUILT_IN_CHANGELOG_V155,
  createMapChangelogModal
};
