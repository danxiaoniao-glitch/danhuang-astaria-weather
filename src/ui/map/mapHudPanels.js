// Map HUD panels: toolbar, settings popover, modules master popover,
// changelog modal, region detail card, and vertical sub-region forecast drawer.

const {
  esc,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  getUiStorage
} = require('../host/domUtils');
const { bindWindowScaleGrip, bindCornerResizeGrip } = require('../host/gestureKit');
const { createTokenStatsHelper } = require('../units/tokenStatsUnit');
const { renderNDimViewHtml } = require('../units/ndimViewUnit');
const { renderWeatherIcon } = require('../../icons');
const { parseBracketPair } = require('../../loreScanner');
const { getRealismTokenStats } = require('../../bridge');
const { computeRegionSubRegions, buildRegionSchedule, resolveDisplayMoistLabel } = require('../../engine');
const { REGIONS, REGION_BY_ID } = require('../../regions');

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
  'A：其他问题就留给以下**更新内容**解答吧，以下内容更新日报为脚本 **v1.2 ~ v1.5.x** 系列的所有更新内容，更早的就不贴了，看完这些再想想还有什么问题吧。',
  '> 不管是好奇，还是在游玩的过程中有了一些新问题，或许更新内容中藏着答案。',
  '',
  '---',
  '## v1.5.5 正文浮窗与宿主兼容修复',
  '- **宿主兼容**：支持通过 `await import` 加载时解析 `TavernHelper` 命名空间，并隔离初始化各环节的异常。',
  '- **正文天象浮窗**：重新开启即恢复高亮，支持跨加粗等内联标签识别，并自动补扫流式文本。',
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
  '- **权重控制全面迁入图鉴**：移除地图预报详卡内易误触的手机端长按/右键加权，将 **「🎯 提高权重」「⏬ 降低权重(4%)」「🚫 暂退随机池」** 全部统一收纳到 **「📖 图鉴」** 顶栏按钮中，一键开启/取消且互斥防冲突。',
  '- **图鉴防看腻与随机池调度拓展**：图鉴与总控新增 **「已收录自动避让（正常 / 自动降权 4% / 自动暂退随机池）」** 与 **「防看腻：预报隐藏已收录天象」** 开关，已解锁条目完整保留在图鉴中随时可查阅或恢复。',
  '- **全域通用天象（如魔力涨潮/魔力落潮）左下角竖排并列**：全大陆同期通用的星穹/魔力潮汐不再重复刷屏挂满 14 个地区气泡，而是与 **「☾ 永夜」** 统一收纳在地图左下角 **竖向并列小横幅区**，同时触发时上下整齐并列，点击横幅直达图鉴。',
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
  '- **新增随时关闭入口**：横幅右上角新增 **`×`** 一键隐藏按钮，同时在 **「⚙ 前端模块总控」** 内新增 **`尊位冠冕横幅`** 独立开关（默认开启，可随时一键关闭）。',
  '',
  '---',
  '## v1.4.0 稳定正式版（2026-11-29）',
  '### 1. 「⚙ 前端模块总控」瘦身 + 折叠说明 + 左下角缩放小抓手',
  '- **默认不霸屏**：为「⚙ 前端模块总控」收紧默认高度并补齐与「天象视图调节」一致的左下角缩放小抓手（`↙` 拖拽调宽高并记忆）。',
  '- **解释全部收进折叠区**：将「天象交互演算强度」「附带全大陆14区简况」「正文天象识别框」下方的大段规则解释与 Token 实算明细收进可点开折叠栏，默认只保留清晰的标题、按钮与核心切换项。',
  '### 2. 问题反馈窗口移除无效的「上传截图」按钮',
  '- 去掉了此前无法随剪贴板/跳转带走的「上传截图(0/4)」按钮，简化为：填写报告后点「复制规范报告」，再到作者 Discord / GitHub 主页粘贴并直接附上截图即可。',
  '### 3. 世界书 1.0.2（11 版）全条目扫描与双区兼容性加固',
  '- 全量核验《世界天象拓展 1.0.2》106 条目，补全 `星环连闪`（星穹全域排极北）与 `黑色地狱`（城邦/村镇/街区/港口）的大区映射，确保 103 条启用条目 100% 正常触发与入鉴。',
  '',
  '---',
  '## v1.3.9 常驻命名去版本号优化（2026-11-29）',
  '- **脚本名称去除版本号后缀**：导出脚本正式统一命名为 **`阿斯塔利亚 · 世界天象预报`**（开发版为 **`阿斯塔利亚 · 世界天象预报 [开发版]`**），保留原脚本唯一 `id` 以便玩家覆盖升级；从此使用「⚙ 前端模块总控 → 云端热更新」升版时，不再出现酒馆列表名仍停留在旧版本号（如 `v1.3.4`）的视觉错位，实际运行内核版本直接在「⚙ 前端模块总控」标题栏实时显示。',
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
  '- 再次瘦身 `<weather_current>` 固定指令（去除与蓝灯重复的表述，并校准为更贴近主流模型的中文 Token 估算系数）：开启 14 区简况时日常回合仅 **`446 字 / 约 393 Tokens`**；在「⚙ 前端模块总控」关闭 **「附带全大陆14区简况」** 后，单轮 `<weather_current>` 直接降至 **`282 字 / 约 236 Tokens`**！',
  '### 2. 全站宣传口径诚实同步为「日常Token不足1000」',
  '- 将原先「日常Token不足400」统一更新为 **「日常Token不足1000」**（完整计入世界书蓝灯总览约 `194–290 Tokens` 与全大陆 14 区简况约 `157 Tokens`）：世界书 `(9)` + 脚本日常普通回合合计约 **`683 Tokens`**（若同步采用极简版世界书总览并关闭 14 区简况，可压低至约 **`430 Tokens`**）；触发特殊天象时动态内联 `<weather_lore>` 正文（普通晴雨天 **0 Token**），合计约 **`1,100–1,600 Tokens`**。',
  '',
  '---',
  '## v1.3.6 稳定更新公告（2026-11-29）',
  '### 1. 热更版本号指引 & 脚本内置公告自动同步',
  '- **热更版本号请以「鸽子乐园」为准**：在「⚙ 前端模块总控 → 云端热更新与公告」填写目标版本号时，**请输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（最快同步显示为鸽子乐园）**。',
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
  '- **【测试版】免责与反馈说明**：目前 **最真实演算仍处于测试阶段，作者本人尚未实机全量长测**，后续将持续根据大家的实际体验打磨成正式版。游玩中若遇到过强判定、误判或玩法建议，请务必通过右上角 **「⚙ 前端模块总控 → 问题反馈与交流窗口」** 按规范模板投递或附带截图联系作者！',
  '- **底层运作与 Token 上传全透明公示**（本开关**不会**改变任何后台天气概率与三维气候模拟，只切换 `<weather_current>` 注入给正文 AI 的规则行；前端面板实时核算当前整段 Token）：',
  '  - **氛围感渲染（默认安全 · 规则行 51 字 / 约 75 Tokens）**：下发红线约束——天象主要渲染生态景致与非战斗互动，严禁 AI 借天象擅改战斗协议数值或凭空制造必死绝境。',
  '  - **最真实演算（测试版 · 规则行 137 字 / 约 196 Tokens，比默认仅多 +86 字 / 约 +121 Tokens）**：解除非战斗红线——要求 AI 依照真实物理/生态因果演算当前天象与极端灾厄对人体、探索与战斗的实质影响（如雷雨触电、冰雹砸伤扣血、狂风暴雨带来意外探索机遇或真实生死危机，但仍要求公正自洽、禁止无端脱离实况秒杀）。',
  '### 3. 新增「正文天象识别框」自定义窗口（兼容 `can改预设` 等对白协议）',
  '- 为解决热门 `can改预设` 等把人物台词框在 `「…」` 里、与旧版 `「天象名」` 引号嵌套撞车导致角色说话截断/小词条失效的问题，在 **「⚙ 前端模块总控」** 开放动态框符号配置：默认推荐 **`『』`**，并支持一键切换 **`『』` / `「」` / `【】` / `[]` / `《》`** 或输入自定义成对符号（如 `〔〕`、`<< >>`）。',
  '- 脚本仅按玩家选定的框符号提取正文天象名并高亮收录，同时同步写入 `<weather_current>` 通知 AI 照此括号输出（之后也会同步配合世界书做对齐），彻底规避对白引号碰撞。',
  '### 4. 移动端彻底兼容收口 + 创意工坊杂码清理 + 常用表情与 PNG 拖拽发白修复',
  '- **手机端彻底适配**：手账本默认非全屏（`86vw × 62vh` 兼顾屏幕上限），轻点书外暗底即关；支持在「前端模块总控」手动微调手账本宽高；小屏工具抽屉新增滚动限高、贴纸底栏自动换行限宽，防溢出手机屏幕（`v1.3.1` 老版本曾有的“正文后自动跳手账窗”也已从 `v1.3.3` 起永久取消）。',
  '- **清除创意工坊透传源码块**：自动剥离世界书条目里携带的 `<%# poem-workshop-meta... %>` 隐藏注释（包括旧工坊 `V1.3.1` 提示文字），图鉴与手札阅读清爽无乱码。',
  '- **彻底根治常用表情与自导 PNG 拖拽发白**：强刷新版样式表（`MB_STYLE_VER 1.3.9` / `STYLE_VER 1.3.4`），取消会导致浏览器半透明发白拖影的原生 HTML5 拖拽，改为 100% 不透明实时贴图代理拖拽（电脑鼠标与手机触屏均可用），同时去掉选中框白雾遮罩与移动端长按泛白高亮。',
  '',
  '---',
  '## v1.3.3 完整更新内容（2026-11-28 · 未公开发布版汇总）',
  '### 1. 免 Tag 云端热更 & 内置更新公告弹窗',
  '- 永久挂载官方仓库 `danxiaoniao-glitch/danhuang-astaria-weather`，无需玩家自填网址，在「⚙ 前端模块总控」输入目标版本号即可拉取新版（兼容 `@main` 直传 JSON 与 `dist` 打包脚本）。',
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
  '- **四大模块自由总控 & 天象创作台**：可随时独立开关各视觉模块；签订《天象共创公约》后可自制新天象写入世界书。',
  '- **尊位高光提醒 & 跨存档实体手账本**：触发第六层级「尊位」顶部金色氛围横幅；零 Token 随身手账支持一键拾取本轮记忆、手写便签与贴纸表情、`.txt` 跨档导入导出与「防炸档保险箱」。'
].join('\n');

