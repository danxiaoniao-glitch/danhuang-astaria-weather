// Built-in changelog content, version-synced changelog modal, and player feedback markdown formatter.

const {
  esc,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  getUiStorage
} = require('../host/domUtils');
const { SCRIPT_VERSION } = require('../../versioning');
const { resolveCodexOwnerDoc } = require('../host/docBridge');

const BUILT_IN_CHANGELOG_V155 = [
  '# 【版本安装须知】',
  '> 本拓展的所有前端视觉与交互模块均采用**独立解绑设计**：你可以随时在右上角「前端模块总控」关闭任意或全部前端界面（地图天象预报、正文天象浮窗、图鉴百科、手账本）。',
  '> 关闭视觉界面**不会影响**世界书注入、底层天气演算、`<weather_current>` 同步与剧情运行——即便全部关掉，**后台也会照常运转一切必要内容**。请根据自己设备的性能与个人阅读习惯**量力而行、按需开启**。',
  '',
  '---',
  '# 现在使用这个拓展+脚本，我（玩家）能拥有什么？',
  '1. **无额外API调用** | **日常Token不足1000**（单脚本仅约 236–393 Tokens，配世界书总览日常合计约 580–680 Tokens） | 独立前端 | 基于随机和动态三维权重抽取的**海量天气池**',
  '2. **持续更新**的世界书天气池条目，涵盖整个阿斯塔利亚大陆。不管你在哪里，本内容都可以适配',
  '3. **四大前端**内容：分别为 **地图天象预报 / 正文天象浮窗 / 图鉴百科 / 手账本**',
  '> 以下简略介绍，请自行体验探索更多。',
  '- **地图天象预报**：前端显示15个气象大区与细分微气候子区天气，全域兼容，告别单一天气。',
  '- **图鉴百科**：连接标准格式(`[DLC][天气/灾厄][xx天象]`)的前端图鉴百科，不用再去翻冗杂的世界书。',
  '- **手账本**：默认关闭，按需在酒馆魔棒菜单开启，记录旅途天象经历并支持跨存档同步。',
  '- **正文天象浮窗**：在正文触发天象条目之后，触发可读字号随文浮窗，并可跳转查看图鉴详情。',
  '### Q：哇，好多呀，但是我手机/其他设备不适配其中几个或者全部内容怎么办呢？这个天象拓展还能用吗？',
  'A：当然可以，抬头看一眼【版本安装须知】，所有的前端内容都是给玩家增加的本脚本真正效果的**视觉适配**，即便全关了，**后台也会运转一切必要内容**。',
  '### Q：哇，那...',
  'A：其他问题就留给以下**更新内容**解答吧，以下内容更新日报为脚本 **v1.2 ~ v1.6.x** 系列的所有更新内容，更早的就不贴了，看完这些再想想还有什么问题吧。',
  '> 不管是好奇，还是在游玩的过程中有了一些新问题，或许更新内容中藏着答案。',
  '',
  '---',
  '## v1.6.2 自由拖拉抓手修复 · 全向贴死边框 · 工具栏横竖排与 Token 公示折叠（2026-11-30）',
  '- **恢复四窗口自由拖拉宽高 + 防挡字固定底栏**：排查并修复 `v1.5.3`～`v1.6.1` 重构遗留的等比缩放限制，彻底恢复 **「子区」「调节」「总控」「地区详情」** 四大窗口 `↙` 抓手的 **独立自由拖拉宽高**（横向仅调宽、纵向仅调高，双击 `↙` 一键恢复默认尺寸并持久记忆）；抓手现固定在底部独立脚栏（`.aw-pop-foot` / `.aw-detail-foot`），再也不会浮压或遮挡「气象渲染档位」等底部内容。',
  '- **自定义布局抓手分离 + 四边 `0px` 贴死磁吸**：修复 HUD 编辑模式下工具栏 `✥`（拖动）与 `↙`（调整大小）手柄重叠挡按钮的问题（永远分居对角外侧并在贴边时自动内收）；取消底部 `165px` 禁区限制与边框强制留缝，加入 **`<= 6px` 贴边磁吸**，工具栏、星穹共鸣条、详情卡均可直接贴死上/下/左/右四条边框（`0px`）。',
  '- **弹窗智能避让 + 编辑态自由调整**：当工具栏拖到底部边缘时，子区/调节/总控弹窗自动改为**向上展开**；拖到左侧时自动左对齐并在右侧展开；自定义布局中选中四窗口时同步支持独立宽高拖拉。',
  '- **工具栏新增「横排 / 竖排」双模式**：在「前端模块总控 → 界面布局编辑」与「自定义布局」顶部栏均支持一键切换 **`工具栏:横排 / 工具栏:竖排`**；竖排展开时，右上角弹窗自动停靠在工具栏侧边不互挡。',
  '- **Token 公示默认折叠为单行**：将「前端模块总控」的 Token 估算改回默认折叠，平常只显示清爽一行 **`下一轮Token上传公示（实算 … Tokens）`**，需要核对氛围感与真实演算字数/Token 明细时点开即可。',
  '- **兼容提醒**：本版仅更新前端脚本（配套世界书基准仍为 `v1.6.0`），玩家无需重导世界书；可直接通过「总控 → 检查更新」一键云端热更。',
  '',
  '---',
  '## v1.6.1 脚本与世界书版本解耦兼容（2026-11-30）',
  '- **脚本与世界书独立演进不误报**：新增最低兼容世界书基准 `MIN_WORLDBOOK_VERSION`（当前 `1.6.0`）与仓库顶层 `version.json` 版本清单探测，彻底解除脚本小版本号与世界书版本号的硬绑定。',
  '- **跨版本兼容零折腾**：今后即使脚本升级至 `v1.6.2`、`v1.7.0` 乃至 `v2.0.0`，只要配套世界书仍处于兼容基准内（如 `v1.6.0`），均可直接判为 **`✓ 与脚本匹配`**，不再误报「世界书过旧」也不弹多余红点。',
  '- **升级提示更严谨**：仅当已安装世界书版本高于当前脚本要求时，才会提示玩家在「总控」一键升级/热更脚本，绝不错误引导降级世界书。',
  '',
  '---',
  '## v1.6.0 三段式版本规范 · 世界书健康体检与更新红点提醒（2026-11-30）',
  '- **启用三段式 SemVer 版本体系**：明确区分主更新与仅前端补丁维护（前端维护号递增无需重导世界书）；配套世界书《世界天象拓展》标注基准 `@version v1.6.0`，仓库新增 `version.json` 统一声明配套关系。',
  '- **无打扰小红点 + 云端热更新**：首次展开地图工具栏或打开「总控」时，后台静默查询 GitHub Tags API 与 jsDelivr（内置 **5 分钟本地缓存冷却**）；发现新前端、新版世界书或版本异常时，在 `天象 ▾` 与 `总控` 上亮起小红点，支持面板内一键热切换最新版或回退兼容版。',
  '- **世界书 7 态健康体检**：「总控」直接显示本地世界书状态与最新对比，自动排查 **`✓ 与脚本匹配` / 世界书过旧 / 脚本版本偏低 / 未导入或未绑定 / 全书已禁用 / 部分条目或同步桥禁用 / 新旧多版本冲突** 等安装问题。',
  '- **仓库精简与归档整理**：移除早期 `v1.1.0`～`v1.3.8` 等历史冗余版本与多余开发/加载文件，统一保留最新稳定版入口。',
  '',
  '---',
  '## v1.5.5 正文天象浮窗修复 · 跨文档查找与流式跨节点兼容（2026-11-30）',
  '- **解决新版酒馆下正文浮窗彻底失效 Bug**：兼容 `await import` 方式加载时的 `TavernHelper` 命名空间，补全多文档窗口与 Shadow/聊天根节点定位，确保浮窗能稳定抓到 `.mes_text` 正文段落。',
  '- **修复跳过判定范围与跨标签词条高亮**：将 `isNodeSkipped` 严格限制在 `.mes_text` 内部（仅跳过思考块 `.mes_reasoning` / `.thinking` / `<details>` 等非正文区域，不再误跳整条回复）；支持词条内部夹杂加粗/斜体等内联标签时的跨节点匹配，并在词典或开关变更后自动清空缓存全量补扫。',
  '- **初始化隔离与诊断增强**：隔离各子模块启动异常避免相互连坐，并保留 `TF-DBG` 诊断日志便于排查正文浮窗命中情况。',
  '',
  '## v1.5.4 自定义布局回归',
  '- **界面布局**：在总控进入自定义布局，拖移工具栏、星穹条和详情卡，缩放各区块；右上三窗跟随工具栏并独立记忆大小，一键重置。',
  '- **总控常驻公示**：打开即可查看 Token 消耗估算；已收录天象默认按原权重的 4% 参与随机池。',
  '',
  '## v1.5.3 极简回归重构（2026-11-30）',
  '- **回归三大支柱与前端模块收口**：总控集中管理 **地图天象预报 / 正文天象浮窗 / 手账本**，图鉴由地图工具栏直接打开；「手账本」默认关闭并仅保留酒馆魔棒菜单（`#extensionsMenu`）唯一入口；取消顶部尊位长横幅与独立开关，迁入左下角共鸣小条且仅在第六层级以上单行紧凑显现。',
  '- **地图右上角总收纳开关**：新增持久化总收纳按钮（默认收起），桌面与移动端（`<= 720px`）清爽不挡地图，点击一键展开图鉴、子区、调节与总控。',
  '- **正文天象浮窗放大与字号自定义**：默认正文字号提升至 `15px`（标题 `16px` / 行高 `1.65`），支持在前端模块总控内实时调节字号并持久保存，清理浮窗冗余按钮。',
  '- **右上角小窗口适配**：子区、调节、总控统一在工具栏下方互斥展开；左下角 `↙` 拖拉缩放（`70%~145%`）并分别记忆，双击拉手或在总控重置。取消全地图布局编辑，不再因布局设置移动地图元素或隐藏原版标点。',
  '- **手账外观单行切换**：作用范围、字体、字号、纸页、配色合为一排左右切换器；导入按需展开，小屏可横向滚动。',
  '- **天象图鉴极简减负**：全面去 Emoji，风格收进 `样式 ▾`、探索切换精简为两字 `隐藏 / 全览`、主筛选两字化（`全部 / 本区 / 已录 / 增权 / 降权 / 暂退`）、层级与全局池规则分别折叠收进 `层级 ▾` 与 `偏好 ▾`，详情页权重与暂退合并为紧凑分段控件。',
  '',
  '## v1.5.2 子区真值一统 · 突发覆写 · 五处自洽修复 · Token 深度瘦身与低饱和莫兰迪视觉（2026-11-29）',
  '- **子区实况为唯一真值 + 突发覆写**：取消大区与当前子区两张皮，当前大区与 `<weather_current>` 直接同步当前所在子区；若突发强天象/灾厄与基础天色冲突，强制覆写当前天色并标注「突发覆写 · 原预报」，详卡并入本大区各子区极简实况且支持点选子区联动未来三日与四时段预报。',
  '- **五处气象与地理逻辑自洽修复**：极北白夜全面禁用「星夜/夜空」文案并屏蔽纯夜天象；雨雪/浓雾展示湿度至少托底「微润」；结界内改以「恒温常润（庇护生效中）」为主条并将城外雪暴退为灰色副注；全大陆魔力涨/落潮期间避让局部魔力异象；移除帝都残余宽泛别名、对齐「地动」跨风语草原设定并修正「祝圣恩典日」举例锁死。',
  '- **大幅压缩日常 Token**：`<weather_lore>` 仅按第一视角手记+景象+旅途钩子白名单投递并剥除本地条件字段，同天象连续 2～3 回合仅投递 25 字续效提醒（支持删楼/重 roll 回溯重算）；`<weather_current>` 精简单行键值，「全大陆14区简况」默认关闭（可按需自选）；星穹节点同步遵循暂退随机池与禁用状态。',
  '- **莫兰迪低饱和度纯色三维条**：统一大区详卡与子区列表的寒暑（暖陶赭 `#c4885a`）、水汽（莫兰迪灰蓝 `#688fad`）、魔力（莫兰迪灰紫 `#8c80ab`）极简低饱和纯色视觉。',
  '',
  '## v1.5.1 专项深度审计修复 · 子区视图重构 · 布局拖拽与全窗缩放（2026-11-29）',
  '- **子区排除与子区误锁修正**：`parseSubRegionIds` 过滤「帝国」等大区泛指词及 `（如…）` 示例清单，消除「台风」「太阳雨」等天象误锁入帝都等内陆子区的问题；对齐「索莱尔沿海」地理描述，并修复分号/括号后排除子句（如 `亦不可见`）被截断漏剔与白港等局部子区排除失效问题。',
  '- **霞光闸门与叙事清洗加固**：兼容世界书词条名 `霞光` / `绚丽霞光`，恢复晨昏与非雪非暴风条件限制；`<gametxt>` 正文提取后强制同步剥离嵌套 `<thinking>` / `<thought>` / `<cot>` / `<reasoning>` / `<analysis>` / `<details>` 等思考块，防止误解锁图鉴。',
  '- **同级浮窗互斥 + 子区竖版抽屉重构**：统一收拢 `closeOtherPanels` 互斥切换（解决先点子区再点大区或图鉴叠窗）；修复顶部大区 Tab 被 Flex 压缩裁剪及本大区子区气候注释缺失问题；新增大区气候渐变页眉、特殊天象左高亮边线、紧凑三维微条与像素级右下角斜拉宽高。',
  '- **修复 HUD 布局编辑拖拽并扩展四大主窗独立缩放**：补齐 `.aw-hud-editable` 触控拦截屏蔽与 `transformOrigin` 对齐（电脑鼠标与手机触屏皆可拖移工具栏/星穹栏/尊位条），并在「布局编辑模式」新增 **图鉴窗 / 手札窗 / 子区窗 / 调节窗** 四大主窗独立缩放与重置。',
  '',
  '## v1.5.0 气象子区竖版预报 · 魔棒手账入口 · 去Emoji与布局自定义（2026-11-29）',
  '- **15 大区细分气象子区 + 竖版气象预报**：依据阿斯塔利亚真实地理将 15 大区细分为 50 余处微气候子区（支持世界书按具体地名或 `适用子区:` 精准生效）；工具栏与详卡新增 **「子区预报」** 竖版可滑动列表，总控新增 **「附带本大区子区实况」** 与 **「全大陆14区简况」** 自由搭配省流。',
  '- **天象手账本迁入右侧魔棒菜单（`#extensionsMenu`）**：移除输入栏左下角易误触的图标，改为魔棒扩展菜单内的纯文字 **`天象手账本`** 入口，归还聊天输入栏原生肌肉记忆。',
  '- **全界面去 Emoji + 界面布局自定义编辑**：清理图鉴、手札、调节及权重按钮的多余 Emoji；手机端工具栏右对齐防重叠；总控新增 **「界面布局编辑」**，可独立显隐顶部快捷按钮、按住任意拖动工具条/星穹栏/尊位条并单独缩放大小且持久记忆。',
  '',
  '---',
  '## v1.4.3 权重控制迁入图鉴 · 全域竖排横幅 · 手账撕页/相册修复（2026-11-29）',
  '- **权重控制全面迁入图鉴**：移除地图预报详卡内易误触的手机端长按/右键加权，将 **「提高权重」「降低权重(4%)」「暂退随机池」** 全部统一收纳到 **「图鉴」** 顶栏按钮中，一键开启/取消且互斥防冲突。',
  '- **图鉴防看腻与随机池调度拓展**：图鉴与总控新增 **「已收录自动避让（正常 / 自动降权 4% / 自动暂退随机池）」** 与 **「防看腻：预报隐藏已收录天象」** 开关，已解锁条目完整保留在图鉴中随时可查阅或恢复。',
  '- **全域通用天象（如魔力涨潮/魔力落潮）左下角竖排并列**：全大陆同期通用的星穹/魔力潮汐不再重复刷屏挂满 14 个地区气泡，而是与 **「永夜」** 统一收纳在地图左下角 **竖向并列小横幅区**，同时触发时上下整齐并列，点击横幅直达图鉴。',
  '- **手账本撕页与手机端相册选图修复**：修复酒馆变量深度合并导致的「撕掉的纸页复活到排序末尾」Bug；优化移动端相册触发器寿命与离屏挂载，手机端选择图片可正常拉起系统相册/图库并完成贴纸/自定义纸页。',
  '',
  '---',
  '## v1.4.2 手机端手札红色书签拖动与位置记忆（2026-11-29）',
  '- **手札新增底部红丝带/外框拖动与记忆**：按住手札底部的 **红色书签丝带（或手札外圈皮革边缘）** 即可自由拖动整本手札，松手自动 **记忆位置** 并在下次打开时恢复；**双击红色书签** 可一键居中复位。',
  '- **手机端防顶部裁切夹紧**：手札容器改用动态视口高度（`100dvh`）并结合可视区域边界夹紧，打开或重绘时自动把越界偏移拉回可见屏幕内，避免手札上移只露下半截。',
  '',
  '---',
  '## v1.4.1 尊位冠冕折叠与总控开关修复（2026-11-29）',
  '- **解决手机端「尊位冠冕」长文本霸屏**：若存档 `神位/法则` 字段写有整段战斗技能说明书，顶部尊位横幅默认自动收敛为单行短标题胶囊（不再撑成半屏椭圆大块）；如有完整全文，可点横幅上的 **`详情 ▾`** 在限高可滑动浮层内查看或收起。',
  '- **新增随时关闭入口**：横幅右上角新增 **`×`** 一键隐藏按钮，同时在 **「前端模块总控」** 内新增 **`尊位冠冕横幅`** 独立开关（默认开启，可随时一键关闭）。',
  '',
  '---',
  '## v1.4.0 稳定正式版（2026-11-29）',
  '### 1. 「前端模块总控」瘦身 + 折叠说明 + 左下角缩放小抓手',
  '- **默认不霸屏**：为「前端模块总控」收紧默认高度并补齐与「天象视图调节」一致的左下角缩放小抓手（`↙` 拖拽调宽高并记忆）。',
  '- **解释全部收进折叠区**：将「天象交互演算强度」「附带全大陆14区简况」「正文天象识别框」下方的大段规则解释与 Token 实算明细收进可点开折叠栏，默认只保留清晰的标题、按钮与核心切换项。',
  '### 2. 问题反馈窗口移除无效的「上传截图」按钮',
  '- 去掉了此前无法随剪贴板/跳转带走的「上传截图(0/4)」按钮，简化为：填写报告后点「复制规范报告」，再到作者 Discord / GitHub 主页粘贴并直接附上截图即可。',
  '### 3. 世界书 1.0.2（11 版）全条目扫描与双区兼容性加固',
  '- 全量核验《世界天象拓展 1.0.2》106 条目，补全 `星环连闪`（星穹全域排极北）与 `黑色地狱`（城邦/村镇/街区/港口）的大区映射，确保 103 条启用条目 100% 正常触发与入鉴。',
  '',
  '---',
  '## v1.3.9 常驻命名去版本号优化（2026-11-29）',
  '- **脚本名称去除版本号后缀**：导出脚本正式统一命名为 **`阿斯塔利亚 · 世界天象预报`**（开发版为 **`阿斯塔利亚 · 世界天象预报 [开发版]`**），保留原脚本唯一 `id` 以便玩家覆盖升级；从此使用「前端模块总控 → 云端热更新」升版时，不再出现酒馆列表名仍停留在旧版本号（如 `v1.3.4`）的视觉错位，实际运行内核版本直接在「前端模块总控」标题栏实时显示。',
  '',
  '---',
  '## v1.3.8 贴图去框与热更不掉线修复（2026-11-29）',
  '### 1. 移除手札 PNG / 自导表情图片周围的圆角软阴影框',
  '- 移除 `.aw-mb-stk-img` 上残留的 `box-shadow` 与 `border-radius`（`MB_STYLE_VER` 同步升至 `1.3.10` 自动热刷新样式），上传透明底 PNG 贴纸与表情包恢复 100% 干净贴合纸面，不再多出一圈圆角阴影卡片底。',
  '### 2. 修复更新/热更脚本时被强制整页刷新踢回主页或空白聊天窗口',
  '- 取消老版本在每次升级版本或云端热更后 5 秒强行执行整页刷新（`location.reload()`）的机制：仅在**真正首次安装**（从未初始化过）时才提示一次刷新；后续所有版本覆盖导入或 jsDelivr 云端热更均原地无缝接管，不再把你踢回酒馆主页或空白新窗口。',
  '',
  '---',
  '## v1.3.7 极限压缩 & 口径同步更新（2026-11-29）',
  '### 1. 进一步压缩 `<weather_current>` + 新增「附带全大陆14区简况」省流开关',
  '- 再次瘦身 `<weather_current>` 固定指令（去除与蓝灯重复的表述，并校准为更贴近主流模型的中文 Token 估算系数）：开启 14 区简况时日常回合仅 **`446 字 / 约 393 Tokens`**；在「前端模块总控」关闭 **「附带全大陆14区简况」** 后，单轮 `<weather_current>` 直接降至 **`282 字 / 约 236 Tokens`**！',
  '### 2. 全站宣传口径诚实同步为「日常Token不足1000」',
  '- 将原先「日常Token不足400」统一更新为 **「日常Token不足1000」**（完整计入世界书蓝灯总览约 `194–290 Tokens` 与全大陆 14 区简况约 `157 Tokens`）：世界书 `(9)` + 脚本日常普通回合合计约 **`683 Tokens`**（若同步采用极简版世界书总览并关闭 14 区简况，可压低至约 **`430 Tokens`**）；触发特殊天象时动态内联 `<weather_lore>` 正文（普通晴雨天 **0 Token**），合计约 **`1,100–1,600 Tokens`**。',
  '',
  '---',
  '## v1.3.6 稳定更新公告（2026-11-29）',
  '### 1. 热更版本号指引 & 脚本内置公告自动同步',
  '- **热更版本号请以「鸽子乐园」为准**：在「前端模块总控 → 云端热更新与公告」填写目标版本号时，**请输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（最快同步显示为鸽子乐园）**。',
  '- **内置公告跨版本自动同步**：修复升级新版脚本后本地旧公告缓存可能遮盖新版日志的问题；每次脚本升级都将自动同步展示最新内置公告（旧自定义备注仍会自动备份至「还原上一次公告」）。',
  '### 2. 提交给思维链/正文的格式说明',
  '- 通过全局轻量桥梁世界书 `阿斯塔利亚天象同步`（`at_depth` 深度 `2` / `system` 角色，思维链与正文均可直接读取）向上下文末尾注入纯文本 XML 标签：',
  '  1. `<weather_current>...</weather_current>`（每轮必发）：包含 `[系统接管声明]`、当前时间节点、所属气象区、天色/结界/星穹/特殊天象、可选的其余 14 大区简况、演算规则行与正文识别框指令。',
  '  2. `<weather_lore>...</weather_lore>`（仅当本轮触发大区特殊天象或局部偶遇天象时动态内联当轮 1~2 条完整设定正文；普通晴雨天 **0 Token**）。',
  '- 世界书 `[DLC][灾厄][随机灾厄调度器]` 为本地 EJS 脚本，平时无灾厄时渲染输出 **0 Tokens**。',
  '',
  '---',
  '## v1.3.5 稳定优化版（2026-11-29）',
  '### 1. 前后端 Token 联合极简瘦身（完整保留全部设定）',
  '- 与《世界天象总览 1.0.2》全面对准：精简 `<weather_current>` 冗余表述与重复规则（移除旧版双 d20 骰过时提示、合并重复红线、明确识别框以当前开关为准），单轮固定指令字数显著下降约 **32%–35%**，同时 100% 保留全部规则、叙事红线与「最真实演算 [测试版]」探索机遇等机制。',
  '### 2. 修复手札同轮重复塞纸 & 撕页后紫色漏纸角标反复亮起',
  '- **根治同轮多塞纸页**：收口消息发送前事件（`MESSAGE_SENT`）与 AI 回复后 `350ms` MVU 延迟同步的时间戳去重键，同时在开启「手札自动收录」首获成页时同步记录去重键，杜绝同一轮正文中同一天象被重复塞进多张纸页。',
  '- **修复撕页/查看后角标同轮反复提醒**：打开手札、撕毁纸页或处理收容筐后立即锁定当前回合已阅状态（跨同轮刷新/编辑/设置改动均保持静默），直到推入下一轮新正文或重抽（Swipe）出现新天象时才再次轻提醒。',
  '',
  '---',
  '## v1.3.4 稳定版更新公告（2026-11-29）',
  '### 1. 新增「天象雷达」：三维数学演算可视化（默认折叠 · 严格保密未收录条目）',
  '- 打开图鉴（无论探索模式或全览模式）任意条目时，顶部先呈现极简不占画面的「天象雷达」摘要行（动态实时算出当前大区的触发概率 % 与寒暑/水汽/魔力三维契合度 %）。',
  '- 点击后逐步展开等边三角工程雷达图、权重公式拆解（`P ≈ 池门控 × 权重 / 总权`）与「如何提高触发概率」实操指南（指导跨区移动、时令时段、三维数值调律方向）；**未收录的 `???` 条目严格隐藏原名**，只提示「设本天象为寻象追寻」，完整守护探索惊喜。',
  '### 2. 新增「最真实演算 [测试版] / 氛围感渲染」切换开关（Token 消耗全透明公示）',
  '- **【测试版】免责与反馈说明**：目前 **最真实演算仍处于测试阶段，作者本人尚未实机全量长测**，后续将持续根据大家的实际体验打磨成正式版。游玩中若遇到过强判定、误判或玩法建议，请务必通过右上角 **「前端模块总控 → 问题反馈与交流窗口」** 按规范模板投递或附带截图联系作者！',
  '- **底层运作与 Token 上传全透明公示**（本开关**不会**改变任何后台天气概率与三维气候模拟，只切换 `<weather_current>` 注入给正文 AI 的规则行；前端面板实时核算当前整段 Token）：',
  '  - **氛围感渲染（默认安全 · 规则行 51 字 / 约 75 Tokens）**：下发红线约束——天象主要渲染生态景致与非战斗互动，严禁 AI 借天象擅改战斗协议数值或凭空制造必死绝境。',
  '  - **最真实演算（测试版 · 规则行 137 字 / 约 196 Tokens，比默认仅多 +86 字 / 约 +121 Tokens）**：解除非战斗红线——要求 AI 依照真实物理/生态因果演算当前天象与极端灾厄对人体、探索与战斗的实质影响（如雷雨触电、冰雹砸伤扣血、狂风暴雨带来意外探索机遇或真实生死危机，但仍要求公正自洽、禁止无端脱离实况秒杀）。',
  '### 3. 新增「正文天象识别框」自定义窗口（兼容 `can改预设` 等对白协议）',
  '- 为解决热门 `can改预设` 等把人物台词框在 `「…」` 里、与旧版 `「天象名」` 引号嵌套撞车导致角色说话截断/小词条失效的问题，在 **「前端模块总控」** 开放动态框符号配置：默认推荐 **`『』`**，并支持一键切换 **`『』` / `「」` / `【】` / `[]` / `《》`** 或输入自定义成对符号（如 `〔〕`、`<< >>`）。',
  '- 脚本仅按玩家选定的框符号提取正文天象名并高亮收录，同时同步写入 `<weather_current>` 通知 AI 照此括号输出（之后也会同步配合世界书做对齐），彻底规避对白引号碰撞。',
  '### 4. 移动端彻底兼容收口 + 创意工坊杂码清理 + 常用表情与 PNG 拖拽发白修复',
  '- **手机端彻底适配**：手账本默认非全屏（`86vw × 62vh` 兼顾屏幕上限），轻点书外暗底即关；支持在「前端模块总控」手动微调手账本宽高；小屏工具抽屉新增滚动限高、贴纸底栏自动换行限宽，防溢出手机屏幕（`v1.3.1` 老版本曾有的“正文后自动跳手账窗”也已从 `v1.3.3` 起永久取消）。',
  '- **清除创意工坊透传源码块**：自动剥离世界书条目里携带的 `<%# poem-workshop-meta... %>` 隐藏注释（包括旧工坊 `V1.3.1` 提示文字），图鉴与手札阅读清爽无乱码。',
  '- **彻底根治常用表情与自导 PNG 拖拽发白**：强刷新版样式表（`MB_STYLE_VER 1.3.9` / `STYLE_VER 1.3.4`），取消会导致浏览器半透明发白拖影的原生 HTML5 拖拽，改为 100% 不透明实时贴图代理拖拽（电脑鼠标与手机触屏均可用），同时去掉选中框白雾遮罩与移动端长按泛白高亮。',
  '',
  '---',
  '## v1.3.3 完整更新内容（2026-11-28 · 未公开发布版汇总）',
  '### 1. 免 Tag 云端热更 & 内置更新公告弹窗',
  '- 永久挂载官方仓库 `danxiaoniao-glitch/danhuang-astaria-weather`，无需玩家自填网址，在「前端模块总控」输入目标版本号即可拉取新版（兼容 `@main` 直传 JSON 与 `dist` 打包脚本）。',
  '- 总控内直接弹出可滑动 Markdown **内置更新公告窗口**，并支持点击「编辑公告」保存个人备注或「还原上一次公告」。',
  '### 2. 图鉴「权重降低」极低频过滤（保留图鉴阅读）',
  '- 针对“天帷大彗”等高频天象支持在总图鉴一键按下 **权重降低**（降至约 4% 极低随机权重，不再刷屏，但仍保留完整图鉴阅读；顶栏支持筛选 `已降权(N)` 与 `全部恢复权重`）。',
  '### 3. 天象手札真图层分离 & 无损原图 & 双上传',
  '- 选中贴纸的控制框与底部工具栏独立悬浮在最高层，不再破坏真实前后叠放顺序；`顶 / ▲ / ▼ / 底` 支持清晰调序；上传与拖拽保留无损原图不模糊，且区分 **上传临时贴图**（仅当页有效）与 **上传常用表情**（全存档复用）。',
  '- 永久取消 AI 回复后自动弹窗与开局强行写页，「手札自动收录」默认关闭，新收风物仅以左下角紫色漏纸角标静默轻提醒。',
  '### 4. 界面视觉统一 & 多分区问题反馈窗口',
  '- 统一「前端模块总控」与天象视图的美术风格；底部折叠式反馈箱支持 `使用 Bug / 优化建议 / 天象灵感 / 授权联系 / 其他反馈`，一键复制规范报告、附带截图或直达作者 Discord / GitHub 提交。',
  '',
  '---',
  '## v1.3.2 完整更新公告（2026-11-28 · 未公开发布版汇总）',
  '### 1. 「递给角色看」：让正文里的 NPC 亲手翻看你的手账',
  '- **仅传这页文字（实时算字数与 Token）**：打开菜单按此刻正文实算字数与预估 Token；启用后下轮静默附上本页年份、地区、跨档来源与日记全文，发完自动卸下，后续轮次恢复 **0 Token**。',
  '- **拍这页快照 + 文字给 AI 看**：本地生成一整页带纸纹、排版、贴纸与自制表情包的 PNG 快照，直接塞进酒馆发图栏，并在后台同步附带文字原文（**防止贴纸或大表情遮住文字让 AI 看不清**）。',
  '- **常驻可拖动提醒条 & 全界面状态同步**：启用后右下角出现可拖动提醒窗，点 `✕` 仅收起窗口不会取消递送，随时点 **取消启用** 即可撤回。',
  '### 2. 纸页防泛滥机制：「纸页收容筐」与「撕页销毁」',
  '- **首次遇见直发，后续重复进筐**：图鉴尚未收录某天象时触发即直发空白专属纸页；已有收录后重复撞见则静默折叠进扉页 **`纸页收容(N)`**；跨档开启 `???` 神秘模式时，新档首次真遇见会另发一张 **（新途）** 专属空白纸页。',
  '- 支持在收容筐随时 **取页 / 销毁 / 清空纸库**，每页右上支持 **撕页 → 确认撕毁**（只移出手账与该页贴纸，不抹掉大图鉴收录履历）。',
  '### 3. 跨存档专属溯源标题：铭记每一段旅程的来处',
  '- 导入过往日记或通过防炸档保险箱捞回旧忆时，老纸页顶部会专门亮出 `溯源 · 《旅程名》` 眉标（改名及快照页眉实时同步）。',
  '### 4. 「Aa 字体/纸纹」大扩展：每页独立定制 + 一键全本 + 自由导入',
  '- 支持单页独立切换 **左页 / 右页 / 全本通用**（附 `一键全本兼容` 与 `本页恢复全本`）、`11px – 26px` 字号与 5 种纸页格式（虚线/空白/横线/方格/点阵）；支持填写字体名、CSS 链接或本地上传 `.ttf / .otf / .woff2`，以及导入书页底图/平铺纸纹（淡雅垫底 / 轻纱透图 / 平铺纸纹）。',
  '### 5. 手账拼贴手感全面减负',
  '- 开启工具栏点击表情/短句/上传图片时生成位置自动避让上方工具面板；拖曳表情或移动贴纸时工具栏自动半透明隐身；选中后仅保留右下角单柄三向调宽/高/比例，配合下方微型条直接输入字号与原地改色。',
  '',
  '---',
  '## v1.3.1 既往版本回顾（2026-11-27 · v1.2.0 ~ v1.3.1）',
  '- **正文天象浮窗 & 迷你图鉴**：正文出现天象词条高亮标注，悬停/点击弹出极简浮窗与插图高清大图预览，并可跳转迷你图鉴。',
  '- **四大模块自由总控 & 通用制作台**：可随时独立开关各视觉模块；签订《天象共创公约》后可自制新天象写入世界书。',
  '- **尊位高光提醒 & 跨存档实体手账本**：触发第六层级「尊位」顶部金色氛围横幅；零 Token 随身手账支持一键拾取本轮记忆、手写便签与贴纸表情、`.txt` 跨档导入导出与「防炸档保险箱」。'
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
    return syncBuiltInChangelog(opts.scriptVersion || SCRIPT_VERSION || '1.6.2');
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
      `## [${catText}] 《阿斯塔利亚 · 世界天象预报》 v${curVer}`,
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
      cm = doc.createElement('div');
      cm.id = '__aw_changelog_modal__';
      cm.setAttribute('data-aw-ignore', '1');
      if (doc !== UI.doc) cm.setAttribute('data-aw-top-portal', '1');
      (doc.body || doc.documentElement).appendChild(cm);
    }
    cm.onclick = ev => {
      if (ev && ev.target === cm) {
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      }
    };
    UI.changelogModal = cm;
    syncBuiltInChangelog(opts.scriptVersion || SCRIPT_VERSION || '1.6.2');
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
