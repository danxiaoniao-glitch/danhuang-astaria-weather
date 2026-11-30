// OpenSeadragon Map Overlay & Native-Theme Weather Forecast UI
// Integrates cleanly onto data-page="map" without floating balls or clashing with map-r14.

const { renderWeatherIcon, renderMoonDot } = require('./icons');
const { readWeatherForFloor, getRealismTokenStats, estimateTextTokens } = require('./bridge');
const { buildCreatureBluePrompt } = require('./creaturePool');
const { parseBracketPair, DEFAULT_WEATHER_BRACKET } = require('./loreScanner');
const { evaluateEntryRadar, computeRegionSubRegions, buildRegionSchedule, resolveDisplayMoistLabel, resolvePhenomenonBaseOverride } = require('./engine');
const { REGIONS, REGION_BY_ID } = require('./regions');
const { parseWorldTime } = require('./calendar');
const { openImageLightbox, formatCreatureImage, bindCreatureImage } = require('./textFloat');
const {
  DEV_TIER_META, COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP,
  createDefaultDevForm, buildLoreEntryContent, buildTavernWorldbookEntry,
  listAvailableWorldbooks, savePhenomenonToWorldbook, buildAuthoringGuideText
} = require('./devEditor');

const IMG_W = 4864;
const IMG_H = 2774;
const PREFS_KEY = '__astaria_weather_prefs__';
const DEFAULT_GH_REPO = 'danxiaoniao-glitch/danhuang-astaria-weather';
const AUTHOR_DISCORD_URL = 'https://discord.com/channels/@danhuangniaopai';
const AW_CHANGELOG_CUR_KEY = '__astaria_weather_changelog_cur__';
const AW_CHANGELOG_PREV_KEY = '__astaria_weather_changelog_prev__';
const AW_CHANGELOG_BUILT_VER_KEY = '__astaria_weather_changelog_built_ver__';
// If author deploys a FormSubmit anonymous token ID or Worker URL, paste here without exposing personal email in plaintext:
const FEEDBACK_ENDPOINT = '';