function createMapHudPanels(ctx) {
  const c = ctx || {};
  const DEFAULT_GH_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
  const AUTHOR_DISCORD_URL = 'https://discord.com/channels/@danhuangniaopai';
  const FEEDBACK_ENDPOINT = typeof c.feedbackEndpoint === 'string' ? c.feedbackEndpoint : '';

  const SUBREG_CLIMATE_TINT = {
    clear: 'linear-gradient(135deg, rgba(245, 158, 11, 0.14), transparent 72%)',
    partly: 'linear-gradient(135deg, rgba(217, 119, 6, 0.10), transparent 72%)',
    cloudy: 'linear-gradient(135deg, rgba(100, 116, 139, 0.14), transparent 72%)',
    rain: 'linear-gradient(135deg, rgba(59, 130, 246, 0.15), transparent 72%)',
    thunder: 'linear-gradient(135deg, rgba(99, 102, 241, 0.17), transparent 72%)',
    snow: 'linear-gradient(135deg, rgba(147, 197, 253, 0.18), transparent 72%)',
    mist: 'linear-gradient(135deg, rgba(45, 212, 191, 0.13), transparent 72%)',
    wind: 'linear-gradient(135deg, rgba(16, 185, 129, 0.13), transparent 72%)',
    sand_heat: 'linear-gradient(135deg, rgba(234, 88, 12, 0.16), transparent 72%)'
  };

  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);

  const tokenStatsHelper = createTokenStatsHelper({
    getUI,
    getOpts,
    parseBracketPair,
    getRealismTokenStats,
    pageRegistry: c.pageRegistry
  });

  function savePrefs() { if (typeof c.savePrefs === 'function') c.savePrefs(); }
  function applyCardSizing() { if (typeof c.applyCardSizing === 'function') c.applyCardSizing(); }
  function applyBadgeScale() { if (typeof c.applyBadgeScale === 'function') c.applyBadgeScale(); }
  function applyForecastMarkerFade() { if (typeof c.applyForecastMarkerFade === 'function') c.applyForecastMarkerFade(); }
  function renderVeilAndBadges() { if (typeof c.renderVeilAndBadges === 'function') c.renderVeilAndBadges(); }
  function renderBadgesContent() { if (typeof c.renderBadgesContent === 'function') c.renderBadgesContent(); }
  function closeOtherPanels(keepKey) { if (typeof c.closeOtherPanels === 'function') c.closeOtherPanels(keepKey); }
  function renderAll(force) { if (typeof c.renderAll === 'function') c.renderAll(force); }
  function startHudEdit(ev) { if (typeof c.startHudEdit === 'function') c.startHudEdit(ev); }
  function resetHudLayout(ev) { if (typeof c.resetHudLayout === 'function') c.resetHudLayout(ev); }
  function editingTarget(key) {
    if (typeof c.editingTarget === 'function') return Boolean(c.editingTarget(key));
    const UI = getUI();
    return Boolean(UI.hudEditMode && UI.hudEditTarget === key);
  }
  function clampWindowScale(s) {
    if (typeof c.clampWindowScale === 'function') return c.clampWindowScale(s);
    const n = Number(s);
    return Number.isFinite(n) ? Math.max(0.7, Math.min(1.45, n)) : 1;
  }

  function makeGripCtx() {
    return {
      UI: getUI(),
      host: getHost(),
      savePrefs,
      applyCardSizing,
      clampWindowScale
    };
  }

  function cornerGripHtml(key) {
    return `<div class="aw-resize-grip" data-aw-resize="${key}" title="向左下拖动放大 · 双击恢复原始大小">↙</div>`;
  }

  function formatArrow(delta) {
    if (delta >= 4) return ' ↗';
    if (delta <= -4) return ' ↘';
    return '';
  }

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
      return getUiStorage(host) || (UI.doc && UI.doc.defaultView && UI.doc.defaultView.localStorage) || null;
    } catch (e) { return null; }
  }

  function syncChangelogVersion(curVer) {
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
    return syncChangelogVersion(opts.scriptVersion || '1.5.5');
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
    const Win = (UI.doc && UI.doc.defaultView) || host;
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
    const doc = UI.doc;
    if (!doc) return;
    let cm = UI.changelogModal && UI.changelogModal.isConnected ? UI.changelogModal : doc.getElementById('__aw_changelog_modal__');
    if (!UI.changelogOpen) {
      if (cm && cm.style) cm.style.display = 'none';
      return;
    }
    if (!cm) {
      cm = doc.createElement('div');
      cm.id = '__aw_changelog_modal__';
      cm.setAttribute('data-aw-ignore', '1');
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
    syncChangelogVersion(opts.scriptVersion || '1.5.5');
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
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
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

  function readUiPoolPolicy() {
    const opts = getOpts();
    const policy = typeof opts.getPoolPolicy === 'function' ? opts.getPoolPolicy() : null;
    const mode = policy && policy.unlockedMode;
    return {
      unlockedMode: mode === 'normal' || mode === 'mute' ? mode : 'downweight',
      hideSeenOnMap: Boolean(policy && policy.hideSeenOnMap)
    };
  }

  function renderModulesPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const host = getHost();
    const mp = UI.modulesPop;
    if (!mp) return;
    if (!UI.modulesOpen && !editingTarget('modules')) {
      mp.style.display = 'none';
      return;
    }
    mp.style.display = 'flex';
    applyCardSizing();

    const defaultRepo = String(opts.defaultCdnRepo || DEFAULT_GH_REPO);
    const cdnCfg = typeof opts.getCdnConfig === 'function'
      ? opts.getCdnConfig()
      : { enabled: false, repo: defaultRepo, targetVersion: opts.scriptVersion || '1.5.5', activeVersion: opts.scriptVersion || '1.5.5' };
    const curVer = String(opts.scriptVersion || (cdnCfg && cdnCfg.activeVersion) || '1.5.5');
    const tokenInfo = tokenStatsHelper.computeCurrentTokenStats();
    const { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled } = tokenInfo;
    const poolPolicy = readUiPoolPolicy();
    const key = `${UI.modMapView}|${UI.modTextFloat}|${UI.textFloatFontSize}|${UI.modMemoBook}|${UI.modMemoAutoCollect}|${rMode}|${cBrief}|${srBrief}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${bPair.raw}|${UI.bracketDraft}|${UI.memoWidthPct}|${UI.memoHeightPct}|${cdnCfg.enabled}|${cdnCfg.repo}|${cdnCfg.targetVersion}|${UI.cdnStatusMsg}|${UI.feedbackOpen}|${UI.feedbackCategory}|${UI.feedbackStatusMsg}|${creatureEnabled}|${pureChassis}`;
    const tokenSig = JSON.stringify([tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled, tokenInfo.extraItems]);
    const tokenHtml = tokenStatsHelper.buildCollapsibleTokenStatsHtml(tokenInfo, Boolean(UI.modTokenDetailsOpen), 'data-aw-mod-token-stats="1"');

    if (!forceRebuild && mp._awKey === key) {
      if (mp._awTokenSig !== tokenSig) {
        mp._awTokenSig = tokenSig;
        const statsEl = mp.querySelector('[data-aw-token-stats]');
        if (statsEl) {
          const wasOpen = Boolean(statsEl.open);
          UI.modTokenDetailsOpen = wasOpen;
          statsEl.outerHTML = tokenStatsHelper.buildCollapsibleTokenStatsHtml(tokenInfo, wasOpen, 'data-aw-mod-token-stats="1"');
          tokenStatsHelper.bindTokenStatsToggle(mp, open => { UI.modTokenDetailsOpen = open; });
        }
      }
      return;
    }
    mp._awKey = key;
    mp._awTokenSig = tokenSig;

    const rows = [
      ['map', '地图天象预报', '大区气象、子区实况、星穹共鸣与三日预报', UI.modMapView],
      ['text', '正文天象浮窗', '正文专有天象词条高亮与随文解释浮窗', UI.modTextFloat],
      ['memo', '手账本', '默认关闭；开启后从酒馆魔棒菜单打开（已写内容永久保留）', UI.modMemoBook]
    ];
    if (hasCreature && typeof opts.setCreatureEnabled === 'function') {
      rows.push(['creature', '生物生态 Demo', '启用生物随机池、尾部注入与正文生物词条浮窗', creatureEnabled]);
    }

    let html = `<div class="aw-card-head"><span style="font-weight:800;font-size:12px">阿斯塔利亚 · 世界 Demo <span class="aw-tag-pill">前端模块总控 · 运行 v${esc(curVer)}</span></span><button type="button" class="aw-close-btn" data-aw-mod-close="1">×</button></div>`;
    html += tokenHtml;
    rows.forEach(([id, title, desc, on]) => {
      const fsCtrlHtml = id === 'text'
        ? `<div style="display:flex;align-items:center;gap:5px;margin-top:4px;font-size:10px;color:var(--theme-text-secondary,#5c4935)">
            <span>浮窗字号</span>
            <button type="button" class="aw-mini-step" data-aw-float-fs="-1" title="减小浮窗字号">-</button>
            <button type="button" class="aw-chip" data-aw-float-fs-reset="1" title="点击恢复默认 15px" style="padding:1px 6px">${UI.textFloatFontSize}px</button>
            <button type="button" class="aw-mini-step" data-aw-float-fs="+1" title="增大浮窗字号">+</button>
          </div>`
        : '';
      html += `<div class="aw-mod-row">
        <div class="aw-mod-info"><span class="aw-mod-name">${esc(title)}</span><span class="aw-mod-desc">${esc(desc)}</span>${fsCtrlHtml}</div>
        <button type="button" class="aw-mod-toggle ${on ? 'aw-mod-toggle--on' : ''}" data-aw-mod="${id}">${on ? '已开启' : '已关闭'}</button>
      </div>`;
    });

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带本大区子区实况</span>
        <button type="button" class="aw-mod-toggle ${srBrief ? 'aw-mod-toggle--on' : ''}" data-aw-srbrief="1">${srBrief ? '已开启' : '已关闭'}</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-name">附带全大陆14区简况</span>
        <button type="button" class="aw-mod-toggle ${cBrief ? 'aw-mod-toggle--on' : ''}" data-aw-cbrief="1">${cBrief ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row">
      <span class="aw-mod-name">界面布局编辑</span>
      <span class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-hud-edit="1">自定义布局</button>
        <button type="button" class="aw-chip" data-aw-window-reset="1">重置</button>
      </span>
    </div>`;

    const bracketPresets = [
      ['『』', '『』推荐'],
      ['「」', '「」原版'],
      ['【】', '【】'],
      ['[]', '[]'],
      ['《》', '《》']
    ];
    const wDisp = UI.memoWidthPct > 0 ? `${UI.memoWidthPct}%` : '默认';
    const hDisp = UI.memoHeightPct > 0 ? `${UI.memoHeightPct}%` : '默认';
    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="aw-mod-info"><span class="aw-mod-name">纯底盘推演（自由留白）</span><span class="aw-mod-desc">开启后停用预设图鉴抽卡，只给 AI 基本天色、气候和环境感受，剧情怎么演由你决定。</span></span>
        <button type="button" class="aw-mod-toggle ${pureChassis ? 'aw-mod-toggle--on' : ''}" data-aw-pure-chassis="1">${pureChassis ? '已开启' : '已关闭'}</button>
      </div>
    </div>`;

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:4px">
      <details class="aw-mod-details">
        <summary>高级偏好（随机池避让 / 演算强度 / 识别框 / 手账参数）</summary>
        <div style="display:flex;flex-direction:column;gap:7px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">防看腻：预报隐藏已收录天象</span>
            <button type="button" class="aw-mod-toggle ${poolPolicy.hideSeenOnMap ? 'aw-mod-toggle--on' : ''}" data-aw-hideseen="1">${poolPolicy.hideSeenOnMap ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">已收录自动避让</span>
            <span style="display:inline-flex;gap:4px;flex-wrap:wrap">
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'normal' ? 'aw-chip--on' : ''}" data-aw-unlmode="normal">正常</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'downweight' ? 'aw-chip--on' : ''}" data-aw-unlmode="downweight">自动降权4%</button>
              <button type="button" class="aw-chip ${poolPolicy.unlockedMode === 'mute' ? 'aw-chip--on' : ''}" data-aw-unlmode="mute">暂退随机池</button>
            </span>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span class="aw-mod-name">天象交互演算强度</span>
            <span style="display:inline-flex;gap:4px">
              <button type="button" class="aw-chip ${rMode !== 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="atmosphere">氛围感渲染</button>
              <button type="button" class="aw-chip ${rMode === 'realism' ? 'aw-chip--on' : ''}" data-aw-realism="realism">最真实演算(测试版)</button>
            </span>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
              <span class="aw-mod-name">正文天象识别框</span>
              <span style="font-size:10px;opacity:0.82">当前：<b>${esc(bPair.open)}天象名${esc(bPair.close)}</b></span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              ${bracketPresets.map(([val, lbl]) => `<button type="button" class="aw-chip ${bPair.raw === val ? 'aw-chip--on' : ''}" data-aw-bracket="${esc(val)}">${esc(lbl)}</button>`).join('')}
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
              <input type="text" class="aw-codex-search" style="flex:1;min-width:92px;padding:2px 6px;font-size:10.5px" data-aw-bracket-input="1" value="${esc(UI.bracketDraft || bPair.raw)}" placeholder="自定义成对框如 〔〕">
              <button type="button" class="aw-chip" data-aw-bracket-apply="1">应用自定义</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="aw-mod-name">手账自动收录</span>
            <button type="button" class="aw-mod-toggle ${UI.modMemoAutoCollect ? 'aw-mod-toggle--on' : ''}" data-aw-mod="memoAuto">${UI.modMemoAutoCollect ? '已开启' : '已关闭'}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span class="aw-mod-name">手账窗口大小</span>
              <button type="button" class="aw-chip" data-aw-mbsize-reset="1">恢复默认</button>
            </div>
            <div class="aw-set-head"><span>宽度</span><span class="aw-set-val">${esc(wDisp)}</span></div>
            <input type="range" class="aw-slider" min="55" max="98" step="2" value="${UI.memoWidthPct > 0 ? UI.memoWidthPct : 86}" data-aw-mbsize-w="1">
            <div class="aw-set-head"><span>高度</span><span class="aw-set-val">${esc(hDisp)}</span></div>
            <input type="range" class="aw-slider" min="40" max="94" step="2" value="${UI.memoHeightPct > 0 ? UI.memoHeightPct : 62}" data-aw-mbsize-h="1">
          </div>
        </div>
      </details>
    </div>`;

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px;margin-top:2px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <span class="aw-mod-name">云端热更新与公告</span>
        <button type="button" class="aw-chip" data-aw-open-changelog="1">查看更新公告</button>
      </div>
      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
        <label style="font-size:10px;opacity:0.8">目标版本</label>
        <input type="text" class="aw-codex-search" style="width:76px;flex:0 0 auto;padding:2px 6px;font-size:10.5px" data-aw-cdn-ver="1" value="${esc(cdnCfg.targetVersion || curVer)}" placeholder="${esc(curVer)}">
        <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cdn-apply="1">拉取更新</button>
        <button type="button" class="aw-mod-toggle" data-aw-cdn-local="1">${cdnCfg.enabled ? '切回本地' : '当前:内置'}</button>
      </div>
      <details style="font-size:10px;opacity:0.78">
        <summary style="cursor:pointer;user-select:none">官方源：${esc(cdnCfg.repo || defaultRepo)}（展开可改） · 当前内核 v${esc(curVer)}</summary>
        <div style="display:flex;gap:4px;margin-top:4px">
          <input type="text" class="aw-codex-search" style="flex:1;min-width:0;padding:2px 6px;font-size:10px" data-aw-cdn-repo="1" value="${esc(cdnCfg.repo || defaultRepo)}" placeholder="用户名/仓库名">
          <button type="button" class="aw-chip" data-aw-cdn-resetrepo="1">恢复官方源</button>
        </div>
      </details>
      <div class="aw-mod-desc" data-aw-cdn-status="1">${esc(UI.cdnStatusMsg || '输入创意工坊目前最新脚本版本号，或以鸽子乐园置顶最新版本号为主（最快同步显示为鸽子乐园）；当前 v' + curVer)}</div>
    </div>`;

    const fbCats = [
      ['bug', '使用 Bug'],
      ['opt', '优化建议'],
      ['idea', '天象灵感'],
      ['auth', '授权联系'],
      ['other', '其他反馈']
    ].map(([id, lbl]) => `<button type="button" class="aw-chip ${UI.feedbackCategory === id ? 'aw-chip--on' : ''}" data-aw-fb-cat="${id}">${lbl}</button>`).join('');

    html += `<div class="aw-mod-row" style="flex-direction:column;align-items:stretch;gap:5px">
      <button type="button" class="aw-cands-toggle" data-aw-fb-toggle="1">
        <span class="aw-mod-name">问题反馈与交流窗口</span>
        <span style="font-size:10px;opacity:0.75">${UI.feedbackOpen ? '收起 ▾' : '展开 ▸'}</span>
      </button>
      ${UI.feedbackOpen ? `<div class="aw-fb-box" data-aw-fb-panel="1">
        <div style="display:flex;gap:4px;flex-wrap:wrap">${fbCats}</div>
        <textarea class="aw-fb-ta" data-aw-fb-body="1" placeholder="【必填】描述遇到的问题、优化建议、天象灵感投稿或授权联系说明…">${esc(UI.feedbackBody)}</textarea>
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-expect="1" value="${esc(UI.feedbackExpect)}" placeholder="期待修复后效果 / 灵感补充设定（选填）">
        <input type="text" class="aw-codex-search" style="width:100%;box-sizing:border-box;padding:3px 6px;font-size:10px" data-aw-fb-contact="1" value="${esc(UI.feedbackContact)}" placeholder="你的称呼 / Discord 或 QQ 备注（选填）">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-dc="1">前往作者 Discord</button>
          ${FEEDBACK_ENDPOINT ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-fb-send="1">直达投递</button>' : ''}
          <button type="button" class="aw-mod-toggle" data-aw-fb-copy="1">复制规范报告</button>
          <button type="button" class="aw-mod-toggle" data-aw-fb-gh="1">提交到 GitHub</button>
        </div>
        ${UI.feedbackStatusMsg ? `<div class="aw-mod-desc" style="color:var(--theme-primary-bg, #8b3a2b)">${esc(UI.feedbackStatusMsg)}</div>` : ''}
        <div class="aw-mod-desc" style="font-size:9.5px;opacity:0.78">提示：填写上方内容后点「复制规范报告」，直达作者 Discord 或 GitHub 主页粘贴并附上截图发送即可；恶意辱骂将直接屏蔽。</div>
      </div>` : ''}
    </div>`;

    html += '<div class="aw-note-muted" style="margin-top:6px;padding-top:5px;border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);font-size:10px">✦ 底层天气演算、&lt;weather_current&gt; 注入与 &lt;tp&gt; 同步永久静默运行，不受界面开关影响。</div>';
    mp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('modules')}`;

    tokenStatsHelper.bindTokenStatsToggle(mp, open => { UI.modTokenDetailsOpen = open; });
    bindWindowScaleGrip(makeGripCtx(), null, mp, 'modules');

    const editLayout = mp.querySelector('[data-aw-hud-edit]');
    if (editLayout) editLayout.onclick = startHudEdit;
    const resetWindows = mp.querySelector('[data-aw-window-reset]');
    if (resetWindows) resetWindows.onclick = resetHudLayout;

    const closeBtn = mp.querySelector('[data-aw-mod-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.modulesOpen = false;
        renderToolbar();
        renderModulesPop(true);
      };
    }
    const clBtn = mp.querySelector('[data-aw-open-changelog]');
    if (clBtn) {
      clBtn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('changelog');
        UI.changelogOpen = true;
        renderAll();
        renderChangelogModal();
      };
    }
    const mbWInp = mp.querySelector('[data-aw-mbsize-w]');
    const mbHInp = mp.querySelector('[data-aw-mbsize-h]');
    const mbReset = mp.querySelector('[data-aw-mbsize-reset]');
    if (mbWInp) {
      mbWInp.onclick = ev => ev.stopPropagation();
      mbWInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoWidthPct = Math.max(55, Math.min(98, Math.round(Number(mbWInp.value) || 86)));
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }
    if (mbHInp) {
      mbHInp.onclick = ev => ev.stopPropagation();
      mbHInp.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.memoHeightPct = Math.max(40, Math.min(94, Math.round(Number(mbHInp.value) || 62)));
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }
    if (mbReset) {
      mbReset.onclick = ev => {
        ev.stopPropagation();
        UI.memoWidthPct = 0;
        UI.memoHeightPct = 0;
        savePrefs();
        if (typeof opts.onMemoSizeChanged === 'function') opts.onMemoSizeChanged();
        renderModulesPop(true);
      };
    }

    const verInp = mp.querySelector('[data-aw-cdn-ver]');
    const repoInp = mp.querySelector('[data-aw-cdn-repo]');
    const resetRepoBtn = mp.querySelector('[data-aw-cdn-resetrepo]');
    if (verInp) verInp.onclick = ev => ev.stopPropagation();
    if (repoInp) repoInp.onclick = ev => ev.stopPropagation();
    if (resetRepoBtn) {
      resetRepoBtn.onclick = ev => {
        ev.stopPropagation();
        if (repoInp) repoInp.value = defaultRepo;
        if (typeof opts.applyCdnUpdate === 'function') {
          UI.cdnStatusMsg = '已重置为官方源：' + defaultRepo;
        }
        renderModulesPop(true);
      };
    }
    const applyCdnBtn = mp.querySelector('[data-aw-cdn-apply]');
    if (applyCdnBtn) {
      applyCdnBtn.onclick = async ev => {
        ev.stopPropagation();
        const ver = verInp ? String(verInp.value || '').trim() : curVer;
        const repo = (repoInp ? String(repoInp.value || '').trim() : '') || String(cdnCfg.repo || defaultRepo);
        UI.cdnStatusMsg = `正在从 jsDelivr 拉取 ${ver || curVer}...`;
        renderModulesPop(true);
        if (typeof opts.applyCdnUpdate === 'function') {
          try {
            const res = await opts.applyCdnUpdate({ enabled: true, repo, targetVersion: ver || curVer });
            UI.cdnStatusMsg = (res && res.message) ? res.message : '已完成热更新检查';
          } catch (e) {
            UI.cdnStatusMsg = '拉取失败：' + (e && e.message ? e.message : '网络或版本号有误');
          }
          renderModulesPop(true);
        }
      };
    }
    const localCdnBtn = mp.querySelector('[data-aw-cdn-local]');
    if (localCdnBtn) {
      localCdnBtn.onclick = ev => {
        ev.stopPropagation();
        if (typeof opts.disableCdnUpdate === 'function') {
          opts.disableCdnUpdate();
        }
        UI.cdnStatusMsg = '已切回本地内置脚本（刷新后不再联网检测）';
        renderModulesPop(true);
      };
    }
    const fbToggle = mp.querySelector('[data-aw-fb-toggle]');
    if (fbToggle) {
      fbToggle.onclick = ev => {
        ev.stopPropagation();
        UI.feedbackOpen = !UI.feedbackOpen;
        renderModulesPop(true);
      };
    }
    if (UI.feedbackOpen) {
      mp.querySelectorAll('[data-aw-fb-cat]').forEach(cb => {
        cb.onclick = ev => {
          ev.stopPropagation();
          UI.feedbackCategory = cb.getAttribute('data-aw-fb-cat') || 'bug';
          renderModulesPop(true);
        };
      });
      const fbBodyInp = mp.querySelector('[data-aw-fb-body]');
      const fbExpInp = mp.querySelector('[data-aw-fb-expect]');
      const fbConInp = mp.querySelector('[data-aw-fb-contact]');
      if (fbBodyInp) {
        fbBodyInp.onclick = ev => ev.stopPropagation();
        fbBodyInp.oninput = () => { UI.feedbackBody = fbBodyInp.value || ''; };
      }
      if (fbExpInp) {
        fbExpInp.onclick = ev => ev.stopPropagation();
        fbExpInp.oninput = () => { UI.feedbackExpect = fbExpInp.value || ''; };
      }
      if (fbConInp) {
        fbConInp.onclick = ev => ev.stopPropagation();
        fbConInp.oninput = () => { UI.feedbackContact = fbConInp.value || ''; };
      }
      const fbCopy = mp.querySelector('[data-aw-fb-copy]');
      if (fbCopy) {
        fbCopy.onclick = ev => {
          ev.stopPropagation();
          const md = formatFeedbackMarkdown(curVer);
          try {
            const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
              nav.clipboard.writeText(md);
              UI.feedbackStatusMsg = '已复制规范反馈模板，可直接粘贴发给作者 ✓';
            } else {
              UI.feedbackStatusMsg = '已生成规范文本：请在开发工具或文本区复制';
            }
          } catch (e) {
            UI.feedbackStatusMsg = '请手动复制内容';
          }
          renderModulesPop(true);
        };
      }
      const fbDc = mp.querySelector('[data-aw-fb-dc]');
      if (fbDc) {
        fbDc.onclick = ev => {
          ev.stopPropagation();
          try {
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(AUTHOR_DISCORD_URL, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开作者 Discord 页面（可点击「复制规范报告」粘贴发送）';
          } catch (e) {
            UI.feedbackStatusMsg = '请前往 Discord：' + AUTHOR_DISCORD_URL;
          }
          renderModulesPop(true);
        };
      }
      const fbGh = mp.querySelector('[data-aw-fb-gh]');
      if (fbGh) {
        fbGh.onclick = ev => {
          ev.stopPropagation();
          const repoSlug = (cdnCfg && cdnCfg.repo) || defaultRepo;
          const title = encodeURIComponent(`[${UI.feedbackCategory}] ${(UI.feedbackBody || '反馈').slice(0, 36)}`);
          const body = encodeURIComponent(formatFeedbackMarkdown(curVer));
          const issueUrl = `https://github.com/${repoSlug}/issues/new?title=${title}&body=${body}`;
          try {
            const Win = (UI.doc && UI.doc.defaultView) || host;
            if (Win && typeof Win.open === 'function') Win.open(issueUrl, '_blank', 'noopener');
            UI.feedbackStatusMsg = '已打开反馈提交页（如有截图请在页面直接粘贴）✓';
          } catch (e) {
            UI.feedbackStatusMsg = '请访问：' + issueUrl;
          }
          renderModulesPop(true);
        };
      }
      const fbSend = mp.querySelector('[data-aw-fb-send]');
      if (fbSend && FEEDBACK_ENDPOINT) {
        fbSend.onclick = async ev => {
          ev.stopPropagation();
          UI.feedbackStatusMsg = '正在投递反馈...';
          renderModulesPop(true);
          try {
            const fd = new FormData();
            fd.append('category', UI.feedbackCategory);
            fd.append('message', formatFeedbackMarkdown(curVer));
            const ffn = (host && host.fetch) || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
            const r = ffn ? await ffn(FEEDBACK_ENDPOINT, { method: 'POST', body: fd }) : null;
            UI.feedbackStatusMsg = r && r.ok ? '已成功投递至开发者反馈箱，感谢建议！' : '投递未成功，可点「复制规范报告」或前往 GitHub 提交';
          } catch (e) {
            UI.feedbackStatusMsg = '网络异常，可点「复制规范报告」或前往 GitHub 提交';
          }
          renderModulesPop(true);
        };
      }
    }
    const pureBtn = mp.querySelector('[data-aw-pure-chassis]');
    if (pureBtn) pureBtn.onclick = () => {
      if (typeof opts.setPureChassisMode !== 'function') return;
      Promise.resolve(opts.setPureChassisMode(!pureChassis)).then(() => renderModulesPop(true));
    };
    mp.querySelectorAll('[data-aw-realism]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextMode = btn.getAttribute('data-aw-realism') === 'realism' ? 'realism' : 'atmosphere';
        UI.realismMode = nextMode;
        savePrefs();
        if (typeof opts.setRealismMode === 'function') {
          Promise.resolve(opts.setRealismMode(nextMode)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    });
    const cbBtn = mp.querySelector('[data-aw-cbrief]');
    if (cbBtn) {
      cbBtn.onclick = ev => {
        ev.stopPropagation();
        const nextBrief = !cBrief;
        if (typeof opts.setContinentBrief === 'function') {
          Promise.resolve(opts.setContinentBrief(nextBrief)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    }
    const applyBracketSpec = rawSpec => {
      const nextPair = parseBracketPair(rawSpec);
      UI.weatherBracket = nextPair.raw;
      UI.bracketDraft = nextPair.raw;
      savePrefs();
      if (typeof opts.setWeatherBracket === 'function') {
        Promise.resolve(opts.setWeatherBracket(nextPair.raw)).then(() => { renderModulesPop(true); });
      } else {
        renderModulesPop(true);
      }
    };
    const srBriefBtn = mp.querySelector('[data-aw-srbrief]');
    if (srBriefBtn) {
      srBriefBtn.onclick = ev => {
        ev.stopPropagation();
        const nextSr = !srBrief;
        if (typeof opts.setSubRegionBrief === 'function') {
          Promise.resolve(opts.setSubRegionBrief(nextSr)).then(() => { renderModulesPop(true); });
        } else {
          renderModulesPop(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-float-fs]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const d = Number(btn.getAttribute('data-aw-float-fs')) || 0;
        UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round((UI.textFloatFontSize || 15) + d)));
        savePrefs();
        if (typeof opts.onTextFloatFontSizeChanged === 'function') opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        renderModulesPop(true);
      };
    });
    const fsResetBtn = mp.querySelector('[data-aw-float-fs-reset]');
    if (fsResetBtn) {
      fsResetBtn.onclick = ev => {
        ev.stopPropagation();
        UI.textFloatFontSize = 15;
        savePrefs();
        if (typeof opts.onTextFloatFontSizeChanged === 'function') opts.onTextFloatFontSizeChanged(UI.textFloatFontSize);
        renderModulesPop(true);
      };
    }
    const hideSeenBtn = mp.querySelector('[data-aw-hideseen]');
    if (hideSeenBtn) {
      hideSeenBtn.onclick = ev => {
        ev.stopPropagation();
        const nextHide = !poolPolicy.hideSeenOnMap;
        if (typeof opts.setPoolPolicy === 'function') {
          Promise.resolve(opts.setPoolPolicy({ hideSeenOnMap: nextHide })).then(() => { renderAll(true); });
        } else {
          renderAll(true);
        }
      };
    }
    mp.querySelectorAll('[data-aw-unlmode]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const mode = btn.getAttribute('data-aw-unlmode') || 'downweight';
        if (typeof opts.setPoolPolicy === 'function') {
          Promise.resolve(opts.setPoolPolicy({ unlockedMode: mode })).then(() => { renderAll(true); });
        } else {
          renderAll(true);
        }
      };
    });
    mp.querySelectorAll('[data-aw-bracket]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(btn.getAttribute('data-aw-bracket'));
      };
    });
    const brInput = mp.querySelector('[data-aw-bracket-input]');
    if (brInput) {
      brInput.onclick = ev => ev.stopPropagation();
      brInput.oninput = () => { UI.bracketDraft = brInput.value; };
      brInput.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          ev.stopPropagation();
          applyBracketSpec(brInput.value);
        }
      };
    }
    const brApply = mp.querySelector('[data-aw-bracket-apply]');
    if (brApply) {
      brApply.onclick = ev => {
        ev.stopPropagation();
        applyBracketSpec(brInput ? brInput.value : UI.bracketDraft);
      };
    }
    mp.querySelectorAll('[data-aw-mod]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const k = btn.getAttribute('data-aw-mod');
        if (k === 'creature') {
          btn.disabled = true;
          Promise.resolve(opts.setCreatureEnabled(!creatureEnabled)).then(() => renderAll(true)).finally(() => {
            btn.disabled = false;
          });
          return;
        }
        if (k === 'map') {
          UI.modMapView = !UI.modMapView;
          if (!UI.modMapView) {
            UI.forecastMode = false;
            UI.selectedRegionId = null;
            UI.settingsOpen = false;
          }
        } else if (k === 'text') {
          UI.modTextFloat = !UI.modTextFloat;
        } else if (k === 'memo') {
          UI.modMemoBook = !UI.modMemoBook;
          UI.memoExplicit = true;
        } else if (k === 'memoAuto') {
          UI.modMemoAutoCollect = !UI.modMemoAutoCollect;
        }
        savePrefs();
        if (typeof opts.onModulePrefsChanged === 'function') {
          opts.onModulePrefsChanged({
            modMapView: UI.modMapView,
            modTextFloat: UI.modTextFloat,
            modMemoBook: UI.modMemoBook,
            modMemoAutoCollect: UI.modMemoAutoCollect
          });
        }
        renderAll(true);
      };
    });
  }

  function renderToolbar(force) {
    const UI = getUI();
    const opts = getOpts();
    const tb = UI.toolbar;
    if (!tb) return;
    const snap = UI.snapshot;
    if (!UI.modMapView) {
      UI.forecastMode = false;
      UI.selectedRegionId = null;
      UI.settingsOpen = false;
    }
    const isCollapsed = Boolean(UI.toolbarCollapsed);
    let html = '';

    if (UI.modMapView && !UI.forecastMode && UI.showCornerBadge && snap && snap.location) {
      const reg = snap.regions && snap.regions[snap.location.regionId];
      if (reg) {
        const label = snap.location.sanctuary ? '结界恒温常润' : reg.base.label;
        const iconKey = snap.location.sanctuary ? 'grace' : (reg.special ? reg.special.icon : reg.base.icon);
        html += `<div class="aw-corner-pill" data-aw-act="open-cur" title="点击查看当前地区天象详情">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(reg.shortName)} · ${esc(label)}</span></div>`;
      }
    }

    if (!isCollapsed) {
      if (UI.modMapView && UI.forecastMode) {
        const em = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
        const showEternalPill = Boolean(snap && snap.eternalNight) || em === 'on';
        if (showEternalPill) {
          const emText = em === 'on' ? '永夜:开' : '永夜中';
          html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--active" data-aw-act="cycle-eternal" title="当前处于阿斯塔利亚的永夜；点击可切换 自动/开/关">${emText}</button>`;
        }
      }

      html += `<button type="button" class="aw-btn aw-btn--mini ${UI.codexOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-codex" title="打开阿斯塔利亚天象图鉴">图鉴</button>`;

      if (UI.modMapView) {
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.subRegOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-subreg" title="展开当前或任意大区的极简竖版子区天气预报">子区</button>`;
        html += `<button type="button" class="aw-btn aw-btn--mini ${UI.settingsOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-settings" title="调节城市地标显示、窗口宽窄、字号与渲染档位">调节</button>`;
      }

      html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--master ${UI.modulesOpen ? 'aw-btn--active' : ''}" data-aw-act="toggle-modules" title="前端模块总控">总控</button>`;
    }

    if (UI.modMapView) {
      html += `<button type="button" class="aw-btn ${UI.forecastMode ? 'aw-btn--active' : ''}" data-aw-act="toggle-mode"><span>${UI.forecastMode ? '返回地图' : '天象预报'}</span></button>`;
    }

    html += `<button type="button" class="aw-btn aw-btn--mini aw-btn--fold ${!isCollapsed ? 'aw-btn--active' : ''}" data-aw-act="toggle-tb-fold" title="${isCollapsed ? '展开图鉴、子区、调节与总控' : '收起右上角工具栏'}">${isCollapsed ? '天象 ▾' : '收起 ▴'}</button>`;

    if (!force && tb._awLastHtml === html) return;
    tb._awLastHtml = html;
    tb.innerHTML = html;

    tb.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'toggle-tb-fold') {
          UI.toolbarCollapsed = !UI.toolbarCollapsed;
          savePrefs();
          renderAll(true);
        } else if (act === 'toggle-modules') {
          const nextOpen = !UI.modulesOpen;
          if (nextOpen) closeOtherPanels('modules');
          UI.modulesOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-mode') {
          UI.forecastMode = !UI.forecastMode;
          UI.modulesOpen = false;
          if (!UI.forecastMode) closeOtherPanels('none');
          renderAll();
        } else if (act === 'toggle-codex') {
          const nextOpen = !UI.codexOpen;
          if (nextOpen) closeOtherPanels('codex');
          UI.codexOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-subreg') {
          const nextOpen = !UI.subRegOpen;
          if (nextOpen) {
            closeOtherPanels('subreg');
            UI.forecastMode = true;
          }
          UI.subRegOpen = nextOpen;
          renderAll(true);
        } else if (act === 'toggle-settings') {
          const nextOpen = !UI.settingsOpen;
          if (nextOpen) {
            closeOtherPanels('settings');
            UI.forecastMode = true;
          }
          UI.settingsOpen = nextOpen;
          renderAll(true);
        } else if (act === 'cycle-eternal') {
          const cur = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
          const next = cur === 'auto' ? 'on' : (cur === 'on' ? 'off' : 'auto');
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(next)).then(() => {
              renderAll(true);
            });
          }
        } else if (act === 'open-cur' && snap && snap.location && UI.modMapView) {
          closeOtherPanels('detail');
          UI.forecastMode = true;
          UI.selectedRegionId = snap.location.regionId;
          renderAll(true);
        }
      };
    });
  }

  function renderSettingsPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const sp = UI.settingsPop;
    if (!sp) return;
    if (!editingTarget('settings') && (!UI.modMapView || !UI.forecastMode || !UI.settingsOpen)) {
      sp.style.display = 'none';
      return;
    }
    applyCardSizing();
    sp.style.display = 'flex';
    const em = typeof opts.getEternalOverride === 'function' ? opts.getEternalOverride() : 'auto';
    const badgePct = Math.round(UI.badgeScale * 100);
    const BADGE_THEMES = { serif: '典雅衬线', scroll: '古籍手卷', glass: '琉璃夜影', clean: '极简清晰' };
    const stateKey = `${UI.markerOpacity}|${UI.fontScale}|${UI.badgeScale}|${UI.badgeTheme}|${UI.fxLevel}|${UI.iconMode}|${em}`;
    if (!forceRebuild && sp._awKey === stateKey) return;
    sp._awKey = stateKey;

    const opText = UI.markerOpacity === 0 ? '已隐藏 (防误触)' : `${UI.markerOpacity}%`;
    const fontText = UI.fontScale < 0.95 ? '小' : (UI.fontScale > 1.05 ? '大' : '适中');
    let html = '<div class="aw-card-head"><span style="font-weight:800;font-size:12px">天象视图调节</span><button type="button" class="aw-close-btn" data-aw-act="close-settings">×</button></div>';

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>原版城市地标显隐</span><span class="aw-set-val" data-aw-val="marker">${opText}</span></div>
      <input type="range" class="aw-slider" min="0" max="100" step="5" value="${UI.markerOpacity}" data-aw-range="markerOpacity">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.markerOpacity === 0 ? 'aw-chip--on' : ''}" data-aw-act="marker-0">全隐(防误触)</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 20 ? 'aw-chip--on' : ''}" data-aw-act="marker-20">淡淡透底</button>
        <button type="button" class="aw-chip ${UI.markerOpacity === 100 ? 'aw-chip--on' : ''}" data-aw-act="marker-100">全显</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区天气标签大小</span><span class="aw-set-val" data-aw-val="bs">${badgePct}%</span></div>
      <input type="range" class="aw-slider" min="0.65" max="1.30" step="0.05" value="${UI.badgeScale}" data-aw-range="badgeScale">
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${badgePct <= 78 ? 'aw-chip--on' : ''}" data-aw-act="badge-0.75">紧凑 75%</button>
        <button type="button" class="aw-chip ${badgePct >= 95 && badgePct <= 105 ? 'aw-chip--on' : ''}" data-aw-act="badge-1">标准 100%</button>
        <button type="button" class="aw-chip ${badgePct >= 115 ? 'aw-chip--on' : ''}" data-aw-act="badge-1.2">大号 120%</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>大区标签字体与风格</span><span class="aw-set-val">${BADGE_THEMES[UI.badgeTheme] || '典雅衬线'}</span></div>
      <div class="aw-chip-row">
        ${Object.entries(BADGE_THEMES).map(([k, lbl]) => `<button type="button" class="aw-chip ${UI.badgeTheme === k ? 'aw-chip--on' : ''}" data-aw-act="btheme-${k}">${lbl}</button>`).join('')}
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>窗口文字大小</span><span class="aw-set-val">${fontText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fontScale < 0.95 ? 'aw-chip--on' : ''}" data-aw-act="font-0.9">小</button>
        <button type="button" class="aw-chip ${UI.fontScale >= 0.95 && UI.fontScale <= 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1">适中</button>
        <button type="button" class="aw-chip ${UI.fontScale > 1.05 ? 'aw-chip--on' : ''}" data-aw-act="font-1.15">大</button>
      </div>
    </div>`;

    const fxText = UI.fxLevel === 'off' ? '零渲染(极简省电)' : (UI.fxLevel === 'veil' ? '静态薄雾(v1省电)' : '动态云层(特效)');
    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>气象渲染档位 (防卡顿分层)</span><span class="aw-set-val">${fxText}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${UI.fxLevel === 'off' ? 'aw-chip--on' : ''}" data-aw-act="fx-off">全关(零负载)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'veil' ? 'aw-chip--on' : ''}" data-aw-act="fx-veil">静态薄雾(v1)</button>
        <button type="button" class="aw-chip ${UI.fxLevel === 'dynamic' ? 'aw-chip--on' : ''}" data-aw-act="fx-dynamic">动态云层</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row">
      <div class="aw-set-head"><span>天气图标风格</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-act="toggle-icon">${UI.iconMode === 'svg' ? '当前:矢量SVG (点击切Emoji)' : '当前:Emoji (点击切矢量)'}</button>
      </div>
    </div>`;

    html += `<div class="aw-set-row aw-set-row--subtle">
      <div class="aw-set-head"><span>永夜试演覆写</span><span class="aw-set-val">${em === 'on' ? '强制开' : (em === 'off' ? '强制关' : '自动识别')}</span></div>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${em === 'auto' ? 'aw-chip--on' : ''}" data-aw-act="eternal-auto">自动</button>
        <button type="button" class="aw-chip ${em === 'on' ? 'aw-chip--on' : ''}" data-aw-act="eternal-on">开</button>
        <button type="button" class="aw-chip ${em === 'off' ? 'aw-chip--on' : ''}" data-aw-act="eternal-off">关</button>
      </div>
    </div>`;

    sp.innerHTML = `<div class="aw-corner-scroll">${html}</div>${cornerGripHtml('settings')}`;
    bindWindowScaleGrip(makeGripCtx(), null, sp, 'settings');

    sp.querySelectorAll('[data-aw-range]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const key = inp.getAttribute('data-aw-range');
        const val = Number(inp.value);
        if (!isFinite(val)) return;
        if (key === 'markerOpacity') {
          UI.markerOpacity = val;
          const lbl = sp.querySelector('[data-aw-val="marker"]');
          if (lbl) lbl.textContent = val === 0 ? '已隐藏 (防误触)' : `${val}%`;
          applyForecastMarkerFade();
        } else if (key === 'badgeScale') {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(val.toFixed(2))));
          const lbl = sp.querySelector('[data-aw-val="bs"]');
          if (lbl) lbl.textContent = `${Math.round(UI.badgeScale * 100)}%`;
          applyBadgeScale();
        }
        savePrefs();
      };
      inp.onchange = () => {
        renderSettingsPop(true);
      };
    });

    sp.querySelectorAll('[data-aw-act]').forEach(el => {
      el.onclick = ev => {
        ev.stopPropagation();
        const act = el.getAttribute('data-aw-act');
        if (act === 'close-settings') {
          UI.settingsOpen = false;
          renderToolbar();
          renderSettingsPop(true);
        } else if (act.startsWith('marker-')) {
          UI.markerOpacity = Number(act.slice(7)) || 0;
          savePrefs();
          applyForecastMarkerFade();
          renderSettingsPop(true);
        } else if (act.startsWith('badge-')) {
          UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(act.slice(6)) || 1));
          savePrefs();
          applyBadgeScale();
          renderSettingsPop(true);
        } else if (act.startsWith('btheme-')) {
          const bt = act.slice(7);
          if (bt === 'serif' || bt === 'scroll' || bt === 'glass' || bt === 'clean') {
            UI.badgeTheme = bt;
            savePrefs();
            applyBadgeScale();
            renderSettingsPop(true);
          }
        } else if (act.startsWith('font-')) {
          UI.fontScale = Number(act.slice(5)) || 1;
          savePrefs();
          applyCardSizing();
          renderSettingsPop(true);
        } else if (act === 'fx-off' || act === 'fx-veil' || act === 'fx-dynamic') {
          UI.fxLevel = act.slice(3);
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-veil') {
          UI.fxLevel = UI.fxLevel === 'off' ? 'dynamic' : 'off';
          UI.showVeil = UI.fxLevel !== 'off';
          savePrefs();
          renderVeilAndBadges();
          renderSettingsPop(true);
        } else if (act === 'toggle-icon') {
          UI.iconMode = UI.iconMode === 'svg' ? 'emoji' : 'svg';
          savePrefs();
          renderAll(true);
        } else if (act === 'eternal-auto' || act === 'eternal-on' || act === 'eternal-off') {
          const mode = act.slice(8);
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(mode)).then(() => {
              renderAll(true);
            });
          }
        } else if (act === 'cycle-eternal') {
          const next = em === 'auto' ? 'on' : (em === 'on' ? 'off' : 'auto');
          if (typeof opts.setEternalOverride === 'function') {
            Promise.resolve(opts.setEternalOverride(next)).then(() => {
              renderAll(true);
            });
          }
        }
      };
    });
  }

  function renderDetailCard(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const dc = UI.detailCard;
    const snap = UI.snapshot;
    if (!dc) return;
    const preview = editingTarget('detail');
    const rid = preview && snap && snap.regions
      ? ((snap.location && snap.location.regionId) || Object.keys(snap.regions)[0])
      : UI.selectedRegionId;
    if ((!preview && (!UI.modMapView || !UI.forecastMode)) || !rid || !snap || !snap.regions || !snap.regions[rid]) {
      dc.style.display = 'none';
      return;
    }

    applyCardSizing();
    const reg = snap.regions[rid];
    const isHere = snap.location && snap.location.regionId === rid;
    const meta = REGION_BY_ID[rid];
    const ax = reg.axes || {};
    const curBias = (typeof opts.getMageBias === 'function' ? opts.getMageBias() : null) || { temp: 0, moist: 0, magic: 0 };
    const pinsAll = (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null) || { items: [] };
    const pinsHere = (pinsAll.items || []).filter(it => it.regionId === rid || it.regionId === '__all__');
    const pinSig = pinsHere.map(p => `${p.name}@${p.activeFromMsgId}`).join(',');
    const globalListCard = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const globalSig = globalListCard.map(g => g.name).join(',');
    const syncRaw = reg.narrativeSync ? reg.narrativeSync.rawText : '';

    const curSubId = UI.detailSubRegionMap[rid] || (isHere
      ? ((snap.currentSubRegion && snap.currentSubRegion.id) || (snap.location && snap.location.subRegionId) || reg.activeSubRegionId || '')
      : (reg.activeSubRegionId || ''));
    const cardSubs = (Array.isArray(reg.subRegions) && reg.subRegions.length)
      ? reg.subRegions
      : (typeof opts.getRegionSubRegions === 'function' ? (opts.getRegionSubRegions(rid, snap) || []) : []);
    const activeSubRow = cardSubs.find(s => s && s.id === curSubId) || cardSubs[0] || null;
    const isSanctuaryHere = Boolean(isHere && snap.location && snap.location.sanctuary);
    const displaySubId = activeSubRow ? activeSubRow.id : curSubId;

    const effT = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveTemp != null) ? activeSubRow.axes.effectiveTemp : (ax.effectiveTemp != null ? ax.effectiveTemp : 50);
    const effW = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMoist != null) ? activeSubRow.axes.effectiveMoist : (ax.effectiveMoist != null ? ax.effectiveMoist : 50);
    const effM = (activeSubRow && activeSubRow.axes && activeSubRow.axes.effectiveMagic != null) ? activeSubRow.axes.effectiveMagic : (ax.effectiveMagic != null ? ax.effectiveMagic : 50);
    const dispBase = (activeSubRow && activeSubRow.base) || reg.base;
    const dispTempLabel = (activeSubRow && activeSubRow.tempLabel) || reg.tempLabel;
    const dispMoistLabel = (activeSubRow && activeSubRow.moistLabel) || resolveDisplayMoistLabel(dispBase, activeSubRow ? activeSubRow.axes : ax);
    const dispMagicLabel = (activeSubRow && activeSubRow.magicLabel) || reg.magicLabel || '平稳';
    const dispSpecial = isSanctuaryHere ? null : ((activeSubRow && activeSubRow.special !== undefined) ? activeSubRow.special : reg.special);

    let viewTodayPeriods = reg.todayPeriods || [];
    let viewForecast = reg.forecast || [];
    const parsedTime = (snap && snap.time && snap.time.totalDays != null) ? snap.time : null;
    if (activeSubRow && activeSubRow.id && activeSubRow.id !== reg.activeSubRegionId && meta && Array.isArray(meta.subRegions) && parsedTime) {
      const subMetaObj = meta.subRegions.find(s => s.id === activeSubRow.id);
      if (subMetaObj) {
        const subDelta = subMetaObj.axisDelta || {};
        const subBias = {
          temp: (isHere ? curBias.temp : 0) + (Number(subDelta.temp) || 0),
          moist: (isHere ? curBias.moist : 0) + (Number(subDelta.moist) || 0),
          magic: (isHere ? curBias.magic : 0) + (Number(subDelta.magic) || 0)
        };
        const subSched = buildRegionSchedule({
          seedScope: `${snap.seed || 'astaria-default'}|${subMetaObj.id}`,
          region: meta,
          parsed: parsedTime,
          eternalNight: Boolean(snap.eternalNight),
          axisBias: subBias,
          regSync: null,
          curBase: dispBase,
          curCel: snap.celestial || {},
          subWhiteNight: Boolean(meta.whiteNightRegion || meta.id === 'nosgard')
        });
        viewTodayPeriods = subSched.todayPeriods;
        viewForecast = subSched.forecast;
      }
    }

    const cardKey = `${UI.msgId}|${rid}|${displaySubId}|${isSanctuaryHere}|${UI.iconMode}|${dispBase.label}|${dispSpecial && dispSpecial.name}|${isHere && snap.localSurprise && snap.localSurprise.name}|${snap.eternalNight}|${globalSig}|${effT}|${effW}|${effM}|${UI.showMageTuner}|${UI.candsCollapsed}|${syncRaw}|${pinSig}|${curBias.temp},${curBias.moist},${curBias.magic}`;
    const wasVisible = dc.style.display === 'block';
    dc.style.display = 'block';
    if (!forceRebuild && wasVisible && dc._awKey === cardKey) return;
    dc._awKey = cardKey;

    let html = '<div class="aw-card-head">';
    const headIcon = isSanctuaryHere ? 'grace' : (dispSpecial ? dispSpecial.icon : dispBase.icon);
    const subTagName = activeSubRow ? activeSubRow.name : ((isHere && snap.currentSubRegion) ? snap.currentSubRegion.name : '');
    html += `<div class="aw-card-title">${renderWeatherIcon(headIcon, UI.iconMode, 18)}<span>${esc(reg.name)}</span>${isHere ? '<span class="aw-tag-pill">当前所在</span>' : ''}${subTagName ? `<span class="aw-tag-pill">${esc(subTagName)}</span>` : ''}${isHere && snap.ascension && snap.ascension.active ? `<span class="aw-tag-pill" title="尊位冠冕共鸣">${esc(snap.ascension.tierLabel)}</span>` : ''}${reg.narrativeSync ? `<span class="aw-tag-pill" title="已自动从正文${esc(reg.narrativeSync.source)}同步最新气象">${esc(reg.narrativeSync.source)}同步</span>` : ''}</div>`;
    html += `<span style="display:inline-flex;align-items:center;gap:4px"><button type="button" class="aw-chip" data-aw-open-subreg="${esc(rid)}" title="查看全大陆15大区竖版子区天气预报">子区实况</button><button type="button" class="aw-close-btn" data-aw-close="1">✕</button></span>`;
    html += '</div>';

    if (isSanctuaryHere) {
      html += `<div class="aw-note-muted">实况：<b>结界内：恒温常润（庇护生效中）</b></div>`;
      html += `<div class="aw-special-box" style="margin-top:6px"><b>结界庇护 · ${esc(snap.location.sanctuary.name)}</b><br>${esc(snap.location.sanctuary.desc)}</div>`;
      html += `<div class="aw-card-sec"><div class="aw-sanctuary-out-note">城外天候（已被结界隔绝）：${esc(dispBase.label)} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.special ? ` ｜ 城外异象：${esc(reg.special.name)}（${esc(reg.special.stage || reg.special.summary || '隔离中')}）` : ''}</div></div>`;
    } else {
      const overridePill = dispBase && dispBase.overriddenFrom
        ? ` <span class="aw-tag-pill" title="受突发强天象/灾厄影响已实时覆写天色">突发覆写 · 原预报：${esc(dispBase.overriddenFrom)}</span>`
        : '';
      html += `<div class="aw-note-muted">实况：<b>${esc(dispBase.label)}</b>${overridePill} ｜ 体感：${esc(dispTempLabel)} ｜ 湿风：${esc(dispMoistLabel)}${reg.droughtWarn ? ' ｜ <span style="color:#b45309;font-weight:700">旱情积累警戒</span>' : ''}</div>`;
    }

    // Three-axis meteorological state bars rendered via shared ndimViewUnit horizontal-tracks renderer
    html += '<div class="aw-card-sec"><div class="aw-sec-label" style="display:flex;align-items:center;justify-content:space-between"><span>天地三维实况</span>';
    if (isHere) {
      html += `<button type="button" class="aw-chip ${UI.showMageTuner || snap.isWeatherMage || snap.hasMageBias ? 'aw-chip--on' : ''}" data-aw-card-act="toggle-mage" title="天象术师/外力三维调律">${snap.hasMageBias ? '✦ 术法扰动中' : '✦ 术法调律'}</button>`;
    }
    html += '</div>';
    html += renderNDimViewHtml({
      renderer: 'horizontal-tracks',
      variant: 'detail',
      dimensions: [
        { id: 'temp', label: '寒暑', value: effT, fillMod: 'temp', valueText: `${effT}·${dispTempLabel}`, trend: formatArrow(ax.dTemp || 0), bias: curBias.temp },
        { id: 'moist', label: '水汽', value: effW, fillMod: 'moist', valueText: `${effW}·${dispMoistLabel}`, trend: formatArrow(ax.dMoist || 0), bias: curBias.moist },
        { id: 'magic', label: '魔力', value: effM, fillMod: 'magic', valueText: `${effM}·${dispMagicLabel}`, trend: formatArrow(ax.dMagic || 0), bias: curBias.magic }
      ],
      stepper: {
        visible: Boolean(isHere && (snap.isWeatherMage || UI.showMageTuner)),
        attrName: 'data-aw-mage',
        step: 10,
        resetLabel: '复原'
      }
    });
    html += '</div>';

    if (!isSanctuaryHere && dispSpecial) {
      html += `<div class="aw-card-sec"><div class="aw-special-box ${reg.hasDisaster || dispSpecial.kind === 'disaster' ? 'aw-special-box--disaster' : ''}"><b>${reg.hasDisaster || dispSpecial.kind === 'disaster' ? '⚠ 灾厄警报' : '✦ 正在显现'}：${esc(dispSpecial.name)}</b><br>${esc(dispSpecial.summary)}</div></div>`;
    }

    if (globalListCard.length) {
      html += `<div class="aw-card-sec"><div class="aw-special-box"><b>全大陆共鸣天象</b>：${globalListCard.map(g => `<button type="button" class="aw-chip" style="margin:2px 4px 0 0" data-aw-codex-jump="${esc(g.name)}">${esc(g.name)}</button>`).join('')}</div></div>`;
    }

    if (!isSanctuaryHere && isHere && snap.localSurprise && (!dispSpecial || dispSpecial.name !== snap.localSurprise.name)) {
      html += `<div class="aw-card-sec"><div class="aw-special-box"><b>✧ 局部偶遇天象：${esc(snap.localSurprise.name)}</b><br>${esc(snap.localSurprise.summary)}</div></div>`;
    }

    if (cardSubs.length > 0) {
      html += `<div class="aw-card-sec"><div class="aw-sec-label">辖境各子区实况（点选切换下方预报视角）</div><div class="aw-card-subs-grid">`;
      cardSubs.forEach((sr, idx) => {
        const isSel = sr.id === displaySubId;
        const srSp = sr.special && !sr.special.isGlobalBanner ? ` · ${sr.special.name}` : '';
        const srOvr = sr.base && sr.base.overriddenFrom ? ' [覆写]' : '';
        const srBadge = sr.isHere ? '<span class="aw-tag-pill">当前</span>' : (idx === 0 ? '<span class="aw-tag-pill">首府</span>' : '');
        const srIcon = (sr.special && !sr.special.isGlobalBanner && sr.special.icon) || (sr.base ? sr.base.icon : 'partly');
        html += `<button type="button" class="aw-card-sub-chip ${isSel ? 'aw-card-sub-chip--active' : ''}" data-aw-card-sub="${esc(sr.id)}">
          <span style="display:inline-flex;align-items:center;gap:5px;min-width:0">${renderWeatherIcon(srIcon, UI.iconMode, 13)}<span>${esc(sr.name)}</span>${srBadge}</span>
          <span style="flex-shrink:0;font-weight:700">${esc(sr.base ? sr.base.label : '')}${esc(srSp)}${esc(srOvr)}</span>
        </button>`;
      });
      html += '</div></div>';
    }

    const cands = Array.isArray(reg.candidates) ? reg.candidates : [];
    const pinMapHere = {};
    pinsHere.forEach(p => { pinMapHere[p.name] = p; });
    if (cands.length > 0 || pinsHere.length > 0) {
      const topC = cands[0];
      const topHint = topC ? ` · 最高 ${esc(topC.name)} ${topC.probPct}%` : '';
      const chaseHint = pinsHere.length ? ` · ✦追寻${pinsHere.length}项` : '';
      html += `<div class="aw-card-sec">
        <button type="button" class="aw-cands-toggle" data-aw-card-act="toggle-cands" title="点击展开或收起当前气候条件下可能显现的天象概率">
          <span>此刻可遇天象概率 (${cands.length})${esc(chaseHint)}${UI.candsCollapsed ? esc(topHint) : ''}</span>
          <span>${UI.candsCollapsed ? '展开 ▸' : '收起 ▾'}</span>
        </button>`;
      if (pinsHere.length > 0) {
        const curNum = UI.msgId != null && isFinite(Number(UI.msgId)) ? Number(UI.msgId) : 0;
        html += '<div class="aw-chase-bar"><span>✦ 寻象加权：</span>';
        pinsHere.forEach(p => {
          const isAct = curNum >= (Number(p.activeFromMsgId) || 0);
          html += `<button type="button" class="aw-chip aw-chip--on" data-aw-unpin="${esc(p.name)}" data-aw-unpin-reg="${esc(p.regionId)}" title="点击取消对「${esc(p.name)}」的寻象追寻">${esc(p.name)}·${isAct ? '加权中' : '下轮生效'} ✕</button>`;
        });
        html += '</div>';
      }
      if (!UI.candsCollapsed && cands.length > 0) {
        html += '<div class="aw-note-muted" style="margin-top:3px;font-size:10px">点击条目直达图鉴｜权重与暂退请前往「图鉴」统一调节</div>';
        html += '<div class="aw-cand-wrap">';
        cands.slice(0, 24).forEach(cand => {
          const pin = pinMapHere[cand.name];
          const isPinned = Boolean(pin);
          const isChasedNow = Boolean(cand.isChased || isPinned);
          const cls = (cand.tier === 'disaster' ? 'aw-cand-pill aw-cand-pill--disaster' : (cand.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill')) +
            (isChasedNow ? ' aw-cand-pill--chased' : '');
          const mark = cand.tier === 'disaster' ? '⚠' : (cand.isHighProb ? '◎' : '◌');
          const tip = `${cand.summary || cand.name}（点击在图鉴查看详情与权重开关）`;
          html += `<button type="button" class="${cls}" data-aw-codex-jump="${esc(cand.name)}" title="${esc(tip)}">${mark} ${esc(cand.name)} ${cand.probPct}%${isChasedNow ? ' ✦' : ''}</button>`;
        });
        html += '</div>';
      }
      html += '</div>';
    }

    html += '<div class="aw-card-sec"><div class="aw-sec-label">今日四时段推演</div><div class="aw-periods-grid">';
    viewTodayPeriods.forEach(p => {
      html += `<div class="aw-period-cell ${p.isCurrent ? 'aw-period-cell--now' : ''}"><span>${esc(p.periodLabel)}</span>${renderWeatherIcon(p.icon, UI.iconMode, 14)}<span>${esc(p.label)}</span></div>`;
    });
    html += '</div></div>';

    html += '<div class="aw-card-sec"><div class="aw-sec-label">未来三日气象与星穹趋势</div>';
    viewForecast.forEach(f => {
      html += `<div class="aw-forecast-row"><span class="aw-note-muted">${esc(f.dateLabel)}</span><span>${renderWeatherIcon(f.icon, UI.iconMode, 12)} <b>${esc(f.dayLabel)}</b>${f.celestialHint ? ` <span class="aw-tag-pill">${esc(f.celestialHint)}</span>` : ''}</span></div>`;
    });
    html += '</div>';

    if (meta && meta.notes) {
      html += `<div class="aw-card-sec aw-note-muted">区域气候志：${esc(meta.notes)}</div>`;
    }
    html += '<div class="aw-resize-grip" data-aw-resize="1" title="按住斜拉调整天象详情窗口宽高">↙</div>';

    dc.innerHTML = html;
    bindCornerResizeGrip(makeGripCtx(), null, dc, {
      getW: () => UI.cardWidth,
      setW: v => { UI.cardWidth = v; },
      getH: () => UI.cardMaxHeightPct,
      setH: v => { UI.cardMaxHeightPct = v; },
      minW: 240, maxW: 540, minH: 40, maxH: 92
    });
    const closeBtn = dc.querySelector('[data-aw-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.selectedRegionId = null;
        renderBadgesContent();
        renderDetailCard();
      };
    }
    const subRegCardBtn = dc.querySelector('[data-aw-open-subreg]');
    if (subRegCardBtn) {
      subRegCardBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = subRegCardBtn.getAttribute('data-aw-open-subreg') || rid;
        closeOtherPanels('subreg');
        UI.subRegOpen = true;
        renderAll(true);
      };
    }
    const mageToggle = dc.querySelector('[data-aw-card-act="toggle-mage"]');
    if (mageToggle) {
      mageToggle.onclick = ev => {
        ev.stopPropagation();
        UI.showMageTuner = !UI.showMageTuner;
        renderDetailCard(true);
      };
    }
    const candsToggle = dc.querySelector('[data-aw-card-act="toggle-cands"]');
    if (candsToggle) {
      candsToggle.onclick = ev => {
        ev.stopPropagation();
        UI.candsCollapsed = !UI.candsCollapsed;
        savePrefs();
        renderDetailCard(true);
      };
    }
    dc.querySelectorAll('[data-aw-mage]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const [k, deltaStr] = btn.getAttribute('data-aw-mage').split(':');
        if (typeof opts.setMageBias !== 'function') return;
        const next = k === 'reset'
          ? { temp: 0, moist: 0, magic: 0 }
          : Object.assign({}, curBias, { [k]: (curBias[k] || 0) + Number(deltaStr || 0) });
        Promise.resolve(opts.setMageBias(next)).then(() => {
          renderAll(true);
        });
      };
    });
    dc.querySelectorAll('[data-aw-unpin]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const cname = btn.getAttribute('data-aw-unpin') || '';
        const pinReg = btn.getAttribute('data-aw-unpin-reg') || rid;
        if (cname && typeof opts.toggleChasePin === 'function') {
          Promise.resolve(opts.toggleChasePin(cname, pinReg)).then(() => {
            renderDetailCard(true);
          });
        }
      };
    });
    dc.querySelectorAll('[data-aw-card-sub]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.detailSubRegionMap[rid] = btn.getAttribute('data-aw-card-sub') || '';
        renderDetailCard(true);
      };
    });
    dc.querySelectorAll('[data-aw-codex-jump]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-codex-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  function renderSubRegionPop(forceRebuild) {
    const UI = getUI();
    const opts = getOpts();
    const pop = UI.subRegPop;
    const snap = UI.snapshot;
    if (!pop) return;
    if ((!editingTarget('subreg') && (!UI.modMapView || !UI.forecastMode || !UI.subRegOpen)) || !snap || !snap.regions) {
      pop.style.display = 'none';
      return;
    }
    pop.style.display = 'flex';
    applyCardSizing();
    const targetRid = (UI.subRegRegionId && snap.regions[UI.subRegRegionId])
      ? UI.subRegRegionId
      : ((snap.location && snap.location.regionId) || 'augustium');
    UI.subRegRegionId = targetRid;
    const regObj = snap.regions[targetRid] || snap.currentRegion;
    const computedFallback = typeof opts.getRegionSubRegions === 'function'
      ? (opts.getRegionSubRegions(targetRid, snap) || [])
      : computeRegionSubRegions(targetRid, {
        seed: snap.seed || 'astaria-default',
        time: snap.time,
        eternalNight: snap.eternalNight,
        disasters: snap.disasters,
        loreCatalog: typeof opts.getCatalog === 'function' ? opts.getCatalog() : { enabled: [], byName: {}, enabledByTier: {} },
        locInfo: snap.location,
        globalNames: (snap.globalPhenomena || []).map(g => g.name)
      });
    const fallbackById = {};
    computedFallback.forEach(s => { if (s && s.id) fallbackById[s.id] = s; });

    const subRows = (regObj && Array.isArray(regObj.subRegions) && regObj.subRegions.length)
      ? regObj.subRegions.map(sr => {
        const fb = fallbackById[sr.id] || {};
        return Object.assign({}, fb, sr, {
          notes: sr.notes || fb.notes || '',
          tempLabel: sr.tempLabel || fb.tempLabel || '',
          moistLabel: sr.moistLabel || fb.moistLabel || '',
          magicLabel: sr.magicLabel || fb.magicLabel || '平稳',
          axes: sr.axes || fb.axes || null
        });
      })
      : computedFallback;

    const headIconKey = regObj ? ((regObj.special && !regObj.special.isGlobalBanner) ? regObj.special.icon : (regObj.base ? regObj.base.icon : 'partly')) : 'partly';
    if (pop.style && typeof pop.style.setProperty === 'function') {
      pop.style.setProperty('--aw-sub-head-bg', SUBREG_CLIMATE_TINT[headIconKey] || SUBREG_CLIMATE_TINT.partly);
    }

    const key = `${targetRid}|${UI.msgId}|${UI.iconMode}|${subRows.map(s => `${s.id}:${s.base && s.base.label}:${s.special && s.special.name}:${s.isHere}:${Boolean(s.notes)}`).join(',')}`;
    if (!forceRebuild && pop._awKey === key) return;
    pop._awKey = key;

    const tabsHtml = REGIONS.map(r =>
      `<button type="button" class="aw-chip ${r.id === targetRid ? 'aw-chip--on' : ''}" data-aw-sr-tab="${esc(r.id)}">${esc(r.shortName)}</button>`
    ).join('');

    const rowsHtml = subRows.length
      ? subRows.map(sr => {
        const hasSp = sr.special && !sr.special.isGlobalBanner;
        const iconKey = hasSp ? (sr.special.icon || (sr.base ? sr.base.icon : 'partly')) : (sr.base ? sr.base.icon : 'partly');
        const spPill = hasSp
          ? `<button type="button" class="aw-chip aw-chip--on" data-aw-sr-codex="${esc(sr.special.name)}" style="font-size:10px;padding:1px 6px">${esc(sr.special.name)}</button>`
          : '';
        const tVal = sr.axes && isFinite(Number(sr.axes.effectiveTemp)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveTemp))) : null;
        const mVal = sr.axes && isFinite(Number(sr.axes.effectiveMoist)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMoist))) : null;
        const aVal = sr.axes && isFinite(Number(sr.axes.effectiveMagic)) ? Math.max(0, Math.min(100, Math.round(sr.axes.effectiveMagic))) : null;
        const barsHtml = (tVal != null && mVal != null && aVal != null)
          ? renderNDimViewHtml({
            renderer: 'horizontal-tracks',
            variant: 'subregion',
            dimensions: [
              { id: 'temp', label: '寒暑', value: tVal, fillMod: 'temp', valueText: String(sr.tempLabel || tVal) },
              { id: 'moist', label: '水汽', value: mVal, fillMod: 'moist', valueText: String(sr.moistLabel || mVal) },
              { id: 'magic', label: '魔力', value: aVal, fillMod: 'magic', valueText: String(sr.magicLabel || aVal) }
            ]
          })
          : `<div class="aw-subreg-bars aw-subreg-axes"><span>${esc([sr.tempLabel, sr.moistLabel].filter(Boolean).join(' · ') || '常态气象')}</span></div>`;
        return `<div class="aw-subreg-row ${hasSp ? 'aw-subreg-row--special' : ''} ${sr.isHere ? 'aw-subreg-row--here' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <span style="display:inline-flex;align-items:center;gap:5px;font-weight:700;min-width:0">${renderWeatherIcon(iconKey, UI.iconMode, 14)}<span>${esc(sr.name)}</span>${sr.isHere ? '<span class="aw-tag-pill">当前</span>' : ''}</span>
            <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">${spPill}<span style="font-weight:700">${esc(sr.base ? sr.base.label : '')}</span></span>
          </div>
          ${sr.notes ? `<div class="aw-note-muted" style="font-size:10px;line-height:1.42">${esc(sr.notes)}</div>` : ''}
          ${barsHtml}
        </div>`;
      }).join('')
      : '<div class="aw-note-muted" style="padding:10px">暂无子区数据</div>';

    pop.innerHTML = `<div class="aw-subreg-head">
        <span style="display:inline-flex;align-items:center;gap:5px;font-weight:800;font-size:12px">${renderWeatherIcon(headIconKey, UI.iconMode, 15)}<span>子区天气预报 · ${esc((regObj && regObj.shortName) || '')}</span></span>
        <button type="button" class="aw-close-btn" data-aw-sr-close="1">×</button>
      </div>
      <div class="aw-subreg-tabs">${tabsHtml}</div>
      <div class="aw-subreg-list">${rowsHtml}</div>
      ${cornerGripHtml('subreg')}`;
    bindWindowScaleGrip(makeGripCtx(), null, pop, 'subreg');
    const closeBtn = pop.querySelector('[data-aw-sr-close]');
    if (closeBtn) {
      closeBtn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegOpen = false;
        renderAll(true);
      };
    }
    pop.querySelectorAll('[data-aw-sr-tab]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.subRegRegionId = btn.getAttribute('data-aw-sr-tab') || targetRid;
        renderSubRegionPop(true);
      };
    });
    pop.querySelectorAll('[data-aw-sr-codex]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-sr-codex') || '';
        closeOtherPanels('codex');
        UI.codexOpen = true;
        renderAll(true);
      };
    });
  }

  return {
    renderToolbar,
    renderSettingsPop,
    renderModulesPop,
    renderChangelogModal,
    checkAutoPopupChangelog,
    renderDetailCard,
    renderSubRegionPop,
    tokenStatsHelper
  };
}

module.exports = {
  BUILT_IN_CHANGELOG_V155,
  createMapHudPanels
};