const BUILT_IN_CHANGELOG_MD = [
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

function renderMiniMarkdown(md) {
  const inlineFmt = raw => {
    let s = esc(raw);
    s = s.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, (_, b) => `<strong>${b}</strong>`);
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

const BUILT_IN_CHANGELOGS = [
  {
    version: 'v1.3.3',
    date: '2026-11-28',
    title: '体验大修、黑名单降频、手札无损原图与云端热更常态化',
    items: [
      '「云端版本热更」永久挂载官方仓库（danxiaoniao-glitch/danhuang-astaria-weather），玩家无需手填链接，在「⚙ 模块总控」里改版本号即可拉取新版。',
      '「📜 内置更新公告弹窗」：在「⚙ 前端模块总控」直接点击即可上下滑动查看当前版本更新日志。',
      '「🚫 主动拉黑（极低频保留图鉴）」：针对“天帷大彗”等高频天象，可在总图鉴内一键主动拉黑（降至约 4% 极低权重，图鉴仍完整显示，并支持“一键全部放出”）。',
      '「手札无损原图 & 图层优先级 & 零闪回拖拽」：上传/粘贴图片保留原图画质不模糊；选中贴纸面板永远置于最上层不被遮挡；新增 顶/▲/▼/底 图层控制；修复拖拽贴纸边缘时突然闪回偏移的 bug。',
      '「📱 手机端防占满 & 空白关闭 & 紫色手札提示」：在「⚙ 模块总控」支持自由拖动调节手札本宽高；手机默认不再铺满全屏，轻点手札外空白即可直接关闭；取消正文结束自动弹日记与强制自动写入，仅在左下角点亮紫色带漏纸角标手札图标。',
      '「📬 折叠式问题反馈窗口」：在「⚙ 模块总控」底部集成带分区与固定格式模板的反馈箱，支持选传多张截图、一键复制规范格式报告或直投仓库追踪。'
    ]
  },
  {
    version: 'v1.3.2',
    date: '2026-11-27',
    title: '递给角色看、纸页收容筐、撕页销毁与单角三向排版',
    items: [
      '新增手账「递给角色看」（纯文字估算 Token / 整页快照+防遮挡文字双模）、重复触发纸页收容筐、撕页销毁与「???」跨档新途纸页。',
      '新增「Aa 字体/纸纹」单页独立定制、5 种纸页格式、自定义导入字体/底图、工具栏去杂乱表情与右下角单柄三向拉伸 + 字号直输。'
    ]
  }
];

const VEIL_PALETTE = {
  snow: 'rgba(125, 211, 252, 0.20)',
  rain: 'rgba(59, 130, 246, 0.18)',
  thunder: 'rgba(139, 92, 246, 0.22)',
  fog: 'rgba(148, 163, 184, 0.22)',
  sand_heat: 'rgba(245, 158, 11, 0.18)',
  wind: 'rgba(45, 212, 191, 0.15)',
  celestial: 'rgba(192, 132, 252, 0.16)',
  magic: 'rgba(20, 184, 166, 0.16)',
  disaster: 'rgba(220, 38, 38, 0.30)',
  sun: 'rgba(251, 191, 36, 0.08)',
  clear_night: 'rgba(99, 102, 241, 0.12)',
  partly: 'rgba(251, 191, 36, 0.06)',
  cloudy: 'rgba(148, 163, 184, 0.10)'
};

function norm(s) {
  return String(s == null ? '' : s).trim().toLowerCase()
    .replace(/（/g, '(').replace(/）/g, ')')
    .replace(/[\s\u3000]+/g, '');
}

function stripParen(s) {
  return String(s == null ? '' : s).replace(/[（(][^）)]*[）)]/g, '').trim();
}

function num(v) {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function formatCreatureSections(entry, themeId, { mode = 'peek', canReveal = false, manual = {}, encounter = {}, peek = new Set(), browseAll = false } = {}) {
  const theme = ['journal', 'parchment', 'archive', 'minimal'].includes(themeId) ? themeId : 'journal';
  const treatments = {
    核心定义: ['aw-lore-quote aw-creature-definition', '✦'],
    生态与习性: ['aw-lore-sec aw-creature-ecology', '◈'],
    能力: ['aw-creature-abilities', '✧'],
    驯养与用途: ['aw-creature-taming', '⚒'],
    互动与用途: ['aw-creature-taming', '⚒'],
    材料价值: ['aw-lore-hook aw-creature-materials', '⚑']
  };
  const groups = new Map();
  for (const fragment of entry?.fragments || []) {
    const { key, label, group, name, text } = fragment;
    const heading = group === 'ability' ? '能力' : group === 'drop' ? '材料价值' : label;
    if (!groups.has(heading)) groups.set(heading, []);
    const items = groups.get(heading);
    const isEncounter = Object.hasOwn(encounter, key);
    const isManual = Object.hasOwn(manual, key);
    const isPeek = !isEncounter && !isManual && mode === 'peek' && peek.has(key);
    const isBrowse = !isEncounter && !isManual && !isPeek && browseAll;
    const itemLabel = group === 'field' ? label : `${heading} ${items.length + 1}`;
    const state = isEncounter ? 'encounter' : isManual ? 'manual' : (isPeek || isBrowse) ? 'peek' : 'hidden';
    const attrs = `data-aw-creature-fragment="${esc(key)}" data-aw-creature-fragment-state="${state}"`;
    const clickable = canReveal && !isEncounter && (!isManual || mode === 'story') && !isBrowse;
    if (state === 'hidden') {
      // Only coarse size buckets reach the DOM. Neither child name nor text is present in a covered row.
      const length = Array.from(`${name || ''}${text || ''}`.replace(/\s/g, '')).length;
      const width = Math.max(6, Math.min(28, 4 + Math.ceil(length / 4) * 2));
      const lines = Math.max(1, Math.min(4, Math.ceil(length / 45)));
      const mask = `<span class="aw-creature-mask" aria-hidden="true" style="--aw-mask-width:${width}em;--aw-mask-lines:${lines}"></span>`;
      const actionDesc = mode === 'story' ? '告诉故事正文' : '临时偷看';
      items.push(clickable
        ? `<button type="button" class="aw-creature-fragment" ${attrs} aria-pressed="false" aria-label="${esc(itemLabel)}：${actionDesc}" title="点击翻开（${actionDesc}）">${mask}</button>`
        : `<div class="aw-creature-fragment" ${attrs}>${mask}</div>`);
      continue;
    }
    const content = `<div class="aw-creature-child">${group !== 'field' && name ? `<strong class="aw-lore-chip aw-creature-child-name">${esc(name)}</strong>` : ''}<div class="aw-lore-txt">${esc(text)}</div></div>`;
    const titleHint = isPeek ? '仅临时偷看 · 点击盖回遮罩' : isManual ? '已告诉故事正文 · 点击盖回遮罩' : '';
    items.push(clickable
      ? `<button type="button" class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs} aria-pressed="true" aria-label="${esc(itemLabel)}：${isPeek ? '盖回遮罩' : '收回手动点亮'}" title="${esc(titleHint)}">${content}</button>`
      : `<div class="aw-creature-fragment aw-creature-fragment--${state}" ${attrs}${titleHint ? ` title="${esc(titleHint)}"` : ''}>${content}</div>`);
  }
  const sections = [];
  if (theme === 'parchment') sections.push('<div class="aw-lore-scroll-div" aria-hidden="true">══ ✦ ══</div>');
  for (const [label, items] of groups) {
    const [style, icon] = Object.hasOwn(treatments, label) ? treatments[label] : ['aw-lore-sec', ''];
    sections.push(`<section class="${style}" data-aw-creature-section="${esc(label)}">
      <h3 class="aw-lore-lbl aw-creature-heading">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${esc(label)}</h3>
      <div class="aw-creature-items">${items.join('')}</div>
    </section>`);
  }
  if (!groups.size) sections.push('<div class="aw-lore-para">暂无可点亮的档案字段。</div>');
  return `<div class="aw-creature-dossier" data-aw-creature-theme="${theme}">${sections.join('')}</div>`;
}

function createMapUiController(host, options) {
  const opts = options || {};
  const UI = {
    doc: null,
    canvas: null,
    overlayHost: null,
    svg: null,
    eternalVeil: null,
    fxCanvas: null,
    badgesHost: null,
    toolbar: null,
    settingsPop: null,
    modulesPop: null,
    astroBar: null,
    detailCard: null,
    codexModal: null,
    subRegPop: null,
    refEls: [],
    markerById: {},
    markerIdx: {},
    placeNamesById: {},
    k: 0,
    ox: 0,
    oy: 0,
    estimated: false,
    estSize: null,
    msgId: null,
    snapshot: null,
    selectedRegionId: null,
    forecastMode: false,
    settingsOpen: false,
    modulesOpen: false,
    subRegOpen: false,
    subRegRegionId: '',
    detailSubRegionMap: {},
    toolbarCollapsed: true,
    windowScales: { subreg: 1, settings: 1, modules: 1 },
    hudPos: {},
    hudEditMode: false,
    hudEditTarget: 'toolbar',
    hudEditor: null,
    codexOpen: false,
    codexDomain: 'weather',
    creatureCodex: {
      category: 'all', level: 'all', status: 'all', search: '', selected: '', browseAll: false, radarOpen: false,
      chatRevision: 0, peekEntry: '', peekFields: new Set(), confirmDialog: null, lightbox: null, pending: false
    },
    codexBrowseAll: false,
    codexFilterStatus: 'all', // 'all' | 'here' | 'unlocked' | 'chased' | 'blacklisted' | 'muted'
    codexFilterTier: 'all',
    codexSearch: '',
    codexSelectedName: '',
    phenologySelectedId: '',
    codexRadarExpanded: false,
    codexTheme: 'journal', // 'journal' | 'parchment' | 'archive' | 'minimal'
    codexStyleMenuOpen: false,
    codexTierMenuOpen: false,
    codexPrefMenuOpen: false,
    codexDevOpen: false,
    codexCovenantOpen: false,
    _covChecks: [false, false, false, false],
    covenantSigned: false,
    modMapView: true,
    modTextFloat: true,
    modMemoBook: false,
    memoExplicit: false,
    modMemoAutoCollect: false,
    textFloatFontSize: 15,
    realismMode: 'atmosphere', // 'atmosphere' | 'realism' (beta)
    weatherBracket: DEFAULT_WEATHER_BRACKET,
    bracketDraft: DEFAULT_WEATHER_BRACKET,
    memoWidthPct: 0,
    memoHeightPct: 0,
    cdnStatusMsg: '',
    changelogOpen: false,
    changelogModal: null,
    changelogEditMode: false,
    changelogDraft: '',
    changelogStatusMsg: '',
    feedbackOpen: false,
    feedbackCategory: 'bug',
    feedbackBody: '',
    feedbackExpect: '',
    feedbackContact: '',
    feedbackStatusMsg: '',
    _lastCxFilterSig: '',
    devForm: null,
    showMageTuner: false,
    iconMode: 'svg', // 'svg' | 'emoji'
    fxLevel: 'dynamic', // 'off' | 'veil' | 'dynamic'
    showVeil: true,
    markerOpacity: 0, // 0..100 (0 = hide native city markers cleanly in Forecast Mode)
    cardWidth: 350, // 240..520 px
    cardMaxHeightPct: 76, // 45..92 %
    fontScale: 1, // 0.9 | 1 | 1.15
    badgeScale: 1, // 0.65..1.30
    badgeTheme: 'serif', // 'serif' | 'scroll' | 'glass' | 'clean'
    candsCollapsed: true,
    astroCollapsed: false,
    showCornerBadge: true,
    observer: null,
    badgeMap: {},
    veilMap: {},
    ringMap: {},
    gradMap: {},
    rafId: null,
    fxLastTs: 0,
    fxParticles: null,
    dragCleanup: null,
    mountedTimer: null,
    destroyed: false
  };

  function loadPrefs() {
    try {
      const raw = (host.localStorage || localStorage).getItem(PREFS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o.iconMode === 'svg' || o.iconMode === 'emoji') UI.iconMode = o.iconMode;
      if (o.fxLevel === 'off' || o.fxLevel === 'veil' || o.fxLevel === 'dynamic') {
        UI.fxLevel = o.fxLevel;
      } else if (typeof o.showVeil === 'boolean') {
        UI.fxLevel = o.showVeil ? 'dynamic' : 'off';
      }
      UI.showVeil = UI.fxLevel !== 'off';
      if (typeof o.astroCollapsed === 'boolean') UI.astroCollapsed = o.astroCollapsed;
      if (typeof o.candsCollapsed === 'boolean') UI.candsCollapsed = o.candsCollapsed;
      if (typeof o.showCornerBadge === 'boolean') UI.showCornerBadge = o.showCornerBadge;
      if (typeof o.markerOpacity === 'number' && isFinite(o.markerOpacity)) {
        UI.markerOpacity = Math.max(0, Math.min(100, Math.round(o.markerOpacity)));
      }
      if (typeof o.cardWidth === 'number' && isFinite(o.cardWidth)) {
        UI.cardWidth = Math.max(240, Math.min(540, Math.round(o.cardWidth)));
      }
      if (typeof o.cardMaxHeightPct === 'number' && isFinite(o.cardMaxHeightPct)) {
        UI.cardMaxHeightPct = Math.max(40, Math.min(92, Math.round(o.cardMaxHeightPct)));
      }
      if (typeof o.fontScale === 'number' && isFinite(o.fontScale)) {
        UI.fontScale = Math.max(0.85, Math.min(1.25, o.fontScale));
      }
      if (typeof o.badgeScale === 'number' && isFinite(o.badgeScale)) {
        UI.badgeScale = Math.max(0.65, Math.min(1.30, Number(o.badgeScale.toFixed(2))));
      }
      if (o.badgeTheme === 'serif' || o.badgeTheme === 'scroll' || o.badgeTheme === 'glass' || o.badgeTheme === 'clean') {
        UI.badgeTheme = o.badgeTheme;
      }
      if (o.codexTheme === 'journal' || o.codexTheme === 'parchment' || o.codexTheme === 'archive' || o.codexTheme === 'minimal') {
        UI.codexTheme = o.codexTheme;
      }
      if (typeof o.modMapView === 'boolean') UI.modMapView = o.modMapView;
      if (typeof o.modTextFloat === 'boolean') UI.modTextFloat = o.modTextFloat;
      if ((o.prefsVer && String(o.prefsVer) >= '1.5.3') || o.memoExplicit === true) {
        if (typeof o.modMemoBook === 'boolean') UI.modMemoBook = o.modMemoBook;
        UI.memoExplicit = Boolean(o.memoExplicit);
      } else {
        UI.modMemoBook = false;
        UI.memoExplicit = false;
      }
      if (typeof o.modMemoAutoCollect === 'boolean') UI.modMemoAutoCollect = o.modMemoAutoCollect;
      if (typeof o.toolbarCollapsed === 'boolean') UI.toolbarCollapsed = o.toolbarCollapsed;
      if (typeof o.textFloatFontSize === 'number' && isFinite(o.textFloatFontSize)) {
        UI.textFloatFontSize = Math.max(12, Math.min(22, Math.round(o.textFloatFontSize)));
      }
      if (o.realismMode === 'realism' || o.realismMode === 'atmosphere') UI.realismMode = o.realismMode;
      if (typeof o.weatherBracket === 'string' && o.weatherBracket.trim()) {
        UI.weatherBracket = parseBracketPair(o.weatherBracket).raw;
        UI.bracketDraft = UI.weatherBracket;
      }
      if (typeof o.memoWidthPct === 'number' && isFinite(o.memoWidthPct)) {
        UI.memoWidthPct = o.memoWidthPct <= 0 ? 0 : Math.max(55, Math.min(98, Math.round(o.memoWidthPct)));
      }
      if (typeof o.memoHeightPct === 'number' && isFinite(o.memoHeightPct)) {
        UI.memoHeightPct = o.memoHeightPct <= 0 ? 0 : Math.max(40, Math.min(94, Math.round(o.memoHeightPct)));
      }
      if (typeof o.covenantSigned === 'boolean') UI.covenantSigned = o.covenantSigned;
      // Older hudPos records included implicit coordinates. Only load explicit v1.5.4 layout edits.
      for (const key of ['toolbar', 'astro', 'detail']) {
        const pos = o.hudLayout && o.hudLayout[key];
        if (!pos || typeof pos !== 'object') continue;
        const clean = {};
        if (Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
          clean.x = clampUnit(pos.x);
          clean.y = clampUnit(pos.y);
        }
        if (Number.isFinite(pos.scale)) clean.scale = clampWindowScale(pos.scale);
        UI.hudPos[key] = clean;
      }
      for (const key of Object.keys(UI.windowScales)) {
        const scale = o.windowScales && o.windowScales[key];
        if (Number.isFinite(scale)) UI.windowScales[key] = clampWindowScale(scale);
      }
    } catch (e) { /* ignore */ }
  }

  function savePrefs() {
    try {
      (host.localStorage || localStorage).setItem(PREFS_KEY, JSON.stringify({
        prefsVer: '1.5.5',
        iconMode: UI.iconMode,
        fxLevel: UI.fxLevel,
        showVeil: UI.fxLevel !== 'off',
        astroCollapsed: UI.astroCollapsed,
        candsCollapsed: UI.candsCollapsed,
        showCornerBadge: UI.showCornerBadge,
        markerOpacity: UI.markerOpacity,
        cardWidth: UI.cardWidth,
        cardMaxHeightPct: UI.cardMaxHeightPct,
        fontScale: UI.fontScale,
        badgeScale: UI.badgeScale,
        badgeTheme: UI.badgeTheme,
        codexTheme: UI.codexTheme,
        modMapView: UI.modMapView,
        modTextFloat: UI.modTextFloat,
        modMemoBook: UI.modMemoBook,
        memoExplicit: UI.memoExplicit,
        modMemoAutoCollect: UI.modMemoAutoCollect,
        toolbarCollapsed: UI.toolbarCollapsed,
        textFloatFontSize: UI.textFloatFontSize,
        realismMode: UI.realismMode,
        weatherBracket: UI.weatherBracket,
        memoWidthPct: UI.memoWidthPct,
        memoHeightPct: UI.memoHeightPct,
        covenantSigned: UI.covenantSigned,
        windowScales: UI.windowScales,
        hudLayout: UI.hudPos
      }));
    } catch (e) { /* ignore */ }
  }

  function rectInTop(win, rect) {
    let x = rect.left, y = rect.top, w = win, guard = 0;
    const topW = host.top || host;
    while (w && w !== topW && guard++ < 12) {
      let fe = null;
      try { fe = w.frameElement; } catch (e) { break; }
      if (!fe) break;
      let r = null;
      try { r = fe.getBoundingClientRect(); } catch (e) { break; }
      x += r.left;
      y += r.top;
      let pd = null;
      try { pd = fe.ownerDocument; } catch (e) { break; }
      w = pd && pd.defaultView;
    }
    return { x, y, w: rect.width, h: rect.height };
  }

  function visibleAreaInTop(win, rect) {
    let r = null;
    try { r = rectInTop(win, rect); } catch (e) { return 0; }
    let vw = 0, vh = 0;
    try {
      const t = host.top || host;
      vw = t.innerWidth || 0;
      vh = t.innerHeight || 0;
    } catch (e) {
      vw = host.innerWidth || 0;
      vh = host.innerHeight || 0;
    }
    if (!vw || !vh) return r.w * r.h;
    const ix = Math.max(0, Math.min(r.x + r.w, vw) - Math.max(r.x, 0));
    const iy = Math.max(0, Math.min(r.y + r.h, vh) - Math.max(r.y, 0));
    return ix * iy;
  }

  function classifyMapPage(canvas) {
    let el = canvas, depth = 0, isStatus = false, isOther = false;
    while (el && depth++ < 16) {
      try {
        const page = el.getAttribute && el.getAttribute('data-page');
        if (page) {
          if (page === 'map') isStatus = true;
          else isOther = true;
        }
        const cls = el.classList;
        if (cls && (cls.contains('creator-app') || cls.contains('location-map'))) isOther = true;
      } catch (e) { /* ignore */ }
      el = el.parentElement;
    }
    return { isStatus, isOther };
  }

  function findMap() {
    const wins = [], docs = [];
    const seenW = new Set(), seenD = new Set();
    const pushW = (w) => { try { if (w && !seenW.has(w)) { seenW.add(w); wins.push(w); } } catch (e) { /* ignore */ } };
    let topW = host;
    try { if (host.top) topW = host.top; } catch (e) { /* ignore */ }
    pushW(topW);
    pushW(host);
    for (let i = 0; i < wins.length && i < 40; i++) {
      let fr = null;
      try { fr = wins[i].frames; } catch (e) { continue; }
      if (!fr) continue;
      for (let k = 0; k < fr.length && k < 40; k++) pushW(fr[k]);
    }
    wins.forEach(w => {
      let d = null;
      try { d = w.document; } catch (e) { /* ignore */ }
      if (d && !seenD.has(d)) { seenD.add(d); docs.push(d); }
    });

    const cands = [];
    const seenCanvas = new Set();
    docs.forEach((d, di) => {
      let list = [];
      try { list = Array.from(d.querySelectorAll('.openseadragon-canvas')); } catch (e) { return; }
      for (const canvas of list) {
        if (seenCanvas.has(canvas) || !canvas.isConnected) continue;
        seenCanvas.add(canvas);
        let anc = canvas.parentElement, isNav = false, g = 0;
        while (anc && g++ < 6) {
          if (anc.classList && anc.classList.contains('openseadragon-navigator')) { isNav = true; break; }
          anc = anc.parentElement;
        }
        if (isNav) continue;
        const page = classifyMapPage(canvas);
        if (!page.isStatus && page.isOther) continue;
        if (!canvas.parentElement) continue;
        let r = null;
        try { r = canvas.getBoundingClientRect(); } catch (e) { /* ignore */ }
        if (!r || r.width * r.height <= 0) continue;
        let overlayHost = null;
        try {
          const wrap = canvas.querySelector('.openseadragon-overlay-wrapper');
          if (wrap && wrap.parentElement) overlayHost = wrap.parentElement;
        } catch (e) { /* ignore */ }
        let Win = null;
        try { Win = d.defaultView; } catch (e) { /* ignore */ }
        cands.push({
          doc: d,
          canvas,
          overlayHost,
          area: r.width * r.height,
          vis: visibleAreaInTop(Win, r),
          docIndex: di
        });
      }
    });
    if (!cands.length) return null;
    cands.sort((a, b) => (b.vis - a.vis) || (b.docIndex - a.docIndex) || (b.area - a.area));
    let best = cands[0];
    const cur = UI.canvas ? cands.find(c => c.canvas === UI.canvas) : null;
    if (cur && cur.canvas && cur.canvas.isConnected && best.canvas !== cur.canvas) {
      if (cur.vis === 0 && best.vis === 0) best = cur;
      else if (cur.vis > 0 && best.vis < cur.vis * 1.4) best = cur;
    }
    return best;
  }

  function refreshMarkerIndex() {
    let markers = [];
    try {
      const chr = typeof host.getVariables === 'function' ? host.getVariables({ type: 'character' }) : null;
      if (chr && Array.isArray(chr.map_markers)) markers = chr.map_markers;
    } catch (e) { markers = []; }

    const byName = {}, byId = {};
    for (const m of markers) {
      if (!m || !m.name || !m.position) continue;
      const nx = num(m.position.nx), ny = num(m.position.ny);
      if (nx == null || ny == null) continue;
      const rec = { nx, ny, id: m.id ? String(m.id) : '', name: String(m.name), group: String(m.group || '') };
      const k = norm(m.name);
      if (k && !byName[k]) byName[k] = rec;
      const stem = norm(stripParen(m.name));
      if (stem && !byName[stem]) byName[stem] = rec;
      if (rec.id) byId[rec.id] = rec;
    }
    UI.markerIdx = byName;
    UI.markerById = byId;
  }

  function markerIdOf(el) {
    try {
      if (el.dataset && el.dataset.markerId) return String(el.dataset.markerId);
      const inner = el.querySelector ? el.querySelector('[data-marker-id]') : null;
      if (inner && inner.dataset && inner.dataset.markerId) return String(inner.dataset.markerId);
    } catch (e) { /* ignore */ }
    return '';
  }

  function setupRefs() {
    const hostEl = UI.overlayHost, doc = UI.doc;
    if (!hostEl || !doc) return [];
    refreshMarkerIndex();
    const wraps = Array.from(hostEl.querySelectorAll('.openseadragon-overlay-wrapper'));
    const all = [];
    for (const el of wraps) {
      const name = (el.textContent || '').trim();
      const mid = markerIdOf(el);
      const m = (mid && UI.markerById[mid]) || UI.markerIdx[norm(name)] || UI.markerIdx[norm(stripParen(name))];
      if (!m) continue;
      all.push({
        el,
        name: m.name,
        nx: m.nx,
        ny: m.ny,
        hw: (el.offsetWidth || 18) / 2,
        hh: (el.offsetHeight || 18) / 2
      });
    }
    if (all.length < 2) {
      UI.refEls = all;
      return all;
    }
    const pick = new Set();
    const byNx = all.slice().sort((a, b) => a.nx - b.nx);
    const byNy = all.slice().sort((a, b) => a.ny - b.ny);
    pick.add(byNx[0]);
    pick.add(byNx[byNx.length - 1]);
    pick.add(byNy[0]);
    pick.add(byNy[byNy.length - 1]);
    UI.refEls = Array.from(pick);
    return UI.refEls;
  }

  function collectRefs() {
    if (UI.refEls.some(r => !r.el.isConnected)) {
      UI.refEls = [];
      return [];
    }
    return UI.refEls.map(r => {
      r.left = num(r.el.style.left);
      r.top = num(r.el.style.top);
      return r;
    }).filter(r => r.left != null && r.top != null);
  }

  function solveTransform(refs) {
    if (!refs || refs.length < 2) return false;
    const pts = refs.map(r => ({
      u: r.nx * IMG_W,
      v: r.ny * IMG_H,
      X: r.left + r.hw,
      Y: r.top + r.hh
    }));
    const n = pts.length;
    const mu = pts.reduce((s, p) => s + p.u, 0) / n;
    const mv = pts.reduce((s, p) => s + p.v, 0) / n;
    const mX = pts.reduce((s, p) => s + p.X, 0) / n;
    const mY = pts.reduce((s, p) => s + p.Y, 0) / n;
    let nu = 0, de = 0;
    for (const p of pts) {
      nu += (p.u - mu) * (p.X - mX) + (p.v - mv) * (p.Y - mY);
      de += (p.u - mu) * (p.u - mu) + (p.v - mv) * (p.v - mv);
    }
    if (!de) return false;
    const k = nu / de;
    if (!isFinite(k) || Math.abs(k) < 1e-9) return false;
    UI.k = k;
    UI.ox = mX - k * mu;
    UI.oy = mY - k * mv;
    return true;
  }

  function estimateTransform() {
    const canvas = UI.canvas;
    if (!canvas) return false;
    const W = canvas.clientWidth || canvas.offsetWidth || 0;
    const H = canvas.clientHeight || canvas.offsetHeight || 0;
    if (!W || !H) return false;
    if (UI.estimated && UI.estSize && UI.estSize.w === W && UI.estSize.h === H) return true;
    const aspect = IMG_W / IMG_H;
    const fitW = Math.min(W, H * aspect);
    const fitH = fitW / aspect;
    const k = fitW / IMG_W;
    if (!isFinite(k) || k <= 0) return false;
    UI.k = k;
    UI.ox = (W - fitW) / 2;
    UI.oy = (H - fitH) / 2;
    UI.estSize = { w: W, h: H };
    return true;
  }

  function toCanvasPx(nx, ny) {
    return [
      UI.k * (nx * IMG_W) + UI.ox,
      UI.k * (ny * IMG_H) + UI.oy
    ];
  }

  function detectMessageId(doc) {
    if (!doc) return null;
    const win = doc.defaultView;
    try {
      if (win && typeof win.getCurrentMessageId === 'function') {
        const id = win.getCurrentMessageId();
        if (typeof id === 'number' && id >= 0) return id;
      }
    } catch (e) { /* ignore */ }
    try {
      let el = win && win.frameElement;
      for (let i = 0; el && i < 14; i++) {
        const v = el.getAttribute && el.getAttribute('mesid');
        if (v != null && v !== '' && isFinite(Number(v))) return Number(v);
        el = el.parentElement;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  const STYLE_VER = '1.5.6-creature-polish-v2' + (typeof ASTARIA_BUILD_TOKEN === 'string' && ASTARIA_BUILD_TOKEN ? ':' + ASTARIA_BUILD_TOKEN : '');

  function ensureStyles(doc) {
    if (!doc) return;
    const prev = doc.getElementById('__astaria_weather_css__');
    if (prev && prev.getAttribute && prev.getAttribute('data-aw-style-ver') === STYLE_VER) return;
    const st = prev || doc.createElement('style');
    st.id = '__astaria_weather_css__';
    if (typeof st.setAttribute === 'function') st.setAttribute('data-aw-style-ver', STYLE_VER);
    st.textContent = `
      @keyframes awPulseDisaster {
        0%, 100% { transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1)); box-shadow: 0 0 0 0 rgba(220,38,38,0.45); }
        50% { transform: translate(-50%, -50%) scale(calc(var(--aw-badge-scale, 1) * 1.04)); box-shadow: 0 0 0 7px rgba(220,38,38,0); }
      }
      @keyframes awHereRing {
        0% { transform: rotate(45deg) scale(0.85); opacity: 0.72; }
        75% { transform: rotate(45deg) scale(2.05); opacity: 0; }
        100% { transform: rotate(45deg) scale(2.05); opacity: 0; }
      }
      @keyframes awHereDot {
        0%, 100% { transform: rotate(45deg) scale(0.92); opacity: 0.88; }
        50% { transform: rotate(45deg) scale(1.16); opacity: 1; }
      }
      #__aw_toolbar__ {
        position: absolute; top: 10px; right: 10px; z-index: 8920;
        max-width: calc(100% - 20px);
        display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap;
        font-family: "Noto Serif SC", "Microsoft YaHei", serif;
        pointer-events: auto; user-select: none;
        transform-origin: top right;
      }
      .aw-corner-pop {
        --aw-window-right: 10px;
        --aw-window-max-height: min(var(--aw-window-height), calc((var(--aw-window-room-y, 100% - 62px)) / var(--aw-window-scale, 1)));
        position: absolute; top: 44px; right: var(--aw-window-right); box-sizing: border-box;
        width: min(var(--aw-window-width), calc((var(--aw-window-room-x, 100% - 20px)) / var(--aw-window-scale, 1)));
        max-height: var(--aw-window-max-height);
        display: none; flex-direction: column; overflow: hidden;
        transform-origin: top right; transform: scale(var(--aw-window-scale, 1));
      }
      .aw-corner-scroll {
        min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 8px 10px 38px;
      }
      #__aw_subreg_pop__ {
        z-index: 8932; --aw-window-width: 340px;
        --aw-window-height: 420px;
        height: var(--aw-window-max-height);
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto; overflow: hidden;
      }
      #__aw_subreg_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-subreg-head {
        flex-shrink: 0;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 9px 11px 7px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        background: var(--aw-sub-head-bg, transparent);
      }
      .aw-subreg-tabs {
        flex-shrink: 0; min-height: 36px; align-items: center;
        display: flex; gap: 5px; overflow-x: auto; padding: 6px 10px; scrollbar-width: thin;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
      }
      .aw-subreg-tabs .aw-chip { flex-shrink: 0; line-height: 1.35; white-space: nowrap; }
      .aw-subreg-list {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch; padding: 7px 10px 30px;
        display: flex; flex-direction: column; gap: 6px;
      }
      .aw-corner-pop > .aw-resize-grip {
        position: absolute; left: 5px; bottom: 5px; margin: 0; float: none; z-index: 4;
      }
      .aw-subreg-row {
        display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: 8px; min-width: 0;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 65%, transparent);
      }
      .aw-subreg-row--special {
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #b45309) 85%, #d97706);
      }
      .aw-subreg-row--here {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-subreg-bars {
        display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center;
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56);
      }
      .aw-subreg-bar-item { display: inline-flex; align-items: center; gap: 4px; }
      .aw-subreg-bar-track {
        width: 32px; height: 4px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 24%, transparent);
      }
      .aw-subreg-bar-fill { display: block; height: 100%; border-radius: 999px; }
      .aw-btn {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 5px 11px; border-radius: 999px; cursor: pointer;
        font-size: 11.5px; font-weight: 600; letter-spacing: 0.3px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.45));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.92));
        color: var(--theme-text-primary, #2e2216);
        box-shadow: 0 2px 10px rgba(0,0,0,0.22);
        backdrop-filter: blur(4px);
        transition: all 0.16s ease;
      }
      .aw-btn:hover { filter: brightness(1.05); transform: translateY(-1px); }
      .aw-btn--active {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-btn--mini { padding: 4px 8px; font-size: 10.5px; font-weight: 500; }
      .aw-corner-pill {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 10px; border-radius: 999px; font-size: 11px;
        border: 1px solid var(--theme-card-border, rgba(145, 114, 70, 0.35));
        background: var(--theme-card-bg, rgba(246, 238, 220, 0.88));
        color: var(--theme-text-secondary, #5a4632);
        box-shadow: 0 2px 8px rgba(0,0,0,0.16);
        cursor: pointer;
      }
      #__aw_badges__ {
        position: absolute; inset: 0; pointer-events: none; z-index: 8820; overflow: hidden;
      }
      .aw-region-badge {
        position: absolute; transform: translate(-50%, -50%) scale(var(--aw-badge-scale, 1));
        pointer-events: auto; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        padding: 3px 9px; border-radius: 999px;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.52));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11px/1.3 "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 9px rgba(24,16,8,0.30);
        backdrop-filter: blur(4px);
        white-space: nowrap;
        transition: transform 0.14s ease, border-color 0.14s ease;
      }
      .aw-badges--serif .aw-badge-name { letter-spacing: 0.6px; font-size: 11px; }
      .aw-badges--scroll .aw-region-badge {
        border-radius: 7px;
        border-color: rgba(152, 115, 62, 0.72);
        background: linear-gradient(180deg, rgba(249, 240, 218, 0.96), rgba(235, 218, 184, 0.94));
        color: #352514;
        box-shadow: inset 0 0 0 1px rgba(176, 138, 80, 0.25), 0 3px 10px rgba(24, 15, 6, 0.34);
      }
      .aw-badges--scroll .aw-badge-name { letter-spacing: 0.75px; font-size: 11px; }
      .aw-badges--scroll .aw-badge-spec { color: #a14912; }
      .aw-badges--glass .aw-region-badge {
        background: rgba(20, 24, 36, 0.84);
        border-color: rgba(214, 178, 114, 0.45);
        color: #f3ece0;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 3px 12px rgba(0,0,0,0.42);
      }
      .aw-badges--glass .aw-badge-spec { color: #fbbf24; }
      .aw-badges--clean .aw-region-badge {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 8px rgba(0,0,0,0.26);
      }
      .aw-badges--clean .aw-badge-name { letter-spacing: 0.2px; font-size: 10.5px; }
      .aw-region-badge:hover {
        transform: translate(-50%, -54%) scale(calc(var(--aw-badge-scale, 1) * 1.05));
        z-index: 8850;
      }
      .aw-region-badge--selected {
        border-color: var(--theme-primary-bg, #9a3f2e);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #9a3f2e) 35%, transparent), 0 4px 12px rgba(0,0,0,0.32);
        z-index: 8851;
      }
      .aw-region-badge--here {
        border-color: rgba(217, 119, 6, 0.82);
        box-shadow: 0 0 0 1.5px rgba(217, 119, 6, 0.24), 0 3px 10px rgba(0,0,0,0.3);
      }
      .aw-region-badge.aw-region-badge--disaster {
        border-color: #dc2626;
        background: rgba(65, 16, 16, 0.92);
        color: #fee2e2;
        animation: awPulseDisaster 2.2s ease-in-out infinite;
      }
      .aw-here-beacon {
        position: relative; display: inline-flex; align-items: center; justify-content: center;
        width: 10px; height: 10px; margin-left: 4px; vertical-align: middle; flex-shrink: 0;
      }
      .aw-here-pulse {
        position: absolute; inset: 2px; border-radius: 1.5px;
        border: 1.3px solid #d97706;
        animation: awHereRing 2.4s ease-out infinite;
      }
      .aw-here-dot {
        width: 5.5px; height: 5.5px; border-radius: 1px;
        background: #d97706;
        box-shadow: 0 0 4px rgba(217, 119, 6, 0.65);
        animation: awHereDot 2.4s ease-in-out infinite;
      }
      html:not([data-theme-mode="light"]) .aw-here-dot, .aw-badges--glass .aw-here-dot { background: #fbbf24; }
      html:not([data-theme-mode="light"]) .aw-here-pulse, .aw-badges--glass .aw-here-pulse { border-color: #fbbf24; }
      .aw-badge-text { display: flex; flex-direction: column; line-height: 1.24; }
      .aw-badge-name { font-weight: 700; font-size: 11px; opacity: 0.94; display: inline-flex; align-items: center; }
      .aw-badge-weather { font-size: 10px; opacity: 0.86; }
      .aw-badge-spec { font-size: 9.5px; color: #b45309; font-weight: 700; }
      .aw-region-badge--disaster .aw-badge-spec { color: #fca5a5; }
      html:not([data-theme-mode="light"]) .aw-badge-spec { color: #fbbf24; }
      #__aw_astro_bar__ {
        position: absolute; left: 10px; bottom: 10px; z-index: 8910;
        max-width: min(560px, calc(100% - 290px));
        display: flex; flex-direction: column; align-items: flex-start; gap: 5px;
        background: transparent; border: none; box-shadow: none; padding: 0;
        font: 11px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        pointer-events: none;
      }
      .aw-global-stack {
        display: flex; flex-direction: column; align-items: flex-start; gap: 4px;
        max-width: 100%; pointer-events: none;
      }
      .aw-global-banner {
        display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap;
        max-width: 100%; padding: 3px 9px; border-radius: 999px;
        font-size: 10.5px; font-weight: 700; line-height: 1.35;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.5));
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.94)) 92%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 3px 12px rgba(0,0,0,0.24);
        backdrop-filter: blur(5px);
        pointer-events: auto; cursor: pointer;
      }
      .aw-global-banner--warn {
        background: rgba(127, 29, 29, 0.88);
        border-color: rgba(248, 113, 113, 0.6);
        color: #fee2e2;
      }
      .aw-global-banner--mana {
        background: color-mix(in srgb, #065f46 22%, var(--theme-card-bg, rgba(247, 239, 222, 0.95)));
        border-color: rgba(16, 185, 129, 0.55);
        color: var(--theme-text-primary, #064e3b);
      }
      .aw-global-banner--sovereign {
        flex-wrap: nowrap; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        background: color-mix(in srgb, #92400e 16%, var(--theme-card-bg, rgba(247, 239, 222, 0.96)));
        border-color: rgba(180, 130, 56, 0.62);
        color: var(--theme-text-primary, #5c3a16);
      }
      .aw-astro-card {
        width: 100%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(247, 239, 222, 0.95)) 94%, transparent);
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 4px 18px rgba(0,0,0,0.28);
        backdrop-filter: blur(5px);
        pointer-events: auto;
      }
      .aw-astro-head {
        display: flex; align-items: center; gap: 8px; padding: 6px 10px; cursor: pointer;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, rgba(130,100,62,0.3)) 70%, transparent);
      }
      .aw-astro-head--collapsed { border-bottom: none; }
      .aw-astro-title { font-weight: 700; font-size: 11.5px; letter-spacing: 0.4px; }
      .aw-astro-body { padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; }
      .aw-moons-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .aw-moon-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; }
      .aw-moon-orb {
        display: inline-block; width: 10px; height: 10px; border-radius: 50%;
        background: var(--moon-tint, #e2e8f0); border: 1px solid rgba(0,0,0,0.25);
      }
      .aw-astro-meta { font-size: 10.5px; color: var(--theme-text-secondary, #5c4935); display: flex; flex-wrap: wrap; gap: 4px 10px; }
      .aw-astro-upcoming { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-tag-pill {
        padding: 1px 6px; border-radius: 999px; font-size: 9.5px; font-weight: 600;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 35%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-tag-pill--warn { background: rgba(220,38,38,0.14); border-color: rgba(220,38,38,0.45); color: #dc2626; }
      #__aw_settings_pop__ {
        z-index: 8925; --aw-window-width: 256px;
        --aw-window-height: 62%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.34);
        backdrop-filter: blur(6px);
        pointer-events: auto;
      }
      #__aw_settings_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-set-row { display: flex; flex-direction: column; gap: 3px; padding: 5px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent); }
      .aw-set-row:first-of-type { border-top: none; padding-top: 2px; }
      .aw-set-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 700; font-size: 11px; }
      .aw-set-val { font-weight: 600; font-size: 10.5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-slider { width: 100%; accent-color: var(--theme-primary-bg, #8b3a2b); cursor: pointer; height: 18px; touch-action: pan-x; }
      .aw-markers-locked .openseadragon-overlay-wrapper,
      .aw-markers-locked .openseadragon-overlay-wrapper * {
        pointer-events: none !important;
      }
      .aw-markers-hidden .openseadragon-overlay-wrapper,
      .aw-markers-hidden .openseadragon-overlay-wrapper * {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      .aw-chip-row { display: flex; flex-wrap: wrap; gap: 4px; }
      .aw-chip {
        padding: 2px 7px; border-radius: 999px; font-size: 10px; cursor: pointer;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.45));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-chip--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      #__aw_detail_card__ {
        position: absolute; top: 48px; right: 10px; z-index: 8930;
        width: min(var(--aw-card-w, 350px), calc(100% - 20px));
        max-height: min(var(--aw-card-mh, 76%), calc(100% - 62px));
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        -webkit-overflow-scrolling: touch;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.55));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.97)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11.5px * var(--aw-font-scale, 1))/1.6 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 8px 26px rgba(0,0,0,0.36);
        backdrop-filter: blur(6px);
        pointer-events: auto;
        padding: 10px 12px 14px 12px;
      }
      #__aw_detail_card__::-webkit-scrollbar, .aw-corner-scroll::-webkit-scrollbar, .aw-subreg-list::-webkit-scrollbar { width: 5px; }
      #__aw_detail_card__::-webkit-scrollbar-thumb, .aw-corner-scroll::-webkit-scrollbar-thumb, .aw-subreg-list::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        border-radius: 999px;
      }
      .aw-resize-grip {
        position: sticky; bottom: -10px; float: left; margin: 4px 8px -8px -6px;
        width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
        border-radius: 7px; cursor: nesw-resize; touch-action: none; user-select: none;
        font-size: 13px; font-weight: 700; opacity: 0.82;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248,241,226,0.96)) 92%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 65%, transparent);
        color: var(--theme-text-secondary, #5c4935);
        box-shadow: 0 2px 6px rgba(0,0,0,0.16);
      }
      .aw-resize-grip:hover { opacity: 1; border-color: var(--theme-primary-bg, #8b3a2b); }
      #__aw_detail_card__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      .aw-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .aw-card-title { font-size: calc(13px * var(--aw-font-scale, 1)); font-weight: 800; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .aw-close-btn {
        background: transparent; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 60%, transparent);
        color: var(--theme-text-secondary, #5c4935); border-radius: 6px; cursor: pointer; padding: 1px 7px; font-size: 11px; flex-shrink: 0;
      }
      .aw-card-sec { margin-top: 8px; padding-top: 7px; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); }
      .aw-sec-label { font-size: calc(10.5px * var(--aw-font-scale, 1)); font-weight: 700; color: var(--theme-text-secondary, #6b543c); margin-bottom: 4px; }
      .aw-periods-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
      .aw-period-cell {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        padding: 4px 3px; border-radius: 6px; text-align: center; font-size: calc(10px * var(--aw-font-scale, 1));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        border: 1px solid transparent;
      }
      .aw-period-cell--now {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
        font-weight: 700;
      }
      .aw-forecast-row {
        display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 6px; padding: 3px 0; font-size: calc(11px * var(--aw-font-scale, 1));
      }
      .aw-special-box {
        padding: 7px 9px; border-radius: 7px; font-size: calc(11px * var(--aw-font-scale, 1)); line-height: 1.6;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
        border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
      }
      .aw-special-box--disaster { background: rgba(220, 38, 38, 0.12); border-left-color: #dc2626; }
      .aw-note-muted { font-size: calc(10.5px * var(--aw-font-scale, 1)); color: var(--theme-text-muted, #7d6b56); }
      .aw-axes-box { display: flex; flex-direction: column; gap: 5px; margin-top: 4px; }
      .aw-axis-row { display: grid; grid-template-columns: 54px minmax(0, 1fr) 74px; align-items: center; gap: 6px; font-size: calc(10.5px * var(--aw-font-scale, 1)); }
      .aw-axis-track {
        height: 7px; border-radius: 999px; overflow: hidden;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 22%, transparent);
      }
      .aw-axis-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
      .aw-axis-fill--temp { background: #c4885a; }
      .aw-axis-fill--moist { background: #688fad; }
      .aw-axis-fill--magic { background: #8c80ab; }
      .aw-subreg-bar-fill--temp { background: #c4885a; }
      .aw-subreg-bar-fill--moist { background: #688fad; }
      .aw-subreg-bar-fill--magic { background: #8c80ab; }
      .aw-sanctuary-out-note {
        padding: 6px 8px; border-radius: 7px; font-size: calc(10px * var(--aw-font-scale, 1)); line-height: 1.5;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(135,125,110,0.10)) 72%, transparent);
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 36%, transparent);
        color: var(--theme-text-muted, #7d6b56);
      }
      .aw-card-subs-grid { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
      .aw-card-sub-chip {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        width: 100%; text-align: left; cursor: pointer;
        padding: 5px 8px; border-radius: 7px;
        font-size: calc(10.5px * var(--aw-font-scale, 1));
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(180,150,100,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-card-sub-chip--active {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-mage-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
      .aw-mage-grp { display: inline-flex; align-items: center; gap: 2px; font-size: 10px; padding: 2px 5px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent); }
      .aw-mini-step {
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: transparent; color: var(--theme-text-primary, #2b2015);
        border-radius: 4px; cursor: pointer; font-size: 10px; padding: 0 4px; line-height: 1.4;
      }
      .aw-cands-toggle {
        width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: transparent; border: none; padding: 0; margin: 0; cursor: pointer;
        font: inherit; color: var(--theme-text-muted, #7d6b56); text-align: left;
      }
      .aw-cands-toggle:hover { color: var(--theme-text-primary, #2b2015); }
      .aw-cand-wrap {
        display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px;
        max-height: 108px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
        padding-right: 2px;
      }
      .aw-cand-pill {
        display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px;
        font-size: calc(10px * var(--aw-font-scale, 1)); cursor: pointer; transition: filter 0.14s ease;
        border: 1px solid rgba(77, 124, 91, 0.36); background: rgba(77, 124, 91, 0.10); color: #2f6f4e;
      }
      .aw-cand-pill:hover { filter: brightness(1.06); }
      .aw-cand-pill--high {
        border-color: rgba(180, 83, 9, 0.45); background: rgba(217, 119, 6, 0.13); color: #9a4a0c; font-weight: 600;
      }
      .aw-cand-pill--disaster { border-color: rgba(220,38,38,0.45); background: rgba(220,38,38,0.12); color: #dc2626; font-weight: 700; }
      .aw-cand-pill--chased {
        border-color: #9333ea !important; box-shadow: 0 0 0 1px rgba(147, 51, 234, 0.25); font-weight: 700;
      }
      .aw-chase-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 5px;
        padding: 4px 6px; border-radius: 6px; font-size: calc(10px * var(--aw-font-scale, 1));
        background: rgba(147, 51, 234, 0.08); border: 1px dashed rgba(147, 51, 234, 0.36);
      }
      html:not([data-theme-mode="light"]) .aw-cand-pill { color: #86efac; border-color: rgba(110, 231, 183, 0.32); background: rgba(16, 185, 129, 0.12); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--high { color: #fcd34d; border-color: rgba(251, 191, 36, 0.42); background: rgba(245, 158, 11, 0.16); }
      html:not([data-theme-mode="light"]) .aw-cand-pill--chased { border-color: #c084fc !important; box-shadow: 0 0 0 1px rgba(192, 132, 252, 0.32); }
      #__aw_codex_modal__ {
        position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 8945;
        width: min(760px, calc(100% - 20px)); height: min(540px, calc(100% - 24px));
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.6));
        border-radius: 12px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 98%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: 11.5px/1.55 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 14px 40px rgba(0,0,0,0.44);
        backdrop-filter: blur(8px);
        pointer-events: auto;
      }
      .aw-codex-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-codex-filters {
        display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center;
        padding: 7px 12px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-codex-search {
        margin-left: auto; width: 144px; max-width: 100%; padding: 3px 9px; border-radius: 999px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
        color: var(--theme-text-primary, #2b2015);
        outline: none;
      }
      .aw-codex-search:focus { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-codex-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.25fr); }
      .aw-codex-list {
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 8px;
        border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 5px;
      }
      .aw-codex-reader {
        overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 11px 13px;
      }
      .aw-codex-item {
        display: flex; align-items: center; gap: 7px; padding: 6px 8px; border-radius: 8px; cursor: pointer; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-item--sel { border-color: var(--theme-primary-bg, #8b3a2b); box-shadow: 0 0 0 1px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 40%, transparent); }
      .aw-codex-item--high { border-color: rgba(180, 83, 9, 0.48); background: rgba(217, 119, 6, 0.10); }
      .aw-codex-item--ok { border-color: rgba(77, 124, 91, 0.42); background: rgba(77, 124, 91, 0.09); }
      .aw-codex-item--locked { opacity: 0.72; }
      .aw-lore-quote {
        margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-style: italic; line-height: 1.68; font-size: 11.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 80%, transparent);
        border-left: 3px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 70%, transparent);
      }
      .aw-lore-meta {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px; display: flex; flex-direction: column; gap: 4px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 65%, transparent);
        font-size: 11px; line-height: 1.55;
      }
      .aw-lore-chip {
        display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; margin-right: 5px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 13%, transparent);
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-lore-sec {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        font-size: 11.5px; line-height: 1.68;
      }
      .aw-lore-hook {
        margin-top: 8px; padding: 7px 9px; border-radius: 8px;
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 8%, transparent);
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 24%, transparent);
        font-size: 11.2px; line-height: 1.64;
      }
      .aw-radar-toggle {
        margin-top: 7px; width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px;
        padding: 5px 9px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 11px; text-align: left;
        border: 1px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 34%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-radar-toggle:hover {
        border-color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent);
      }
      .aw-radar-panel {
        margin-top: 6px; padding: 9px 10px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
        display: flex; flex-direction: column; gap: 7px; font-size: 10.8px;
      }
      .aw-radar-grid {
        display: grid; grid-template-columns: 126px minmax(0, 1fr); gap: 10px; align-items: center;
      }
      @media (max-width: 540px) { .aw-radar-grid { grid-template-columns: 1fr; } }
      [data-aw-creature-radar-panel] { container-type: inline-size; }
      #__aw_codex_modal__[data-aw-codex-domain="creature"] {
        color: var(--theme-text-primary, #2b2015);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ :is(.aw-card-title, .aw-mod-token-stats, button, select, input, label) {
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      #__aw_codex_modal__ .aw-codex-reader--parchment button.aw-creature-fragment {
        font-family: inherit;
      }
      [data-aw-creature-radar-panel] .aw-radar-formula {
        font-family: inherit; font-size: 11px; white-space: normal; overflow-x: visible; overflow-wrap: anywhere;
      }
      .aw-creature-pool-summary {
        flex: none; margin: 0 0 5px; padding: 4px 6px; font-size: 11px; line-height: 1.45;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
        border-radius: 6px; overflow-wrap: anywhere; min-width: 0;
      }
      .aw-creature-pool-summary--journal { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent); }
      .aw-creature-pool-summary--parchment { background: color-mix(in srgb, #ad854c 12%, transparent); }
      .aw-creature-pool-summary--minimal { border-width: 0 0 1px; border-radius: 0; }
      [data-aw-codex-domain="phenology"] .aw-codex-body { display:block; overflow:auto; overscroll-behavior:contain; }
      .aw-phenology-layout { display:grid; grid-template-columns:minmax(0,.72fr) minmax(0,1.28fr); gap:10px; min-width:0; padding:8px; }
      .aw-phenology-list, .aw-phenology-reader, .aw-phenology-panel { min-width:0; }
      .aw-phenology-list .aw-codex-item { min-width:0; }
      .aw-phenology-item-label { flex:1; min-width:0; overflow-wrap:anywhere; }
      .aw-phenology-columns { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); align-items:end; gap:6px; padding:8px 4px 4px; }
      .aw-phenology-column { display:grid; justify-items:center; gap:4px; color:var(--theme-text-secondary,#765f48); font-size:10px; }
      .aw-phenology-column strong { color:var(--theme-text-primary,#2b2015); font-size:11px; }
      .aw-phenology-column--focus { color:var(--theme-primary-bg,#8b3a2b); font-weight:700; }
      .aw-phenology-track { position:relative; box-sizing:border-box; width:min(100%,40px); height:125px; border:1px solid color-mix(in srgb,var(--theme-card-border,#8b7355) 60%,transparent); border-radius:5px; background:color-mix(in srgb,var(--theme-surface-muted,#e9dbbd) 55%,transparent); overflow:hidden; }
      .aw-phenology-column--focus .aw-phenology-track { border-color:var(--theme-primary-bg,#8b3a2b); outline:1px solid var(--theme-primary-bg,#8b3a2b); }
      .aw-phenology-track i { position:absolute; inset:auto 0 0; }
      .aw-phenology-track b { position:absolute; left:0; right:0; border-top:2px dashed #8d2f2f; filter:drop-shadow(0 1px #fff8e9); }
      .aw-phenology-detail { margin-top:8px; }
      @media (max-width:520px) { .aw-phenology-layout { grid-template-columns:minmax(0,1fr); } .aw-phenology-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); } .aw-phenology-columns { gap:3px; } }
      [data-aw-creature-radar-panel] .aw-radar-ax { grid-template-columns: 44px minmax(0, 1fr) auto; }
      [data-aw-creature-radar-panel] .aw-radar-ax > span,
      [data-aw-creature-radar-panel] .aw-lore-chip { white-space: nowrap; }
      @container (max-width: 268px) {
        [data-aw-creature-radar-panel] .aw-radar-grid { grid-template-columns: minmax(0, 1fr); }
      }
      .aw-radar-formula {
        font-family: Consolas, "Noto Sans SC", monospace; font-size: 10px; padding: 4px 7px; border-radius: 5px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 38%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 65%, transparent);
      }
      .aw-radar-ax {
        display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 6px; font-size: 10.5px;
      }
      .aw-radar-tips {
        margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; line-height: 1.5;
      }
      .aw-lore-lbl { font-size: 10.5px; font-weight: 800; letter-spacing: 0.4px; color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 3px; }
      .aw-lore-txt { white-space: pre-wrap; }
      .aw-lore-para { white-space: pre-wrap; line-height: 1.7; font-size: 11.5px; margin-top: 6px; }
      .aw-creature-dossier { overflow-wrap: anywhere; }
      .aw-creature-heading { margin: 0 0 5px; font-style: normal; }
      #__aw_codex_modal__ .aw-creature-definition {
        border-width: 0 0 0 3px; border-left-style: solid; border-radius: 0;
        font-style: italic; background: transparent;
      }
      .aw-creature-child { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 7px; }
      .aw-creature-child > .aw-lore-txt { flex: 1 1 85px; min-width: 0; margin: 0; }
      .aw-creature-child-name { max-width: 100%; margin: 0; }
      .aw-creature-items { display: grid; gap: 4px; }
      #__aw_codex_modal__ .aw-creature-ecology {
        border: 0; background: color-mix(in srgb, var(--theme-surface-muted, #e9dbbd) 65%, transparent);
      }
      .aw-creature-abilities {
        margin-top: 9px; padding: 2px 0 2px 8px; font-size: 11.5px;
        border-left: 2px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 75%, transparent);
      }
      .aw-creature-taming {
        margin-top: 9px; padding: 4px 8px; font-size: 11px;
        border-block: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 34%, transparent);
      }
      .aw-creature-materials { border-style: dashed; }
      .aw-creature-fragment { min-width: 0; text-align: start; }
      button.aw-creature-fragment {
        font: inherit; color: inherit; border: 0; padding: 4px 2px; width: 100%;
        background: none; cursor: pointer; border-radius: 4px; transition: background-color 0.14s ease;
      }
      .aw-creature-mask {
        display: block; box-sizing: border-box; width: min(100%, var(--aw-mask-width));
        height: calc(var(--aw-mask-lines) * 0.85em); min-height: 12px;
        border-radius: 3px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #ab8758) 30%, transparent);
        background: repeating-linear-gradient(-25deg, transparent 0 4px, color-mix(in srgb, var(--theme-text-primary, #725130) 6%, transparent) 4px 5px),
          color-mix(in srgb, var(--theme-card-bg, #fff2da) 79%, var(--theme-card-border, #ab8758));
        box-shadow: inset 0 1px color-mix(in srgb, #fff7e5 28%, transparent);
      }
      button.aw-creature-fragment:hover .aw-creature-mask { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-creature-fragment--peek {
        padding: 3px 6px; border-inline-start: 2px dotted var(--theme-card-border, #8b7355);
        background: color-mix(in srgb, var(--theme-card-border, #ab8758) 8%, transparent);
      }
      button.aw-creature-fragment:is(.aw-creature-fragment--peek, .aw-creature-fragment--manual):hover {
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-creature-fragment-note { font-size: 10px; color: var(--theme-text-muted, #7d6b56); font-style: normal; }
      .aw-creature-fragment-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
      .aw-creature-title-mask {
        display: inline-flex; align-items: center; width: auto; max-width: 100%; padding: 2px 0;
      }
      .aw-creature-title-mask .aw-creature-mask {
        display: inline-block;
        min-width: 10.5em; width: 11.5em; height: 1.55em; min-height: 22px;
      }
      button.aw-creature-fragment.aw-creature-title-btn {
        display: inline-flex; align-items: center; width: auto; max-width: 100%;
        padding: 1px 6px; border-radius: 5px;
      }
      .aw-creature-confirm-overlay {
        position: absolute; inset: 0; z-index: 95;
        display: flex; align-items: center; justify-content: center;
        padding: 16px; box-sizing: border-box;
        background: rgba(18, 13, 8, 0.48);
        backdrop-filter: blur(2px);
        pointer-events: auto;
      }
      .aw-creature-confirm {
        box-sizing: border-box; width: min(360px, calc(100% - 24px)); padding: 14px 16px;
        border: 1px solid var(--theme-card-border, #ab8758); border-radius: 10px;
        background: var(--theme-card-bg, #faf2df); color: var(--theme-text-primary, #2b2015);
        font: inherit; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }
      .aw-creature-confirm p { margin: 0 0 10px; line-height: 1.55; }
      .aw-creature-confirm-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
      [data-aw-creature-theme="minimal"] :is(.aw-lore-sec:not(.aw-creature-ecology), .aw-lore-meta) {
        background: none; border: 0; padding-inline: 0;
      }
      .aw-codex-themes { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }
      .aw-codex-pop-wrap { position: relative; display: inline-flex; align-items: center; }
      .aw-codex-pop-menu {
        position: absolute; top: calc(100% + 5px); right: 0; z-index: 30;
        display: flex; align-items: center; gap: 4px; padding: 5px 7px; border-radius: 8px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 55%, transparent);
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.99));
        box-shadow: 0 8px 22px rgba(0,0,0,0.28); white-space: nowrap;
      }
      .aw-codex-subdrawer {
        width: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px;
        margin-top: 3px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
      }
      .aw-cx-cnt {
        margin-left: 2px; font-size: 9px; opacity: 0.78; font-weight: 600;
      }
      .aw-weight-seg {
        display: inline-flex; align-items: center; border-radius: 999px; overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 50%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 72%, transparent);
      }
      .aw-seg-btn {
        border: none; background: transparent; cursor: pointer; font: inherit;
        padding: 2px 7px; font-size: 10px; line-height: 1.35;
        color: var(--theme-text-secondary, #5c4935); white-space: nowrap;
      }
      .aw-seg-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 10%, transparent); }
      .aw-seg-btn:disabled {
        opacity: 0.42; cursor: not-allowed;
      }
      .aw-seg-btn--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        font-weight: 700;
      }
      .aw-seg-btn--mute-on {
        background: color-mix(in srgb, #64748b 82%, #334155);
        color: #f8fafc;
        font-weight: 700;
      }
      .aw-seg-div {
        width: 1px; height: 12px; flex-shrink: 0;
        background: color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
      }
      .aw-codex-reader--parchment {
        font-family: "Noto Serif SC", "Songti SC", serif;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.12)) 55%, transparent);
      }
      .aw-codex-reader--parchment .aw-lore-quote {
        border-left: 2px double var(--theme-primary-bg, #8b3a2b);
        border-right: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        border-radius: 2px; font-style: normal;
      }
      .aw-codex-reader--parchment .aw-lore-sec, .aw-codex-reader--parchment .aw-lore-meta {
        border-style: double; border-width: 3px; border-radius: 4px;
      }
      .aw-lore-scroll-div {
        text-align: center; font-size: 10px; letter-spacing: 3px; opacity: 0.55; margin: 6px 0 2px 0;
      }
      .aw-codex-reader--archive .aw-lore-table {
        width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 40%, transparent);
      }
      .aw-lore-table th, .aw-lore-table td {
        padding: 5px 7px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        vertical-align: top; text-align: left;
      }
      .aw-lore-table th {
        width: 74px; font-weight: 700; color: var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 7%, transparent);
      }
      .aw-codex-reader--minimal .aw-lore-para {
        font-family: "Consolas", "Noto Sans SC", monospace; font-size: 11px;
        padding: 8px 10px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 65%, transparent);
      }
      .aw-dev-wrap { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
      .aw-dev-form { overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; border-right: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      .aw-dev-preview { overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
      .aw-dev-row { display: flex; flex-direction: column; gap: 3px; }
      .aw-dev-row label { font-size: 10.5px; font-weight: 700; color: var(--theme-text-secondary, #5c4935); }
      .aw-dev-inp, .aw-dev-sel, .aw-dev-ta {
        width: 100%; box-sizing: border-box; padding: 4px 7px; border-radius: 6px; font: inherit; font-size: 11px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 48%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 80%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-dev-ta { min-height: 52px; resize: vertical; line-height: 1.5; }
      .aw-dev-raw {
        white-space: pre-wrap; font-family: "Consolas", "Noto Sans SC", monospace; font-size: 10px; line-height: 1.5;
        padding: 7px 9px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 70%, transparent);
      }
      @media (max-width: 720px) {
        #__aw_toolbar__ { top: 8px; right: 8px; gap: 4px; max-width: calc(100% - 20px); }
        #__aw_toolbar__ .aw-btn { padding: 3px 8px; font-size: 10.5px; }
        #__aw_toolbar__ .aw-btn--mini { padding: 3px 7px; font-size: 10px; }
        .aw-corner-pop { --aw-window-right: 8px; }
        #__aw_astro_bar__ { max-width: calc(100% - 20px); }
        #__aw_detail_card__ { top: 46px; right: 8px; }
        .aw-codex-body { grid-template-columns: 1fr; grid-template-rows: 46% 54%; }
        .aw-codex-list { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
        .aw-dev-wrap { grid-template-columns: 1fr; grid-template-rows: 56% 44%; }
        .aw-dev-form { border-right: none; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent); }
      }
      .aw-btn--master {
        padding: 4px 8px; min-width: 28px; justify-content: center;
        font-size: 10.5px; opacity: 0.92;
      }
      .aw-btn--fold {
        padding: 4px 9px; font-size: 10.5px; font-weight: 600;
      }
      #__aw_modules_pop__ {
        z-index: 8940; --aw-window-width: 304px;
        --aw-window-height: 58%;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.58));
        border-radius: 10px;
        background: color-mix(in srgb, var(--theme-card-bg, rgba(248, 241, 226, 0.98)) 97%, transparent);
        color: var(--theme-text-primary, #2b2015);
        font: calc(11px * var(--aw-font-scale, 1))/1.48 "Noto Sans SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 10px 28px rgba(0,0,0,0.36);
        backdrop-filter: blur(7px);
        pointer-events: auto;
      }
      #__aw_modules_pop__.aw-card--resizing {
        border-color: var(--theme-primary-bg, #8b3a2b);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 30%, transparent), 0 10px 28px rgba(0,0,0,0.4);
      }
      #__aw_hud_editor__ { position: absolute; inset: 0; z-index: 8960; touch-action: none; }
      #__aw_hud_edit_bar__ {
        position: absolute; top: 6px; left: 50%; transform: translateX(-50%);
        width: max-content; max-width: calc(100% - 12px); box-sizing: border-box;
        display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 7px;
        padding: 5px 8px; border-radius: 8px; z-index: 1;
      }
      #__aw_hud_edit_bar__, .aw-layout-handle {
        background: var(--theme-card-bg, #f8f1e2); color: var(--theme-text-primary, #2b2015);
        border: 1px solid var(--theme-card-border, #ae9879); font: 10.5px/1.4 "Microsoft YaHei", sans-serif;
        box-shadow: 0 2px 9px rgba(58, 39, 24, .16);
      }
      .aw-layout-outline {
        position: absolute; box-sizing: border-box; border: 1.5px dashed var(--theme-card-border, #9d7855);
        border-radius: 8px; cursor: grab;
      }
      .aw-layout-handle { position: absolute; bottom: 3px; width: 28px; height: 28px; border-radius: 7px; touch-action: none; }
      [data-aw-layout-move] { cursor: grab; left: 3px; }
      [data-aw-layout-scale] { cursor: nwse-resize; right: 3px; }
      .aw-layout-outline--corner [data-aw-layout-move] { left: auto; right: 3px; }
      [data-aw-layout-scale][data-direction="sw"] { right: auto; left: 3px; cursor: nesw-resize; }
      [data-aw-layout-scale][data-direction="ne"] { bottom: auto; top: 3px; cursor: nesw-resize; }
      .aw-mod-token-stats {
        margin: 0 0 4px; padding: 4px 7px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 32%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 70%, transparent);
        color: var(--theme-text-secondary, #5a4632); font-size: 10px; line-height: 1.45;
      }
      .aw-token-details > summary {
        cursor: pointer; user-select: none; list-style: none;
        display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      }
      .aw-token-details > summary::-webkit-details-marker { display: none; }
      .aw-token-summary-hint {
        color: var(--theme-primary-bg, #8b3a2b); font-weight: 600; font-size: 9.8px;
      }
      .aw-token-breakdown {
        margin-top: 5px; padding-top: 5px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        display: flex; flex-direction: column; gap: 3px;
      }
      .aw-token-row {
        display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      }
      .aw-token-row--sub {
        font-size: 9.5px; color: var(--theme-text-muted, #7d6b56); padding-left: 8px;
      }
      .aw-token-row--total {
        margin-top: 2px; padding-top: 3px;
        border-top: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 28%, transparent);
        color: var(--theme-text-primary, #2b2015);
      }
      .aw-codex-token-bar {
        padding: 4px 12px 0;
      }
      .aw-codex-token-bar .aw-mod-token-stats {
        margin: 0;
      }
      .aw-mod-details {
        font-size: 10px; line-height: 1.5;
        color: var(--theme-text-secondary, #5a4632);
      }
      .aw-mod-details > summary {
        cursor: pointer; user-select: none; opacity: 0.85;
        color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-mod-details > div {
        margin-top: 3px; padding: 4px 6px; border-radius: 6px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.10)) 75%, transparent);
      }
      #__aw_changelog_modal__ {
        position: fixed; inset: 0; z-index: 99993; display: none; align-items: center; justify-content: center;
        padding: 16px; background: rgba(14, 11, 8, 0.34); backdrop-filter: blur(2px);
        font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
      }
      .aw-changelog-card {
        width: min(560px, 92vw); max-height: min(76vh, 580px); display: flex; flex-direction: column;
        border-radius: 12px; border: 1.5px solid var(--theme-card-border, rgba(130, 100, 62, 0.65));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.98));
        color: var(--theme-text-primary, #2b2015);
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.38); overflow: hidden;
      }
      .aw-changelog-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 14px; border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
      }
      .aw-changelog-body {
        flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 15px; font-size: 11.5px; line-height: 1.68;
      }
      .aw-notice-pin {
        margin-bottom: 12px; padding: 9px 12px; border-radius: 8px;
        border: 1.5px solid color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 45%, transparent);
        background: color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 9%, transparent);
      }
      .aw-md-view h1 { font-size: 16.5px; font-weight: 900; letter-spacing: 0.6px; margin: 4px 0 6px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h2 { font-size: 13.5px; margin: 10px 0 5px; color: var(--theme-primary-bg, #8b3a2b); }
      .aw-md-view h3 { font-size: 12px; margin: 8px 0 4px; color: var(--theme-text-primary, #2b2015); }
      .aw-md-view p { margin: 4px 0; }
      .aw-md-view ul { margin: 4px 0 8px; padding-left: 18px; }
      .aw-md-view li { margin-bottom: 4px; }
      .aw-md-view blockquote {
        margin: 4px 0; padding: 4px 9px; border-left: 3px solid var(--theme-primary-bg, #8b3a2b);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
        border-radius: 4px; font-size: 11px;
      }
      .aw-md-view code {
        padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: 10.5px;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.14)) 85%, transparent);
      }
      .aw-md-view hr { border: none; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent); margin: 10px 0; }
      .aw-changelog-foot {
        display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 8px 14px;
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 80%, transparent);
      }
      .aw-fb-box {
        display: flex; flex-direction: column; gap: 5px; margin-top: 4px; padding: 7px 8px; border-radius: 8px;
        border: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 70%, transparent);
      }
      .aw-fb-ta {
        width: 100%; min-height: 54px; resize: vertical; box-sizing: border-box; padding: 4px 6px; border-radius: 6px;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-card-bg, #fff) 84%, transparent);
        color: var(--theme-text-primary, #2b2015); font: inherit; font-size: 10.5px;
      }
      .aw-mod-row {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 6px 0; border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
      }
      .aw-mod-row:first-of-type { border-top: none; }
      .aw-mod-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .aw-mod-name { font-weight: 700; font-size: 11.5px; }
      .aw-mod-desc { font-size: 10px; color: var(--theme-text-muted, #7d6b56); }
      .aw-mod-toggle {
        padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; flex-shrink: 0;
        border: 1px solid var(--theme-card-border, rgba(130, 100, 62, 0.48));
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.12)) 75%, transparent);
        color: var(--theme-text-secondary, #5c4935);
      }
      .aw-mod-toggle--on {
        background: var(--theme-primary-bg, #8b3a2b);
        color: var(--theme-primary-text, #fffaf0);
        border-color: var(--theme-primary-bg, #8b3a2b);
      }
      .aw-set-row--subtle { opacity: 0.84; }
      .aw-codex-img-wrap {
        margin-top: 8px; border-radius: 9px; overflow: hidden; position: relative;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 45%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(0,0,0,0.08)) 65%, transparent);
        cursor: pointer;
      }
      .aw-codex-img {
        display: block; width: 100%; max-height: 170px; object-fit: cover;
        transition: transform 0.24s ease;
      }
      .aw-codex-img-wrap:not(.aw-codex-img-wrap--creature):hover .aw-codex-img { transform: scale(1.02); }
      .aw-codex-img-wrap--creature { background: #f3ead9; }
      .aw-codex-img-wrap--creature .aw-codex-img--contain { object-fit: contain; max-height: 240px; transform: none; }
      .aw-codex-img-wrap--silhouette { cursor: default; }
      .aw-codex-img--silhouette { filter: brightness(0) drop-shadow(0 1px 2px rgba(255,255,255,0.22)); }
      .aw-covenant-wrap {
        flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px;
        display: flex; flex-direction: column; align-items: center;
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(190,155,100,0.10)) 55%, transparent);
      }
      .aw-covenant-scroll {
        width: min(560px, 100%); padding: 16px 18px; border-radius: 10px;
        border: 2px double color-mix(in srgb, var(--theme-primary-bg, #8b3a2b) 55%, var(--theme-card-border, #8b7355));
        background: var(--theme-card-bg, rgba(248, 241, 226, 0.96));
        box-shadow: 0 6px 24px rgba(0,0,0,0.16);
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
      }
      .aw-covenant-title {
        text-align: center; font-size: 15px; font-weight: 800; letter-spacing: 1px;
        color: var(--theme-primary-bg, #8b3a2b); margin-bottom: 6px;
      }
      .aw-covenant-sub {
        text-align: center; font-size: 11px; color: var(--theme-text-muted, #7d6b56);
        margin-bottom: 5px;
      }
      .aw-covenant-heart {
        text-align: center; font-size: clamp(9.5px, 2.3vw, 11.5px); font-weight: 700;
        color: var(--theme-primary-bg, #8b3a2b);
        margin-bottom: 12px; padding-bottom: 8px;
        border-bottom: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 42%, transparent);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .aw-cov-clause {
        display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; margin-bottom: 7px;
        border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--theme-card-border, #8b7355) 30%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.08)) 60%, transparent);
      }
      .aw-cov-clause:hover { border-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-clause input { margin-top: 3px; flex-shrink: 0; accent-color: var(--theme-primary-bg, #8b3a2b); }
      .aw-cov-actions {
        display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 12px; flex-wrap: wrap;
      }
      .aw-cov-tip {
        margin-top: 11px; padding: 6px 9px; border-radius: 6px;
        font-size: 10.5px; line-height: 1.5; text-align: right;
        color: var(--theme-text-muted, #7d6b56);
        border-top: 1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);
        background: color-mix(in srgb, var(--theme-surface-muted, rgba(160,130,90,0.06)) 45%, transparent);
        opacity: 0.92;
      }
      .aw-btn--disabled { opacity: 0.42; cursor: not-allowed; filter: grayscale(0.5); }
      .aw-curtain-stage {
        position: absolute; inset: 0; z-index: 8960; overflow: hidden;
        display: flex; align-items: center; justify-content: center;
        background: radial-gradient(circle at center, rgba(28, 22, 16, 0.94), rgba(12, 10, 10, 0.98));
        transition: opacity 0.55s ease;
      }
      .aw-curtain-panel {
        position: absolute; top: 0; bottom: 0; width: 52%;
        background: linear-gradient(90deg, #2b1414, #4a1c1c 60%, #2a1010);
        border-right: 2px solid rgba(214, 178, 114, 0.55);
        box-shadow: inset 0 0 36px rgba(0, 0, 0, 0.65);
        transition: transform 1.25s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .aw-curtain-left { left: 0; }
      .aw-curtain-right { right: 0; border-right: none; border-left: 2px solid rgba(214, 178, 114, 0.55); }
      .aw-curtain-stage--open .aw-curtain-left { transform: translateX(-96%); }
      .aw-curtain-stage--open .aw-curtain-right { transform: translateX(96%); }
      .aw-curtain-msg {
        position: relative; z-index: 2; max-width: 82%; text-align: center; padding: 18px 22px;
        font-family: "Noto Serif SC", "Songti SC", Georgia, serif;
        color: #f8ecd4; line-height: 1.95; font-size: 14px; letter-spacing: 0.8px;
        text-shadow: 0 2px 14px rgba(217, 155, 48, 0.35);
        opacity: 0; transform: translateY(8px);
        transition: opacity 0.85s ease, transform 0.85s ease;
      }
      .aw-curtain-stage--open .aw-curtain-msg { opacity: 1; transform: translateY(0); }
      .aw-curtain-skip {
        margin-top: 14px; font-size: 10.5px; color: rgba(248, 236, 212, 0.62); cursor: pointer;
      }
    `;
    if (!prev) (doc.head || doc.documentElement).appendChild(st);
  }

  function applyForecastMarkerFade() {
    const scope = UI.canvas || UI.overlayHost;
    if (!scope) return;
    const hide = UI.modMapView && UI.forecastMode;
    const targetOp = Math.max(0, Math.min(1, UI.markerOpacity / 100));
    const lockClicks = hide && targetOp <= 0.45;
    const hardHide = hide && targetOp === 0;

    if (UI.canvas && UI.canvas.classList) {
      if (lockClicks) UI.canvas.classList.add('aw-markers-locked');
      else UI.canvas.classList.remove('aw-markers-locked');
      if (hardHide) UI.canvas.classList.add('aw-markers-hidden');
      else UI.canvas.classList.remove('aw-markers-hidden');
    }
    if (UI.overlayHost && UI.overlayHost.style) {
      UI.overlayHost.style.pointerEvents = lockClicks ? 'none' : '';
    }

    let els = [];
    try { els = Array.from(scope.querySelectorAll('.openseadragon-overlay-wrapper')); } catch (e) { return; }
    const fadeKey = `${hide ? '1' : '0'}|${targetOp}|${els.length}`;
    if (scope._awLastFadeKey === fadeKey) return;
    scope._awLastFadeKey = fadeKey;
    for (const el of els) {
      if (hide) {
        if (el.dataset.awPrevOp === undefined) {
          el.dataset.awPrevOp = el.style.opacity || '';
          el.dataset.awPrevPe = el.style.pointerEvents || '';
          el.dataset.awPrevVis = el.style.visibility || '';
        }
        el.style.opacity = String(targetOp);
        el.style.visibility = hardHide ? 'hidden' : (el.dataset.awPrevVis || '');
        el.style.pointerEvents = lockClicks ? 'none' : (el.dataset.awPrevPe || '');
      } else if (el.dataset.awPrevOp !== undefined) {
        el.style.opacity = el.dataset.awPrevOp;
        el.style.pointerEvents = el.dataset.awPrevPe || '';
        el.style.visibility = el.dataset.awPrevVis || '';
        delete el.dataset.awPrevOp;
        delete el.dataset.awPrevPe;
        delete el.dataset.awPrevVis;
      }
    }
  }

  function applyBadgeScale() {
    const bh = UI.badgesHost;
    if (!bh) return;
    if (bh.style && typeof bh.style.setProperty === 'function') {
      bh.style.setProperty('--aw-badge-scale', String(UI.badgeScale));
    }
    const theme = UI.badgeTheme || 'serif';
    if (typeof bh.setAttribute === 'function') {
      bh.setAttribute('class', `aw-badges--${theme}`);
    } else if (bh.className !== undefined) {
      bh.className = `aw-badges--${theme}`;
    }
  }

  function closeOtherPanels(keepKey) {
    stopHudEdit();
    if (UI.dragCleanup) UI.dragCleanup();
    if (keepKey !== 'changelog' && UI.changelogOpen) {
      UI.changelogOpen = false;
      UI.changelogEditMode = false;
      renderChangelogModal();
    }
    if (keepKey !== 'detail') UI.selectedRegionId = null;
    if (keepKey !== 'subreg') UI.subRegOpen = false;
    if (keepKey !== 'settings') UI.settingsOpen = false;
    if (keepKey !== 'modules') UI.modulesOpen = false;
    if (keepKey !== 'codex') {
      UI.codexOpen = false;
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }
    if (keepKey !== 'memo' && typeof opts.onCloseMemoBook === 'function') {
      opts.onCloseMemoBook();
    }
  }

  function applyCardSizing() {
    applyBadgeScale();
    const dc = UI.detailCard;
    if (dc && dc.style) {
      if (typeof dc.style.setProperty === 'function') {
        dc.style.setProperty('--aw-card-w', UI.cardWidth + 'px');
        dc.style.setProperty('--aw-card-mh', UI.cardMaxHeightPct + '%');
        dc.style.setProperty('--aw-font-scale', String(UI.fontScale));
      } else {
        dc.style.width = UI.cardWidth + 'px';
        dc.style.maxHeight = UI.cardMaxHeightPct + '%';
      }
    }
    for (const [key, el] of [['subreg', UI.subRegPop], ['settings', UI.settingsPop], ['modules', UI.modulesPop]]) {
      if (el && el.style && typeof el.style.setProperty === 'function') {
        el.style.setProperty('--aw-font-scale', String(UI.fontScale));
        el.style.setProperty('--aw-window-scale', String(UI.windowScales[key]));
      }
    }
  }

  function ensureLayers() {
    const doc = UI.doc, canvas = UI.canvas;
    if (!doc || !canvas || !canvas.parentElement) return false;
    const anchor = canvas.parentElement;
    ensureStyles(doc);

    const w = canvas.clientWidth || canvas.offsetWidth || 1;
    const h = canvas.clientHeight || canvas.offsetHeight || 1;

    // 1. SVG Climate Veil inside canvas (underneath markers, matching map-r14's layering)
    if (!UI.svg || UI.svg.parentElement !== canvas) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.id = '__aw_veil_svg__';
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(svg, ov);
      else canvas.appendChild(svg);
      UI.svg = svg;
      UI.eternalVeil = null;
      UI.veilMap = {};
      UI.ringMap = {};
      UI.gradMap = {};
    } else if (+UI.svg.getAttribute('width') !== w || +UI.svg.getAttribute('height') !== h) {
      UI.svg.setAttribute('width', w);
      UI.svg.setAttribute('height', h);
      UI.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }

    // 1b. Dynamic animated weather FX canvas inside canvas (above SVG veil, below region badges)
    if (!UI.fxCanvas || UI.fxCanvas.parentElement !== canvas) {
      const fx = doc.createElement('canvas');
      fx.id = '__aw_fx_canvas__';
      fx.width = w;
      fx.height = h;
      fx.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
      const ov = UI.overlayHost;
      if (ov && ov.parentElement === canvas) canvas.insertBefore(fx, ov);
      else canvas.appendChild(fx);
      UI.fxCanvas = fx;
    } else if (UI.fxCanvas.width !== w || UI.fxCanvas.height !== h) {
      UI.fxCanvas.width = w;
      UI.fxCanvas.height = h;
    }

    // 2. Region Badges container inside anchor
    if (!UI.badgesHost || UI.badgesHost.parentElement !== anchor) {
      const bh = doc.createElement('div');
      bh.id = '__aw_badges__';
      anchor.appendChild(bh);
      UI.badgesHost = bh;
      UI.badgeMap = {};
    }
    applyBadgeScale();

    // 3. Top-right minimal toolbar & collapsible Settings Popover
    if (!UI.toolbar || UI.toolbar.parentElement !== anchor) {
      const tb = doc.createElement('div');
      tb.id = '__aw_toolbar__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'].forEach(t =>
        tb.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(tb);
      UI.toolbar = tb;
    }

    if (!UI.settingsPop || UI.settingsPop.parentElement !== anchor) {
      const sp = doc.createElement('div');
      sp.id = '__aw_settings_pop__';
      sp.className = 'aw-corner-pop';
      sp.style.display = 'none';
      // Stop bubbling to OpenSeadragon WITHOUT capturing, so child range sliders drag smoothly
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        sp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(sp);
      UI.settingsPop = sp;
    }

    if (!UI.modulesPop || UI.modulesPop.parentElement !== anchor) {
      const mp = doc.createElement('div');
      mp.id = '__aw_modules_pop__';
      mp.className = 'aw-corner-pop';
      mp.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        mp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(mp);
      UI.modulesPop = mp;
    }

    // 4. Bottom-left Astaria Celestial & Resonance Bar
    if (!UI.astroBar || UI.astroBar.parentElement !== anchor) {
      const ab = doc.createElement('div');
      ab.id = '__aw_astro_bar__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        ab.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(ab);
      UI.astroBar = ab;
    }

    // 5. Region Detail Card
    if (!UI.detailCard || UI.detailCard.parentElement !== anchor) {
      const dc = doc.createElement('div');
      dc.id = '__aw_detail_card__';
      dc.style.display = 'none';
      // Bubble-phase stopPropagation lets child resize grip & scrollable text work normally
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        dc.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(dc);
      UI.detailCard = dc;
    }

    // 6. Weather Codex Wiki Modal
    if (!UI.codexModal || UI.codexModal.parentElement !== anchor) {
      const cm = doc.createElement('div');
      cm.id = '__aw_codex_modal__';
      cm.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        cm.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(cm);
      UI.codexModal = cm;
    }

    // 7. Vertical Scrollable Sub-Region Weather Report Drawer
    if (!UI.subRegPop || UI.subRegPop.parentElement !== anchor) {
      const srp = doc.createElement('div');
      srp.id = '__aw_subreg_pop__';
      srp.className = 'aw-corner-pop';
      srp.style.display = 'none';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(t =>
        srp.addEventListener(t, ev => ev.stopPropagation(), false)
      );
      anchor.appendChild(srp);
      UI.subRegPop = srp;
    }

    return true;
  }

  function shortSovText(raw, maxLen) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const first = s.split(/[\r\n。！？；（(]|(?:\s+\d+\.\s)/)[0].trim() || s;
    if (first.length <= maxLen) return first;
    return first.slice(0, Math.max(4, maxLen - 1)) + '…';
  }

  function getChangelogStorage() {
    try {
      return (host && host.localStorage) || (UI.doc && UI.doc.defaultView && UI.doc.defaultView.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch (e) { return null; }
  }

  function syncChangelogVersion(curVer) {
    try {
      const st = getChangelogStorage();
      if (!st || typeof st.getItem !== 'function' || typeof st.setItem !== 'function') return;
      const v = String(curVer || '').trim();
      if (!v) return;
      const prevBuiltVer = st.getItem(AW_CHANGELOG_BUILT_VER_KEY);
      if (prevBuiltVer === v) return;
      const oldCur = st.getItem(AW_CHANGELOG_CUR_KEY);
      if (oldCur && String(oldCur).trim() && String(oldCur) !== BUILT_IN_CHANGELOG_MD) {
        st.setItem(AW_CHANGELOG_PREV_KEY, String(oldCur));
      }
      if (typeof st.removeItem === 'function') st.removeItem(AW_CHANGELOG_CUR_KEY);
      else st.setItem(AW_CHANGELOG_CUR_KEY, '');
      st.setItem(AW_CHANGELOG_BUILT_VER_KEY, v);
    } catch (e) { /* ignore */ }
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

  function formatFeedbackMarkdown(curVer) {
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
      cm.onclick = ev => {
        if (ev && ev.target === cm) {
          UI.changelogOpen = false;
          UI.changelogEditMode = false;
          renderChangelogModal();
        }
      };
    }
    UI.changelogModal = cm;
    syncChangelogVersion(opts.scriptVersion || '1.5.0');
    const curMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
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
        UI.changelogDraft = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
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
        const beforeMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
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
        const current = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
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
        const mdTxt = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_MD);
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
    const policy = typeof opts.getPoolPolicy === 'function' ? opts.getPoolPolicy() : null;
    const mode = policy && policy.unlockedMode;
    return {
      unlockedMode: mode === 'normal' || mode === 'mute' ? mode : 'downweight',
      hideSeenOnMap: Boolean(policy && policy.hideSeenOnMap)
    };
  }

  function computeCurrentTokenStats() {
    const rMode = typeof opts.getRealismMode === 'function' ? (opts.getRealismMode() || UI.realismMode) : UI.realismMode;
    const pureChassis = typeof opts.getPureChassisMode === 'function' ? Boolean(opts.getPureChassisMode()) : false;
    const bRaw = typeof opts.getWeatherBracket === 'function' ? (opts.getWeatherBracket() || UI.weatherBracket) : UI.weatherBracket;
    const bPair = parseBracketPair(bRaw);
    const cBrief = typeof opts.getContinentBrief === 'function' ? opts.getContinentBrief() !== false : true;
    const srBrief = typeof opts.getSubRegionBrief === 'function' ? opts.getSubRegionBrief() !== false : true;
    const tStats = typeof opts.getTokenStats === 'function'
      ? opts.getTokenStats(rMode, bPair.raw, cBrief, srBrief)
      : getRealismTokenStats(UI.snapshot, { realismMode: rMode, bracketPair: bPair.raw, continentBrief: cBrief, subRegionBrief: srBrief, pureChassisMode: pureChassis });
    const hasCreature = typeof opts.getCreatureState === 'function';
    const creatureEnabled = hasCreature && (typeof opts.getCreatureEnabled === 'function'
      ? Boolean(opts.getCreatureEnabled()) : Boolean(opts.getCreatureState()?.enabled));
    return { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled };
  }

  function buildCollapsibleTokenStatsHtml(info, isOpen, extraAttr = '') {
    const { tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled } = info;
    const totalTokens = tStats.totalTokens || 0;
    const totalChars = tStats.totalChars || 0;
    const atmosBaseChars = tStats.atmosBaseChars ?? 0;
    const atmosBaseTokens = tStats.atmosBaseTokens ?? 0;
    const weatherLoreChars = tStats.weatherLoreChars ?? 0;
    const weatherLoreTokens = tStats.weatherLoreTokens ?? 0;
    const briefChars = tStats.briefChars ?? 0;
    const briefTokens = tStats.briefTokens ?? 0;
    const phenologyChars = tStats.phenologyChars ?? 0;
    const phenologyTokens = tStats.phenologyTokens ?? 0;
    const creatureChars = tStats.creatureChars || 0;
    const creatureTokens = tStats.creatureTokens || 0;
    const ruleSummary = `氛围感 ${tStats.atmosChars} 字（约 ${tStats.atmosTokens} Tokens）｜真实演算 ${tStats.realismChars} 字（约 ${tStats.realismTokens} Tokens，净增 +${tStats.deltaTokens} Tokens）`;
    const creatureStatus = !hasCreature ? '未接入' : !creatureEnabled ? '当前已关闭 · 按回合触发' : creatureTokens > 0 ? '本轮已触发注入' : '本轮未触发（0 字） · 按回合动态触发';
    return `<details class="aw-mod-token-stats aw-token-details" data-aw-token-stats="1"${extraAttr ? ` ${extraAttr}` : ''}${isOpen ? ' open' : ''}>
      <summary class="aw-token-summary" data-aw-token-summary="1">
        <span>Token 公示：本轮实算约 <b>${totalTokens}</b> Tokens（${totalChars} 字）</span>
        <span class="aw-token-summary-hint">含天象/物候/生物动态明细 ▾</span>
      </summary>
      <div class="aw-token-breakdown" data-aw-token-breakdown="1">
        <div class="aw-token-row">
          <span><b>天象底盘</b>（时间/地点/气候基线/星穹/${pureChassis ? '纯底盘留白' : (rMode === 'realism' ? '最真实演算' : '氛围感规则')}）</span>
          <span>${atmosBaseChars} 字 · 约 ${atmosBaseTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--sub">
          <span>规则条对比：${esc(ruleSummary)}</span>
        </div>
        <div class="aw-token-row">
          <span><b>特殊天象词条</b>（<code>&lt;weather_lore&gt;</code> · 仅本轮有特殊天象触发时计入）</span>
          <span>${weatherLoreChars} 字 · 约 ${weatherLoreTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>实况与大陆简况</b>（本区子区实况${srBrief ? '开' : '关'} + 全大陆14区简况${cBrief ? '开' : '关'}）</span>
          <span>${briefChars} 字 · 约 ${briefTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>物候引擎</b>（本轮激活时计入）</span>
          <span>${phenologyChars} 字 · 约 ${phenologyTokens} Tokens</span>
        </div>
        <div class="aw-token-row">
          <span><b>生物引擎</b>（${esc(creatureStatus)}）</span>
          <span>生物 ${creatureChars} 字 · 约 ${creatureTokens} Tokens</span>
        </div>
        <div class="aw-token-row aw-token-row--total">
          <span><b>本轮实际合计</b>（以上各子引擎当轮实发总和）</span>
          <span><b>${totalChars} 字 · 约 ${totalTokens} Tokens</b></span>
        </div>
      </div>
    </details>`;
  }

  function renderModulesPop(forceRebuild) {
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
    const tokenInfo = computeCurrentTokenStats();
    const { tStats, rMode, pureChassis, bPair, cBrief, srBrief, hasCreature, creatureEnabled } = tokenInfo;
    const poolPolicy = readUiPoolPolicy();
    const key = `${UI.modMapView}|${UI.modTextFloat}|${UI.textFloatFontSize}|${UI.modMemoBook}|${UI.modMemoAutoCollect}|${rMode}|${cBrief}|${srBrief}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${bPair.raw}|${UI.bracketDraft}|${UI.memoWidthPct}|${UI.memoHeightPct}|${cdnCfg.enabled}|${cdnCfg.repo}|${cdnCfg.targetVersion}|${UI.cdnStatusMsg}|${UI.feedbackOpen}|${UI.feedbackCategory}|${UI.feedbackStatusMsg}|${creatureEnabled}|${pureChassis}`;
    const tokenSig = JSON.stringify([tStats, rMode, pureChassis, cBrief, srBrief, hasCreature, creatureEnabled]);
    const tokenHtml = buildCollapsibleTokenStatsHtml(tokenInfo, Boolean(UI.modTokenDetailsOpen), 'data-aw-mod-token-stats="1"');
    if (!forceRebuild && mp._awKey === key) {
      if (mp._awTokenSig !== tokenSig) {
        mp._awTokenSig = tokenSig;
        const statsEl = mp.querySelector('[data-aw-token-stats]');
        if (statsEl) {
          const wasOpen = Boolean(statsEl.open);
          UI.modTokenDetailsOpen = wasOpen;
          statsEl.outerHTML = buildCollapsibleTokenStatsHtml(tokenInfo, wasOpen, 'data-aw-mod-token-stats="1"');
          const nextEl = mp.querySelector('[data-aw-token-stats]');
          if (nextEl) nextEl.ontoggle = () => { UI.modTokenDetailsOpen = Boolean(nextEl.open); };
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

    // Version Changelog + jsDelivr One-Click Version Updater (Repo built-in by default!)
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

    // Collapsible Player Feedback Drawer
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
    const modTokenStats = mp.querySelector('[data-aw-token-stats]');
    if (modTokenStats) {
      modTokenStats.ontoggle = () => { UI.modTokenDetailsOpen = Boolean(modTokenStats.open); };
    }
    bindWindowScaleGrip(mp, 'modules');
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

  function renderToolbar() {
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

    if (tb._awLastHtml === html) return;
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
    bindWindowScaleGrip(sp, 'settings');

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

  function stopFxLoop() {
    if (UI.rafId) {
      try {
        const Win = (UI.doc && UI.doc.defaultView) || host;
        if (Win && typeof Win.cancelAnimationFrame === 'function') Win.cancelAnimationFrame(UI.rafId);
        else clearTimeout(UI.rafId);
      } catch (e) { /* ignore */ }
      UI.rafId = null;
    }
  }

  function ensureFxParticles() {
    if (UI.fxParticles) return UI.fxParticles;
    const list = [];
    for (let i = 0; i < 12; i++) {
      list.push({
        u: (i * 0.6180339887) % 1,
        v: ((i * 0.381966 + 0.17) % 1),
        s: 0.55 + ((i * 7) % 5) * 0.18,
        ph: i * 1.37
      });
    }
    UI.fxParticles = list;
    return list;
  }

  function drawFxFrame(ts) {
    UI.rafId = null;
    const cvs = UI.fxCanvas;
    const snap = UI.snapshot;
    if (UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !cvs || !snap || !snap.regions) return;
    if (typeof cvs.getContext !== 'function') return;

    const Win = (UI.doc && UI.doc.defaultView) || host;
    const nowTs = ts || Date.now();
    // Cap FX canvas at ~30fps so map panning/zooming and startup stay snappy and light
    if (UI.fxLastTs && nowTs - UI.fxLastTs < 32) {
      if (Win && typeof Win.requestAnimationFrame === 'function') {
        UI.rafId = Win.requestAnimationFrame(drawFxFrame);
      }
      return;
    }
    UI.fxLastTs = nowTs;

    const ctx = cvs.getContext('2d');
    if (!ctx) return;

    const w = cvs.width || 0, h = cvs.height || 0;
    if (!w || !h) return;
    const sec = nowTs / 1000;
    ctx.clearRect(0, 0, w, h);

    const pts = ensureFxParticles();
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));

    // Normalized [0..1) global drifting starlight dust during Eternal Night (zero modulo jump on resize)
    if (snap.eternalNight) {
      ctx.save();
      for (let i = 0; i < 24; i++) {
        const pxNorm = ((i * 0.6180339 + sec * 0.006) % 1 + 1) % 1;
        const pyNorm = ((i * 0.381966 + 0.13) % 1);
        const sx = pxNorm * w;
        const sy = pyNorm * h + Math.sin(sec * 0.5 + i) * 4;
        const tw = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(sec * 1.9 + i * 1.7));
        ctx.fillStyle = `rgba(199, 210, 254, ${tw.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, (i % 3 === 0) ? 1.6 : 1.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const R = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      if (px < -R || py < -R || px > w + R || py > h + R) continue;
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, R * 0.92, 0, Math.PI * 2);
      ctx.clip();

      if (iconKey === 'sun') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 1.2 + reg.nx * 10);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.08 + 0.05 * pulse).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, R * (0.34 + 0.06 * pulse), 0, Math.PI * 2);
        ctx.fill();
      } else if (iconKey === 'clear_night') {
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.24 + 0.52 * (0.5 + 0.5 * Math.sin(sec * 2.2 + p.ph + reg.ny * 8));
          ctx.fillStyle = `rgba(224, 231, 255, ${tw.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(px + (p.u - 0.5) * R * 1.05, py + (p.v - 0.5) * R * 0.9, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (iconKey === 'cloudy' || iconKey === 'partly' || iconKey === 'fog' || iconKey === 'rain' || iconKey === 'thunder') {
        // Normalized 0..1 drifting cloud / mist phase -> scaling R during wheel zoom NEVER causes jumps!
        const darkCloud = iconKey === 'rain' || iconKey === 'thunder';
        const isFog = iconKey === 'fog';
        ctx.fillStyle = darkCloud ? 'rgba(51, 65, 85, 0.24)' : (isFog ? 'rgba(226, 232, 240, 0.26)' : 'rgba(255, 255, 255, 0.24)');
        for (let ci = 0; ci < 3; ci++) {
          const prog = (sec * (0.045 + ci * 0.015) + ci * 0.33 + reg.nx * 0.7) % 1;
          const dx = (prog - 0.5) * R * 1.9;
          const cy = py + (ci - 1) * R * 0.26;
          ctx.beginPath();
          ctx.ellipse(px + dx, cy, R * (isFog ? 0.42 : 0.32 + ci * 0.04), R * (isFog ? 0.10 : 0.14), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (iconKey === 'rain' || iconKey === 'thunder') {
        const isThunder = iconKey === 'thunder';
        const emerald = isThunder && reg.special && /翠雷/.test(reg.special.name);
        ctx.strokeStyle = emerald ? 'rgba(110, 231, 183, 0.55)' : (isThunder ? 'rgba(196, 181, 253, 0.55)' : 'rgba(147, 197, 253, 0.52)');
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 8; i++) {
          const p = pts[i];
          const prog = (sec * (1.15 + p.s * 0.35) + p.v) % 1;
          const rx = px + (p.u - 0.5) * R * 1.3 - prog * R * 0.12;
          const ry = py - R * 0.65 + prog * R * 1.3;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 4, ry + 10);
          ctx.stroke();
        }
        if (isThunder && Math.sin(sec * 6.3 + reg.nx * 31) > 0.92) {
          ctx.fillStyle = emerald ? 'rgba(167, 243, 208, 0.20)' : 'rgba(233, 213, 255, 0.20)';
          ctx.fillRect(px - R, py - R, R * 2, R * 2);
        }
      } else if (iconKey === 'snow') {
        ctx.fillStyle = 'rgba(240, 249, 255, 0.78)';
        for (let i = 0; i < 9; i++) {
          const p = pts[i];
          const prog = (sec * (0.40 + p.s * 0.18) + p.v) % 1;
          const sx = px + (p.u - 0.5) * R * 1.3 + Math.sin(sec * 2.0 + p.ph) * 7;
          const sy = py - R * 0.65 + prog * R * 1.3;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.3 + (i % 2) * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (iconKey === 'wind' || iconKey === 'sand_heat') {
        const isSand = iconKey === 'sand_heat';
        ctx.strokeStyle = isSand ? 'rgba(251, 191, 36, 0.50)' : 'rgba(153, 246, 228, 0.50)';
        ctx.lineWidth = 1.4;
        for (let wi = 0; wi < 3; wi++) {
          // Normalized 0..1 wind phase -> completely immune to zoom wheel jitter!
          const prog = (sec * (0.34 + wi * 0.06) + wi * 0.33 + reg.ny * 0.5) % 1;
          const shift = (prog - 0.5) * R * 1.7;
          const wy = py + (wi - 1) * R * 0.25;
          ctx.beginPath();
          ctx.moveTo(px + shift - R * 0.26, wy);
          ctx.quadraticCurveTo(px + shift, wy - R * 0.08 * Math.sin(sec * 2.4 + wi), px + shift + R * 0.28, wy);
          ctx.stroke();
        }
        if (isSand) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
          for (let i = 0; i < 6; i++) {
            const p = pts[i];
            const prog = (sec * (0.28 + p.s * 0.08) + p.u) % 1;
            const gx = px + (prog - 0.5) * R * 1.4;
            const gy = py + (p.v - 0.5) * R * 0.85;
            ctx.beginPath();
            ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (iconKey === 'celestial' || iconKey === 'grace' || iconKey === 'sovereign' || iconKey === 'magic') {
        const c1 = iconKey === 'grace' ? 'rgba(253, 224, 71, ' : (iconKey === 'magic' ? 'rgba(45, 212, 191, ' : (iconKey === 'sovereign' ? 'rgba(251, 146, 60, ' : 'rgba(192, 132, 252, '));
        ctx.strokeStyle = c1 + '0.35)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(px - R * 0.62, py - R * 0.20 + Math.sin(sec * 1.3) * 5);
        ctx.quadraticCurveTo(px, py - R * 0.44 + Math.cos(sec * 1.1) * 7, px + R * 0.62, py - R * 0.16 + Math.sin(sec * 1.5 + 1) * 5);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const p = pts[i];
          const tw = 0.25 + 0.60 * (0.5 + 0.5 * Math.sin(sec * 2.6 + p.ph));
          ctx.fillStyle = c1 + tw.toFixed(2) + ')';
          ctx.beginPath();
          ctx.arc(px + (p.u - 0.5) * R * 1.1, py + (p.v - 0.5) * R * 0.9, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (iconKey === 'disaster') {
        const pulse = 0.5 + 0.5 * Math.sin(sec * 3.6);
        ctx.strokeStyle = `rgba(248, 113, 113, ${(0.28 + 0.36 * pulse).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, R * (0.44 + 0.32 * pulse), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(drawFxFrame);
    }
  }

  function startFxLoop() {
    if (UI.rafId || UI.destroyed || !UI.forecastMode || UI.fxLevel !== 'dynamic' || !UI.fxCanvas) return;
    if (typeof UI.fxCanvas.getContext !== 'function') return;
    const Win = (UI.doc && UI.doc.defaultView) || host;
    if (Win && typeof Win.requestAnimationFrame === 'function') {
      UI.rafId = Win.requestAnimationFrame(drawFxFrame);
    }
  }

  function rgbaWithAlpha(rgbaStr, newAlpha) {
    const m = /rgba?\(([^)]+)\)/.exec(String(rgbaStr || ''));
    if (!m) return `rgba(148, 163, 184, ${newAlpha})`;
    const parts = m[1].split(',').map(x => x.trim());
    return `rgba(${parts[0] || 148}, ${parts[1] || 163}, ${parts[2] || 184}, ${newAlpha})`;
  }

  function ensureVeilGradient(doc, defs, iconKey) {
    if (UI.gradMap[iconKey]) return UI.gradMap[iconKey];
    const baseCol = VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy;
    const gid = `__aw_rg_${iconKey}__`;
    const rg = doc.createElementNS('http://www.w3.org/2000/svg', 'radialGradient');
    rg.id = gid;
    rg.setAttribute('id', gid);
    const s1 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.50 : 0.46));
    const s2 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s2.setAttribute('offset', '58%');
    s2.setAttribute('stop-color', rgbaWithAlpha(baseCol, iconKey === 'disaster' ? 0.26 : 0.22));
    const s3 = doc.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s3.setAttribute('offset', '100%');
    s3.setAttribute('stop-color', rgbaWithAlpha(baseCol, 0));
    rg.appendChild(s1);
    rg.appendChild(s2);
    rg.appendChild(s3);
    defs.appendChild(rg);
    UI.gradMap[iconKey] = `url(#${gid})`;
    return UI.gradMap[iconKey];
  }

  function renderVeilAndBadges() {
    const snap = UI.snapshot;
    if (!UI.svg || !UI.badgesHost) return;

    const show = UI.modMapView && UI.forecastMode && snap && snap.regions;
    const showSvg = show && UI.fxLevel !== 'off';
    const showFx = show && UI.fxLevel === 'dynamic';
    UI.svg.style.display = showSvg ? 'block' : 'none';
    if (UI.fxCanvas) UI.fxCanvas.style.display = showFx ? 'block' : 'none';
    UI.badgesHost.style.display = show ? 'block' : 'none';
    if (!show) {
      stopFxLoop();
      return;
    }

    const doc = UI.doc;
    // Build or update full-map Eternal Night wash + soft radial-gradient climate clouds
    if (!UI.eternalVeil && UI.svg) {
      const ev = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
      ev.id = '__aw_eternal_veil__';
      ev.setAttribute('x', '0');
      ev.setAttribute('y', '0');
      ev.setAttribute('width', '100%');
      ev.setAttribute('height', '100%');
      ev.setAttribute('fill', 'rgba(10, 14, 42, 0.40)');
      ev.setAttribute('pointer-events', 'none');
      ev.style.display = 'none';
      UI.svg.appendChild(ev);
      UI.eternalVeil = ev;
    }
    if (UI.eternalVeil) {
      UI.eternalVeil.style.display = snap.eternalNight ? 'block' : 'none';
    }

    let defs = UI.svg.querySelector ? UI.svg.querySelector('defs') : null;
    if (!defs) {
      defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
      UI.svg.appendChild(defs);
    }

    if (Object.keys(UI.veilMap).length === 0) {
      for (const rid of Object.keys(snap.regions)) {
        const c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('pointer-events', 'none');
        UI.svg.appendChild(c);
        UI.veilMap[rid] = c;

        const ring = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('pointer-events', 'none');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke-dasharray', '4 5');
        ring.setAttribute('stroke-width', '1.2');
        UI.svg.appendChild(ring);
        UI.ringMap[rid] = ring;
      }
    }

    // Build badges if missing
    if (Object.keys(UI.badgeMap).length === 0) {
      for (const rid of Object.keys(snap.regions)) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'aw-region-badge';
        btn.dataset.regionId = rid;
        btn.onclick = ev => {
          ev.stopPropagation();
          const nextRid = UI.selectedRegionId === rid ? null : rid;
          if (nextRid) closeOtherPanels('detail');
          UI.selectedRegionId = nextRid;
          renderAll(true);
        };
        ['pointerdown', 'mousedown', 'touchstart'].forEach(t =>
          btn.addEventListener(t, ev => ev.stopPropagation(), { capture: true })
        );
        UI.badgesHost.appendChild(btn);
        UI.badgeMap[rid] = btn;
      }
    }

    renderBadgesContent(defs);
    positionOverlayElements();
    if (UI.fxLevel === 'dynamic') startFxLoop();
    else stopFxLoop();
  }

  function renderBadgesContent(defs) {
    const snap = UI.snapshot;
    if (!snap || !snap.regions) return;
    const hereId = snap.location ? snap.location.regionId : '';
    const svgDefs = defs || (UI.svg && UI.svg.querySelector ? UI.svg.querySelector('defs') : null);
    const poolPolicy = typeof opts.getPoolPolicy === 'function' ? (opts.getPoolPolicy() || {}) : {};
    const hideSeen = Boolean(poolPolicy.hideSeenOnMap);
    const codexData = hideSeen && typeof opts.getCodex === 'function' ? (opts.getCodex() || {}) : {};
    const unlockedMap = codexData.unlocked || {};

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const el = UI.badgeMap[rid];
      const veil = UI.veilMap[rid];
      const ring = UI.ringMap[rid];
      const iconKey = reg.special ? reg.special.icon : reg.base.icon;

      if (veil) {
        const fill = svgDefs ? ensureVeilGradient(UI.doc, svgDefs, iconKey) : (VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy);
        veil.setAttribute('fill', fill);
        veil.setAttribute('opacity', reg.hasDisaster ? '1' : '0.92');
      }
      if (ring) {
        const showRing = reg.hasDisaster || iconKey === 'rain' || iconKey === 'thunder' || iconKey === 'snow' || iconKey === 'wind' || iconKey === 'sand_heat' || Boolean(reg.special);
        ring.style.display = showRing ? 'block' : 'none';
        if (showRing) {
          const strokeCol = reg.hasDisaster ? 'rgba(239, 68, 68, 0.55)' : rgbaWithAlpha(VEIL_PALETTE[iconKey] || VEIL_PALETTE.cloudy, 0.36);
          ring.setAttribute('stroke', strokeCol);
        }
      }

      if (el) {
        el.className = 'aw-region-badge' +
          (UI.selectedRegionId === rid ? ' aw-region-badge--selected' : '') +
          (hereId === rid ? ' aw-region-badge--here' : '') +
          (reg.hasDisaster ? ' aw-region-badge--disaster' : '');
        const hideSpec = Boolean(reg.special && (reg.special.isGlobalBanner || (hideSeen && reg.special.kind !== 'disaster' && unlockedMap[reg.special.name])));
        const specTxt = (reg.special && !hideSpec) ? `<span class="aw-badge-spec">· ${esc(reg.special.name)}</span>` : '';
        const hereDot = hereId === rid ? '<span class="aw-here-beacon" title="当前所在大区"><span class="aw-here-pulse"></span><span class="aw-here-dot"></span></span>' : '';
        const nextHtml = `${renderWeatherIcon(iconKey, UI.iconMode, 15)}<span class="aw-badge-text"><span class="aw-badge-name">${esc(reg.shortName)}${hereDot}</span><span class="aw-badge-weather">${esc(reg.base.label)} ${specTxt}</span></span>`;
        if (el._awLastHtml !== nextHtml) {
          el._awLastHtml = nextHtml;
          el.innerHTML = nextHtml;
        }
      }
    }
  }

  function positionOverlayElements() {
    const snap = UI.snapshot;
    if (!UI.forecastMode || !snap || !snap.regions) return;
    const radiusPx = Math.max(46, Math.min(150, 350 * (UI.k || 0.25)));

    for (const [rid, reg] of Object.entries(snap.regions)) {
      const [px, py] = toCanvasPx(reg.nx, reg.ny);
      const r = reg.hasDisaster ? radiusPx * 1.15 : radiusPx;
      const veil = UI.veilMap[rid];
      if (veil) {
        veil.setAttribute('cx', px.toFixed(1));
        veil.setAttribute('cy', py.toFixed(1));
        veil.setAttribute('r', r.toFixed(1));
      }
      const ring = UI.ringMap[rid];
      if (ring) {
        ring.setAttribute('cx', px.toFixed(1));
        ring.setAttribute('cy', py.toFixed(1));
        ring.setAttribute('r', (r * 0.72).toFixed(1));
      }
      const badge = UI.badgeMap[rid];
      if (badge) {
        badge.style.left = px.toFixed(1) + 'px';
        badge.style.top = py.toFixed(1) + 'px';
      }
    }
  }

  function renderAstroBar() {
    const ab = UI.astroBar;
    const snap = UI.snapshot;
    if (!ab) return;
    if ((!editingTarget('astro') && (!UI.modMapView || !UI.forecastMode)) || !snap || !snap.time || !snap.celestial) {
      ab.style.display = 'none';
      return;
    }
    ab.style.display = 'flex';
    const t = snap.time;
    const cel = snap.celestial;
    const globalList = Array.isArray(snap.globalPhenomena) ? snap.globalPhenomena : [];
    const asc = snap.ascension;
    const showSovereign = Boolean(asc && asc.active);

    let html = '';
    if (snap.eternalNight || globalList.length || showSovereign) {
      html += '<div class="aw-global-stack" data-aw-global-stack="1">';
      if (showSovereign) {
        const sovTier = asc.tierLabel || '第六层级';
        const sovTitle = shortSovText(asc.divineTitle, 12);
        const sovLine = `尊位 · ${sovTier}${sovTitle ? ` · ${sovTitle}` : ''}`;
        html += `<button type="button" class="aw-global-banner aw-global-banner--sovereign" data-aw-sovereign-pill="1" title="尊位共鸣生效中（点击查看图鉴尊位层级）"><span>${esc(sovLine)}</span></button>`;
      }
      if (snap.eternalNight) {
        html += `<span class="aw-global-banner aw-global-banner--warn" title="全大陆进入永夜状态；可在右上状态条点击切换">阿斯塔利亚的永夜笼罩中</span>`;
      }
      globalList.forEach(gp => {
        const cls = gp.kind === 'disaster' ? 'aw-global-banner aw-global-banner--warn' : 'aw-global-banner aw-global-banner--mana';
        html += `<button type="button" class="${cls}" data-aw-global-jump="${esc(gp.name)}" title="${esc(gp.summary || gp.name)}（全大陆共见天象 · 点击查看图鉴）">${renderWeatherIcon(gp.icon || 'celestial', UI.iconMode, 13)}<span>${esc(gp.tagLabel || gp.name)} · 全域生效</span></button>`;
      });
      html += '</div>';
    }

    html += '<div class="aw-astro-card">';
    html += `<div class="aw-astro-head ${UI.astroCollapsed ? 'aw-astro-head--collapsed' : ''}" data-aw-astro-toggle="1">`;
    html += `<span class="aw-astro-title">${esc(t.era)}纪元${t.year}年 ${t.month}月${t.day}日 (${esc(t.season)}·${esc(t.monthName)}) · ${esc(t.weekday)} [${esc(t.periodLabel)}]</span>`;
    if (t.festival) html += `<span class="aw-tag-pill">${esc(t.festival)}</span>`;
    (snap.disasters || []).forEach(d => {
      html += `<span class="aw-tag-pill aw-tag-pill--warn">⚠ ${esc(d.name)}·${esc(d.stage)}</span>`;
    });
    html += `<span style="margin-left:auto;font-size:10px;opacity:0.75">${UI.astroCollapsed ? '展开 ▴' : '收起 ▾'}</span></div>`;

    if (!UI.astroCollapsed) {
      html += '<div class="aw-astro-body">';
      const rm = cel.redMoon || {};
      const sm = cel.silverMoon || {};
      const bm = cel.blueMoon || {};
      html += '<div class="aw-moons-row">';
      html += `<span class="aw-moon-chip">${renderMoonDot(rm.illum || 0, '#f97316')} 赤月:${esc(rm.label || '-')}</span>`;
      html += `<span class="aw-moon-chip">${renderMoonDot(sm.illum || 0, '#e2e8f0')} 银月:${esc(sm.label || '-')}</span>`;
      html += `<span class="aw-moon-chip">${renderMoonDot(bm.illum || 0, '#34d399')} 青月:${esc(bm.label || '-')}</span>`;
      html += '</div>';

      html += '<div class="aw-astro-meta">';
      html += `<span>星环: ${esc(cel.ringState)}</span>`;
      html += `<span>双星: ${esc(cel.doubleStar)}</span>`;
      html += `<span>天帷彗星: ${esc(cel.cometStatus)}</span>`;
      if (cel.skyClockWindow) html += `<span style="color:#0284c7;font-weight:700">星钟归中时刻</span>`;
      html += '</div>';

      if (snap.upcomingCelestial && snap.upcomingCelestial.length) {
        html += '<div class="aw-astro-upcoming">';
        snap.upcomingCelestial.forEach(item => {
          html += `<span class="aw-tag-pill">${esc(item.label)}(${esc(item.date)}): ${esc(item.tags.join('·'))}</span>`;
        });
        html += '</div>';
      }
      html += '</div>';
    }
    html += '</div>';

    ab.innerHTML = html;
    const sovPill = ab.querySelector('[data-aw-sovereign-pill]');
    if (sovPill) {
      sovPill.onclick = ev => {
        ev.stopPropagation();
        UI.codexFilterTier = 'sovereign';
        UI.codexDomain = 'weather';
        closeOtherPanels('codex');
        UI.codexOpen = true;
        renderAll(true);
      };
    }
    ab.querySelectorAll('[data-aw-global-jump]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        closeOtherPanels('codex');
        UI.codexDomain = 'weather';
        UI.codexSelectedName = btn.getAttribute('data-aw-global-jump') || '';
        UI.codexOpen = true;
        renderAll(true);
      };
    });
    const head = ab.querySelector('[data-aw-astro-toggle]');
    if (head) {
      head.onclick = ev => {
        ev.stopPropagation();
        UI.astroCollapsed = !UI.astroCollapsed;
        savePrefs();
        renderAstroBar();
      };
    }
  }

  function clampWindowScale(scale) {
    return Math.max(0.7, Math.min(1.45, scale));
  }

  function cornerGripHtml(key) {
    return `<div class="aw-resize-grip" data-aw-resize="${key}" title="向左下拖动放大 · 双击恢复原始大小">↙</div>`;
  }

  function bindWindowScaleGrip(box, key) {
    const grip = box.querySelector('[data-aw-resize]');
    const doc = UI.doc;
    if (!grip || !doc) return;

    const setScale = scale => {
      UI.windowScales[key] = clampWindowScale(scale);
      applyCardSizing();
    };
    grip.ondblclick = ev => {
      ev.stopPropagation();
      if (UI.dragCleanup) UI.dragCleanup();
      setScale(1);
      savePrefs();
    };
    grip.onpointerdown = ev => {
      if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
      ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      if (UI.dragCleanup) UI.dragCleanup();

      const { clientX: x, clientY: y, pointerId } = ev;
      const startScale = UI.windowScales[key];
      const onMove = mv => {
        if (mv.pointerId !== pointerId) return;
        mv.stopPropagation();
        setScale(startScale + ((x - mv.clientX) + (mv.clientY - y)) / 440);
      };
      const onEnd = end => {
        if (end.pointerId === pointerId) cleanup();
      };
      const cleanup = () => {
        doc.removeEventListener('pointermove', onMove, true);
        doc.removeEventListener('pointerup', onEnd, true);
        doc.removeEventListener('pointercancel', onEnd, true);
        box.classList.remove('aw-card--resizing');
        UI.dragCleanup = null;
        savePrefs();
      };
      UI.dragCleanup = cleanup;
      box.classList.add('aw-card--resizing');
      try {
        if (pointerId != null && grip.setPointerCapture) grip.setPointerCapture(pointerId);
      } catch (e) { /* Track on the document even without capture. */ }
      doc.addEventListener('pointermove', onMove, true);
      doc.addEventListener('pointerup', onEnd, true);
      doc.addEventListener('pointercancel', onEnd, true);
    };
  }

  function bindCornerResizeGrip(boxEl, cfg) {
    const grip = boxEl && boxEl.querySelector ? boxEl.querySelector('[data-aw-resize]') : null;
    const doc = UI.doc;
    if (!grip || !doc || !cfg) return;
    const Win = doc.defaultView || host;

    const getPt = ev => {
      if (ev.touches && ev.touches[0]) return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
      if (ev.changedTouches && ev.changedTouches[0]) return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
      return { x: ev.clientX || 0, y: ev.clientY || 0 };
    };

    const startDrag = ev => {
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.preventDefault) ev.preventDefault();
      if (UI.dragCleanup) UI.dragCleanup();

      const p0 = getPt(ev);
      const startW = cfg.getW();
      const startPct = cfg.getH();
      const hostH = (UI.canvas && (UI.canvas.clientHeight || UI.canvas.offsetHeight)) || 600;
      if (boxEl.classList && typeof boxEl.classList.add === 'function') boxEl.classList.add('aw-card--resizing');
      try {
        if (ev.pointerId != null && typeof grip.setPointerCapture === 'function') {
          grip.setPointerCapture(ev.pointerId);
        }
      } catch (e) { /* ignore */ }

      const onMove = mv => {
        if (mv.stopPropagation) mv.stopPropagation();
        if (mv.preventDefault) mv.preventDefault();
        const p1 = getPt(mv);
        cfg.setW(Math.max(cfg.minW, Math.min(cfg.maxW, Math.round(startW + (p0.x - p1.x)))));
        if (cfg.unit === 'px') {
          cfg.setH(Math.max(cfg.minH, Math.min(cfg.maxH, Math.round(startPct + (p1.y - p0.y)))));
        } else {
          const deltaPct = ((p1.y - p0.y) / Math.max(240, hostH)) * 100;
          cfg.setH(Math.max(cfg.minH, Math.min(cfg.maxH, Math.round(startPct + deltaPct))));
        }
        applyCardSizing();
      };

      const targets = [doc];
      if (Win && Win !== doc && typeof Win.addEventListener === 'function') targets.push(Win);

      const cleanup = () => {
        targets.forEach(tgt => {
          if (!tgt || typeof tgt.removeEventListener !== 'function') return;
          tgt.removeEventListener('pointermove', onMove, true);
          tgt.removeEventListener('mousemove', onMove, true);
          tgt.removeEventListener('touchmove', onMove, true);
          tgt.removeEventListener('pointerup', cleanup, true);
          tgt.removeEventListener('mouseup', cleanup, true);
          tgt.removeEventListener('touchend', cleanup, true);
          tgt.removeEventListener('touchcancel', cleanup, true);
        });
        if (boxEl.classList && typeof boxEl.classList.remove === 'function') boxEl.classList.remove('aw-card--resizing');
        UI.dragCleanup = null;
        savePrefs();
      };

      UI.dragCleanup = cleanup;
      targets.forEach(tgt => {
        if (!tgt || typeof tgt.addEventListener !== 'function') return;
        tgt.addEventListener('pointermove', onMove, true);
        tgt.addEventListener('mousemove', onMove, true);
        tgt.addEventListener('touchmove', onMove, { capture: true, passive: false });
        tgt.addEventListener('pointerup', cleanup, true);
        tgt.addEventListener('mouseup', cleanup, true);
        tgt.addEventListener('touchend', cleanup, true);
        tgt.addEventListener('touchcancel', cleanup, true);
      });
    };

    grip.onpointerdown = startDrag;
    grip.onmousedown = startDrag;
    grip.ontouchstart = startDrag;
  }

  const TIER_NAMES = {
    region: '大区奇观',
    celestial: '星穹',
    micro: '微观瞬间',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位余波',
    disaster: '灾厄'
  };

  function formatArrow(delta) {
    if (delta >= 4) return ' ↗';
    if (delta <= -4) return ' ↘';
    return '';
  }

  function renderDetailCard(forceRebuild) {
    const dc = UI.detailCard;
    const snap = UI.snapshot;
    if (!dc) return;
    const preview = editingTarget('detail');
    const rid = preview && snap?.regions ? (snap.location?.regionId || Object.keys(snap.regions)[0]) : UI.selectedRegionId;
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

    // Three-axis meteorological state bars (寒暑 / 水汽 / 魔力浓度) — Unified low-saturation Morandi palette
    html += '<div class="aw-card-sec"><div class="aw-sec-label" style="display:flex;align-items:center;justify-content:space-between"><span>天地三维实况</span>';
    if (isHere) {
      html += `<button type="button" class="aw-chip ${UI.showMageTuner || snap.isWeatherMage || snap.hasMageBias ? 'aw-chip--on' : ''}" data-aw-card-act="toggle-mage" title="天象术师/外力三维调律">${snap.hasMageBias ? '✦ 术法扰动中' : '✦ 术法调律'}</button>`;
    }
    html += '</div><div class="aw-axes-box">';
    html += `<div class="aw-axis-row"><span>寒暑</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--temp" style="width:${effT}%"></div></div><span class="aw-note-muted">${effT}·${esc(dispTempLabel)}${formatArrow(ax.dTemp || 0)}</span></div>`;
    html += `<div class="aw-axis-row"><span>水汽</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--moist" style="width:${effW}%"></div></div><span class="aw-note-muted">${effW}·${esc(dispMoistLabel)}${formatArrow(ax.dMoist || 0)}</span></div>`;
    html += `<div class="aw-axis-row"><span>魔力</span><div class="aw-axis-track"><div class="aw-axis-fill aw-axis-fill--magic" style="width:${effM}%"></div></div><span class="aw-note-muted">${effM}·${esc(dispMagicLabel)}${formatArrow(ax.dMagic || 0)}</span></div>`;
    html += '</div>';

    if (isHere && (snap.isWeatherMage || UI.showMageTuner)) {
      const fmtB = v => (v > 0 ? `+${v}` : `${v}`);
      html += `<div class="aw-mage-row">
        <span class="aw-mage-grp">寒暑 ${fmtB(curBias.temp)} <button type="button" class="aw-mini-step" data-aw-mage="temp:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="temp:+10">+</button></span>
        <span class="aw-mage-grp">水汽 ${fmtB(curBias.moist)} <button type="button" class="aw-mini-step" data-aw-mage="moist:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="moist:+10">+</button></span>
        <span class="aw-mage-grp">魔力 ${fmtB(curBias.magic)} <button type="button" class="aw-mini-step" data-aw-mage="magic:-10">-</button><button type="button" class="aw-mini-step" data-aw-mage="magic:+10">+</button></span>
        <button type="button" class="aw-mini-step" data-aw-mage="reset:0">复原</button>
      </div>`;
    }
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

    // Live candidate trigger probabilities from active Worldbook entries (click opens Codex where weight controls live)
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
        cands.slice(0, 24).forEach(c => {
          const pin = pinMapHere[c.name];
          const isPinned = Boolean(pin);
          const isChasedNow = Boolean(c.isChased || isPinned);
          const cls = (c.tier === 'disaster' ? 'aw-cand-pill aw-cand-pill--disaster' : (c.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill')) +
            (isChasedNow ? ' aw-cand-pill--chased' : '');
          const mark = c.tier === 'disaster' ? '⚠' : (c.isHighProb ? '◎' : '◌');
          const tip = `${c.summary || c.name}（点击在图鉴查看详情与权重开关）`;
          html += `<button type="button" class="${cls}" data-aw-codex-jump="${esc(c.name)}" title="${esc(tip)}">${mark} ${esc(c.name)} ${c.probPct}%${isChasedNow ? ' ✦' : ''}</button>`;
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
    bindCornerResizeGrip(dc, {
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

  const CODEX_THEMES = [
    ['journal', '手札'],
    ['parchment', '卷轴'],
    ['archive', '星穹'],
    ['minimal', '纯文']
  ];

  const TIER_SHORT = {
    region: '大区',
    celestial: '星穹',
    micro: '微观',
    mana: '魔力',
    grace: '神恩',
    sovereign: '尊位',
    disaster: '灾厄'
  };

  function isDevEditionAvailable() {
    return typeof buildTavernWorldbookEntry === 'function';
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function formatLoreSections(rawContent, entryName, fallbackSummary, themeId) {
    const theme = themeId || UI.codexTheme || 'journal';
    const raw = String(rawContent || '').replace(/<%#[\s\S]*?%>/g, '').trim();
    if (!raw) return `<div class="aw-lore-para">${esc(fallbackSummary || '暂无详细记述。')}</div>`;
    if (theme === 'minimal') {
      return `<div class="aw-lore-para">${esc(raw)}</div>`;
    }

    const lines = raw.split(/\r?\n/);
    const sections = [];
    let cur = null;

    lines.forEach((orig, idx) => {
      const line = orig.trim();
      if (!line) return;
      // Strip redundant top entry title like "星穹天象-夜之眼:" or "自然天象-流星雨："
      if (idx === 0 && /^[^：:]{2,18}[-—][^：:]{1,24}[：:]\s*$/.test(line)) return;
      if (idx === 0 && entryName && line.replace(/[：:]\s*$/, '').endsWith(entryName)) return;

      const kv = line.match(/^([^\s：:]{2,12})[：:]\s*(.*)$/);
      if (kv) {
        cur = { key: kv[1], lines: kv[2] ? [kv[2]] : [] };
        sections.push(cur);
      } else if (cur) {
        cur.lines.push(line);
      } else {
        cur = { key: '', lines: [line] };
        sections.push(cur);
      }
    });

    if (!sections.length) {
      return `<div class="aw-lore-para">${esc(fallbackSummary || raw)}</div>`;
    }

    const QUOTE_KEYS = /^(?:旅人手记|星象纪要|灾厄纪要|纪要|手记)$/;
    const META_KEYS = /^(?:天象层级|气象层级|气象图标|图标|预报简介|地图简介|常见地带|显现地带|时令倾向|出现条件|触发倾向|源头|交融源头|触发与门槛|灾厄门槛|门槛)$/;
    const HOOK_KEYS = /^(?:旅途钩子|观测影响|余韵|交互提示)$/;

    let out = theme === 'parchment' ? '<div class="aw-lore-scroll-div">══ ✦ ══</div>' : '';
    const metaRows = [];
    const flushMeta = () => {
      if (!metaRows.length) return;
      if (theme === 'archive') {
        out += '<table class="aw-lore-table">';
        metaRows.forEach(m => {
          out += `<tr><th>${esc(m.key)}</th><td>${esc(m.text)}</td></tr>`;
        });
        out += '</table>';
      } else {
        out += '<div class="aw-lore-meta">';
        metaRows.forEach(m => {
          out += `<div><span class="aw-lore-chip">${esc(m.key)}</span><span>${esc(m.text)}</span></div>`;
        });
        out += '</div>';
      }
      metaRows.length = 0;
    };

    sections.forEach(sec => {
      if (/^(?:图鉴配图|配图|插图|图片)$/.test(sec.key)) return;
      const text = sec.lines.join('\n').trim();
      if (!text && !sec.key) return;
      if (META_KEYS.test(sec.key)) {
        metaRows.push({ key: sec.key, text });
        return;
      }
      flushMeta();
      if (QUOTE_KEYS.test(sec.key)) {
        out += `<div class="aw-lore-quote"><div class="aw-lore-lbl">✦ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else if (HOOK_KEYS.test(sec.key)) {
        out += `<div class="aw-lore-hook"><div class="aw-lore-lbl">⚑ ${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else if (sec.key) {
        const icon = sec.key === '景象' ? '☀ ' : '◈ ';
        out += `<div class="aw-lore-sec"><div class="aw-lore-lbl">${icon}${esc(sec.key)}</div><div class="aw-lore-txt">${esc(text)}</div></div>`;
      } else {
        out += `<div class="aw-lore-para">${esc(text)}</div>`;
      }
    });
    flushMeta();
    return out;
  }

  function renderDevPreviewOnly(previewEl, f) {
    if (!previewEl || !isDevEditionAvailable()) return;
    const rawContent = buildLoreEntryContent(f);
    const meta = DEV_TIER_META[f.tier] || DEV_TIER_META.region;
    const themeCls = `aw-codex-reader--${UI.codexTheme || 'journal'}`;
    let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">实时图鉴预览（${esc(CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-dev="copy-raw">复制条目文本</button>
        <button type="button" class="aw-chip" data-aw-dev="copy-guide">复制二创格式规范</button>
      </div>
    </div>`;
    const cleanPreviewImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const previewImgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanPreviewImg)
      ? `<div class="aw-codex-img-wrap" style="margin-top:6px"><img class="aw-codex-img" src="${esc(cleanPreviewImg)}" alt="${esc(f.name || '配图预览')}" loading="lazy"></div>`
      : '';
    html += `<div class="aw-lore-sec ${themeCls}" style="border-style:solid">
      <div class="aw-card-title">${renderWeatherIcon(f.icon === 'auto' ? 'celestial' : f.icon, UI.iconMode, 16)}<span>${esc(f.name || '未命名天象')}</span><span class="aw-tag-pill">${esc(meta.label)}</span></div>
      ${previewImgHtml}
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme)}
    </div>`;
    html += `<div><div class="aw-sec-label">即将写入世界书的标准原文（标题: [DLC][${esc(meta.cat)}][${esc(f.name || '未命名天象')}]）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>`;
    previewEl.innerHTML = html;
    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) {
      prevImg.onerror = () => {
        if (prevImg.parentElement) prevImg.parentElement.style.display = 'none';
      };
    }

    const copyRaw = previewEl.querySelector('[data-aw-dev="copy-raw"]');
    if (copyRaw) {
      copyRaw.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(rawContent);
          f.statusMsg = '已复制标准条目原文到剪贴板';
        } catch (e) { f.statusMsg = '请手动选中下方原文复制'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
    const copyGuide = previewEl.querySelector('[data-aw-dev="copy-guide"]');
    if (copyGuide) {
      copyGuide.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(buildAuthoringGuideText());
          f.statusMsg = '已复制《二创天象兼容格式规范》到剪贴板';
        } catch (e) { f.statusMsg = '已生成二创规范'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
  }

  function renderDevStudioPane(shell) {
    if (!isDevEditionAvailable()) return;
    if (!UI.devForm) UI.devForm = createDefaultDevForm();
    const f = UI.devForm;
    const books = listAvailableWorldbooks(host);
    if (!f.targetBook && books.length) f.targetBook = books[0];

    shell.bodyDiv.setAttribute('class', 'aw-dev-wrap');
    shell.bodyDiv.innerHTML = '';

    const doc = UI.doc;
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    let fh = `<div class="aw-dev-row"><label>目标世界书（自由选择已有或新建，不绑定角色/对话）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.bookMode === 'existing' ? 'aw-chip--on' : ''}" data-aw-dev="mode-existing">选择已有世界书</button>
        <button type="button" class="aw-chip ${f.bookMode === 'new' ? 'aw-chip--on' : ''}" data-aw-dev="mode-new">+ 新建世界书</button>
      </div>`;
    if (f.bookMode === 'new') {
      fh += `<input type="text" class="aw-dev-inp" placeholder="输入新世界书名称…" value="${esc(f.newBookName)}" data-aw-dev-inp="newBookName">`;
    } else {
      fh += `<select class="aw-dev-sel" data-aw-dev-sel="targetBook">`;
      if (!books.length) fh += '<option value="">(暂未发现已有世界书，可切到新建)</option>';
      books.forEach(b => { fh += `<option value="${esc(b)}" ${f.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
      fh += '</select>';
    }
    fh += `<label style="display:flex;align-items:center;gap:5px;font-weight:500;cursor:pointer"><input type="checkbox" ${f.bindGlobal ? 'checked' : ''} data-aw-dev="bind-global"> 保存后顺便挂载为全局启用（不勾则仅静默写入书库）</label></div>`;

    fh += `<div style="display:grid;grid-template-columns:1.2fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>天象名称</label><input type="text" class="aw-dev-inp" placeholder="如：霜星坠野" value="${esc(f.name)}" data-aw-dev-inp="name"></div>
      <div class="aw-dev-row"><label>天象层级</label><select class="aw-dev-sel" data-aw-dev-sel="tier">
        ${Object.entries(DEV_TIER_META).map(([k, v]) => `<option value="${k}" ${f.tier === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select></div>
      <div class="aw-dev-row"><label>气象图标</label><select class="aw-dev-sel" data-aw-dev-sel="icon">
        <option value="auto" ${f.icon === 'auto' ? 'selected' : ''}>自动推演</option>
        <option value="sun" ${f.icon === 'sun' ? 'selected' : ''}>☀ 晴朗</option>
        <option value="celestial" ${f.icon === 'celestial' ? 'selected' : ''}>✨ 星穹</option>
        <option value="rain" ${f.icon === 'rain' ? 'selected' : ''}>🌧 降雨</option>
        <option value="thunder" ${f.icon === 'thunder' ? 'selected' : ''}>⚡ 雷暴</option>
        <option value="snow" ${f.icon === 'snow' ? 'selected' : ''}>❄ 冰雪</option>
        <option value="wind" ${f.icon === 'wind' ? 'selected' : ''}>🌪 风系</option>
        <option value="fog" ${f.icon === 'fog' ? 'selected' : ''}>🌫 雾岚</option>
        <option value="magic" ${f.icon === 'magic' ? 'selected' : ''}>💠 魔力</option>
        <option value="grace" ${f.icon === 'grace' ? 'selected' : ''}>🕊 神恩</option>
        <option value="disaster" ${f.icon === 'disaster' ? 'selected' : ''}>⚠ 灾厄</option>
      </select></div>
    </div>`;

    fh += `<div class="aw-dev-row"><label>显现大区（点选即同步，不影响自由手写）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.allRegions ? 'aw-chip--on' : ''}" data-aw-dev="all-regions">全大陆</button>
        ${REGIONS.map(r => `<button type="button" class="aw-chip ${!f.allRegions && f.regionIds.includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-reg="${r.id}">${esc(r.shortName)}</button>`).join('')}
      </div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>时令/月份</label><input type="text" class="aw-dev-inp" value="${esc(f.monthsText)}" placeholder="全年皆可 / 4至6月" data-aw-dev-inp="monthsText"></div>
      <div class="aw-dev-row"><label>触发时段</label><select class="aw-dev-sel" data-aw-dev-sel="periodId">
        <option value="all" ${f.periodId === 'all' ? 'selected' : ''}>昼夜皆可</option>
        <option value="morning" ${f.periodId === 'morning' ? 'selected' : ''}>清晨</option>
        <option value="noon" ${f.periodId === 'noon' ? 'selected' : ''}>正午</option>
        <option value="dusk" ${f.periodId === 'dusk' ? 'selected' : ''}>黄昏</option>
        <option value="night" ${f.periodId === 'night' ? 'selected' : ''}>夜晚</option>
      </select></div>
      <div class="aw-dev-row"><label>天色前提</label><select class="aw-dev-sel" data-aw-dev-sel="weatherPremise">
        <option value="晴朗" ${f.weatherPremise === '晴朗' ? 'selected' : ''}>晴朗天空</option>
        <option value="降雨" ${f.weatherPremise === '降雨' ? 'selected' : ''}>降雨期间</option>
        <option value="暴雪" ${f.weatherPremise === '暴雪' ? 'selected' : ''}>寒潮/雪天</option>
        <option value="起雾" ${f.weatherPremise === '起雾' ? 'selected' : ''}>薄雾/阴湿</option>
        <option value="大风" ${f.weatherPremise === '大风' ? 'selected' : ''}>大风/扬沙</option>
        <option value="任意" ${f.weatherPremise === '任意' ? 'selected' : ''}>不限天色</option>
      </select></div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
      <div class="aw-dev-row"><label>预报简介（地图与概率条悬停展示，可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.summary)}" placeholder="一句话简述" data-aw-dev-inp="summary"></div>
      <div class="aw-dev-row"><label>形成源头（可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.source)}" placeholder="如：魔力涌流与霜气交融" data-aw-dev-inp="source"></div>
    </div>`;
    fh += `<div class="aw-dev-row"><label>图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）</label><input type="text" class="aw-dev-inp" value="${esc(f.imageUrl || '')}" placeholder="https://i.ibb.co/..." data-aw-dev-inp="imageUrl"></div>`;

    fh += `<div class="aw-dev-row"><label>旅人手记 / 星象纪要（显示为图鉴引言框）</label><textarea class="aw-dev-ta" placeholder="第一人称旅途见闻…" data-aw-dev-ta="quote">${esc(f.quote)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>景象（核心视觉描写，推荐必填）</label><textarea class="aw-dev-ta" placeholder="天空与大地呈现出什么异象…" data-aw-dev-ta="scene">${esc(f.scene)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>旅途钩子（角色与玩法互动提示）</label><textarea class="aw-dev-ta" placeholder="旅人、学者或冒险者会有何反应…" data-aw-dev-ta="hook">${esc(f.hook)}</textarea></div>`;

    fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save">💾 保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">🔄 刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" title="重温共创公约与蛋黄鸟派序言寄语">📜 重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;

    formDiv.innerHTML = fh;
    shell.bodyDiv.appendChild(formDiv);
    shell.bodyDiv.appendChild(previewDiv);
    renderDevPreviewOnly(previewDiv, f);

    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    formDiv.querySelectorAll('[data-aw-dev-inp],[data-aw-dev-ta]').forEach(el => {
      el.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-inp') || el.getAttribute('data-aw-dev-ta');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-sel]').forEach(el => {
      el.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-sel');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const rid = btn.getAttribute('data-aw-dev-reg');
        f.allRegions = false;
        const ix = f.regionIds.indexOf(rid);
        if (ix >= 0) f.regionIds.splice(ix, 1);
        else f.regionIds.push(rid);
        if (f.regionIds.length === 0) f.allRegions = true;
        renderDevStudioPane(shell);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev]').forEach(el => {
      const act = el.getAttribute('data-aw-dev');
      if (act === 'bind-global') {
        el.onchange = ev => { ev.stopPropagation(); f.bindGlobal = Boolean(el.checked); };
        return;
      }
      el.onclick = ev => {
        ev.stopPropagation();
        if (act === 'mode-existing') { f.bookMode = 'existing'; renderDevStudioPane(shell); }
        else if (act === 'mode-new') { f.bookMode = 'new'; renderDevStudioPane(shell); }
        else if (act === 'all-regions') { f.allRegions = true; f.regionIds = []; renderDevStudioPane(shell); }
        else if (act === 'rewatch-covenant') {
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = true;
          UI._covChecks = COVENANT_CLAUSES.map(() => true);
          renderCodexModal(true);
        } else if (act === 'reset') {
          UI.devForm = createDefaultDevForm();
          UI.devForm.bookMode = f.bookMode;
          UI.devForm.targetBook = f.targetBook;
          UI.devForm.newBookName = f.newBookName;
          renderDevStudioPane(shell);
        } else if (act === 'reload-page') {
          try {
            const topW = (host && host.top) || host;
            if (topW && topW.location && typeof topW.location.reload === 'function') {
              topW.location.reload();
            }
          } catch (e) { /* ignore */ }
        } else if (act === 'save') {
          Promise.resolve(savePhenomenonToWorldbook(host, f)).then(res => {
            if (!res || !res.ok) {
              f.statusMsg = (res && res.error) || '写入失败';
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
              return;
            }
            f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${res.book}（共${res.count}条）` +
              (f.bindGlobal
                ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「🔄 刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
                : ' · 请记得在启用目标世界书后刷新网页，只有刷新网页后脚本才会重新读取，从而搜索到新增条目。');
            const refreshP = typeof opts.refreshCatalog === 'function' ? opts.refreshCatalog() : Promise.resolve();
            Promise.resolve(refreshP).then(() => {
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
            });
          });
        }
      };
    });
  }

  function ensureCodexShell(cm, doc) {
    if (cm._awShell && cm._awShell.searchInp && cm._awShell.bodyDiv && cm._awShell.headDiv && cm._awShell.filterBtnsSpan) {
      return cm._awShell;
    }
    cm.innerHTML = '';
    const headDiv = doc.createElement('div');
    headDiv.setAttribute('class', 'aw-codex-head');

    const filtersDiv = doc.createElement('div');
    filtersDiv.setAttribute('class', 'aw-codex-filters');

    const filterBtnsSpan = doc.createElement('div');
    filterBtnsSpan.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 6px;flex:1;min-width:180px;align-items:center;';

    const searchInp = doc.createElement('input');
    searchInp.type = 'text';
    searchInp.setAttribute('class', 'aw-codex-search');
    searchInp.setAttribute('placeholder', '搜天象/关键词…');
    searchInp.setAttribute('data-aw-cx-search', '1');

    const domainTabs = doc.createElement('div');
    domainTabs.setAttribute('class', 'aw-codex-filters');
    if (typeof opts.getCreatureState === 'function') {
      domainTabs.setAttribute('aria-label', '图鉴主区');
      domainTabs.innerHTML = `<button type="button" class="aw-chip" data-aw-cx-domain="weather">天象</button>
        <button type="button" class="aw-chip" data-aw-cx-domain="creature">生物</button>
        <button type="button" class="aw-chip" data-aw-cx-domain="phenology">物候 (Demo)</button>`;
      domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
        button.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          const domain = button.getAttribute('data-aw-cx-domain');
          if (UI.codexDomain === domain) return;
          UI.codexDomain = domain;
          renderCodexModal(true);
        };
      });
      cm.appendChild(domainTabs);
    }

    const tokenBarDiv = doc.createElement('div');
    tokenBarDiv.setAttribute('class', 'aw-codex-token-bar');
    tokenBarDiv.setAttribute('data-aw-codex-token-bar', '1');

    // Keep <input> alive across live updates so CJK IME composition boxes never break
    function saveSearch() {
      if (UI.creatureCodex.confirmDialog) return;
      if (UI.codexDomain === 'creature') UI.creatureCodex.search = searchInp.value || '';
      else UI.codexSearch = searchInp.value || '';
      renderCodexModal(true);
    }
    let composing = false;
    searchInp.addEventListener('compositionstart', () => {
      composing = true;
    });
    searchInp.addEventListener('compositionend', () => {
      composing = false;
      saveSearch();
    });
    searchInp.oninput = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (composing || (ev && ev.isComposing)) return;
      saveSearch();
    };
    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt =>
      searchInp.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); })
    );

    filtersDiv.appendChild(filterBtnsSpan);
    filtersDiv.appendChild(searchInp);

    const bodyDiv = doc.createElement('div');
    bodyDiv.setAttribute('class', 'aw-codex-body');

    cm.appendChild(headDiv);
    cm.appendChild(tokenBarDiv);
    cm.appendChild(filtersDiv);
    cm.appendChild(bodyDiv);

    cm._awShell = { domainTabs, headDiv, tokenBarDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv, isComposing: () => composing };
    return cm._awShell;
  }

  function playCurtainReveal(cm, onDone) {
    const doc = UI.doc;
    if (!cm || !doc) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const prev = cm.querySelector('.aw-curtain-stage');
    if (prev && typeof prev.remove === 'function') prev.remove();

    const stage = doc.createElement('div');
    stage.setAttribute('class', 'aw-curtain-stage');
    stage.innerHTML = `
      <div class="aw-curtain-panel aw-curtain-left"></div>
      <div class="aw-curtain-panel aw-curtain-right"></div>
      <div class="aw-curtain-msg">
        <div>“${esc(AUTHOR_DEDICATION.line1)}”<br>“${esc(AUTHOR_DEDICATION.line2)}”</div>
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派')}</div>
        <div class="aw-curtain-skip" data-aw-curtain-skip="1">轻点此处即可步入舞台 ✦</div>
      </div>
    `;
    cm.appendChild(stage);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stage.style.opacity = '0';
      setTimeout(() => {
        if (typeof stage.remove === 'function') stage.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    };

    setTimeout(() => {
      if (stage.classList && typeof stage.classList.add === 'function') {
        stage.classList.add('aw-curtain-stage--open');
      } else {
        stage.className = 'aw-curtain-stage aw-curtain-stage--open';
      }
    }, 30);

    stage.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      finish();
    };
  }

  function renderCovenantScrollPane(shell) {
    shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    const clauses = Array.isArray(COVENANT_CLAUSES) ? COVENANT_CLAUSES : [];
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => Boolean(UI.covenantSigned));
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">📜 《阿斯塔利亚 · 天象共创公约》</div>
      <div class="aw-covenant-sub">原作者 / 共创发起：<b>蛋黄鸟派</b> ｜ 在推开天象创作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((c, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:12px">${idx + 1}. ${esc(c.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.55">${esc(c.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${UI.covenantSigned ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    shell.bodyDiv.innerHTML = html;
    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          renderCovenantScrollPane(shell);
        }
      };
    });

    const cancelBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="cancel"]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        UI.codexCovenantOpen = false;
        renderCodexModal(true);
      };
    }
    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
        savePrefs();
        UI.codexCovenantOpen = false;
        playCurtainReveal(UI.codexModal, () => {
          UI.codexDevOpen = true;
          renderCodexModal(true);
        });
      };
    }
  }

  function formatEncounterPercent(fraction) {
    const pct = fraction * 100;
    return `${pct > 0 && pct < 0.01 ? '<0.01' : Number(pct.toFixed(2))}%`;
  }

  function creatureProbabilityLabel(row) {
    if (!Number.isFinite(row?.probability)) return '本区概率待演算';
    return `本区概率 ${formatEncounterPercent(row.probability)}`;
  }

  function creaturePoolExplanation(enabled, pool) {
    if (!enabled) return '生物 Demo 暂未开启 · 随机池数量: 0';
    if (!pool) return '遭遇总概率待演算';
    const { poolGateMode, poolGatePct, passCount } = pool;
    if (poolGateMode === 'sanctuary') return '遭遇总概率 0% · 结界庇护（魔物不刷新）';
    return `遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}${passCount ? '（以下按概率抽取）' : ''}`;
  }

  function renderCreatureRadarPanel({ axes, gates, tips, formula }) {
    const angles = [-Math.PI / 2, Math.PI / 6, 5 * Math.PI / 6];
    const point = (index, value) => {
      const radius = 42 * Math.max(0.08, Math.min(1, value / 100));
      return [(62 + Math.cos(angles[index]) * radius).toFixed(1), (62 + Math.sin(angles[index]) * radius).toFixed(1)];
    };
    const points = values => values.map((value, index) => point(index, value).join(',')).join(' ');
    const rings = [25, 50, 75, 100].map(value => `<polygon points="${points([value, value, value])}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-dasharray="${value < 100 ? '2,2' : ''}"/>`).join('');
    const rays = angles.map((_, index) => {
      const [x, y] = point(index, 100);
      return `<line x1="62" y1="62" x2="${x}" y2="${y}" stroke="currentColor" stroke-opacity="0.22"/>`;
    }).join('');
    const statusColor = ok => ok ? '#2f6f4e' : '#b45309';
    const dots = axes.map((axis, index) => {
      const [x, y] = point(index, axis.current);
      return `<circle cx="${x}" cy="${y}" r="2.7" fill="${statusColor(axis.ok)}"/>`;
    }).join('');
    const captions = axes.map((axis, index) => {
      const [x, y, anchor] = [[62, 13, 'middle'], [123, 96, 'end'], [1, 96, 'start']][index];
      return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="9" fill="currentColor">${esc(axis.label)} ${axis.current}</text>`;
    }).join('');
    const rows = [0, 2, 1].map(index => {
      const axis = axes[index];
      return `<div class="aw-radar-ax"><span>${esc(axis.label)}</span><div class="aw-axis-track"><div class="aw-axis-fill" style="width:${axis.current}%;background:${statusColor(axis.ok)}"></div></div><span class="aw-note-muted">${axis.current} / ${esc(axis.status)}</span></div>`;
    }).join('');
    const lights = gates.map(gate => `<span class="aw-lore-chip" style="opacity:${gate.ok ? '1' : '0.55'};color:${statusColor(gate.ok)}">${gate.ok ? '✓' : '✕'} ${esc(gate.label)}</span>`).join('');
    return `<div class="aw-radar-panel aw-radar-panel--${esc(UI.codexTheme || 'journal')}" data-aw-creature-radar-panel="1">
      <div class="aw-radar-formula">${esc(formula)}</div>
      <div class="aw-radar-grid">
        <div style="display:flex;flex-direction:column;align-items:center;gap:2px">
          <svg viewBox="0 0 124 124" width="120" height="120" role="img" aria-label="${esc(axes.map(axis => axis.label).join('、'))}" style="display:block;color:var(--theme-text-primary,#2b2015)">
            ${rings}${rays}
            <polygon points="${points(axes.map(axis => axis.reference))}" fill="none" stroke="#2f6f4e" stroke-dasharray="3,2" stroke-width="1.2"/>
            <polygon points="${points(axes.map(axis => axis.current))}" fill="var(--theme-primary-bg, #8b3a2b)" fill-opacity="0.22" stroke="var(--theme-primary-bg, #8b3a2b)" stroke-width="1.6"/>
            ${dots}${captions}
          </svg><span class="aw-note-muted" style="font-size:9.5px;white-space:nowrap">实线=当前 · 虚线=目标中值</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px"><div>${lights}</div>${rows}</div>
      </div>
      <div style="border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);padding-top:5px">
        <div class="aw-lore-lbl" style="margin-bottom:2px">如何提高遇见概率</div>
        <ul class="aw-radar-tips">${tips.map(tip => `<li>${esc(tip)}</li>`).join('')}</ul>
      </div>
    </div>`;
  }

  function formatCreatureRadar(row, open) {
    if (!row) return '';
    const { tips, gates, poolGatePct, passCount } = row;
    const { regionName } = row.environment;
    const probPct = formatEncounterPercent(row.probability);
    const summary = `<button type="button" class="aw-radar-toggle" data-aw-creature-radar-toggle="1" aria-expanded="${open}">
      <span><b>◎ 生物雷达</b> · ${esc(regionName)} · 本项 ${esc(probPct)}</span>
      <span class="aw-note-muted">${open ? '收起雷达 ▾' : '展开三维演算 ▸'}</span>
    </button>`;
    if (!open) return summary;
    const labels = { safety: '环境安全', intensity: '气候烈度', mana: '魔力浓度' };
    const axes = ['safety', 'intensity', 'mana'].map(key => {
      const { current, min, max, ok } = row.axes[key];
      return { label: labels[key], current, reference: (min + max) / 2, ok, status: `${min}–${max} ${ok ? '✓' : '△'}` };
    });
    const blockedGates = gates.filter(gate => !gate.ok).map(gate => gate.label);
    const reason = row.poolBlock || (blockedGates.length ? `${blockedGates.join('、')}未放行` : '当前环境安宁 · 本区静默');
    const formula = row.weight > 0 && row.totalWeight > 0
      ? `P = ${probPct}（遭遇总概率 ${poolGatePct}% · 随机池数量: ${passCount}）`
      : `P = 0%（${reason}）`;
    return summary + renderCreatureRadarPanel({ axes, gates, tips, formula });
  }

  function clearCreaturePeek() {
    UI.creatureCodex.peekEntry = '';
    UI.creatureCodex.peekFields.clear();
  }

  function dismissCreatureFragmentConfirm() {
    UI.creatureCodex.confirmDialog?.remove();
    UI.creatureCodex.confirmDialog = null;
  }

  function openCreatureConfirmDialog({ message, acceptLabel, onAccept, focusSelector }) {
    if (UI.creatureCodex.confirmDialog || !UI.codexModal) return;
    const overlay = UI.doc.createElement('div');
    overlay.className = 'aw-creature-confirm-overlay';
    overlay.setAttribute('data-aw-creature-confirm-overlay', '1');
    overlay.innerHTML = `<div id="__aw_creature_confirm__" class="aw-creature-confirm" role="dialog" aria-modal="true" aria-labelledby="__aw_creature_confirm_message__" tabindex="-1">
      <p id="__aw_creature_confirm_message__">${esc(message)}</p>
      <div class="aw-creature-confirm-actions">
        <button type="button" class="aw-chip" data-aw-creature-fragment-confirm="cancel">取消</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-creature-fragment-confirm="accept">${esc(acceptLabel)}</button>
      </div>
    </div>`;
    const cancel = () => {
      dismissCreatureFragmentConfirm();
      if (focusSelector) UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
    };
    ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick', 'click'].forEach(evt => {
      overlay.addEventListener(evt, ev => {
        ev.stopPropagation();
      });
    });
    overlay.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        cancel();
      }
    });
    const cancelBtn = overlay.querySelector('[data-aw-creature-fragment-confirm="cancel"]');
    const acceptBtn = overlay.querySelector('[data-aw-creature-fragment-confirm="accept"]');
    cancelBtn.onclick = ev => {
      ev.stopPropagation();
      cancel();
    };
    acceptBtn.onclick = ev => {
      ev.stopPropagation();
      dismissCreatureFragmentConfirm();
      onAccept();
    };
    UI.creatureCodex.confirmDialog = overlay;
    UI.codexModal.appendChild(overlay);
    cancelBtn.focus?.({ preventScroll: true });
  }

  function confirmCreatureFragmentMode(onAccept) {
    openCreatureConfirmDialog({
      message: '切回偷看模式将重置本次手动喂给故事正文的遮罩进度，是否继续？',
      acceptLabel: '清除手动点亮并切换',
      onAccept,
      focusSelector: '[data-aw-creature-fragment-mode="peek"]'
    });
  }

  function renderCreatureCodex(shell, state, domainChanged) {
    const { headDiv, filtersDiv, filterBtnsSpan, searchInp, bodyDiv } = shell;
    const view = UI.creatureCodex;
    const entries = (state.entries || []).filter(entry => entry.subdomain === 'monster');
    const unlocked = state.unlocked || {};
    const modes = state.poolModes || {};
    const mutedIds = new Set(state.mutedIds || []);
    const lights = state.fragmentLights || {};
    const fragmentMode = state.fragmentMode === 'story' ? 'story' : 'peek';
    const chatRevision = state.chatRevision || 0;
    if (view.chatRevision !== chatRevision) {
      view.chatRevision = chatRevision;
      clearCreaturePeek();
      dismissCreatureFragmentConfirm();
    }
    const canSetMode = typeof opts.setCreatureFragmentMode === 'function';
    const canReset = typeof opts.resetCreatureFragments === 'function';
    const canBatchFeed = typeof opts.batchFeedCreatures === 'function';
    const updateFragments = async (action, focusSelector) => {
      if (view.pending || UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
      view.pending = true;
      try {
        const res = action();
        if (res && typeof res.then === 'function') await res;
        renderCodexModal(true);
        if (UI.codexOpen && UI.codexDomain === 'creature' && focusSelector && view.chatRevision === chatRevision) {
          UI.codexModal?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
        }
      } finally {
        view.pending = false;
      }
    };
    const rows = new Map((state.rows || []).map(row => [row.entry.codexId, row]));
    const categories = ['自然', '元素', '亚龙', '不死', '异种', '传说级', '事件总纲'];
    const badge = entry => ({ 传说级: '传说', 事件总纲: '总纲' })[entry.category] || entry.category;
    const hidden = entry => !view.browseAll && !unlocked[entry.codexId];
    const pickKeys = new Map(entries.map((entry, index) => [entry, unlocked[entry.codexId] ? entry.codexId : `unknown-${index}`]));
    const collected = entries.filter(entry => Boolean(unlocked[entry.codexId])).length;
    const needle = view.search.trim().toLowerCase();
    const filtered = entries.filter(entry => {
      if (view.category !== 'all' && entry.category !== view.category) return false;
      if (view.level !== 'all' && !entry.lifeLevels.includes(Number(view.level))) return false;
      if (view.status !== 'all' && Boolean(unlocked[entry.codexId]) !== (view.status === 'unlocked')) return false;
      if (!needle) return true;
      const light = lights[entry.codexId];
      const visibleFragments = view.browseAll
        ? (entry.fragments || [])
        : unlocked[entry.codexId] ? (entry.fragments || []).filter(fragment =>
          Object.hasOwn(light?.manual || {}, fragment.key) || Object.hasOwn(light?.encounter || {}, fragment.key)) : [];
      const haystack = hidden(entry) ? entry.category : [entry.name, entry.category, ...visibleFragments.map(item => `${item.name || ''} ${item.text || ''}`)].join(' ');
      return haystack.toLowerCase().includes(needle);
    });
    filtered.sort((a, b) => (rows.get(b.codexId)?.probability || 0) - (rows.get(a.codexId)?.probability || 0)
      || (hidden(a) || hidden(b) ? 0 : a.name.localeCompare(b.name, 'zh')));

    const setupKey = JSON.stringify([view.category, view.level, view.status, state.enabled, collected, entries.length, view.browseAll, fragmentMode, chatRevision, filtered.length]);
    if (domainChanged || shell.creatureSetupKey !== setupKey) {
      shell.creatureSetupKey = setupKey;
      headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">生物图鉴</span> <span class="aw-tag-pill">已收录 ${collected}/${entries.length}</span>${state.enabled ? '' : ' <span class="aw-tag-pill">Demo 已关闭</span>'}</div>
        <div class="aw-creature-fragment-controls">
          ${canSetMode ? `<span class="aw-creature-fragment-controls" role="group" aria-label="图鉴遮罩模式">
            <button type="button" class="aw-chip${fragmentMode === 'story' ? ' aw-chip--on' : ''}" data-aw-creature-fragment-mode="story" aria-pressed="${fragmentMode === 'story'}" title="将手动翻开的条目与字段写入记录并喂给故事正文">告诉正文</button>
            <button type="button" class="aw-chip${fragmentMode === 'peek' ? ' aw-chip--on' : ''}" data-aw-creature-fragment-mode="peek" aria-pressed="${fragmentMode === 'peek'}" title="仅在本地临时翻开遮罩查看，不写入聊天变量或故事正文">偷偷看</button>
          </span>` : ''}
          ${canReset ? '<button type="button" class="aw-chip" data-aw-creature-fragment-reset="all" title="清除全部字段点亮与临时偷看；保留遭遇建卡，移除仅手动建卡的条目">全部重置</button>' : ''}
          <button type="button" class="aw-chip${view.browseAll ? ' aw-chip--on' : ''}" data-aw-creature-explore="1" aria-pressed="${view.browseAll}" title="默认以手账遮罩探索；开启全览后拉开全部遮罩完整查阅资料，不写入聊天变量或故事正文">全览</button>
          <button type="button" class="aw-close-btn" data-aw-cx="close" aria-label="关闭生物图鉴">×</button>
        </div>`;
      headDiv.querySelectorAll('[data-aw-creature-fragment-mode]').forEach(button => {
        button.onclick = ev => {
          ev.stopPropagation();
          if (UI.creatureCodex.confirmDialog) return;
          const next = button.getAttribute('data-aw-creature-fragment-mode');
          const current = opts.getCreatureState() || {};
          if (view.pending || next === (current.fragmentMode === 'story' ? 'story' : 'peek')) return;
          const change = () => updateFragments(() => {
            clearCreaturePeek();
            return opts.setCreatureFragmentMode(next);
          }, `[data-aw-creature-fragment-mode="${next}"]`);
          if (next === 'peek' && Object.values(current.fragmentLights || {}).some(light => Object.keys(light?.manual || {}).length)) {
            confirmCreatureFragmentMode(change);
          } else change();
        };
      });
      const resetAll = headDiv.querySelector('[data-aw-creature-fragment-reset="all"]');
      if (resetAll) resetAll.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        updateFragments(() => { clearCreaturePeek(); return opts.resetCreatureFragments(); }, '[data-aw-creature-fragment-reset="all"]');
      };
      headDiv.querySelector('[data-aw-creature-explore]').onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        clearCreaturePeek();
        view.browseAll = !view.browseAll;
        view.search = '';
        renderCodexModal(true);
        headDiv.querySelector('[data-aw-creature-explore]')?.focus?.({ preventScroll: true });
      };
      headDiv.querySelector('[data-aw-cx="close"]').onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        UI.codexOpen = false;
        renderToolbar();
        renderCodexModal(false);
      };
      const filter = (key, label, choices) => `<label>${label} <select class="aw-chip" data-aw-creature-filter="${key}" aria-label="${label}">${choices.map(([value, text]) =>
        `<option value="${esc(value)}"${view[key] === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
      const batchDisabled = !canBatchFeed || !filtered.length;
      const batchTitle = !filtered.length
        ? '当前筛选条件下暂无可喂给正文的生物条目'
        : fragmentMode === 'story'
          ? '将当前筛选出的生物条目全部点亮并授权喂给故事正文（弹窗预报 Token 后确认）'
          : '点击后将切至「告诉正文」并把当前筛选出的生物全部点亮（弹窗预报 Token 后确认）';
      filterBtnsSpan.innerHTML = `<button type="button" class="aw-chip aw-chip--on" aria-pressed="true">魔物</button>
        <button type="button" class="aw-chip" disabled title="普通生态子区尚无条目">普通生态</button>
        ${filter('category', '大类', [['all', '全部'], ...categories.map(category => [category, category])])}
        ${filter('level', '生命层级', [['all', '全部'], ...[1, 2, 3, 4, 5, 6].map(level => [String(level), `${level} 级`])])}
        ${filter('status', '收录状态', [['all', '全部'], ['unlocked', '已收录'], ['locked', '未收录']])}
        ${canBatchFeed ? `<button type="button" class="aw-chip" data-aw-creature-batch-feed="1"${batchDisabled ? ' disabled' : ''} title="${esc(batchTitle)}">按当前筛选喂给正文</button>` : ''}`;
      filterBtnsSpan.querySelectorAll('[data-aw-creature-filter]').forEach(select => {
        select.onchange = () => {
          if (UI.creatureCodex.confirmDialog) return;
          view[select.getAttribute('data-aw-creature-filter')] = select.value;
          renderCodexModal(true);
        };
      });
    }
    const batchFeedBtn = filterBtnsSpan.querySelector('[data-aw-creature-batch-feed]');
    if (batchFeedBtn) {
      batchFeedBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || view.pending || !filtered.length) return;
        const current = opts.getCreatureState() || {};
        const curLights = current.fragmentLights || {};
        const curUnlocked = current.unlocked || {};
        let unlitCount = 0;
        let totalBatchTokens = 0;
        for (const entry of filtered) {
          const frags = entry.fragments || [];
          const lit = new Set([
            ...Object.keys(curLights[entry.codexId]?.encounter || {}),
            ...Object.keys(curLights[entry.codexId]?.manual || {})
          ]);
          const isFullyLit = Boolean(curUnlocked[entry.codexId]) && frags.every(f => lit.has(f.key));
          if (!isFullyLit) unlitCount += 1;
          const fullPrompt = buildCreatureBluePrompt(entry, frags.map(f => f.key));
          totalBatchTokens += estimateTextTokens(fullPrompt);
        }
        const totalCount = filtered.length;
        const avgTokens = totalCount > 0 ? Math.round(totalBatchTokens / totalCount) : 0;
        const targetIds = filtered.map(e => e.codexId);
        openCreatureConfirmDialog({
          message: `将把当前筛选出的 ${totalCount} 条生物（${unlitCount} 条未全亮）全部点亮并设为可喂给正文，预计单轮触发全档案时每条约 ${avgTokens} Tokens，整批合计约 ${totalBatchTokens} Tokens，是否继续？`,
          acceptLabel: '确认喂给正文',
          focusSelector: '[data-aw-creature-batch-feed]',
          onAccept: () => updateFragments(() => {
            clearCreaturePeek();
            return opts.batchFeedCreatures(targetIds);
          }, '[data-aw-creature-batch-feed]')
        });
      };
    }
    filtersDiv.style.display = 'flex';
    searchInp.setAttribute('placeholder', '搜生物/关键词…');
    if (!shell.isComposing() && searchInp.value !== view.search) searchInp.value = view.search;
    bodyDiv.setAttribute('class', 'aw-codex-body');

    const selected = filtered.find(entry => entry.codexId === view.selected || entry.name === view.selected) || filtered[0];
    view.selected = selected?.codexId || '';
    if (view.peekEntry !== view.selected || fragmentMode !== 'peek') clearCreaturePeek();
    const tierLabel = entry => {
      const { min, max } = entry.lifeLevel;
      return min == null ? '层级未标注' : min === max ? `第${min}层级` : `第${min}–${max}层级`;
    };
    const statusLabel = entry => unlocked[entry.codexId] ? '已收录' : '未收录';
    const listHtml = filtered.map(entry => `<button type="button" class="aw-codex-item${entry === selected ? ' aw-codex-item--sel' : ''}" data-aw-creature-pick="${esc(pickKeys.get(entry))}">
        <span style="flex:1;min-width:0"><b>${hidden(entry) ? `??? · 未知${esc(entry.category)}` : esc(entry.name)}</b> <span class="aw-note-muted">[${esc(badge(entry))}] · ${esc(tierLabel(entry))}</span></span>
        <span class="aw-tag-pill">${esc(creatureProbabilityLabel(rows.get(entry.codexId)))}</span>
      </button>`).join('');
    let detailHtml = '<div class="aw-note-muted">当前筛选条件下暂无魔物条目。</div>';
    if (selected) {
      const row = rows.get(selected.codexId);
      const mode = modes[selected.codexId] || row?.basePoolMode || 'normal';
      const muted = mutedIds.has(selected.codexId);
      const modeButton = (id, label, active, style = 'aw-seg-btn--on') => `<button type="button" class="aw-seg-btn${active ? ` ${style}` : ''}" data-aw-creature-pool="${id}" aria-pressed="${active}">${label}</button>`;
      const weights = typeof opts.setCreaturePoolMode === 'function'
        ? `${modeButton('down', '降权', mode === 'down')}${modeButton('normal', '常态', mode === 'normal')}${modeButton('up', '增权', mode === 'up')}` : '';
      const muteToggle = typeof opts.toggleCreatureMuted === 'function'
        ? modeButton('mute', muted ? '已退' : '暂退', muted, 'aw-seg-btn--mute-on') : '';
      const entryLights = lights[selected.codexId] || {};
      const hasEntryPeek = fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.size > 0;
      const hasEntryRecord = Boolean(
        hasEntryPeek ||
        unlocked[selected.codexId] ||
        Object.keys(entryLights.manual || {}).length ||
        Object.keys(entryLights.encounter || {}).length
      );
      const canResetEntry = Boolean((canReset || hasEntryPeek) && hasEntryRecord);
      const resetTitle = canResetEntry
        ? '清除本条目字段点亮与临时偷看；若仅手动建卡则退回未收录'
        : '当前条目尚无收录或点亮记录可重置';
      const reset = `<button type="button" class="aw-seg-btn" data-aw-creature-fragment-reset="entry"${canResetEntry ? '' : ' disabled'} title="${esc(resetTitle)}">重置</button>`;
      const controls = `<span class="aw-weight-seg" data-aw-weight-ctrl="1" aria-label="生物随机池与档案">${weights}${weights && muteToggle ? '<span class="aw-seg-div"></span>' : ''}${muteToggle}${(weights || muteToggle) && reset ? '<span class="aw-seg-div"></span>' : ''}${reset}</span>`;
      const concealed = !unlocked[selected.codexId];
      const titlePeeked = concealed && !view.browseAll && fragmentMode === 'peek' && view.peekEntry === selected.codexId && view.peekFields.has('__title__');
      const showTrueTitle = !concealed || view.browseAll || titlePeeked;
      const showTrueVisual = !concealed || view.browseAll;
      const { manual = {}, encounter = {} } = concealed ? {} : entryLights;
      const canReveal = !view.browseAll && (fragmentMode === 'peek' || typeof opts.toggleCreatureFragment === 'function');
      const regionHints = (selected.geography?.regionIds || []).slice(0, 3).map(id => REGION_BY_ID[id]?.name).filter(Boolean);
      const exploration = `<div class="aw-lore-sec" data-aw-creature-clue="1">
        <div class="aw-lore-lbl">出没线索</div>
        <div>${regionHints.length ? `可在 ${esc(regionHints.join('、'))} 一带寻找。` : '暂无可确认的出没地貌。'}</div>
        <div class="aw-note-muted">近距遭遇后建卡，首次只点亮可观察到的档案字段。</div>
      </div>`;
      let titleHtml;
      if (!concealed || view.browseAll) {
        const canRetractTitle = !concealed && !view.browseAll && !state.encountered?.has(selected.codexId) && Object.keys(manual).length > 0 && fragmentMode === 'story' && typeof opts.toggleCreatureFragment === 'function';
        titleHtml = canRetractTitle
          ? `<div class="aw-card-title" data-aw-creature-title="unlocked"><button type="button" class="aw-creature-fragment aw-creature-fragment--manual aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="manual" aria-pressed="true" aria-label="生物真名：收回手动建卡" title="已手动点亮建卡 · 点击盖回遮罩">${esc(selected.name)}</button></div>`
          : `<div class="aw-card-title" data-aw-creature-title="${view.browseAll && concealed ? 'browse' : 'unlocked'}">${esc(selected.name)}</div>`;
      } else if (titlePeeked) {
        titleHtml = `<div class="aw-card-title" data-aw-creature-title="peek"><button type="button" class="aw-creature-fragment aw-creature-fragment--peek aw-creature-title-btn" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="peek" aria-pressed="true" aria-label="生物真名：盖回遮罩" title="仅临时偷看 · 点击盖回遮罩">${esc(selected.name)}</button></div>`;
      } else {
        titleHtml = `<div class="aw-card-title"><button type="button" class="aw-creature-fragment aw-creature-title-mask" data-aw-creature-title-mask="1" data-aw-creature-fragment-state="hidden" aria-pressed="false" aria-label="未知${esc(selected.category)}生物真名：${fragmentMode === 'story' ? '建卡并点亮真名' : '临时偷看真名'}" title="${fragmentMode === 'story' ? '点击建卡并点亮真名（告诉故事正文）' : '点击临时翻开真名偷看一眼'}"><span class="aw-creature-mask" aria-hidden="true"></span></button></div>`;
      }
      detailHtml = `${titleHtml}
        <div class="aw-chip-row"><span class="aw-tag-pill">${esc(showTrueTitle ? (selected.classification || selected.category) : selected.category)}</span><span class="aw-tag-pill">${esc(tierLabel(selected))}</span><span class="aw-tag-pill">${statusLabel(selected)}</span>${selected.rarityLabel ? `<span class="aw-tag-pill" data-aw-creature-rarity="1">${esc(selected.rarityLabel)}</span>` : ''}${controls}</div>
        ${formatCreatureImage(selected, !showTrueVisual, 'codex')}
        ${formatCreatureRadar(row, view.radarOpen)}
        ${concealed && !view.browseAll ? exploration : ''}
        ${formatCreatureSections(selected, UI.codexTheme, { mode: fragmentMode, canReveal, manual, encounter, peek: view.peekFields, browseAll: view.browseAll })}`;
    }

    const theme = esc(UI.codexTheme || 'journal');
    const explanation = creaturePoolExplanation(state.enabled, state.poolSummary);
    const poolBanner = `<div class="aw-creature-pool-summary aw-creature-pool-summary--${theme}" data-aw-creature-pool-summary="1">${esc(explanation)}</div>`;
    const html = `<div class="aw-codex-list">${poolBanner}${listHtml}</div><div class="aw-codex-reader aw-codex-reader--${theme}">${detailHtml}</div>`;
    const filterKey = JSON.stringify([view.category, view.level, view.status, view.search, view.browseAll, chatRevision]);
    if (!domainChanged && shell.creatureBodyHtml === html && shell.creatureFilterKey === filterKey) return;
    const keepList = !domainChanged && shell.creatureFilterKey === filterKey;
    const keepReader = !domainChanged && shell.creatureSelected === view.selected;
    const listScroll = keepList ? bodyDiv.querySelector('.aw-codex-list')?.scrollTop : 0;
    const readerScroll = keepReader ? bodyDiv.querySelector('.aw-codex-reader')?.scrollTop : 0;
    shell.creatureBodyHtml = html;
    shell.creatureFilterKey = filterKey;
    shell.creatureSelected = view.selected;
    bodyDiv.innerHTML = html;
    if (listScroll) bodyDiv.querySelector('.aw-codex-list').scrollTop = listScroll;
    if (readerScroll) bodyDiv.querySelector('.aw-codex-reader').scrollTop = readerScroll;
    bodyDiv.querySelectorAll('[data-aw-creature-pick]').forEach(button => {
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const key = button.getAttribute('data-aw-creature-pick');
        view.selected = filtered.find(entry => pickKeys.get(entry) === key)?.codexId || '';
        renderCodexModal(true);
      };
    });
    if (selected) bindCreatureImage(bodyDiv, selected, UI.doc, selected.category, element => {
      if (!element) return;
      view.lightbox = { id: selected.codexId, chatRevision, element };
      revalidateCreatureCodexLightbox(opts.getCreatureState());
    });
    const resetEntry = bodyDiv.querySelector('[data-aw-creature-fragment-reset="entry"]');
    if (resetEntry) resetEntry.onclick = ev => {
      ev.stopPropagation();
      if (UI.creatureCodex.confirmDialog || resetEntry.disabled || resetEntry.hasAttribute?.('disabled')) return;
      updateFragments(() => {
        clearCreaturePeek();
        return canReset ? opts.resetCreatureFragments(selected.codexId) : undefined;
      }, '[data-aw-creature-fragment-reset="entry"]');
    };
    const titleMaskBtn = bodyDiv.querySelector('[data-aw-creature-title-mask]');
    if (titleMaskBtn && selected) {
      titleMaskBtn.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
        const focusTitle = () => bodyDiv.querySelector('[data-aw-creature-title-mask]')?.focus?.({ preventScroll: true });
        if (fragmentMode === 'story') {
          updateFragments(() => opts.toggleCreatureFragment(selected.codexId, '__title__')).then(() => {
            if (UI.codexOpen && UI.codexDomain === 'creature' && view.chatRevision === chatRevision) focusTitle();
          });
        } else {
          view.peekEntry = selected.codexId;
          if (view.peekFields.has('__title__')) view.peekFields.delete('__title__');
          else view.peekFields.add('__title__');
          renderCodexModal(true);
          focusTitle();
        }
      };
    }
    bodyDiv.querySelectorAll('[data-aw-creature-fragment]').forEach(button => {
      if (String(button.tagName || '').toLowerCase() !== 'button') return;
      button.onclick = ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog || (opts.getCreatureState()?.chatRevision || 0) !== chatRevision) return;
        const key = button.getAttribute('data-aw-creature-fragment');
        const focus = () => Array.from(bodyDiv.querySelectorAll('[data-aw-creature-fragment]'))
          .find(control => String(control.tagName || '').toLowerCase() === 'button' && control.getAttribute('data-aw-creature-fragment') === key)?.focus?.({ preventScroll: true });
        if (fragmentMode === 'story') {
          updateFragments(() => opts.toggleCreatureFragment(selected.codexId, key)).then(() => {
            if (UI.codexOpen && UI.codexDomain === 'creature' && view.chatRevision === chatRevision) focus();
          });
        } else {
          view.peekEntry = selected.codexId;
          if (view.peekFields.has(key)) view.peekFields.delete(key);
          else view.peekFields.add(key);
          renderCodexModal(true);
          focus();
        }
      };
    });
    const radarToggle = bodyDiv.querySelector('[data-aw-creature-radar-toggle]');
    if (radarToggle) radarToggle.onclick = () => {
      if (UI.creatureCodex.confirmDialog) return;
      view.radarOpen = !view.radarOpen;
      renderCodexModal(true);
      bodyDiv.querySelector('[data-aw-creature-radar-toggle]')?.focus?.({ preventScroll: true });
    };
    const poolButtons = bodyDiv.querySelectorAll('[data-aw-creature-pool]');
    poolButtons.forEach(button => {
      button.onclick = async ev => {
        ev.stopPropagation();
        if (UI.creatureCodex.confirmDialog) return;
        const choice = button.getAttribute('data-aw-creature-pool');
        poolButtons.forEach(control => { control.disabled = true; });
        try {
          if (choice === 'mute') await opts.toggleCreatureMuted(selected.codexId);
          else await opts.setCreaturePoolMode(selected.codexId, choice);
          renderCodexModal(true);
        } finally {
          poolButtons.forEach(control => { control.disabled = false; });
        }
      };
    });
  }

  function renderPhenologyCodex(shell, state) {
    const result = state || {};
    const gauges = result.slots || {};
    const entries = result.entries || [];
    const active = result.active || [];
    const slots = ['heat', 'cold', 'drought', 'mana', 'imbalance'];
    const labels = { heat: '炽暖', cold: '严寒', drought: '旱燥', mana: '魔力', imbalance: '失衡' };
    const selected = entries.find(entry => entry.id === UI.phenologySelectedId) || entries[0];
    const activeIds = new Set(selected?.requirements?.map(requirement => requirement.slot) || []);
    const slotColor = value => value >= 75 ? '#8d2f2f' : value >= 45 ? '#ad7134' : '#2f6f4e';
    shell.filtersDiv.style.display = 'none';
    shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">物候原型</span> <span class="aw-tag-pill">${active.length ? `已激活 ${active.length}` : '压力监测'}</span></div><button type="button" class="aw-close-btn" data-aw-cx="close">×</button>`;
    const list = entries.map(entry => {
      const progress = Math.round(Math.min(1, ...(entry.requirements || []).map(requirement => requirement.ratio)) * 100);
      return `<button type="button" class="aw-codex-item${entry === selected ? ' aw-codex-item--sel' : ''}" data-aw-phenology-pick="${esc(entry.id)}" aria-pressed="${entry === selected}">
        <span class="aw-phenology-item-label"><b>${esc(entry.name)}</b> <span class="aw-note-muted">[${esc(entry.category)}]</span></span>
        <span class="aw-tag-pill">${entry.active ? '已激活' : `蓄压 ${progress}%`}</span>
      </button>`;
    }).join('');
    const columns = slots.map(id => {
      const slot = gauges[id] || {};
      const value = Number(slot.value || 0);
      const marked = activeIds.has(id);
      const trend = slot.trend === 'rising' ? '↑' : slot.trend === 'falling' ? '↓' : '→';
      const requirement = selected?.requirements?.find(bound => bound.slot === id);
      const threshold = requirement?.min ?? requirement?.max ?? slot.threshold ?? 75;
      return `<div class="aw-phenology-column ${marked ? 'aw-phenology-column--focus' : ''}" data-aw-pressure-slot="${id}"><strong>${Math.round(value)}%</strong><div class="aw-phenology-track" data-aw-pressure-track="${id}" title="阈值 ${threshold}%"><i style="height:${value}%;background:${slotColor(value)}"></i><b style="bottom:${threshold}%"></b></div><span>${labels[id]}</span><small aria-label="趋势">${trend}</small></div>`;
    }).join('');
    const requirements = (selected?.requirements || []).map(requirement => {
      const threshold = requirement.min != null ? `≥${requirement.min}%` : `≤${requirement.max}%`;
      return `<div>${esc(labels[requirement.slot])} ${esc(threshold)} · ${requirement.met ? '已达成' : '未达成'}</div>`;
    }).join('');
    const detail = selected ? `<section class="aw-lore-sec aw-phenology-detail" data-aw-phenology-detail="1">
      <div class="aw-card-title">${esc(selected.name)}</div>
      <div class="aw-chip-row"><span class="aw-tag-pill">${esc(selected.category)}</span></div>
      <div class="aw-note-muted">原型占位，待接入实际 [物候] 世界书条目。</div>
      <div class="aw-lore-meta"><div class="aw-lore-lbl">蓄压达成条件</div>${requirements}</div>
      <div class="aw-lore-quote"><div class="aw-lore-lbl">感官表现</div><div>${esc(selected.summary)}</div></div>
    </section>` : '';
    const theme = esc(UI.codexTheme || 'journal');
    shell.bodyDiv.innerHTML = `<div class="aw-phenology-layout aw-phenology-layout--${theme}">
      <div class="aw-codex-list aw-phenology-list" data-aw-phenology-list="1">${list}</div>
      <div class="aw-codex-reader aw-phenology-reader aw-codex-reader--${theme}">
        <section class="aw-radar-panel aw-phenology-panel" data-aw-phenology-panel="1">
          <h3>◎ 物候蓄压监测台</h3><div class="aw-phenology-columns">${columns}</div>
          ${result.projection?.cue ? `<div class="aw-note-muted" data-aw-phenology-cue>${esc(result.projection.cue)}</div>` : ''}
        </section>
        ${detail}
      </div>
    </div>`;
    shell.bodyDiv.querySelectorAll('[data-aw-phenology-pick]').forEach(button => {
      button.onclick = () => { UI.phenologySelectedId = button.getAttribute('data-aw-phenology-pick'); renderCodexModal(true); };
    });
    shell.headDiv.querySelector('[data-aw-cx="close"]').onclick = ev => {
      ev.stopPropagation();
      UI.codexOpen = false;
      renderToolbar();
      renderCodexModal(false);
    };
  }

  function revalidateCreatureCodexLightbox(state, close = false) {
    const image = UI.creatureCodex.lightbox;
    if (!image) return;
    if (close || !state?.unlocked?.[image.id] || (state.chatRevision || 0) !== image.chatRevision) {
      if (image.element.getAttribute('data-aw-creature-lightbox') === image.id) {
        image.element.style.display = 'none';
        image.element.innerHTML = '';
        image.element.removeAttribute?.('data-aw-creature-lightbox');
      }
      UI.creatureCodex.lightbox = null;
    }
  }

  function renderCodexModal(forceRebuild) {
    const cm = UI.codexModal;
    const creatureState = opts.getCreatureState?.();
    revalidateCreatureCodexLightbox(creatureState);
    const snap = UI.snapshot;
    if (!cm) return;
    if (!UI.codexOpen || UI.codexDomain !== 'creature') {
      clearCreaturePeek();
      dismissCreatureFragmentConfirm();
    }
    if (!UI.codexOpen) {
      const shell = cm._awShell;
      if (shell?.domain === 'creature') {
        shell.bodyDiv.innerHTML = '';
        shell.creatureBodyHtml = null;
      }
      cm.style.display = 'none';
      return;
    }
    cm.style.display = 'flex';
    const shell = ensureCodexShell(cm, UI.doc);
    if (shell.tokenBarDiv) {
      const tokenInfo = computeCurrentTokenStats();
      const tokenSig = JSON.stringify([tokenInfo.tStats, tokenInfo.rMode, tokenInfo.pureChassis, tokenInfo.cBrief, tokenInfo.srBrief, tokenInfo.hasCreature, tokenInfo.creatureEnabled]);
      if (shell.tokenBarDiv._awTokenSig !== tokenSig) {
        shell.tokenBarDiv._awTokenSig = tokenSig;
        const curDetails = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        const isOpen = curDetails ? Boolean(curDetails.open) : Boolean(UI.codexTokenDetailsOpen);
        UI.codexTokenDetailsOpen = isOpen;
        shell.tokenBarDiv.innerHTML = buildCollapsibleTokenStatsHtml(tokenInfo, isOpen, 'data-aw-codex-token-stats="1"');
        const nextDetails = shell.tokenBarDiv.querySelector('[data-aw-codex-token-stats]');
        if (nextDetails) nextDetails.ontoggle = () => { UI.codexTokenDetailsOpen = Boolean(nextDetails.open); };
      }
    }
    const domainChanged = shell.domain !== UI.codexDomain;
    if (domainChanged) {
      if (shell.domain === 'creature') {
        shell.bodyDiv.innerHTML = '';
        shell.creatureBodyHtml = null;
      }
      shell.domain = UI.codexDomain;
      cm.setAttribute('data-aw-codex-domain', shell.domain);
      cm._awKey = null;
      shell.headDiv._awKey = null;
      shell.filterBtnsSpan._awKey = null;
      UI._lastCxFilterSig = null;
      shell.domainTabs.querySelectorAll('[data-aw-cx-domain]').forEach(button => {
        const active = button.getAttribute('data-aw-cx-domain') === shell.domain;
        button.className = `aw-chip${active ? ' aw-chip--on' : ''}`;
        button.setAttribute('aria-pressed', String(active));
      });
    }
    if (UI.codexDomain === 'creature') {
      renderCreatureCodex(shell, creatureState || {}, domainChanged);
      return;
    }
    if (UI.codexDomain === 'phenology') {
      renderPhenologyCodex(shell, typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
      return;
    }
    shell.searchInp.setAttribute('placeholder', '搜天象/关键词…');

    const isDev = isDevEditionAvailable();
    if (!isDev) {
      UI.codexDevOpen = false;
      UI.codexCovenantOpen = false;
    }
    const cat = typeof opts.getCatalog === 'function' ? opts.getCatalog() : null;
    const entries = (cat && Array.isArray(cat.enabled)) ? cat.enabled : [];
    const codex = (typeof opts.getCodex === 'function' ? opts.getCodex() : null) || { unlocked: {} };
    const unlocked = codex.unlocked || {};
    const blacklistArr = typeof opts.getBlacklist === 'function' ? (opts.getBlacklist() || []) : [];
    const blacklistSet = new Set(blacklistArr);
    const mutedArr = typeof opts.getMutedPool === 'function' ? (opts.getMutedPool() || []) : [];
    const mutedSet = new Set(mutedArr);
    const pinsAll = (typeof opts.getChasePins === 'function' ? opts.getChasePins() : null) || { items: [] };
    const chasedArr = Array.from(new Set((pinsAll.items || []).map(it => it && it.name).filter(Boolean)));
    const chasedSet = new Set(chasedArr);
    const poolPolicy = readUiPoolPolicy();
    const curReg = snap && snap.currentRegion;
    const candMap = {};
    ((curReg && curReg.candidates) || []).forEach(c => { candMap[c.name] = c; });

    const stateKey = `${entries.length}|${Object.keys(unlocked).length}|${blacklistArr.join(',')}|${mutedArr.join(',')}|${chasedArr.join(',')}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}|${curReg ? curReg.id : ''}|${((curReg && curReg.candidates) || []).length}|${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}|${UI.codexSelectedName}|${UI.codexRadarExpanded}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${UI.codexDevOpen}|${UI.codexCovenantOpen}|${UI.iconMode}`;
    if (!forceRebuild && cm._awKey === stateKey) return;
    cm._awKey = stateKey;

    if (!shell.isComposing() && shell.searchInp.value !== (UI.codexSearch || '')) {
      shell.searchInp.value = UI.codexSearch || '';
    }
    shell.filtersDiv.style.display = (UI.codexDevOpen || UI.codexCovenantOpen) ? 'none' : 'flex';

    const searchLow = String(UI.codexSearch || '').trim().toLowerCase();
    const totalCount = entries.length;
    const unlockedCount = entries.filter(e => Boolean(unlocked[e.name])).length;
    const senseCount = entries.filter(e => Boolean(candMap[e.name])).length;

    const filtered = entries.filter(e => {
      if (UI.codexFilterTier !== 'all' && e.tier !== UI.codexFilterTier) return false;
      const isUnl = Boolean(unlocked[e.name]);
      const cand = candMap[e.name];
      if (UI.codexFilterStatus === 'unlocked' && !isUnl) return false;
      if (UI.codexFilterStatus === 'here' && !cand) return false;
      if (UI.codexFilterStatus === 'chased' && !chasedSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'blacklisted' && !blacklistSet.has(e.name)) return false;
      if (UI.codexFilterStatus === 'muted' && !mutedSet.has(e.name)) return false;
      if (searchLow) {
        const revealed = isUnl || Boolean(cand) || UI.codexBrowseAll;
        const hay = revealed ? `${e.name} ${e.summary} ${e.content}`.toLowerCase() : `${TIER_NAMES[e.tier] || ''} ${(e.regionIds || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchLow)) return false;
      }
      return true;
    });

    // Sort: current-region high prob -> current-region eligible -> unlocked -> others
    filtered.sort((a, b) => {
      const ca = candMap[a.name] ? candMap[a.name].probPct : -1;
      const cb = candMap[b.name] ? candMap[b.name].probPct : -1;
      if (cb !== ca) return cb - ca;
      const ua = unlocked[a.name] ? 1 : 0;
      const ub = unlocked[b.name] ? 1 : 0;
      if (ub !== ua) return ub - ua;
      return a.name.localeCompare(b.name, 'zh');
    });

    let selected = filtered.find(e => e.name === UI.codexSelectedName) || entries.find(e => e.name === UI.codexSelectedName) || filtered[0] || null;
    if (selected && !UI.codexSelectedName) UI.codexSelectedName = selected.name;

    // 1. Update Minimalist Header (emoji-free, collapsible 样式 ▾ menu, 2-char 隐藏/全览 toggle)
    const inStudio = UI.codexDevOpen || UI.codexCovenantOpen;
    const headKey = `${unlockedCount}|${totalCount}|${senseCount}|${UI.codexBrowseAll}|${UI.codexTheme}|${UI.codexStyleMenuOpen}|${inStudio}|${isDev}`;
    if (shell.headDiv._awKey !== headKey) {
      shell.headDiv._awKey = headKey;
      const themeChips = CODEX_THEMES.map(([tid, lbl]) =>
        `<button type="button" class="aw-chip ${UI.codexTheme === tid ? 'aw-chip--on' : ''}" data-aw-cx="theme-${tid}">${lbl}</button>`
      ).join('');
      const styleMenuHtml = `<div class="aw-codex-pop-wrap">
          <button type="button" class="aw-chip ${UI.codexStyleMenuOpen ? 'aw-chip--on' : ''}" data-aw-cx="toggle-style-menu" title="切换图鉴排版风格">样式 ▾</button>
          ${UI.codexStyleMenuOpen ? `<div class="aw-codex-pop-menu" data-aw-cx-style-menu="1">${themeChips}</div>` : ''}
        </div>`;
      const devBtn = isDev
        ? `<button type="button" class="aw-chip ${inStudio ? 'aw-chip--on' : ''}" data-aw-cx="toggle-dev" title="天象创作台：人工书写自定义天象并写入世界书">${inStudio ? '返回图鉴' : '天象创作台'}</button>`
        : '';

      shell.headDiv.innerHTML = `<div class="aw-card-title">阿斯塔利亚 · 世界 Demo <span class="aw-note-muted">天象图鉴</span> <span class="aw-note-muted" style="font-size:10px;font-weight:500">原案·蛋黄鸟派</span> <span class="aw-tag-pill">已收录 ${unlockedCount}/${totalCount}</span>${senseCount ? `<span class="aw-tag-pill">本区 ${senseCount}</span>` : ''}</div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${devBtn}
          ${styleMenuHtml}
          <button type="button" class="aw-chip ${UI.codexBrowseAll ? 'aw-chip--on' : ''}" data-aw-cx="toggle-all" title="隐藏：保留未遇见天象剪影；全览：直接查阅全部已启用天象">${UI.codexBrowseAll ? '全览' : '隐藏'}</button>
          <button type="button" class="aw-close-btn" data-aw-cx="close">×</button>
        </div>`;

      const closeCx = shell.headDiv.querySelector('[data-aw-cx="close"]');
      if (closeCx) {
        closeCx.onclick = ev => {
          ev.stopPropagation();
          UI.codexOpen = false;
          UI.codexStyleMenuOpen = false;
          UI.codexTierMenuOpen = false;
          UI.codexPrefMenuOpen = false;
          renderToolbar();
          renderCodexModal(false);
        };
      }
      const togStyle = shell.headDiv.querySelector('[data-aw-cx="toggle-style-menu"]');
      if (togStyle) {
        togStyle.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = !UI.codexStyleMenuOpen;
          renderCodexModal(true);
        };
      }
      const togAll = shell.headDiv.querySelector('[data-aw-cx="toggle-all"]');
      if (togAll) {
        togAll.onclick = ev => {
          ev.stopPropagation();
          UI.codexBrowseAll = !UI.codexBrowseAll;
          UI.codexDevOpen = false;
          UI.codexCovenantOpen = false;
          renderCodexModal(true);
        };
      }
      const togDev = shell.headDiv.querySelector('[data-aw-cx="toggle-dev"]');
      if (togDev) {
        togDev.onclick = ev => {
          ev.stopPropagation();
          UI.codexStyleMenuOpen = false;
          if (UI.codexDevOpen || UI.codexCovenantOpen) {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = false;
          } else if (isPlayerEdition() && !UI.covenantSigned) {
            UI._covChecks = (COVENANT_CLAUSES || []).map(() => false);
            UI.codexCovenantOpen = true;
          } else {
            UI.codexDevOpen = true;
          }
          renderCodexModal(true);
        };
      }
      shell.headDiv.querySelectorAll('[data-aw-cx^="theme-"]').forEach(tb => {
        tb.onclick = ev => {
          ev.stopPropagation();
          const tid = tb.getAttribute('data-aw-cx').slice(6);
          if (tid) {
            UI.codexTheme = tid;
            UI.codexStyleMenuOpen = false;
            savePrefs();
            renderCodexModal(true);
          }
        };
      });
    }

    if (UI.codexCovenantOpen && isDev) {
      renderCovenantScrollPane(shell);
      return;
    }

    if (UI.codexDevOpen && isDev) {
      renderDevStudioPane(shell);
      return;
    }

    shell.bodyDiv.setAttribute('class', 'aw-codex-body');

    // 2. Update Minimalist 2-Char Filter Chips + Collapsible 层级 ▾ & 偏好 ▾ Drawers
    const filterKey = `${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexTierMenuOpen}|${UI.codexPrefMenuOpen}|${blacklistArr.length}|${mutedArr.length}|${chasedArr.length}|${poolPolicy.unlockedMode}|${poolPolicy.hideSeenOnMap}`;
    if (shell.filterBtnsSpan._awKey !== filterKey) {
      shell.filterBtnsSpan._awKey = filterKey;
      let fHtml = '';
      const cntTag = n => (n > 0 ? `<sup class="aw-cx-cnt">${n}</sup>` : '');
      [
        ['all', '全部', 0],
        ['here', '本区', 0],
        ['unlocked', '已录', 0],
        ['chased', '增权', chasedArr.length],
        ['blacklisted', '降权', blacklistArr.length],
        ['muted', '暂退', mutedArr.length]
      ].forEach(([id, lbl, cnt]) => {
        fHtml += `<button type="button" class="aw-chip ${UI.codexFilterStatus === id ? 'aw-chip--on' : ''}" data-aw-cx-st="${id}">${lbl}${cntTag(cnt)}</button>`;
      });

      const activeTierShort = UI.codexFilterTier !== 'all' ? (TIER_SHORT[UI.codexFilterTier] || '') : '';
      const tierBtnLbl = activeTierShort ? `层级:${activeTierShort} ▾` : '层级 ▾';
      fHtml += `<button type="button" class="aw-chip ${(UI.codexFilterTier !== 'all' || UI.codexTierMenuOpen) ? 'aw-chip--on' : ''}" data-aw-cx-menu="tier" title="按天象层级筛选">${esc(tierBtnLbl)}</button>`;

      const um = poolPolicy.unlockedMode;
      const hasPrefActive = um !== 'normal' || Boolean(poolPolicy.hideSeenOnMap);
      fHtml += `<button type="button" class="aw-chip ${(hasPrefActive || UI.codexPrefMenuOpen) ? 'aw-chip--on' : ''}" data-aw-cx-menu="pref" title="展开随机池避让与预报显隐偏好">偏好 ▾</button>`;

      if (UI.codexTierMenuOpen) {
        fHtml += '<div class="aw-codex-subdrawer" data-aw-cx-drawer="tier">';
        [['all', '全部'], ['region', '大区'], ['celestial', '星穹'], ['micro', '微观'], ['mana', '魔力'], ['grace', '神恩'], ['sovereign', '尊位'], ['disaster', '灾厄']].forEach(([id, lbl]) => {
          fHtml += `<button type="button" class="aw-chip ${UI.codexFilterTier === id ? 'aw-chip--on' : ''}" data-aw-cx-tr="${id}">${lbl}</button>`;
        });
        fHtml += '</div>';
      }

      if (UI.codexPrefMenuOpen) {
        fHtml += '<div class="aw-codex-subdrawer" data-aw-cx-drawer="pref">';
        if (typeof opts.setPoolPolicy === 'function') {
          const nextUm = um === 'normal' ? 'downweight' : (um === 'downweight' ? 'mute' : 'normal');
          const umLabel = um === 'mute' ? '已录池:暂退' : (um === 'downweight' ? '已录池:降权4%' : '已录池:常态');
          fHtml += `<button type="button" class="aw-chip ${um !== 'normal' ? 'aw-chip--on' : ''}" data-aw-cx-unlmode="${nextUm}" title="点击切换已收录天象的随机池策略（常态 → 降权4% → 暂退）">${umLabel}</button>`;
          fHtml += `<button type="button" class="aw-chip ${poolPolicy.hideSeenOnMap ? 'aw-chip--on' : ''}" data-aw-cx-hideseen="1" title="开启后地图大区气泡不再显示已收录的非灾厄天象">${poolPolicy.hideSeenOnMap ? '预报隐已录:开' : '预报隐已录:关'}</button>`;
        }
        if ((blacklistArr.length > 0 || mutedArr.length > 0) && (typeof opts.clearBlacklist === 'function' || typeof opts.clearMutedPool === 'function')) {
          fHtml += '<button type="button" class="aw-chip" data-aw-cx-unblockall="1" title="恢复所有降权/暂退天象的正常随机权重">恢复权重</button>';
        }
        fHtml += '</div>';
      }

      shell.filterBtnsSpan.innerHTML = fHtml;

      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-st]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterStatus = b.getAttribute('data-aw-cx-st') || 'all';
          renderCodexModal(true);
        };
      });
      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-menu]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          const m = b.getAttribute('data-aw-cx-menu');
          if (m === 'tier') {
            UI.codexTierMenuOpen = !UI.codexTierMenuOpen;
            if (UI.codexTierMenuOpen) UI.codexPrefMenuOpen = false;
          } else if (m === 'pref') {
            UI.codexPrefMenuOpen = !UI.codexPrefMenuOpen;
            if (UI.codexPrefMenuOpen) UI.codexTierMenuOpen = false;
          }
          renderCodexModal(true);
        };
      });
      const unblockAllBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unblockall]');
      if (unblockAllBtn) {
        unblockAllBtn.onclick = ev => {
          ev.stopPropagation();
          Promise.all([
            typeof opts.clearBlacklist === 'function' ? Promise.resolve(opts.clearBlacklist()) : Promise.resolve(),
            typeof opts.clearMutedPool === 'function' ? Promise.resolve(opts.clearMutedPool()) : Promise.resolve()
          ]).then(() => { renderCodexModal(true); });
        };
      }
      const cxUnlBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-unlmode]');
      if (cxUnlBtn && typeof opts.setPoolPolicy === 'function') {
        cxUnlBtn.onclick = ev => {
          ev.stopPropagation();
          const nextMode = cxUnlBtn.getAttribute('data-aw-cx-unlmode') || 'normal';
          Promise.resolve(opts.setPoolPolicy({ unlockedMode: nextMode })).then(() => { renderCodexModal(true); });
        };
      }
      const cxHideBtn = shell.filterBtnsSpan.querySelector('[data-aw-cx-hideseen]');
      if (cxHideBtn && typeof opts.setPoolPolicy === 'function') {
        cxHideBtn.onclick = ev => {
          ev.stopPropagation();
          Promise.resolve(opts.setPoolPolicy({ hideSeenOnMap: !poolPolicy.hideSeenOnMap })).then(() => { renderCodexModal(true); });
        };
      }
      shell.filterBtnsSpan.querySelectorAll('[data-aw-cx-tr]').forEach(b => {
        b.onclick = ev => {
          ev.stopPropagation();
          UI.codexFilterTier = b.getAttribute('data-aw-cx-tr') || 'all';
          UI.codexTierMenuOpen = false;
          renderCodexModal(true);
        };
      });
    }

    const prevListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    const prevListScroll = prevListEl ? (prevListEl.scrollTop || 0) : 0;
    const curFilterSig = `${UI.codexBrowseAll}|${UI.codexFilterStatus}|${UI.codexFilterTier}|${UI.codexSearch}`;
    const shouldKeepListScroll = UI._lastCxFilterSig === curFilterSig;
    UI._lastCxFilterSig = curFilterSig;

    // 3. Update Body List + Formatted Pokedex Reader
    let bHtml = '<div class="aw-codex-list">';
    if (!filtered.length) {
      bHtml += '<div class="aw-note-muted" style="padding:12px">当前筛选条件下暂无天象条目（未启用/灰灯条目会自动隐去）。</div>';
    } else {
      filtered.forEach(e => {
        const unl = unlocked[e.name];
        const cand = candMap[e.name];
        const isBlk = blacklistSet.has(e.name);
        const isMuted = mutedSet.has(e.name);
        const isChased = chasedSet.has(e.name);
        const revealed = Boolean(unl || cand || UI.codexBrowseAll);
        const isSel = selected && selected.name === e.name;
        const itemCls = 'aw-codex-item' +
          (isSel ? ' aw-codex-item--sel' : '') +
          (cand ? (cand.isHighProb ? ' aw-codex-item--high' : ' aw-codex-item--ok') : '') +
          (!revealed ? ' aw-codex-item--locked' : '');

        const statusBadge = isMuted
          ? '<span class="aw-tag-pill" style="opacity:0.78">暂退池</span>'
          : (isBlk
            ? '<span class="aw-tag-pill" style="opacity:0.78">降权</span>'
            : (isChased
              ? '<span class="aw-tag-pill" style="border-color:rgba(217,119,6,0.55)">增权</span>'
              : (unl
                ? '<span class="aw-tag-pill">已收录</span>'
                : (cand ? `<span class="${cand.isHighProb ? 'aw-cand-pill aw-cand-pill--high' : 'aw-cand-pill'}">${cand.isHighProb ? '高概率' : '可遇'} ${cand.probPct}%</span>` : '<span class="aw-note-muted">未遇见</span>'))));
        const displayName = revealed ? e.name : `??? · 未知${TIER_NAMES[e.tier] || '天象'}`;
        bHtml += `<button type="button" class="${itemCls}" data-aw-cx-pick="${esc(e.name)}">${renderWeatherIcon(revealed ? e.iconKey : 'cloudy', UI.iconMode, 15)}<span style="flex:1;min-width:0"><b>${esc(displayName)}</b> <span class="aw-note-muted">[${esc(TIER_NAMES[e.tier] || e.tier)}]</span></span>${statusBadge}</button>`;
      });
    }
    bHtml += `</div><div class="aw-codex-reader aw-codex-reader--${esc(UI.codexTheme || 'journal')}">`;

    if (!selected) {
      bHtml += '<div class="aw-note-muted">点击左侧条目查看风物纪要与触发线索。</div>';
    } else {
      const unl = unlocked[selected.name];
      const cand = candMap[selected.name];
      const isBlkSel = blacklistSet.has(selected.name);
      const isMutedSel = mutedSet.has(selected.name);
      const isChasedSel = chasedSet.has(selected.name);
      const revealed = Boolean(unl || cand || UI.codexBrowseAll);
      const regNames = (selected.regionIds || []).map(id => (REGION_BY_ID[id] && REGION_BY_ID[id].shortName) || id);
      const regionHint = regNames.length >= 13 ? '全大陆广域' : (regNames.slice(0, 5).join('、') + (regNames.length > 5 ? ' 等地' : '') || '待探索');
      const monthHint = selected.months && selected.months.length ? `${selected.months.join('/')}月` : '全年皆可';

      const isDisasterEntry = selected.tier === 'disaster';
      const canWeightCtrl = !isDisasterEntry && (typeof opts.toggleChasePin === 'function' || typeof opts.toggleBlacklist === 'function' || typeof opts.toggleMutedPool === 'function');
      const isNormSel = !isChasedSel && !isBlkSel && !isMutedSel;
      const weightGroupHtml = canWeightCtrl
        ? `<span class="aw-weight-seg" data-aw-weight-ctrl="1">` +
            (typeof opts.toggleBlacklist === 'function' ? `<button type="button" class="aw-seg-btn ${isBlkSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-blk="${esc(selected.name)}" title="压低随机权重至极低频（约 4%）">降权</button>` : '') +
            `<button type="button" class="aw-seg-btn ${isNormSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-norm="${esc(selected.name)}" title="恢复默认随机权重与随机池状态">常态</button>` +
            (typeof opts.toggleChasePin === 'function' ? `<button type="button" class="aw-seg-btn ${isChasedSel ? 'aw-seg-btn--on' : ''}" data-aw-cx-chase="${esc(selected.name)}" title="提高此天象随机权重（4倍权重）">增权</button>` : '') +
            (typeof opts.toggleMutedPool === 'function' ? `<span class="aw-seg-div"></span><button type="button" class="aw-seg-btn ${isMutedSel ? 'aw-seg-btn--mute-on' : ''}" data-aw-cx-mute="${esc(selected.name)}" title="暂时退出随机池（图鉴仍完整保留）">${isMutedSel ? '已退' : '暂退'}</button>` : '') +
          `</span>`
        : '';

      const radar = evaluateEntryRadar(selected, snap, { isBlacklisted: isBlkSel });
      let radarHtml = '';
      if (radar) {
        const axList = [radar.axes.temp, radar.axes.moist, radar.axes.magic];
        const compactProb = radar.probPct > 0 ? `概率 ${radar.probPct}%` : '暂未就绪 (0%)';
        radarHtml += `<button type="button" class="aw-radar-toggle" data-aw-cx-radartog="1" title="点击展开/收起实时三维天气运算与概率提升建议">
          <span><b>◎ 天象雷达</b> · ${esc(radar.regionName)} · ${esc(compactProb)} · 三维契合 ${radar.syncPct}%</span>
          <span class="aw-note-muted">${UI.codexRadarExpanded ? '收起雷达 ▾' : '展开三维演算 ▸'}</span>
        </button>`;
        if (UI.codexRadarExpanded) {
          // Precision 3-axis equilateral radar SVG (top: 寒暑, bottom-right: 水汽, bottom-left: 魔力)
          const cx = 62; const cy = 62; const R = 42;
          const angs = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
          const ptAt = (idx, ratio) => {
            const rr = R * Math.max(0.08, Math.min(1, ratio));
            return `${(cx + Math.cos(angs[idx]) * rr).toFixed(1)},${(cy + Math.sin(angs[idx]) * rr).toFixed(1)}`;
          };
          const rings = [0.25, 0.5, 0.75, 1].map(k =>
            `<polygon points="${angs.map((_, i) => ptAt(i, k)).join(' ')}" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-dasharray="${k < 1 ? '2,2' : ''}" stroke-width="1"/>`
          ).join('');
          const axisLines = angs.map((_, i) =>
            `<line x1="${cx}" y1="${cy}" x2="${ptAt(i, 1).split(',')[0]}" y2="${ptAt(i, 1).split(',')[1]}" stroke="currentColor" stroke-opacity="0.22" stroke-width="1"/>`
          ).join('');
          const curPoly = `<polygon points="${axList.map((a, i) => ptAt(i, (a.current || 0) / 100)).join(' ')}" fill="var(--theme-primary-bg, #8b3a2b)" fill-opacity="0.22" stroke="var(--theme-primary-bg, #8b3a2b)" stroke-width="1.6"/>`;
          const tgtPoly = `<polygon points="${axList.map((a, i) => ptAt(i, ((a.min + a.max) / 2) / 100)).join(' ')}" fill="none" stroke="#2f6f4e" stroke-dasharray="3,2" stroke-width="1.2"/>`;
          const curDots = axList.map((a, i) => {
            const [px, py] = ptAt(i, (a.current || 0) / 100).split(',');
            return `<circle cx="${px}" cy="${py}" r="2.7" fill="${a.ok ? '#2f6f4e' : '#b45309'}"/>`;
          }).join('');
          const radarSvg = `<svg viewBox="0 0 124 124" width="120" height="120" style="display:block;color:var(--theme-text-primary,#2b2015)">
            ${rings}${axisLines}${tgtPoly}${curPoly}${curDots}
            <text x="62" y="13" text-anchor="middle" font-size="9" fill="currentColor">寒暑 ${radar.axes.temp.current}</text>
            <text x="108" y="96" text-anchor="middle" font-size="9" fill="currentColor">水汽 ${radar.axes.moist.current}</text>
            <text x="16" y="96" text-anchor="middle" font-size="9" fill="currentColor">魔力 ${radar.axes.magic.current}</text>
          </svg>`;

          const axRows = axList.map(a =>
            `<div class="aw-radar-ax">
              <span>${esc(a.label)}</span>
              <div class="aw-axis-track"><div class="aw-axis-fill" style="width:${a.current}%;background:${a.ok ? '#2f6f4e' : '#b45309'}"></div></div>
              <span class="aw-note-muted">${a.current} / ${esc(a.targetText)} ${a.ok ? '✓' : '△'}</span>
            </div>`
          ).join('');
          const gatePills = radar.gates.map(g =>
            `<span class="aw-lore-chip" style="opacity:${g.ok ? '1' : '0.55'}">${g.ok ? '✓' : '✕'} ${esc(g.label)}</span>`
          ).join('');
          const tipsHtml = radar.tips.map(tp => `<li>${esc(tp)}</li>`).join('');
          const formulaTxt = radar.inCandidatePool
            ? `P ≈ 池门控 × (权重 ${radar.weight} / 池总权 ${radar.totalWeight}) = ${radar.probPct}%（并发 ${radar.poolCount} 项）`
            : `P = 0%（实时天象：${radar.baseLabel} · 需先满足下方绿灯门槛与三维区间）`;

          radarHtml += `<div class="aw-radar-panel aw-radar-panel--${esc(UI.codexTheme || 'journal')}" data-aw-cx-radarpanel="1">
            <div class="aw-radar-formula">${esc(formulaTxt)}</div>
            <div class="aw-radar-grid">
              <div style="display:flex;flex-direction:column;align-items:center;gap:2px">${radarSvg}<span class="aw-note-muted" style="font-size:9.5px">实线=当前 · 虚线=目标中值</span></div>
              <div style="display:flex;flex-direction:column;gap:5px">
                <div>${gatePills}</div>
                ${axRows}
              </div>
            </div>
            <div style="border-top:1px dashed color-mix(in srgb, var(--theme-card-border, #8b7355) 35%, transparent);padding-top:5px">
              <div class="aw-lore-lbl" style="margin-bottom:2px">如何提高触发概率</div>
              <ul class="aw-radar-tips">${tipsHtml}</ul>
            </div>
          </div>`;
        }
      }

      if (!revealed) {
        bHtml += `<div class="aw-card-title">${renderWeatherIcon('cloudy', UI.iconMode, 18)}<span>??? · 未知${esc(TIER_NAMES[selected.tier] || '天象')}</span><span style="margin-left:auto">${weightGroupHtml}</span></div>`;
        bHtml += radarHtml;
        bHtml += `<div class="aw-lore-meta">
          <div><span class="aw-lore-chip">出没大区</span><span>${esc(regionHint)}</span></div>
          <div><span class="aw-lore-chip">时令窗口</span><span>${esc(monthHint)}</span></div>
        </div>`;
        bHtml += '<div class="aw-lore-hook"><div class="aw-lore-lbl">探索提示</div><div class="aw-lore-txt">在对应地带满足气象与时令条件、或身处高概率感应区即可自然点亮并收录本条目；也可点右上「隐藏」切至「全览」直接查阅。</div></div>';
      } else {
        bHtml += `<div class="aw-card-title">${renderWeatherIcon(selected.iconKey, UI.iconMode, 18)}<span>${esc(selected.name)}</span><span class="aw-tag-pill">${esc(TIER_NAMES[selected.tier] || selected.tier)}</span><span style="margin-left:auto;display:inline-flex;gap:5px;flex-wrap:wrap">${weightGroupHtml}</span></div>`;
        if (unl) {
          bHtml += `<div class="aw-note-muted" style="margin-top:4px">★ 首次收录：${esc(unl.firstAt || '本存档')} · ${esc(unl.region || '阿斯塔利亚')}</div>`;
        } else if (cand) {
          bHtml += `<div class="aw-special-box" style="margin-top:6px"><b>${cand.isHighProb ? '◎ 高概率感应就绪' : '◌ 当前地区可触发'}</b>：此刻在「${esc(curReg.shortName)}」的数学触发概率约为 <b>${cand.probPct}%</b>${cand.isChased ? '（✦ 含你的主动寻象共鸣加成）' : ''}。</div>`;
        }
        bHtml += radarHtml;
        bHtml += `<div class="aw-note-muted" style="margin-top:6px">收录范围：${esc(regionHint)} ｜ 时令窗口：${esc(monthHint)}</div>`;
        if (selected.imageUrl) {
          bHtml += `<div class="aw-codex-img-wrap" data-aw-cx-img-wrap="1" title="点击查看大图"><img class="aw-codex-img" src="${esc(selected.imageUrl)}" alt="${esc(selected.name)}" loading="lazy" data-aw-cx-img="1"></div>`;
        }
        bHtml += formatLoreSections(selected.content, selected.name, selected.summary, UI.codexTheme);
      }
    }
    bHtml += '</div>';

    shell.bodyDiv.innerHTML = bHtml;
    const nextListEl = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-codex-list') : null;
    if (nextListEl && shouldKeepListScroll && prevListScroll > 0) {
      nextListEl.scrollTop = prevListScroll;
    }
    const chaseBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-chase]') : null;
    if (chaseBtn && typeof opts.toggleChasePin === 'function') {
      chaseBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = chaseBtn.getAttribute('data-aw-cx-chase') || '';
        if (nm) Promise.resolve(opts.toggleChasePin(nm, '__all__')).then(() => { renderCodexModal(true); });
      };
    }
    const blkBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-blk]') : null;
    if (blkBtn && typeof opts.toggleBlacklist === 'function') {
      blkBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = blkBtn.getAttribute('data-aw-cx-blk') || '';
        if (!nm) return;
        const tasks = [Promise.resolve(opts.toggleBlacklist(nm))];
        if (selected && chasedSet.has(nm) && !blacklistSet.has(nm) && typeof opts.toggleChasePin === 'function') {
          tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        }
        Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const normBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-norm]') : null;
    if (normBtn) {
      normBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = normBtn.getAttribute('data-aw-cx-norm') || '';
        if (!nm) return;
        const tasks = [];
        if (chasedSet.has(nm) && typeof opts.toggleChasePin === 'function') tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        if (blacklistSet.has(nm) && typeof opts.toggleBlacklist === 'function') tasks.push(Promise.resolve(opts.toggleBlacklist(nm)));
        if (mutedSet.has(nm) && typeof opts.toggleMutedPool === 'function') tasks.push(Promise.resolve(opts.toggleMutedPool(nm)));
        if (tasks.length) Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const muteBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-mute]') : null;
    if (muteBtn && typeof opts.toggleMutedPool === 'function') {
      muteBtn.onclick = ev => {
        ev.stopPropagation();
        const nm = muteBtn.getAttribute('data-aw-cx-mute') || '';
        if (!nm) return;
        const tasks = [Promise.resolve(opts.toggleMutedPool(nm))];
        if (selected && chasedSet.has(nm) && !mutedSet.has(nm) && typeof opts.toggleChasePin === 'function') {
          tasks.push(Promise.resolve(opts.toggleChasePin(nm, '__all__')));
        }
        Promise.all(tasks).then(() => { renderCodexModal(true); });
      };
    }
    const radarTogBtn = shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('[data-aw-cx-radartog]') : null;
    if (radarTogBtn) {
      radarTogBtn.onclick = ev => {
        ev.stopPropagation();
        UI.codexRadarExpanded = !UI.codexRadarExpanded;
        renderCodexModal(true);
      };
    }
    const cxImg = shell.bodyDiv.querySelector('[data-aw-cx-img]');
    const cxImgWrap = shell.bodyDiv.querySelector('[data-aw-cx-img-wrap]');
    if (cxImg) {
      cxImg.onerror = () => {
        if (cxImgWrap && typeof cxImgWrap.remove === 'function') cxImgWrap.remove();
        else if (cxImgWrap && cxImgWrap.style) cxImgWrap.style.display = 'none';
      };
    }
    if (cxImgWrap && selected && selected.imageUrl) {
      cxImgWrap.onclick = ev => {
        ev.stopPropagation();
        openImageLightbox(UI.doc, selected.imageUrl, selected.name, TIER_NAMES[selected.tier] || selected.tier);
      };
    }
    shell.bodyDiv.querySelectorAll('[data-aw-cx-pick]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        UI.codexSelectedName = b.getAttribute('data-aw-cx-pick') || '';
        renderCodexModal(true);
      };
    });
  }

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

  function renderSubRegionPop(forceRebuild) {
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
          ? `<div class="aw-subreg-bars">
              <span class="aw-subreg-bar-item"><span>寒暑 ${esc(sr.tempLabel || tVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--temp" style="width:${tVal}%"></span></span></span>
              <span class="aw-subreg-bar-item"><span>水汽 ${esc(sr.moistLabel || mVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--moist" style="width:${mVal}%"></span></span></span>
              <span class="aw-subreg-bar-item"><span>魔力 ${esc(sr.magicLabel || aVal)}</span><span class="aw-subreg-bar-track"><span class="aw-subreg-bar-fill aw-subreg-bar-fill--magic" style="width:${aVal}%"></span></span></span>
            </div>`
          : `<div class="aw-subreg-bars"><span>${esc([sr.tempLabel, sr.moistLabel].filter(Boolean).join(' · ') || '常态气象')}</span></div>`;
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
    bindWindowScaleGrip(pop, 'subreg');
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

  const layoutTargets = {
    toolbar: ['toolbar', '工具栏'], astro: ['astroBar', '星穹 / 共鸣'], detail: ['detailCard', '地区详情'],
    subreg: ['subRegPop', '子区'], settings: ['settingsPop', '调节'], modules: ['modulesPop', '总控']
  };

  function clampUnit(value) {
    return Math.max(0, Math.min(1, value));
  }

  function editingTarget(key) {
    return UI.hudEditMode && UI.hudEditTarget === key;
  }

  function localRect(el, anchor) {
    const rect = el.getBoundingClientRect();
    const parent = anchor.getBoundingClientRect();
    const xScale = parent.width / anchor.offsetWidth || 1;
    const yScale = parent.height / anchor.offsetHeight || 1;
    return {
      x: (rect.left - parent.left) / xScale - (anchor.clientLeft || 0),
      y: (rect.top - parent.top) / yScale - (anchor.clientTop || 0),
      w: rect.width / xScale, h: rect.height / yScale, xScale, yScale
    };
  }

  function applyHudLayout() {
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor || !anchor.getBoundingClientRect) return;
    for (const key of ['toolbar', 'astro', 'detail']) {
      const el = UI[layoutTargets[key][0]];
      if (!el) continue;
      const pos = UI.hudPos[key];
      const moved = pos && Number.isFinite(pos.x);
      const preferredScale = pos && pos.scale || 1;
      let scale = preferredScale;
      if (preferredScale > 1 && el.offsetWidth && el.offsetHeight && anchor.clientWidth && anchor.clientHeight) {
        scale = Math.min(preferredScale, Math.max(1, Math.min(
          (anchor.clientWidth - 20) / el.offsetWidth, (anchor.clientHeight - 20) / el.offsetHeight
        )));
      }
      el.style.transform = scale === 1 ? '' : `scale(${scale})`;
      el.style.transformOrigin = moved ? 'top left' : key === 'astro' ? 'bottom left' : 'top right';
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
      if (key !== 'detail') el.style.width = moved ? 'max-content' : '';
      if (moved && el.getBoundingClientRect) {
        el.style.right = el.style.bottom = 'auto';
        el.style.left = el.style.top = '0px';
        const rect = localRect(el, anchor);
        el.style.left = `${pos.x * Math.max(0, anchor.clientWidth - rect.w)}px`;
        el.style.top = `${pos.y * layoutTravelY(anchor, key, rect.h)}px`;
      }
    }
    const toolbar = UI.hudPos.toolbar;
    const customToolbar = toolbar && (Number.isFinite(toolbar.x) || toolbar.scale !== undefined && toolbar.scale !== 1);
    const rect = customToolbar ? localRect(UI.toolbar, anchor) : null;
    for (const key of ['subreg', 'settings', 'modules']) {
      const el = UI[layoutTargets[key][0]];
      if (!el) continue;
      const width = anchor.clientWidth;
      const height = anchor.clientHeight;
      const below = rect && rect.y + rect.h + 5;
      const rightEdge = rect && Math.max(Math.min(160, width - 8), Math.min(width - 8, rect.x + rect.w));
      el.style.right = rect ? `${width - rightEdge}px` : '';
      el.style.top = rect ? `${below}px` : '';
      if (el.style.setProperty) {
        el.style.setProperty('--aw-window-room-x', rect ? `${Math.max(0, rightEdge - 5)}px` : '');
        el.style.setProperty('--aw-window-room-y', rect ? `${Math.max(0, height - below - 5)}px` : '');
      }
    }
  }

  function layoutTravelY(anchor, key, height) {
    const reserve = key === 'toolbar' ? Math.min(165, anchor.clientHeight * 0.48) : 0;
    return Math.max(0, anchor.clientHeight - height - reserve);
  }

  function resetHudLayout(ev) {
    ev.stopPropagation();
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudPos = {};
    for (const key of Object.keys(UI.windowScales)) UI.windowScales[key] = 1;
    UI.cardWidth = 350;
    UI.cardMaxHeightPct = 76;
    savePrefs();
    applyCardSizing();
    applyHudLayout();
    updateHudOutline();
  }

  function startHudEdit(ev) {
    ev.stopPropagation();
    if (!UI.toolbar || !UI.toolbar.parentElement || !UI.doc) return;
    closeOtherPanels('none');
    UI.hudEditMode = true;
    UI.hudEditTarget = 'toolbar';
    renderAll(true);
  }

  function updateHudOutline() {
    const editor = UI.hudEditor;
    if (!editor) return;
    const outline = editor.querySelector('.aw-layout-outline');
    const el = UI[layoutTargets[UI.hudEditTarget][0]];
    const anchor = editor.parentElement;
    if (!outline || !el || !anchor || !el.getBoundingClientRect) return;
    const rect = localRect(el, anchor);
    const target = UI.hudEditTarget;
    const moved = Number.isFinite(UI.hudPos[target]?.x);
    const direction = target in UI.windowScales || (!moved && target !== 'astro') ? 'sw' : moved ? 'se' : 'ne';
    const handle = editor.querySelector('[data-aw-layout-scale]');
    if (handle) {
      handle.setAttribute('data-direction', direction);
      handle.textContent = {sw: '↙', se: '↘', ne: '↗'}[direction];
    }
    const bar = editor.querySelector('#__aw_hud_edit_bar__');
    if (bar) {
      const dockBottom = rect.y < (bar.offsetHeight || 60) + 10;
      bar.style.top = dockBottom ? 'auto' : '';
      bar.style.bottom = dockBottom ? '6px' : '';
    }
    outline.style.left = `${rect.w ? rect.x : 12}px`;
    outline.style.top = `${rect.h ? rect.y : 70}px`;
    outline.style.width = `${rect.w || 130}px`;
    outline.style.height = `${rect.h || 38}px`;
  }

  function beginHudGesture(ev, resize) {
    if (ev.isPrimary === false || (ev.button != null && ev.button !== 0)) return;
    ev.stopPropagation();
    if (ev.preventDefault) ev.preventDefault();
    if (UI.dragCleanup) UI.dragCleanup();
    const doc = UI.doc;
    const target = UI.hudEditTarget;
    const corner = target in UI.windowScales;
    const key = corner && !resize ? 'toolbar' : target;
    const el = UI[layoutTargets[key][0]];
    const anchor = UI.hudEditor.parentElement;
    if (!el || !anchor || !el.getBoundingClientRect) return;
    let rect = localRect(el, anchor);
    if (!rect.w || !rect.h) {
      const outline = UI.hudEditor.querySelector('.aw-layout-outline');
      if (outline?.getBoundingClientRect) rect = localRect(outline, anchor);
    }
    const scale = corner && resize ? UI.windowScales[target] : UI.hudPos[key]?.scale || 1;
    const { clientX, clientY, pointerId } = ev;
    const onMove = move => {
      if (move.pointerId !== pointerId) return;
      move.stopPropagation();
      const dx = (move.clientX - clientX) / rect.xScale;
      const dy = (move.clientY - clientY) / rect.yScale;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !changed) return;
      changed = true;
      if (resize) {
        const positioned = Number.isFinite(UI.hudPos[key]?.x);
        const growX = corner || (!positioned && key !== 'astro') ? -dx : dx;
        const growY = !positioned && key === 'astro' ? -dy : dy;
        const next = clampWindowScale(scale + (growX + growY) / 440);
        if (corner) UI.windowScales[target] = next;
        else UI.hudPos[key] = { ...UI.hudPos[key], scale: next };
      } else {
        UI.hudPos[key] = {
          ...UI.hudPos[key],
          x: clampUnit((rect.x + dx) / Math.max(1, anchor.clientWidth - rect.w)),
          y: clampUnit((rect.y + dy) / Math.max(1, layoutTravelY(anchor, key, rect.h)))
        };
      }
      applyCardSizing();
      applyHudLayout();
      updateHudOutline();
    };
    let changed = false;
    const onEnd = end => { if (end.pointerId === pointerId) cleanup(); };
    const cleanup = () => {
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerup', onEnd, true);
      doc.removeEventListener('pointercancel', onEnd, true);
      UI.dragCleanup = null;
      if (changed) savePrefs();
    };
    UI.dragCleanup = cleanup;
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onEnd, true);
    doc.addEventListener('pointercancel', onEnd, true);
    try { ev.target?.setPointerCapture?.(pointerId); } catch (e) { /* Document listeners track the drag. */ }
  }

  function renderHudEditor() {
    if (!UI.hudEditMode) return;
    const anchor = UI.toolbar && UI.toolbar.parentElement;
    if (!anchor) return;
    if (!UI.hudEditor) {
      const editor = UI.doc.createElement('div');
      editor.id = '__aw_hud_editor__';
      ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'click', 'dblclick'].forEach(type =>
        editor.addEventListener(type, ev => ev.stopPropagation())
      );
      anchor.appendChild(editor);
      UI.hudEditor = editor;
    }
    const editor = UI.hudEditor;
    const target = UI.hudEditTarget;
    const corner = target in UI.windowScales;
    if (editor._awTarget !== target) {
      editor._awTarget = target;
      editor.innerHTML = `<div id="__aw_hud_edit_bar__">
        ${Object.entries(layoutTargets).map(([key, [, label]]) => `<button type="button" class="aw-chip${key === target ? ' aw-chip--on' : ''}" data-aw-layout-target="${key}" aria-pressed="${key === target}">${label}</button>`).join('')}
        <span>${corner ? '拖移三窗共用锚点' : '拖框移位'} · 拖角缩放</span>
        <button type="button" class="aw-chip" data-aw-layout-reset="1">重置布局</button>
        <button type="button" class="aw-chip aw-chip--on" data-aw-layout-done="1">完成编辑</button>
      </div><div class="aw-layout-outline${corner ? ' aw-layout-outline--corner' : ''}">
        <button type="button" class="aw-layout-handle" data-aw-layout-move="1" aria-label="拖移">✥</button>
        <button type="button" class="aw-layout-handle" data-aw-layout-scale="1" aria-label="拖角缩放">${corner ? '↙' : '↘'}</button>
      </div>`;
      for (const btn of editor.querySelectorAll('[data-aw-layout-target]')) {
        btn.onclick = () => {
          if (UI.dragCleanup) UI.dragCleanup();
          UI.hudEditTarget = btn.getAttribute('data-aw-layout-target');
          renderAll(true);
        };
      }
      editor.querySelector('[data-aw-layout-reset]').onclick = resetHudLayout;
      editor.querySelector('[data-aw-layout-done]').onclick = () => {
        stopHudEdit();
        renderAll(true);
      };
      editor.querySelector('.aw-layout-outline').onpointerdown = ev => beginHudGesture(ev, false);
      editor.querySelector('[data-aw-layout-scale]').onpointerdown = ev => beginHudGesture(ev, true);
    }
    updateHudOutline();
  }

  function stopHudEdit() {
    if (!UI.hudEditMode) return;
    if (UI.dragCleanup) UI.dragCleanup();
    UI.hudEditMode = false;
    if (UI.hudEditor) UI.hudEditor.remove();
    UI.hudEditor = null;
  }

  function renderAll(forceRebuild) {
    applyForecastMarkerFade();
    renderToolbar();
    renderModulesPop(Boolean(forceRebuild));
    renderSettingsPop(Boolean(forceRebuild));
    renderSubRegionPop(Boolean(forceRebuild));
    renderVeilAndBadges();
    renderAstroBar();
    renderDetailCard(Boolean(forceRebuild));
    renderCodexModal(Boolean(forceRebuild));
    applyCardSizing();
    applyHudLayout();
    renderHudEditor();
  }

  function syncNow() {
    if (!UI.doc || !UI.canvas || !UI.forecastMode) return;
    const rs = collectRefs();
    if (rs.length >= 2 && solveTransform(rs)) {
      UI.estimated = false;
      positionOverlayElements();
    } else if (estimateTransform()) {
      UI.estimated = true;
      positionOverlayElements();
    }
  }

  function attachObserver() {
    if (UI.observer) {
      try { UI.observer.disconnect(); } catch (e) { /* ignore */ }
      UI.observer = null;
    }
    const ov = UI.overlayHost, Win = UI.doc && UI.doc.defaultView;
    if (!ov || !Win || !Win.MutationObserver) return;
    UI.observer = new Win.MutationObserver(() => syncNow());
    for (const r of UI.refEls) {
      try { UI.observer.observe(r.el, { attributes: true, attributeFilter: ['style'] }); } catch (e) { /* ignore */ }
    }
    try { UI.observer.observe(ov, { childList: true }); } catch (e) { /* ignore */ }
  }

  function unmountFrom(canvas) {
    stopHudEdit();
    if (!canvas) return;
    stopFxLoop();
    if (UI.dragCleanup) UI.dragCleanup();
    try {
      canvas.querySelectorAll('#__aw_veil_svg__, #__aw_fx_canvas__').forEach(el => el.remove());
      const par = canvas.parentElement;
      if (par) {
        par.querySelectorAll('#__aw_badges__, #__aw_toolbar__, #__aw_settings_pop__, #__aw_modules_pop__, #__aw_astro_bar__, #__aw_detail_card__, #__aw_codex_modal__, #__aw_subreg_pop__').forEach(el => el.remove());
      }
      if (canvas.classList) {
        canvas.classList.remove('aw-markers-locked');
        canvas.classList.remove('aw-markers-hidden');
      }
      if (UI.overlayHost && UI.overlayHost.style) UI.overlayHost.style.pointerEvents = '';
      canvas.querySelectorAll('.openseadragon-overlay-wrapper').forEach(el => {
        if (el.dataset.awPrevOp !== undefined) {
          el.style.opacity = el.dataset.awPrevOp;
          el.style.pointerEvents = el.dataset.awPrevPe || '';
          el.style.visibility = el.dataset.awPrevVis || '';
          delete el.dataset.awPrevOp;
          delete el.dataset.awPrevPe;
          delete el.dataset.awPrevVis;
        }
      });
    } catch (e) { /* ignore */ }
  }

  function resetMap() {
    stopFxLoop();
    if (UI.observer) {
      try { UI.observer.disconnect(); } catch (e) { /* ignore */ }
      UI.observer = null;
    }
    unmountFrom(UI.canvas);
    UI.doc = null;
    UI.canvas = null;
    UI.overlayHost = null;
    UI.svg = null;
    UI.eternalVeil = null;
    UI.fxCanvas = null;
    UI.badgesHost = null;
    UI.toolbar = null;
    UI.settingsPop = null;
    UI.modulesPop = null;
    UI.astroBar = null;
    UI.detailCard = null;
    UI.codexModal = null;
    UI.subRegPop = null;
    UI.refEls = [];
    UI.badgeMap = {};
    UI.veilMap = {};
    UI.ringMap = {};
    UI.gradMap = {};
  }

  function refreshSnapshot() {
    const msgId = detectMessageId(UI.doc);
    UI.msgId = msgId;
    let snap = readWeatherForFloor(host, msgId);
    if (!snap && typeof opts.computeFallback === 'function') {
      snap = opts.computeFallback(msgId);
    }
    UI.snapshot = snap;
  }

  function tick() {
    if (UI.destroyed) return;
    try {
      if (UI.canvas && !UI.canvas.isConnected) resetMap();
      else if (UI.overlayHost && !UI.overlayHost.isConnected) resetMap();

      const m = findMap();
      if (m) {
        const remount = !UI.canvas || !UI.toolbar || m.doc !== UI.doc || m.canvas !== UI.canvas || m.overlayHost !== UI.overlayHost;
        if (remount) {
          if (m.doc !== UI.doc || m.canvas !== UI.canvas) {
            unmountFrom(UI.canvas);
            UI.svg = null;
            UI.eternalVeil = null;
            UI.fxCanvas = null;
            UI.badgesHost = null;
            UI.toolbar = null;
            UI.settingsPop = null;
            UI.modulesPop = null;
            UI.astroBar = null;
            UI.detailCard = null;
            UI.codexModal = null;
            UI.badgeMap = {};
            UI.veilMap = {};
            UI.ringMap = {};
            UI.gradMap = {};
            UI.refEls = [];
          } else if (m.overlayHost !== UI.overlayHost) {
            UI.refEls = [];
          }
          UI.doc = m.doc;
          UI.canvas = m.canvas;
          UI.overlayHost = m.overlayHost;
          refreshSnapshot();
        }
      }

      if (UI.doc && UI.canvas) {
        if (!UI.snapshot) refreshSnapshot();
        if (ensureLayers()) {
          if (!UI.refEls.length && UI.overlayHost) {
            setupRefs();
            if (UI.refEls.length >= 2) attachObserver();
          }
          const rs = collectRefs();
          if (rs.length >= 2 && solveTransform(rs)) {
            UI.estimated = false;
          } else {
            estimateTransform();
            UI.estimated = true;
          }
          renderAll(false);
        }
      }
    } catch (e) {
      if (typeof opts.onWarn === 'function') opts.onWarn(e);
    }
    UI.mountedTimer = setTimeout(tick, UI.forecastMode && !UI.refEls.length ? 300 : 850);
  }

  function start() {
    loadPrefs();
    tick();
  }

  function notifyUpdated() {
    if (UI.doc && UI.canvas) {
      refreshSnapshot();
      renderAll(true);
    }
  }

  function destroy() {
    UI.destroyed = true;
    clearCreaturePeek();
    dismissCreatureFragmentConfirm();
    revalidateCreatureCodexLightbox(null, true);
    stopFxLoop();
    if (UI.mountedTimer) clearTimeout(UI.mountedTimer);
    if (UI.changelogModal && typeof UI.changelogModal.remove === 'function') UI.changelogModal.remove();
    UI.changelogModal = null;
    resetMap();
  }

  function openCodexForTerm(termName, domain) {
    closeOtherPanels('codex');
    const name = String(termName || '');
    UI.codexDomain = domain === 'creature' && typeof opts.getCreatureState === 'function' ? 'creature' : 'weather';
    if (UI.codexDomain === 'creature') {
      Object.assign(UI.creatureCodex, { category: 'all', level: 'all', status: 'all', search: '', selected: name });
    } else {
      UI.codexSelectedName = name;
    }
    UI.codexOpen = true;
    UI.codexDevOpen = false;
    UI.codexCovenantOpen = false;
    renderAll(true);
    return true;
  }

  return {
    UI,
    start,
    notifyUpdated,
    renderModulesPop,
    renderAstroBar,
    renderAll,
    openCodexForTerm,
    closePanelsForMemo() {
      closeOtherPanels('memo');
      renderAll();
    },
    destroy,
    findMap,
    detectMessageId
  };
}

module.exports = {
  createMapUiController,
  formatCreatureSections,
  VEIL_PALETTE
};
