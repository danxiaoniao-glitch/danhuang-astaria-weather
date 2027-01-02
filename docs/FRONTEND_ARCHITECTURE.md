# 阿斯塔利亚前端设计架构工程书

文档版本：2.2.7
适用发布基线：脚本 `2.2.7`（配套世界书基线 `2.2.7`、最低兼容 `2.0.0`），以 `src/versioning.js` 的 `SCRIPT_VERSION` 为唯一手工信源（品牌「阿斯塔利亚 · 世界」）
版本单一事实源：`src/versioning.js:15-17`（`SCRIPT_VERSION` / `WORLDBOOK_VERSION` / `MIN_WORLDBOOK_VERSION`）与 `build.js` 生成的 `version.json`，不从公告标题推导；`package.json.version` 由正式构建自动同步。
适用对象：所有参与前端设计、开发、重构与验收的工程师与模型。

---

### 世界拓展标题
读取时保留作者和分组外壳，目录只用解析后的业务名。

### 命名图组与无边框画廊灯箱
图鉴共用 `overlayManager` 图组与无边框灯箱 `openAwImageLightbox`。未收录剪影态仅输出第 1 张黑影图，无图名、简介、总张数、翻页按钮或第 2+ 张 URL，点击剪影放大仅展示第 1 张防剧透黑影单图与遮罩元数据；解盲或临时翻看后，条目页多图（`>= 2`）采用内嵌轻量单色 SVG 左右翻页箭标 + `1 / N` 序号角标原位切换（移除胶囊条，经 `data-aw-img-active-idx` 在 850ms 周期刷新中保位），纯裸 URL 无标题/简介时不渲染任何空占位或 URL 文件名，有标题或简介时于图下轻量展示。点击放大灯箱移除米色窗口硬框与浅色主题底色污染，直接将全部配图舒展浮于深色虚化遮罩上（1 图居中大图，2 图双列等量平衡，3+ 图每行最多 3 列且尾行居中均衡，移动端 `390×844` 双列自适应零横溢；多图网格点击单图进入高清细看模式并支持上下张切换、`返回全部` / `Esc` / 空白点击退回网格与关闭）。`images` 不整体序列化进 DOM，兼容首图 `imageUrl`；声明式插图与正文书架封面各走自身授权路径，不能从图组补取隐藏图片。

## 1. 前端整体分层与模块地图（Directory & Dependency Map）

### 1.1 构建平铺原理与跨模块语法铁律（`build.js`）
本项目在 Node 单测环境下以 CommonJS 运行，发布打包时由 `build.js` 按 `ORDER_PLAYER` / `ORDER_DEV` 拓扑顺序经 `stripCommonJs` 剥离相对路径解构 `require` 与末尾 `module.exports` 后，**拼接进同一个顶层 IIFE 作用域**，并执行 `assertNoTopLevelCollisions` 顶层符号冲突检查。所有前端改动必须遵守三条硬规则：

1. **导入导出语法与零别名铁律**：只能使用解构导入 `const { a, b } = require('../...');` 与末尾单一 `module.exports = { ... };`。严禁写 `const mod = require('./x')`、`require('./x').fn`、动态 `require` 或解构重命名/异名导出（`const { a: b }` / `module.exports = { a: b }`）；`build.js` 的 `assertImportedSymbolsExist` 对全部模块强制执行零别名与零前向拓扑 `require` 校验。
2. **顶层标识符全局唯一**：所有模块顶层 `const / let / function` 共享同一平铺命名空间，模块私有辅助函数与常量必须带模块前缀（如 `splitShell*`、`creatureResource*`、`xsmInspector*`、`fbook*`）。
3. **开发版专属模块隔离**：`src/ui/map/mapDevLassoGeometry.js`、`src/ui/map/mapDevLassoDock.js`、`src/ui/map/mapDevLassoTool.js` 仅在 `ORDER_DEV` 中插入 `src/ui/map/mapSubRegionHighlight.js` 之后，不进入玩家正式包 `ORDER_PLAYER`。正式代码引用时必须做 `typeof` 存在性保护。

### 1.2 全量前端文件职责表（共 70 个源文件：67 个正式包模块 + 3 个开发版套索模块，按物理行计）

> `src/` 共 136 个 `.js`，后端 66 个，前端由 `UI_MODULES` 的 63 个文件、`ui.js / icons.js / textFloat.js / memoBook.js` 与开发版专属套索组成。`ORDER_PLAYER` 共 133 个模块，`ORDER_DEV` 共 136 个。悬浮「掌中星轨典籍」见 `src/ui/registry/hudAppletRegistry.js`；分段权重控件见 `src/ui/units/filterToolbarUnit.js` 与 `src/ui/units/loreArticleUnit.js`。

| 层级 | 文件路径 | 行数 | 核心职责与对外导出 |
|---|---|---:|---|
| **薄门面与图标** | `src/ui.js` | 178 | 薄兼容门面：`createMapUiController`、`formatCreatureSections`；调度 XSM 共享子视图、维护 `UI` 状态（含深链关闭复位 `_codexHeroDeferred` ）、850ms `tick()` 摘要防抖、订阅 `opts.api.store`（含 `memo / bookShop / tokenBudget / pendingNear`）、挂载 `window.AstariaWeather.ui` SDK |
| | `src/icons.js` | 147 | 全项目纯单色内联 SVG 线性/纹章图标库（`renderUiIcon` / `renderWeatherIcon`，含典籍 `book_tome`、`periodical_issue`、`book_bag` 等单色图标，零死图标，100% 零彩色 Emoji） |
| **宿主桥接层**（`src/ui/host/`） | `src/ui/host/domUtils.js` | 424 | 统一转出 `Z_LAYER`、`createInitialUiState`、`loadUiPrefs` / `saveUiPrefs`、`esc` / `escStamp`（防 `#91;/#93;` 双重转义）、`ensureVersionedStyle` |
| | `src/ui/host/codexPageTheme.js` | 138 | `codexManifestPresentation` 校验世界书预设与颜色；规范化受信 SDK 页级主题、按页面持有样式节点、在宿主主题刷新前还原覆盖并于刷新后重新接管。 |
| | `src/ui/host/docBridge.js` | 1500 | 同源多窗穿透与 Top-Portal：转出 `Z_LAYER`（16 级单调层级常量，含 `MEMO_DRAG_PROXY > MEMO_BOOK > CODEX_MODAL`、`CODEX_NOTICE > RELOAD_NOTICE > BOOK_SHOP_TOAST > MEMO_TOAST > TOAST`）、`mountOverlayPortal`、`resolveTavernHostDoc`、`ensureCodexModalHost`、`syncThemeVariablesTo`、OSD 坐标映射、跨 iframe 定位 `#send_textarea` |
| | `src/ui/host/gestureKit.js` | 368 | 统一 Pointer 拖拽、四角缩放、惯性边界钳制与偶数像素坐标对齐（消除亚像素文字发虚） |
| | `src/ui/host/overlayManager.js` | 1929 | 图鉴遮罩交互总控：可逆单节/整卡「偷偷看」与临时全览内存态清理（`resetAllCodexEphemeralPeeks`）、`[告诉正文]` / `[问正文]` 队列、可逆 `[手动补录图鉴 ↔ 撤回手动补录]`、图鉴开启时优先锚定 `.aw-codex-modal` 内部 `position: absolute` 的轻提示 `showCodexDomNotice`（`Z_LAYER.CODEX_NOTICE`）、挂接 `.aw-book-case` 的轻量确认层 `openCodexConfirmDialog`、以及共用的无框画廊灯箱壳 `mountAwFramelessLightbox`（`#__aw_lightbox__`，`frameless-gallery-v4`，支持 `hideCloseBtn: true`，同时承载配图查看 `openAwImageLightbox` 与无外框世界包矩阵切换） |
| **样式层**（`src/ui/styles/`） | `src/ui/styles/uiStyles.js` | 39 | 样式汇总入口 `buildCombinedUiStylesheet()` / `ensureUiStyles()`（按序拼合基础、地图 HUD、图鉴书壳、总控频率、XSM 系统、浮窗与手账样式，注入 `#__astaria_weather_css__`） |
| | `src/ui/styles/baseAndCommonStyles.js` | 213 | 通用原子类（`.aw-chip-row`、`.aw-chip`、`.aw-tag-pill`、四套主题 CSS 变量） |
| | `src/ui/styles/mapHudStyles.js` | 759 | 地图视口、大区气泡徽标、左下星历与 5 槽现象条、地点详情抽屉及版本提示栏（含 `.aw-ver-hint--action`）样式 |
| | `src/ui/styles/codexStyles.js` | 1635 | R3.5 翻开典籍双端 Grid 外壳、书口阶梯耳签与多页滚动轨、手机顶栏书签与抽屉、两行紧凑筛选栏（含 `.aw-codex-search-row`）、顶栏「下一轮Token上传公示」折叠壳与总控折页的宿主全局 `details/summary` 黑框隔离、暗线书卷遮罩（`.aw-book-mask-block`）、七槽详情卡、总控筒子页、古铜滚动条与酒馆暗色宿主隔离 |
| | `src/ui/styles/codexPackHeroStyles.js` | 223 | `getAwCodexPackHeroCss`：低侵入式顶栏世界包切换触发钮、三档扉页（`large` 居中单主按钮无右上跳过/关闭、`medium`、`small`）、受控底纹图 `.aw-book-watermark`、皮肤双色圆点与登场唤醒导读折叠条样式 |
| | `src/ui/styles/masterFrequencyStyles.js` | 61 | `getAwMasterFrequencyCss`：总控滑块、折页、焦点及触屏行距，随图鉴纸卷令牌换肤 |
| | `src/ui/styles/xsmInspectorStyles.js` | 61 | `getXsmInspectorCss`：限定于书壳 `xsm` 视图的全宽滚动区、两层折页、键值行与键盘焦点 |
| | `src/ui/styles/textFloatStyles.js` / `memoStyles.js` | 345 / 286 | 从正文浮窗与手账本抽离的统一样式表（含羊皮纸高对比 `.aw-book-shelf-card` 与紧凑书签横幅 `.aw-book-read-banner`，全部 `<12px` 字号均接入 `calc(Npx * var(--aw-font-scale, 1))`，由 `uiStyles.js` 聚合注入） |
| **复用单元层**（`src/ui/units/`） | `src/ui/units/codexPackEmblemsUnit.js` / `codexPackSwitcherUnit.js` / `codexHeroUnit.js` | 44 / 521 / 581 | 零外链圆角方矢量徽标库（原生《阿斯塔利亚 · 世界》专属暮蓝星典 `v1.svg` + 第三方/整合拓展包统一中性深灰蓝几何星纹兜底徽标，`data:image/svg+xml` 隔离防 `<defs>` ID 碰撞）+ 复用 `#__aw_lightbox__` 无框灯箱（`frameless-gallery-v4`，`hideCloseBtn: true` 零外层卡片黑框、零右上关闭钮）的世界包矩阵画廊、三级标题后缀智能去重（`formatCodexSectionTitle`）、五域原生包默认隔离与四级皮肤路由单元（`codexPackSwitcherUnit`）+ 兼容 `aw_codex_hero_seen_v2_0_0`、大屏去右上跳过按钮并保留点空白与 `Esc` 秒关兜底的三档扉页状态机（`codexHeroUnit`） |
| | `src/ui/units/codexViewportUnit.js` / `splitShellUnit.js` | 474 / 1114 | 典籍视口尺寸/缩放/预设坐标单元（`codexViewportUnit`）与翻开典籍外壳组装器（`splitShellUnit`）：共享顶栏品牌面包屑世界包切换与唯一 XSM 系统入口；超过六页时提供耳签步进与计数；共享顶栏在「全览」紧邻右侧统一挂载「当前地区」大区筛选按钮（`[data-aw-cx="toggle-here-only"]`，跨五页共享 `UI.codexHereOnly`），协调三档扉页、皮肤签名短路、书脊中缝、手机抽屉与上下条翻页 |
| | `src/ui/units/directoryTreeUnit.js` | 461 | 左页分卷折叠目录树：`renderDirectoryTreeHtml`、`mountOrUpdateDirectoryTree`（支持 `keepReaderScroll`、同 HTML 跳过覆写及空态 `resetActionHtml` / `[data-aw-dir-reset]` 一键重置） |
| | `src/ui/units/directorySortUnit.js` | 867 | 五域与 `custom_*` 统一两级搜索引擎、共享大区筛选判定与目录排序：`codexResolveCurrentRegionInfo` / `matchesCurrentRegion`（统一按玩家当前 `location.regionId` 大区粒度匹配，自动向上归并子区与城市/地点并保留全大陆通用条目、剔除显式 `excludedRegionIds` 排除项）、`codexSearchNormalize` / `codexSearchBuildGeoTokens` / `codexSearchEvaluate` 与 `sortCodexDirectoryEntries` / `sortCodexDirectoryGroups` |
| | `src/ui/units/ndimViewUnit.js` | 341 | 多维可视化单元：`computePolygonRadarGeometry`、`renderNDimViewHtml`（三轴环境雷达、五槽蓄压仪表、月度热力矩阵） |
| | `src/ui/units/filterToolbarUnit.js` | 313 | 左页检索头声明式工具栏：`updateWorkbenchFilterBar`、`renderSegmentedPolicyHtml`、排序选择器与弹性搜索框 |
| | `src/ui/units/codexGeoSummaryUnit.js` / `codexActionConfirmUnit.js` / `codexTriggerGuideUnit.js` | 106 / 114 / 146 | 跨页复用的地理范围折叠摘要单元、「排入下轮正文 / 手动补录图鉴」统一确认流单元与五域/自定义域白话「登场与唤醒途径」导读折叠单元 |
| | `src/ui/units/bookTagDomUnit.js` | 537 | 正文随文标签共用隐藏/思考块剥离、局部 DOM 与残留清洗单元：`bookTagStripHiddenBlocks`（统一剥离成对、DeepSeek 预填孤立闭合 `</think>`、`&lt;think&gt;` 转义态及尾部未闭合思考/隐藏块）、提取原生消息前后文锚点（`bookTagExtractAnchors`）、按原始 `tagIdx` + 文本精确对齐未剥壳自定义标签并清理未消费节点（`bookTagMatchLiteralElement` / `bookTagReplaceLiteralElement`）、支持正文中间段落/`<br>` 分行/同行内联 DOMPurify 剥壳残留原位拆段挂载且不误伤正文正常书名提及（`bookTagCleanResidualsInDom`），全程保护 `.TH-render` |
| | `src/ui/units/bookShopToastUnit.js` | 371 | 书籍购书/追刊/拾取独立可拖拽轻提醒条（`#__aw_book_shop_toast__`，已纳入 `src/main.js` `cleanupTopMountedUiNodes` 清理列表）：Top-Portal 挂接 `Z_LAYER.BOOK_SHOP_TOAST`、与手账 `#__aw_memo_toast__` 节点/位置键/取消态完全解耦、支持 `buy / latest / pickup` 三态、支持 Pointer 拖拽与实测宽高边界钳制、提供「回书籍图鉴 / 取消本次意图」且取消时联动撤回 `#send_textarea` 中已插入的行动短句，绝不干扰 `memoShare` |
| | `src/ui/units/bookShelfCardUnit.js` | 396 | 正文 `<world_book_shelf>` 羊皮纸左黄铜线紧凑交互书单卡渲染器（复用 `bookTagDomUnit`）：流式结束后直读原生楼层消息，严格按 `api.codex.getFloorBookShelf(floor)` 白名单过滤（静默剔除主模型虚构或不在本轮白名单内的书名，全伪造/空池整卡不渲染并剥离裸残留文本）、自动同步 `--aw-font-scale`、仅展示公开表层信息（零 `hiddenSummary`/章节/`readingGain` 剧透）、局部 DOM 原位挂载隔离 `.TH-render`、联动城内「购入/询问新刊」与野外「拾取翻阅」+ `#send_textarea` 追加/撤销及 `opts.onOpenCodex(termName, 'book')` 跳转 |
| | `src/ui/units/bookReadBannerUnit.js` | 289 | 正文随文 `<world_book_read>` 羊皮纸左黄铜线紧凑典籍展卷/书刊收录横幅渲染器（`.aw-book-read-banner`，`build.js` 紧随 `bookShelfCardUnit.js` 注册，仅对外导出 `createBookReadBannerRenderer`）：复用 `bookTagDomUnit` 支持正文中间任意阅读段落后随文原位挂载与多标签 `tagIdx` 精确替换，对照 `api.codex.resolveFloorBookReadItems(floor, titles)` 当楼白名单过滤伪造/失传/仅图鉴/场外未持有书，支持 `data-aw-book-read-sig` 幂等差分刷新、点击或键盘 `Enter / Space` 直调 `opts.onOpenCodex(item.id, 'book')` 无扉页遮挡直达书籍图鉴详情（`hiddenSummary` 保持独立默认遮罩） |
| | `src/ui/units/creatureResourceUnit.js` | 994 | 纯复用植物/材料详情渲染与 `sectionFloors` / `imageUnmasked` 逐节门控单元，不反向依赖业务页 |
| | `src/ui/units/loreDomainCacheUnit.js` / `loreArticleUnit.js` | 318 / 1345 | 域读缓存、声明式字段可见投影与详情分槽（`loreDomainCacheUnit`）+ 统一详情卡七槽内核（`loreArticleUnit`，`LORE_JOURNAL_SKIP_KEYS` 统一过滤 `刷新模式 / 入池策略 / 调度模式 / 转区必现` 等私有调度字段） |
| | `src/ui/units/textFloatTermIndexUnit.js` / `textFloatStreamUnit.js` / `textFloatDisclosureUnit.js` | 242 / 194 / 714 | 正文词条公开投影索引（尊重视图 `textFloatHighlight`）、流式态检测与原生楼层消息直读器（`createTextFloatStreamReader`，先经 `bookTagStripHiddenBlocks` 过滤思考块内提及的未闭合标签防死锁，未闭合守护覆盖 `world_appear / books_info / world_book_shelf / world_book_read`）、`<world_appear>` / `<books_info>` 双卡片局部 DOM 渲染器（并将 `.aw-book-shelf-card` 与 `.aw-book-read-banner` 纳入保护跳过列表） |
| | `src/ui/units/memoBookPresetsUnit.js` / `memoBookRenderUnit.js` | 311 / 630 | 手账本纸纹/字体/贴纸预设、快照导出与页签/贴纸交互渲染单元 |
| | `src/ui/units/tokenStatsUnit.js` | 434 | 注入槽位实时下一轮 Token 预算分解条（`createTokenStatsHelper`：独立拆出「植物与风物材料」「书籍按需唤醒」「书店/遗迹引导」、按协议检出条件显隐的「冒险手记委托桥接」与纯自建「自定义扩展汇总槽」，450 Token 熔断黄牌严格仅认真实 `extensions` 截断或 `extensionsTokens >= 440`） |
| | `src/ui/units/masterFrequencyUnit.js` | 183 | `renderMasterFrequency / captureMasterFrequencyState / bindMasterFrequency`：六域频率、配额滑块、正文卡片偏好与重绘交互恢复 |
| | `src/ui/units/xsmInspectorUnit.js` | 95 | `renderXsmInspector`：消费冻结系统检查 DTO，按 In / Decide / Out 渲染分节，刷新时保留折叠、焦点和滚动（§6.1） |
| **注册中心层**（`src/ui/registry/`） | `src/ui/registry/codexManifestPageFactory.js` / `codexPageRegistry.js` | 424 / 1417 | Manifest 自定义域页面工厂与图鉴页面注册中心：管理内置、脚本与世界书页的优先级（§3.2.1）、能力发现、`openCodexForTerm` 深链扉页延后（`_codexHeroDeferred`）、`pageState`、`subviewStack`、Error Boundary 与后台预热 |
| | `src/ui/pages/builtinCodexPages.js` | 29 | 六个内置图鉴页（天象、生物、现象、材料、书籍、总控）的声明式注册入口；`ui.js` 不再写死内置页装配 |
| | `src/ui/registry/hudAppletRegistry.js` | 887 | 跨窗悬浮挂件中心：`createHudAppletRegistry`；管理常驻顶层的「掌中星轨典籍」（`#__aw_codex_floating_book__`）、魔棒/发送栏快捷入口及 `registerHudApplet` / `registerChatPortal` |
| **业务页面层**（`src/ui/pages/`） | `src/ui/pages/weatherCodexPage.js` | 12 | 天象图鉴页声明式薄壳：将 `weatherCodexAdapter` 绑定到 `bindDeclarativePageRender` |
| | `src/ui/pages/weatherCodexAdapter.js` | 835 | 天象图鉴页适配器：`createWeatherCodexPageDefinition`（`isWeatherGlobalFixedActive` 置顶、本区可遇池统计、天象雷达、追猎/权重与手动补录） |
| | `src/ui/pages/creatureCodexPage.js` | 1478 | 生物图鉴页控制器：`createCreatureCodexPage`（合并魔物+植物，恒定 `全部/魔物/植物` 单管线，野生魔物未评估 `probFrac === null` 显示 `本区概率 —` 而非 `0%`，并在 `probFrac === 0` 时透出 `冷却中 / 近观优先` 等阻断短因，扁平目录保留 `prob_desc` 与 `codex_only` 沉底） |
| | `src/ui/pages/materialCodexPage.js` | 371 | 独立顶层材料图鉴页：`createMaterialCodexPage`（两行紧凑筛选栏：状态/分类/品质下拉 + 搜索框，扁平目录保留 `prob_desc` 与 `codex_only` 沉底） |
| | `src/ui/pages/phenologyCodexPage.js` | 394 | 现象图鉴页：`createPhenologyCodexPage`（严格默认遮罩、五槽门控达成度与跨槽余波） |
| | `src/ui/pages/phenologyCodexAdapter.js` | 581 | 现象图鉴页适配器（目录分组、门控条件与状态格式化，仅暴露 `phenologyCodexPage` 消费契约） |
| | `src/ui/pages/bookCodexPage.js` | 1298 | 书籍图鉴页：`createBookCodexPage`（极简两行筛选栏：首行「分类（含仅看期刊杂志/仅看今日新刊，按地域 `isPublishedTodayHere` 判定）+ 分级 + 排序」三下拉同排 + 次行搜索框；右半区严格零重复与已解锁分层展示（明文显示表层定义、`readingGain` 阅读收获与 `chapters` 正文章节，同时 `hiddenSummary` 暗层真意保持 `.aw-book-mask-block--masked` 独立默认遮罩）；可见态可购书提供 `[买这本]` / `[问最新一期]`，触发 `api.codex.queueBookShopIntent` 并拉起独立 `#__aw_book_shop_toast__`，严禁把未揭晓真书名写入 `data-*` 属性） |
| | `src/ui/pages/masterControlDebugUnit.js` | 178 | 总控默认值与兼容读取、调试审计报告渲染；不另建频率或配额写入路径 |
| | `src/ui/pages/masterControlCodexPage.js` | 1537 | `[总控]` 筒子页：`createMasterControlCodexPage`（双列独立书页栈、含 `book` 世界书籍在内的模块开关、默认关闭的神秘学开关、触发频率四档、含 `capBook` (0-2) 在内的 12 项关键词联动与伴生参数、CDN 热更控制、简洁版本管理栏：新版合并主世界书静默解绑成功后保持干净 `✓ 与脚本匹配` 零冗余警告与按钮，仅在自动解绑失败时展示失败原因 `data-aw-bridge-dup-warn` 与手动重试 `[解绑旧同步书]` `data-aw-unbind-legacy-bridge`，旧版世界书默认不动并在 `data-aw-wb-update-hint` 单行友好提示更新至最新世界书即可消除旧版全局同步书；开发者 `debugInjectionLog` 注入审计与 Discord 反馈帖直链问题反馈面板：校验 `isValidExternalHttpsUrl`，优先宿主/顶层 `open` + 动态 `<a target="_blank">`，弹窗拦截时自动复制直链并在 `[data-aw-fb-status="1"]` 原地回显可选中完整 URL；顶栏 Token 公示统一收敛由 `ui.js` 维护） |
| **地图 HUD 层**（`src/ui/map/`） | `src/ui/map/mapSubRegionHighlight.js` | 994 | Voronoi / 最近邻子区高亮叠加层与开发工具挂载钩子 |
| | `src/ui/map/mapPrefsBridgeUnit.js` | 37 | 地图 HUD 统一偏好读写桥接单元（`createMapPrefsBridge`） |
| | `src/ui/map/mapCustomLandmarks.js` / `mapCustomLandmarkPopover.js` | 1069 / 636 | 玩家自建地标锚点与编辑/导入导出弹层渲染器 |
| | `src/ui/map/mapDevLassoGeometry.js` / `mapDevLassoDock.js` / `mapDevLassoTool.js` | 404 / 996 / 1375 | 开发版专属：多边形套索几何审计、Dock/SVG 渲染与交互控制器（仅编入 `ORDER_DEV`） |
| | `src/ui/map/mapVeilAndFx.js` | 1213 | 地图迷雾/天色动态特效（30fps 上限）、左下角**菲欧娜实时星历只读展示 + 经典星象历兜底**与 5 槽现象条 |
| | `src/ui/map/mapHudLayoutEditor.js` | 551 | HUD 拖拽排版、窗口缩放钳制与布局重置 |
| | `src/ui/map/mapChangelogModal.js` | 482 | 更新日志与反馈弹窗（内置 `v2.2.7` 公告、版本切换自动备份旧覆盖稿、安全转义受限 Markdown 渲染） |
| | `src/ui/map/mapModulesAndSettings.js` | 530 | 地图模块开关与设置弹出层 |
| | `src/ui/map/mapHudPanels.js` | 731 | 地图顶栏工具条、大区徽标气泡、子区详情抽屉与图鉴/总控跳转 |
| **正文浮窗与手账本** | `src/textFloat.js` | 1476 | 酒馆正文**方案二直读原生消息**控制器（协作 `textFloatTermIndexUnit`、`textFloatStreamUnit`、`textFloatDisclosureUnit`、`bookTagDomUnit`、`bookShelfCardUnit` 与 `bookReadBannerUnit`）：局部 DOM 原位更新与 `.TH-render` 零覆写隔离、订阅 `bookShop/codex` 联动原位刷新远景/披露卡、书单卡与展卷横幅及 `--aw-font-scale`、书名号词条高亮、即时浮窗与迷你图鉴 |
| | `src/memoBook.js` | 1392 | 独立手账本控制器（协作 `memoBookPresetsUnit` 与 `memoBookRenderUnit`）：自动采集与手工编辑页、拖拽贴纸、HUD 解锁提示、主题/尺寸偏好 |

### 1.3 绝对禁越的单向依赖铁律
- 外部模板只读地域查询：`opts.api.pool.getRegionalResourceDigest(opts)`（`src/codexPresentationService.js` → `src/regionalResourceDigest.js`）返回同步冻结的 v1 短摘要，未就绪或纯底座时 `ready:false`。不是图鉴披露授权、书架购买或阅读回执；不得用其替代 `sectionFloors / fragmentLights / imageUnmasked`，也不新增委托页面、状态或注入槽。字段与限额见引擎手册 §4。
- **允许方向**：`pages / map / textFloat / memoBook` → `registry / units / styles / host` → 消费 `opts.api` 的冻结 DTO、显式动作与 `opts` 桥接回调。
- **严禁方向**：
  1. 前端模块严禁修改后端领域模块内部状态或直接读写裸聊天变量；
  2. `units/` 通用单元严禁反向 `require` 具体业务页（`pages/*`）；外壳层（`splitShellUnit.js`）的手机抽屉与前后翻页只能驱动既有 `.aw-codex-item` 点击；
  3. 对外前端扩展 SDK 统一挂载在 `window.AstariaWeather.ui`（`src/ui.js` 的 `uiSdk`），暴露 `registerCodexPage` / `unregisterCodexPage` / `registerHudApplet` / `unregisterHudApplet` / `registerChatPortal` / `unregisterChatPortal` / `units`。
  4. 制作台、共创公约子视图、词条编辑 SDK 和声明式编辑表单已移除。声明式**图鉴页**、七槽详情卡、手录/撤回、地标编辑与手账仍保留。`api.domains.register` 可随域挂接 `codexPage / hudApplet`，聊天入口走 UI SDK；不从 UI 直接引用后端引擎、解析器或存储模块。
  5. `api.authoring` 仍为运行时接口：`loreArticleUnit` 读取 `getEntryDossier / stripRuleSections`，生物页使用 `normalizeCreatureRarity`，清单页使用 `getDomainMeta` 和 `normalizeCustomRuleValue / getDomainSignal / readSignalValue`。地貌走 `api.environment.biomeLexResolve / biomeLexScan`。资源账本与清单档位由后端 `src/domainPersistence.js` 支撑（引擎手册 §3.4），不由页面写入。

---

## 2. Top-Portal 宿主挂载、层级秩序与酒馆暗色样式隔离

### 2.1 顶层独立宿主与 `Z_LAYER` 16 级单调秩序（`src/hostResolver.js` → `src/ui/host/domUtils.js` → `src/ui/host/docBridge.js`）
在 SillyTavern 中，角色卡状态栏/地图运行在楼层嵌套 `<iframe>` 内。图鉴、手账、公告、正文浮窗与灯箱统一经 `mountOverlayPortal` 挂接至同源顶层宿主文档（检测到 `#chat / #send_form / #extensionsMenu` 时驻留 `window.top.document.body`，带 `data-aw-top-portal="1"`），与地图生命周期彻底解耦；当图鉴弹窗已开启时，`showCodexDomNotice` 优先锚定在 `.aw-codex-modal` 内部（`position: absolute; bottom: 18px`），规避移动端宿主 `<html>` CSS `transform` 导致 `position: fixed` 底部包含块漂移。

所有浮层（含 `cdnUpdater.js` 的 `#__aw_reload_notice__` 与 `overlayManager.js` 的 `showCodexDomNotice`）必须使用 `Z_LAYER` 单调递增层级，严禁随意手写魔法 `z-index`：
`MAP_CANVAS (99980)` < `MAP_HUD (99990)` < `FLOATING_BOOK (99991)` < `FLOATING_BOOK_DRAG (2147482900)` < `MINI_CODEX (2147482910)` < `CODEX_MODAL (2147482920)` < `MEMO_BOOK (2147482930)` < `MEMO_DRAG_PROXY (2147482935)` < `CHANGELOG_MODAL (2147482940)` < `TEXT_POPOVER (2147482950)` < `LIGHTBOX (2147482960)` < `TOAST (2147482970)` < `MEMO_TOAST (2147482975)` < `BOOK_SHOP_TOAST (2147482976)` < `RELOAD_NOTICE (2147482978)` < `CODEX_NOTICE (2147482980)`。

### 2.2 酒馆暗色样式隔离、纸面字色原子成对与 `text-shadow` 屏蔽
1. **纸面底色与字色原子成对约束**（`src/ui/host/docBridge.js` `syncThemeVariablesTo` + `docBridgeValidateHostThemePair`）：
   - 仅当扫描到包含完整 `--theme-card-bg` 与 `--theme-text-primary`、底色不透明度 `>= 0.55` 且 WCAG 对比度 `>= 3.0` 的有效同源状态栏主题时，才原子写入成对的 `--aw-host-*` 与 `--theme-*`（若次级文字对比度 `< 2.6` 自动按 `color-mix` 派生，并同步设置 `color-scheme`）。
   - **严禁把原生 SillyTavern 深色主题的 `--SmartThemeBodyColor` / `--SmartThemeBlurTintColor` 单独注入浅色纸面容器**：无有效配对状态栏主题时必须原子清空全部 `--aw-host-*` 与 `--theme-*` 行内覆盖，确保内置羊皮纸/手札/档案馆/极简纸面底色与深墨字色（`--aw-book-ink` / `--aw-book-muted` / `--theme-text-primary` / `--theme-text-secondary`）严格同源成对。
2. **全浮层宿主 `text-shadow` 隔离**（`baseAndCommonStyles.js` / `codexStyles.js` / `overlayManager.js` / `hudAppletRegistry.js` / `cdnUpdater.js`）：
   - 因 `#__aw_codex_modal__` 等 Top-Portal 浮层挂载于 `<html>` 下、`<body>` 外，酒馆的 `body.noShadows *` 规则无法覆盖它。统一对全部 Top-Portal 浮层、HUD 面板、弹窗与正文卡片根节点及后代声明 `text-shadow: none`，同时在 `syncThemeVariablesTo` / `mountOverlayPortal` 将宿主 `body.noShadows` 镜像为 `data-aw-no-shadows="1"`，配合 `html:has(body.noShadows)` 与 `[data-aw-no-shadows="1"]` 在开启禁阴影时彻底屏蔽一切文字阴影（含极少数受控装饰微光）。
3. **浅色控件与滚动条隔离**：`#__aw_codex_modal__` 声明 `color-scheme: light`，对全部可滚动容器同时声明 `scrollbar-width: thin` + `scrollbar-color` 与 `#__aw_codex_modal__ ::-webkit-scrollbar*` 古铜细滑块，显式重置 `label / summary / input / select / textarea`，阻断酒馆全局暗色 CSS 穿透。
4. **整数偶数坐标对齐**：图鉴弹窗与浮窗拖拽/居中定位强制对齐整数偶数坐标，消除 `translate(-50%, -50%)` 与半像素渲染引起的小字发虚。
5. **`cm.style.display === 'flex'` 与 CSS `display: grid !important` 契约**：`src/ui.js` 的 `renderCodexModal` 保持行内 `cm.style.display = 'flex'` 以满足历史单测 `tests/run_tests.js`；`codexStyles.js` 必须保留 `#__aw_codex_modal__:not([style*="none"]) { display: grid !important; }`，确保真实渲染始终为双端 Grid 布局。

### 2.3 构建产物选择器完整性与手机端防塌陷契约
1. **模板插值两侧空白是语义**：`build.js` 的 `compactCssChunk` / `compactBundleModule` 必须保留 CSS 模板插值边界空格；`${scope} .child` 的后代组合符一旦被压成 `${scope}.child`，窄屏书壳规则会静默失效并导致 `.aw-book-spread` 高度归零。回归见 `tests/codex_perf_and_viewport.test.js`，必须同时检查压缩器输出与真实 `dist/` bundle。
2. **手机端图鉴不得只保留标题与 Token 栏**：窄屏 modal 必须保持单列 Grid（`34px minmax(0, 1fr)`），域页签位于第 1 行，`.aw-book-case` 位于第 2 行并撑满剩余高度；`.aw-book-spread`、`[data-aw-codex-body="1"]` 与总控 `.aw-master-workbench` 必须具有非零且相等的内容高度。
3. **真实产物验收**：360×800、390×844、412×915、430×932 下逐一切换天象/现象/魔物/植物/材料/总控，并覆盖 Top-Portal、transform 祖先与 `visualViewport` 偏移；`codexEnforceFullscreen` 只有四边都贴合可视视口才免修复，超出视口同样进入 `data-aw-fs-fallback="1"`。

---

## 3. 「翻开的星轨典籍」双端壳层、缓存加速与美学铁律

### 3.1 桌面端（`>= 760px`）与手机端（`< 760px`）双端壳层
- **桌面对称双页与八向无感缩放**：默认 `--aw-codex-w: 820px`、`--aw-codex-h: 580px`，根 Grid `minmax(0, 1fr) 28px`（左列鞣革窄封边 `.aw-book-case` 包裹严格 `1fr : 1fr` `.aw-book-spread`，右列 `28px` 书口阶梯耳签槽）。书口耳签必须使用 `#__aw_codex_modal__ .aw-codex-domain-tabs .aw-chip` 权重 `(1,2,0)` 覆盖通用 `.aw-chip`，激活态向左跨过书封与右页无缝连通且右缘 0px 越界。桌面端 `.aw-codex-domain-tabs` 空轨设 `pointer-events: none`（仅耳签 `.aw-chip` 保持 `pointer-events: auto`），释放书封右缘给缩放热区；`.aw-book-case` 四周挂载 `n/s/e/w/nw/ne/sw/se` 八向透明缩放轨并保留右下角 `.aw-codex-resize-grip`（全部复用 `gestureKit.bindPointerDragSession` 并统一归入 `shell._awCleanupDragSessions` 清理），拖拽时钉死对侧边坐标零漂移且上限钳制在 `vw - 24 / vh - 24`（偶数宽对齐，永不误触 `codexIsNarrowViewport` 窄屏模式）。
- **顶栏一键展开还原、三行视图面板与布局持久化**：`updateWorkbenchShellHeader` 在关闭按钮左侧提供单色 SVG `[⤢/⤡]` 一键展开/还原按钮（与双击顶栏空白处同效，铺满 `92% vw × 90% vh` 并记忆还原盒；双击底部燕尾书签绸带仅居中归零 `dx/dy`；双击任意缩放边/角恢复默认 `820×580`）。`样式 ▾` 弹出菜单直挂 `headDiv` 下避免窄屏 `overflow-y: hidden` 裁切，集中提供「排版主题 / 窗体四档（标准·宽屏·巨幅·铺满·居中）/ 阅读字号四档（`--aw-font-scale` 0.9·1·1.12·1.25）」，与 `[总控] → 入口与界面` 及「重置」双向打通；`codexW / codexH / codexDx / codexDy / codexMaximized / codexRestoreBox` 持久化至 `__astaria_weather_prefs__`，桌面加载与缩窗时自动按当前视口安全裁剪，严禁使用 `transform: scale()` 防止 WebView2 亚像素发糊。
- **手机全高单页与动态书脊抽屉**：`< 760px` 切换为顶栏 `30px` 横排等分书签 + 全高单页阅读器；目录抽屉展开时实测 `filtersDiv.offsetHeight` 写入 `--aw-mobile-filters-h`，防止筛选项压挡列表。
- **书签切页与轻量确认层**（`src/ui/units/splitShellUnit.js` + `src/ui/host/overlayManager.js`）：图鉴右侧（及手机端顶栏）域书签支持点击和键盘切页，彻底取消桌面/移动端书签拖拽撕离或双击关闭手势，避免拖拽粘连误触；六域图鉴的启停与显隐唯一由「总控 → 图鉴启用」按钮组统一管理。共享轻量确认弹层 `openCodexConfirmDialog`（用于手动补录、线索排入等确认）挂接在 `.aw-book-case` 内，灰底贴合书封圆角，弹窗 `width: fit-content` 紧凑自适应且按钮不换行。
- **三种书页视图模式（`data-aw-book-view`）**：`spread`（左筛选+目录、右详情）、`master`（总控筒子页，中缝淡化 `opacity: .32`，`.aw-master-grid` 设 `column-gap: 32px`，`.aw-master-workbench` 为唯一滚动层）、`xsm`（共享只读子视图，单列跨页，见 §6.1）。

### 3.2 增量读缓存与防卡顿（`loreArticleUnit.js` + `ui.js`）
- 为避免切换图鉴页或 850ms 轮询期间反复深度冻结/重建目录造成 O(N²) 卡顿，`src/ui.js:63-86` 使用 `awLoreCodexCacheSignature` 与 `awLoreGetCodexCache`，在同一次数据修订（`UI._codexDataRevision`）内复用 `awLoreCachedDomainCodex` / `awLoreCachedDomainState` / `awLoreCachedEvaluatedState`，并在空闲帧通过 `awLoreScheduleCodexCacheWarm` 与 `pageRegistry.prewarmDomainPages` 预热相邻域缓存。

**外部图鉴页 SDK**（`src/ui.js`、`codexPageRegistry.js`、`codexPageTheme.js`、`splitShellUnit.js`）：

- `AstariaWeather.ui.registerCodexPage` 可声明 `colorScheme: 'light' | 'dark'`、`themeTokens` 与 `styleCss`。令牌只接受 `--aw-*`（含 `--aw-book-*`）与 `--theme-*`，拒绝分号、花括号、URL、转义等危险值。激活时覆盖弹窗根节点，切离恢复宿主配对主题，焦点/存储刷新也维持页级令牌。`styleCss` 是受信扩展的原样 CSS，不是沙箱；请用独立类或 `[data-aw-codex-domain]` 限定作用域。样式随页面注册驻留宿主 head，同 ID 替换、`unregisterCodexPage(id)`、销毁时清除。
- 非天象页 `header.browseToggle` 缺省读写 `pageState.browseAll` 并标记 `_ephemeralBrowseAll`，切页/关闭复位；显式 `onToggle` 优先。`requestRender(true)` 在渲染后复核 `hasRedDot`，签名未变不改耳签 DOM。`ui.units` 追加原绑定 `esc(s)`、`renderUiIcon(key,size,opts)`、`renderCodexDetailCard(spec)`、`openCodexConfirmDialog(UI,spec)`、`showCodexDomNotice(UI,message,isError=false)`。
- 内置注册入口标记 `isBuiltin:true`。总控仅在有附属页时显示「附属扩展页签」，开关更新 `store.getPrefs().disabledCustomPages`；隐藏不卸载，当前页被禁用优先回天象或总控，不改域投递。通过 TOP `astaria:ready` 获取 `{api,ui}`，用 `api.environment.getPublicSceneSummary()` 展示已披露现场；`astaria:floor-rollback` 读取 `detail.cutoffFloor`（或订阅 `rollback`），详见引擎手册 §4。

#### 3.2.1 纯世界书声明式图鉴页（`custom_*`）

定义和条目示例见 `ENGINE_REFERENCE.md` §4.2。工坊分类匹配与标题诊断由后端完成，页面只消费已注册的域与条目。清单是数据，不是 `registerCodexPage` 的脚本参数，不能提供渲染函数、原始 HTML 或 `styleCss`。无需单独调用 SDK 注册。

- **页面归属**：`codexPageRegistry.syncManifestPages` 按数据修订从 `api.domains.list()` 发现域，由 `codexManifestPageFactory` 读取 `api.authoring.getDomainMeta(id)` 生成页面。`pageSource` 优先级为 `builtin > script > manifest`；保留内置 ID（含 `books`），同 ID 脚本页覆盖期间保留清单页定义，注销脚本后若清单仍在则恢复。清单消失不撤掉脚本页。替换时释放旧页面与页面状态；总控 `disabledCustomPages` 只控制显隐。
- **耳签与导航**：`order` 默认 70，有限数值限制在 60–98；`iconKey` 只认内置单色图标。可见页数超过 6 时，`splitShellUnit` 使用 `.aw-ear-rail` 滚动轨、当前序号/总数及 `[data-aw-page-step]` 前后循环按钮，支持上下方向键，活动签滚入视野。只有耳签轨允许沿自身轴滚动，书页、抽屉及筛选栏不得横溢。深链打开时重置检索、过滤与临时查看。
- **静态与抽样**：`mode: 'codex_only'` 只显示条目计数，不读本轮抽中作为收录，不提供权重、静音、雷达或正文线索动作。旧抽样页仍可显示 `pickedIds`、池策略和 `layout.showNDimRadar`。两者共用全览，均不显示五域的「当前地区」开关。
- **目录与检索**：`layout.preset` 取 `parchment-journal`（默认）、`field-archive` 或 `compact-cards`。`groupByField` 默认首个 `select`，空串为平铺；`subtitleField` 指定副标题。`filterFields` 只取前两个不同且可用于目录的字段，和排序同排，第二行搜索；未指定时回退分组键或首个可用 `select`，少量短公开选项可用旧式按钮。受限字段不枚举预设 `options`，只使用当前可见值。目录按钮使用 `data-aw-cd-pick="row:N"` 而非真名 ID。
- **字段与遮罩**：`loreDomainCacheUnit.resolveCustomManifestLayout` 剔除重复键与保留的样式、原始 HTML 等声明。`layout.hideWhenLocked: true`（兼容 `maskMode: 'locked' / 'encounter-silhouette'`）遮住未收录名称，并令未写 `visibility` 的字段默认锁定；否则名称和未指定可见性的字段默认公开。显式 `public` 始终可见，`locked` 或未知值按受限处理。`awLoreManifestView` 为分组、副标题、筛选、搜索及排序提供同一投影；单节偷看仅改变阅读区，查看名称不连带揭开字段。
- **详情分槽**：`awLoreManifestArticleParts` 向共享详情卡提供 `pill`（最多四枚，超额转属性格）、`illustration`、`quote`、`meta-grid`、`section`、`hook`；`prompt-only` 即使全览也不显示。插图与 `prompt-only` 不作目录字段。文本转义，空值略过；锁定节保留标签与独立 `cd:<key>` 遮罩。插图仅允许通过校验的绝对 HTTP(S) URL；锁定时是无链接的本地图标遮罩，不像生物剪影那样加载原图，临时查看后才为该字段创建图片，支持盖回。
- **状态边界**：收录看 `api.codex.getDomainCodex(id).unlocked / manualUnlocked`，抽样页另看本轮选中；不从 UI 乐观缓存复活旧记录。切条（含检索、筛选导致的自动改选）、切页或关闭时清空临时查看和全览；只在显式补录或撤回时调用 `manualRecord / revokeManualRecord`。手录表中内置域补录不随楼层回退；`custom_*` 仅清除截止楼之后的有效楼号记录（写 `null` 墓碑）。离线截短保留现存末楼，已识别的重骰不保留被重骰楼；离线同楼替换不能仅凭楼号判定（见引擎手册 §4.2）。`textFloatTermIndexUnit` 跳过 `textFloatHighlight: false` 的视图及其行，不影响完整图鉴；`textFloat.js` 对迷你图鉴标签与标题转义。
- **主题隔离**：`presentation.themePreset` 支持 `obsidian-shadow / arcane-slate / warm-folio`；`inherit` 且无其他有效覆盖时沿用宿主。`colorScheme` 限 `light / dark`，`cssVars` 只读纸面、深底、墨色、次字、黄铜、亮黄铜与边线等白名单十六进制色。主字对两层底色对比度至少 4.5，次字和黄铜至少 3；无效配色回退，切离还原宿主值和优先级。回归见 `tests/manifest_codex_factory.test.js`。

### 3.3 四套主题与两条永久美学禁令
- 支持 `journal` / `parchment` / `archive` / `minimal` 四套主题。
- **禁令 1**：前端源码、图标、文案、测试与文档 **100% 零彩色 Emoji**，图形统一走 `src/icons.js` 单色 SVG。
- **禁令 2**：严禁在图鉴与开幕扉页引用暗红棕 `--theme-primary-bg`（`#8b3a2b`）。

---

## 4. 五域统一图鉴与 `sectionFloors` / `imageUnmasked` 严格遮罩契约

玩家看到的六类内容（天象、现象、魔物、植物、材料、书籍）通过后端注册域与前端单管线协同呈现：后端注册 `weather / creature / phenology / material / book`（植物按 `creature / plant` 标识并与魔物在生物页合流，`material` 与 `book` 均为独立顶层页签，`master` 为总控页）。

### 4.1 生物页唯一合流管线（`creatureCodexPage.js` + `src/ui/units/creatureResourceUnit.js`）
- **委托名录与现场分离**：瓦伦蒂亚委托名录的 `城外·子区名` 仅标示任务目的地，不表示当前街道存在该物种。图鉴概率、雷达和收录仍只读原有遭遇与披露 DTO，不从名录反推入池或解锁。
- 魔物（`monster`）与植物（`plant`）统一在生物图鉴页合流，页面可见性取决于 `isDomainEnabled('creature') || isDomainEnabled('plant')`；两者均启用时顶栏显示 `全部 (N+M) / 魔物 (N) / 植物 (M)`，仅启用其一时自动切换至对应子域视图并隐藏已关闭子域入口，筛选区严守两行紧凑排布（`生态频度 ▾` 与 `批量 ▾` 均收纳为点击展开弹层，与现象域的 `性质/分类/状态/排序` 下拉两行排布一致）。
- `setupKey`、`headKey`、`filterKey`、`bodySig` 四个增量签名首位必须拼入 `activeSubkind` 与 `monsterEnabled/plantEnabled`，防止切页死锁。

### 4.2 `sectionFloors` 与 `imageUnmasked` 唯一真理门控红线（v2.1.1 核心契约）
无论在**图鉴详情页**还是**正文悬浮小窗 / 远景卡片**，魔物与植物的文本段落与插画解盲必须严格以 `api.codex.getDomainCodex(...)` 返回的 `sectionFloors`（或魔物 `fragmentLights`）与 `imageUnmasked` 为唯一真理源：

1. **魔物门控**（`src/ui/pages/creatureCodexPage.js:783-820`、`src/ui/units/textFloatTermIndexUnit.js`）：
   - `baseImageUnlocked = Boolean(unlockedCard) && (explicitUnmasked !== false || Boolean(manual.appearance || encounter.appearance))`；
   - 仅当 `view.browseAll || baseImageUnlocked` 时展示全彩原图并允许打开原彩灯箱；否则一律纯黑剪影（`filter: brightness(0)`、`alt=""`、`aria-hidden="true"`、无 `title`、禁开原彩灯箱）。
   - 字段级遮罩以 `fragmentLights`（`encounter` + `manual`）逐节控制，未解锁字段保留小标题并在标题下渲染可点击单节偷看的遮罩块，严禁 `.filter()` 删掉未解锁节。
2. **植物门控**（`src/ui/units/creatureResourceUnit.js`、`src/ui/units/textFloatTermIndexUnit.js`）：
   - 通过 `creatureResourcePlantGateKeys` 解析多别名键（`entryId / id / codexId / w3Id / name / plant:<name>`），优先读取 `getDomainCodex('plant')` 的 `sectionFloors` 与 `imageUnmasked`（旧宿主无独立 `plant` 键时回退 `getDomainCodex('material')`）；
   - `creatureResourcePlantSectionUnlocked` 逐节判断 `story / definition / appearance / occult / harvest(growth) / links / use_i(usage)` 是否已点亮；
   - `baseVisualUnlocked` 仅在 `known && (explicitPlantMask || plantAppearanceLit)` 时为真；远景未近观（`imageUnmasked: false` 且 `appearance` 未点亮）时即使已建卡，插画仍严格锁定纯黑剪影；
   - `isPlantFullyUnlocked` 要求视觉已解盲且全部字段节均已点亮，未全亮时保留逐节遮罩点击临时偷看与 `[问正文]` 动作。
3. **只读临时例外边界与五域统一遮罩交互**：
   - 五域详情页顶部已全面移除独立的整卡「偷偷看」按钮，仅保留 `[告诉正文]` / `[问正文]`（书籍详情页不提供正文线索动作）；每个未解锁段落/暗层块均保持可点击单块独立临时翻开与再点盖回。
   - **视觉与文案统一**：五域未揭开遮罩统一采用魔物斜纹实心遮罩样式（`repeating-linear-gradient(-45deg, ...)`）且**不呈现任何提示文字**（仅保留无剧透无障碍属性）；单块翻开态一律取消整行横幅与大按钮，统一改为在块边角呈极简小字 `临时偷看 · 点击盖回`（`.aw-peek-corner-note`）。
   - `[全览]`（`UI.*.browseAll` / `pageState.browseAll`）与单块临时偷看（`pageState.peek`）**仅存在于前端内存视图态**，关闭弹窗或切页立即经 `resetEphemeralPeeks()` / `clearCreaturePeek()` 清空（`src/ui.js` 的 `renderCodexModal`）；**绝不回写任何聊天变量/本地持久化存储，绝不回流污染后端 Prompt 注入**。
4. **书籍域「彻底全遮罩」高保密、配图与右半区零重复契约**（`src/ui/pages/bookCodexPage.js`）：
   - **页头、地域今日新刊与书店购书/追刊入口**：页头采用与其他四图鉴一致的 `已收录 X/N` 胶囊与按地域门控（`isPublishedTodayHere`）统计的 `今日新刊 N` 胶囊（不因玩家暂处野外掩盖当前大区新刊，也不把异区报刊混入本区今日新刊）；不设传统随机池/权重按钮及正文推送按钮。正文字色对齐魔物/材料详情卡片的 `--aw-ink / --aw-muted` 令牌。书卷外观与版本装帧紧凑衔接无冗余空白；章节小标题单次渲染不重复；地理归属区以「流通地域」呈现。仅在书籍处于可见态（已揭示、全览或已翻开书名）且 `isPurchasable`（非期刊 `公开/流通` 或任意期刊含 `典藏`）时，在右上操作区呈现 `[买这本]`（期刊额外呈现 `[问最新一期]`），通过 `api.codex.queueBookShopIntent` 排入下轮独立 `<book_shop_prompt>` 并弹出独立可拖拽 Top-Portal 轻提醒条 `#__aw_book_shop_toast__`（`bookShopToastUnit.js`，独立位置键 `aw_book_shop_toast_pos_v1`、实测宽高视口钳制、与 `#__aw_memo_toast__` 及 `memoShare` 彻底隔离，`main.js` `rootNodeIds` 负责销毁清理）；非期刊 `典藏/孤本/失传` 严格不展示购书入口。
   - **可选配图与剪影红线**：条目带有有效 `http/https` 直链 `imageUrl` 时复用共享 `renderCodexIllustrationHtml` / `bindCodexIllustrationEvents`；未揭示且非全览时严格呈纯黑剪影（禁开灯箱、零 URL/域名/真名泄露），已揭示/全览时展示实图并支持灯箱，加载失败保留 `.aw-codex-img-box` 原地降级与重试；无图条目保留纯装饰无文字单色书卷纹章 `[data-aw-book-emblem="1"]`。
   - **彻底全遮罩与单条临时全翻开（所有分级一视同仁，含 `公开 / 流通`）**：未揭示书籍在左栏目录项书名与外号统一遮罩为 **`??? · 未知典籍`**（DOM 不渲染隐藏书名/外号，未揭示且非全览时检索仅命中公开非剧透元信息，装帧版本名与详情不入未揭示检索桶）；当玩家在右栏临时翻开该书书名（`title`）或点击该书卡片上的「临时翻开本条」纯前端只读切换按钮时，左栏该条目同步临时显示真实书名（其余书籍保持遮罩），切书/切页/关窗立即复位且零持久化回写。装帧版本与版本明细合并为单一 `bindings` 遮罩块一次翻完/盖回；书名、背后的故事、表层记述、暗层真意、各章、阅读收获、开启神秘学时的定性栏及含剧透的关联词条一律支持无字斜纹遮罩块（`[data-aw-book-mask]`）点击单块翻开与边角 `临时偷看 · 点击盖回`。神秘学开关关闭时仅隐藏定性栏，完整保留正文中所有魔法/星曜/炼金描写。

### 4.3 `renderCodexDetailCard` 七槽锁定、双重脱敏与统一排序
- 五域及 `custom_*` 详情卡统一由 `renderCodexDetailCard`（`loreArticleUnit.js`）按严格 7 槽次序组装：
  `Slot 1 (.aw-card-head)` → `Slot 2 (.aw-chip-row 22px 锁高)` → `Slot 3 (状态/偷看横幅与首次收录)` → `Slot 4 (全彩/剪影插画框)` → `Slot 5 (.aw-lore-meta 无剧透基线摘要)` → `Slot 6 (.aw-creature-dossier 逐节遮罩档案)` → `Slot 7 (.aw-lore-hook 强制垫底槽 + 可逆手动补录)`。
- **双重脱敏**：`formatCodexEntryIdentity` 剥离分类 `- / ·` 后缀与真名重合词；`extractShortGradeLabel` 将超长带括号品质说明浓缩为 ≤13 字无剧透简标，防跨中缝与防剧透。
- **统一两级搜索引擎与目录排序**（`directorySortUnit.js` + `filterToolbarUnit.js` + 各域适配器）：
  - **两级搜索匹配与优先级**：全域（天象/星穹、现象、魔物、植物、材料、Manifest `custom_*` 及随文迷你图鉴）统一经 `codexSearchEvaluate` 评分排序。**1 级命中（`searchTier = 1`，排最前）**匹配已揭晓条目的真名、外号/别名、显示标题与分类副标题（经 `codexSearchNormalize` 做 NFKC 大小写、空白、书名号及中点/连字符归一化与子串匹配，精确全等 > 别名全等/前缀 > 子串，且主动命中 1 级时不受 `codexOnly` 压底遮蔽）；**2 级命中（`searchTier = 2`，排在 1 级之后）**经 `codexSearchBuildGeoTokens` 匹配关联大区、子区、城市/出现地点、地貌与生境（子区/城市自动向上归并所属父大区如「恒风草原/风信子城 → 兽族大草原」，而 `unrestricted` 全大陆广域条目仅索引「全大陆」不虚标单区）；**3 级命中（`searchTier = 3`）**匹配其余已解锁档案正文。清空搜索即时恢复原序。
  - **严格防剧透搜索门控**：未解锁/未解盲（`sectionFloors` / `fragmentLights` / `imageUnmasked` 未开放且非 `browseAll` 全览、非单条 `peek`）的魔物、植物、材料等条目，严禁把隐藏真名、外号、含真名的 `entry.id`、未解锁地区或未点亮档案节放入检索桶；仅在已解锁（对应信息可见）或显式 `[全览]` 模式下才开放对应已暴露字段匹配。
  - **搜索输入顺滑保焦**：`filterToolbarUnit.js` 与 `ui.js` 在周期 `tick()` / `store` 刷新及实时过滤重绘期间保持 `input.aw-codex-search` 同一 DOM 节点、焦点与光标选区（`selectionStart / selectionEnd`）不丢失，生物页切换 `[全览]` 保留当前搜索词。
  - **无搜索常态排序**：`searchTier === 0` 时归一化元数据携带 `codexOnly`；所有排序模式（概率、名称正反、已录、图鉴原序）均先把仅图鉴条目压到目录末尾，组内排序同样生效，组壳顺序与成员归属保持不变。`prob_desc` 在非仅图鉴桶内优先 `pinTop → inHerePool → probFrac → isCollected`；`name_asc / name_desc` 先按 `isRevealed` 分桶，遮罩桶严禁把隐藏 `entry.name` 传入比较器。
  - **五域共享顶栏「当前地区（按大区匹配）」筛选契约**（`splitShellUnit.js` + `directorySortUnit.js` + `codexPageRegistry.js` + 五大图鉴页）：
    - 所有带 `browseToggle`（「全览」）的五大图鉴页（天象、生物［含全部/魔物/植物子页］、现象、材料、书籍）在 `splitShellUnit.js` 顶栏紧邻「全览」右侧统一渲染「当前地区」开关（`data-aw-cx="toggle-here-only"`，`aria-pressed`，共享 `UI.codexHereOnly` 默认 `false`；现象页移除旧左栏「仅看当前地点」重复按钮，将其 `onlyHere` 统一对齐至顶栏大区筛选口径，`openCodexForTerm` 深链跳转自动复位 `codexHereOnly = false` 防目标词条被过滤）。
    - 统一调用 `directorySortUnit.js` 的纯函数 `codexResolveCurrentRegionInfo(UI, api, opts)` 与 `matchesCurrentRegion(entry, regionId, options)`：以 `snapshot.location.regionId`（**大区粒度**）为准——凡 `v2GeoScope / geoScope / rule / authoredGeo / fields` 覆盖该大区、该大区下任一子区或城市/区域（如身处瓦伦蒂亚 `trees_valencia_city` 时，无尽树海中部/北部/南部子区的条目均可见）以及全大陆/无地域限制（`unrestricted / globalScope / allRegions`）条目均纳入可见；显式排除整个当前大区（`excludedRegionIds` 含 `regionId`）或仅属其他大区的条目一律过滤。
    - 严守防剧透与边界安全：筛选仅做只读集合收敛，绝不揭开未解锁条目的黑影剪影、隐藏真名或遮罩正文，保持 `codex_only` 沉底与既有排序；待机无位置（`awaitingWorldTime` 或 `regionId` 为空）或筛选为空时不报错崩溃，统一在目录顶槽（`data-aw-codex-pool-summary="1"`）展示本大区计数或「暂未获取到当前所在地」温和提示，并在空状态提供 `[data-aw-cx="reset-here-only"]`「查看全部地区」一键重置。
  - **条件必现未收录目录字色微染（`.aw-codex-item--guaranteed-masked`）**：天象与现象域中 `scheduleKind === 'guaranteed_scene'`（`刷新模式: 条件必现`）的条目在未揭晓态不额外堆叠胶囊徽章、不添加紫框或底色渲染，仅将左栏目录项的 `??? · 未知...` 标题字色微染为克制的古书典藏暮紫（`#5b338a`），提示玩家该未知条目属于满足特定时空条件即必现的史诗造景；一旦自然收录、全览或临时翻开，即刻恢复常规墨色排版。

### 4.4 植物随机池概率与生态频率来源契约
- 跨改名身份用后端返回的 `stableId`（域前缀 + 原样编号），不可将 `code` 转数值或拿宿主 UID 拼接。正文、标签、背包及随文高亮仍用可读名/外号，不向模型要求编号；`sectionFloors`、`fragmentLights`、`imageUnmasked` 的权限含义不变。扫描告警由 `api.debug.getScanWarnings()` 提供，包含 `DUPLICATE_ENTRY_CODE` 与 `UNKNOWN_REFERENCE_ID`。
- 纯底色卡仅属于资源域 `ambientPlants`，不得将此集合并回图鉴、概率分母或高亮索引；`ambientRole: 'dual'` 仍按正常卡显示一次。底色投影不代表收录或解盲。普通植物行的 `kinAffinity` 已计入权重和池内占比，界面不可再乘。
- 植物目录、详情与排序只消费后端 `getEntryPresentation({domain:'creature',subkind:'plant',entryId})` 的 `probFrac`；资源行 `probability` 仅作兼容回退。前端严禁用 `weight/totalWeight` 重算，因为真实概率是 `wildAppearChance × poolShare`，且随机分母只能是 `material` evaluated state 的 `plantPoolSummary.totalWeight`。
- 植物概率文案统一为 `本区概率 xx%`，`probFrac === 0` 时详情标题下方第 4 枚胶囊保持简洁 `本区概率 0%`（严禁新增第 5 枚胶囊），并在目录单枚胶囊尾部与详情 `.aw-creature-pool-summary` 的 `0%` 旁按后端细分 `probabilityReason` 区分展示轻量小提示：本地与当季满足但因城镇/室内（`wild_gate_closed`）、已收录（`collected_rumor`）、近观中（`near_active`）或时段/天色未达远景门槛（`rumor_only`）而不占野外远景池时，目录显示 `本区概率 0% · 风闻不占池`、详情摘要在 `0%` 旁以 `calc(11.5px * var(--aw-font-scale, 1))` 的 `.aw-note-muted` 标注 `（风闻名录不占随机池）`；真正跨区（`geography`）、非当季（`season`）、手动屏蔽（`muted`）等未准入状态则标注 `跨区 / 非当季 / 已屏蔽`，绝不与风闻名录混淆。`null` 使用统一占位 `本区概率待演算`；不再使用「野外随机显现」「伴生显现」等通道术语。仅图鉴仍显示「仅图鉴 · 不随机刷新」并参与统一压底；材料保持「按需唤醒 · 天象伴生」且绝不展示随机概率。
- 魔物目录、排序、详情摘要与生物雷达统一消费 `codex.getEntryPresentation(ref)` 的 `poolSource / probFrac / activeHere / guaranteedHere / radarProbabilityReason`。`poolSource === 'companion'` 时，`companionProbability` 与 `probFrac` 同值，`companionEligible` 与 `activeHere` 同值；权重与门控只读 `companionWeight / companionReason`，禁止回退野生行。`companionReason === 'not_evaluated'` 必须显示「待演算 · 暂无本区伴生评估」（目录胶囊显示 `本区概率待演算`），不能显示成野生池 0%，也不能泄露野生雷达的 gates/tips。野生魔物未产生评估行（`probFrac === null`）时目录与详情一律显示 `本区概率 —`（严禁把 `null` 强转 `0` 误导为 `本区概率 0%`）；已评估且 `probFrac === 0` 时若因场景冷却或近观占槽阻断，同步透出 `冷却中` / `近观优先` 短因。仅当老夹具完全没有 `radarView` 时才兼容读取 evaluated state 的 axes/gates/tips。
- `formatCodexEntryIdentity` 对 `魔造使魔-*`、`魔造生物-*`、`人造造物-*` 统一归一为 `macroCategory = '魔造'`，同时保留揭示后的 `fullClassification` 原分类；即使 `entry.category` 仍是未预处理旧值，选「魔造」也必须命中全部魔造条目，目录徽章显示归一后的大类。
- 魔物与植物的地理展示优先消费 `authoredGeo.places → subRegions → regions → macroScopes` 的作者原词；禁止再用 `REGION_BY_ID` 或“13 个大区”阈值把精准地点/子区泛化成父大区。植物与材料摘要同样按此优先级读取 DTO，DTO 缺失时才兼容原始字段。
- 所有魔物（`wild / companion / codex_only`、已评估或 `row` 缺失）必须使用同一个 `renderNDimViewHtml` 生物雷达，直接渲染 `getEntryPresentation(ref).radarView` 的 `regionName / axes / gates / formula / tips`；严禁保留伴生特异化小 div 或 `!row` 空返回。轴值为 `null` 时保留三维图形但显示 `—`，无区间显示「不限」，`ok:null` 门控显示中性「—／待定」并通过 tooltip 暴露 `detail`，不得误判为失败或输出 `NaN / null–null`。雷达公式只读后端 `radarView.formula`，前端不得重算覆盖。
- 植物详情消费 `probFrac / wildAppearChance / poolShare / randomPoolEligible / probabilityReason / terrainAffinity`：随机池植物可展示「野外触发 × 池内占比」诊断，`impact_guaranteed` 不伪装成随机 100%；`terrainAffinity` 只展示软加权，地貌仅取中文 `requiredLabels` 或中文作者原词 `requested` 并去重，严禁把内部 `required` 英文 tag 写入用户可见文案。
- 天象/星穹、现象、魔物、植物、材料及自定义页的排序元数据必须传 `codexOnly`（`admission.poolEligible === false` 或 `channel === 'codex_only'`），由共享排序器在所有模式统一定稿。
- 植物页顶部汇总只读 `plantPoolSummary.{randomPoolCount,wildAppearChance,eligibleCount,guaranteedCount}`；`rarityLabel` 可在已揭示详情中展示，但必须同时保留 `rarityLabelSource` 语义，且不改变 `sectionFloors` / `imageUnmasked` 门控。

### 4.5 手动补录、撤回与临时查看
- `codexActionConfirmUnit.codexRunManualRecordWithConfirm` 在确认补录后清除临时查看，经 `overlayManager.recordCodexManualEntry` 调用 `api.codex.manualRecord(ref, meta?)`；撤回走 `revokeCodexManualEntries → api.codex.revokeManualRecord(ref)`。这是图鉴收录操作，不改世界书、不强塞次轮提示，和 `[告诉正文] / [问正文]` 分开。正文书架也可对未收录书调用 `manualRecord`。
- `getDomainCodex` 区分 `manualUnlocked / naturalUnlocked / sources`。魔物手动碎片和遭遇碎片分别记账；撤回不抹掉剧情收录。手录表中的内置域不按楼层截短清除；清单页手录跟随楼层回滚（§3.2.1）。`codexManifestPageFactory` 仅对未收录且有名称或有效正文遮罩的条目提供补录；手录且非本轮抽中才提供撤回。`peek / browseAll` 不产生手录。
- 生态频度的 `authored / weight / inferred` 是展示来源，权重推导和推断不变成作者声明；手录也不改变原始权重或入池资格。

---

## 5. 正文方案二直读双卡片、局部 DOM 原位更新与 `.TH-render` 隔离红线（`src/textFloat.js`）

### 5.1 方案二：直读原生消息文本（零外挂酒馆正则）

`textFloatTermIndexUnit.buildPublicTermIndex` 每次重建按后端域各取一次图鉴与评估状态；植物和材料分键，不跨重建复用。

由于 SillyTavern 内置 DOMPurify 会在渲染 Markdown 时剥离或转义自定义 XML 标签 `<world_appear>` 与 `<books_info>`，前端采用**方案二：直读原生楼层消息文本**，彻底摆脱对外部酒馆正则脚本的依赖：

1. **原生文本读取**（`readRawFloorMessage`，`src/ui/units/textFloatStreamUnit.js:88`）：
   - 从 `.mes[mesid]` 解析楼层号 `floorId`，优先调用 `host / host.TavernHelper / host.top / host.top.TavernHelper` 的 `getChatMessages("${floorId}-${floorId}")`，次选 `SillyTavern.getContext().chat[floorId]`；
   - 自动跳过用户消息（`is_user`）、系统消息（`is_system`）以及仍在流式输出中的消息（`complete === false` / `extra.is_streaming === true` / `streamingProcessor.isFinished === false`）。
2. **标签解析与思考块过滤**（`renderDisclosureCardsInMesText`，`src/ui/units/textFloatDisclosureUnit.js:37`）：
   - 先经 `bookTagStripHiddenBlocks` 剥离成对、DeepSeek 预填孤立闭合 `</think>`、HTML 转义 `&lt;think&gt;` 及尾部未闭合的 `<think>/<thinking>/<thought>/<reasoning>/<cot>/<recorder_thinking>` 思考块与隐藏注入块，再以 `TAG_SCAN_RE` 扫描原生文本中的 `<world_appear>...</world_appear>` 与 `<books_info>...</books_info>`（同时兼容未净化 DOM 字面标签与 `&lt;...&gt;` 转义态）；
   - 依据 `desiredSig`（含楼层、目录状态、原生文本与条目 `unlocked / imageUnmasked` 状态指纹）做幂等差分，无变化时跳过重绘。

### 5.2 DOMPurify 下的双卡片渲染与 3D 翻面交互
1. **远景生态掠影卡 `.aw-world-appear-card`**（`src/ui/units/textFloatDisclosureUnit.js`、`src/textFloat.js:1084`）：
   - 居中自适应宽度：`syncAppearCardAspect` 根据立绘真实宽高比 `nw / nh` 动态写入 `--aw-appear-card-w`（横图 `ratio >= 1.18` 取 `620px`，竖图按 `clamp(340, 620, round(480 * ratio + 52))` 自适应）；
   - **3D 翻面**：有配图时正面展示立绘（`data-aw-image-unmasked="0"` 锁纯黑剪影 + 「远景未知剪影」印记，`data-aw-image-unmasked="1"` 展示全彩真容），点击 `.aw-appear-flipper` 触发 `toggleAppearCardFlip` 沿 Y 轴旋转 `180deg` 至背面「远景目击纪要」；翻到背面时按当前快照环境重新调用 `getRemoteAppearance`，仅以非空字符串 `text` 局部更新 `.aw-appear-hook-prose.textContent`，禁止字符串化对象或重建 DOM；
   - **循迹近观/上前细看**：按钮由 `isNearInspectionPending(target, floor)` 派生为可撤销切换态（魔物按钮文案为「循迹近观」，植物采用场景中性文案「上前细看」，行动引导句为「上前靠近查看远处那株...」/「上前靠近查看『...』」，避免无雾场景出现违和预设动作）；首次点击调用 `triggerNearInspection` 后只更新 `data-aw-near-pending` 与按钮文案，**严禁提前修改 `data-aw-image-unmasked` 或图片遮罩**。预约成功时经 `findTavernChatInput` / `writeTavernChatInput` 将防剧透行动句追加到酒馆输入框：未解锁只使用大类安全指代，解锁后才允许真名；只有本次控制器实际追加的片段才记录所有权与区间，再次点击调用 `revokeNearInspection` 时仅摘除该精确片段，玩家预先手写的同句、其他文字与格式必须原样保留。`pendingNear` 订阅只原位刷新已有按钮，`codex` 订阅同步原位刷新已有远景卡遮罩态，全程不重写 `.mes_text`。
2. **图鉴点亮横幅 `.aw-books-info-banner`**（`src/ui/units/textFloatDisclosureUnit.js`、`src/textFloat.js:1132`）：
   - 紧凑居中横幅，展示本次新点亮的条目真名与字段胶囊；渲染时把已解析的 `data-aw-books-domain` 写到横幅上，点击 `activateBooksInfoJump` 优先直接读取该域并按魔物/植物归入 `creature` 打开顶层完整图鉴。横幅不绑定 DOM0 `onclick`，只由文档级 `click` 委托处理，并用 `_awDisclosureHandled` 保证一次点击只跳转一次；域缺失时才使用 `TF.publicIndex` / 同修订 matcher 缓存查表，禁止每次点击全量重建目录索引。
   - `openCodexForTerm` 优先走 `renderCodexModal` / `requestRender` 的图鉴轻路径，只有旧上下文缺少该入口时才回退 `renderAll`；打开图鉴保持 `cm.style.display = 'flex'`。`buildCatalogMatcher` 按 `getDisclosureIndex().revision + bracket` 缓存同修订结果，`creatureResourceCollectPlants` 按 state/catalog/materialState 身份复用同轮收集结果。

书籍正文边界：`bookCodexPage` 的 `bookFormatRichTextHtml` 将 `chapters[].text` 作为纯文本转义并把换行转为 `<br>`，不解析 Markdown。图鉴使用本地完整章节；模型槽的授权投递或预算节选不改变图鉴遮罩、书单与展卷 DTO，偷看与全览也不授权模型读取。

正文书籍封面数据：两类当楼白名单 DTO 均有 `imageUrl`。未授权或未配图时为空；不得凭当前 `unlocked` 按书名回查原图，避免把后来收录的图片带回更早楼层。`bookShelfCardCoverHtml / bookShelfCardBindCovers` 共用静默 SVG 书封；仅授权的 HTTP(S) 链接生成无标题、空 alt 的缩略图，失败移除 src、保留原框印记。原文和封面差分键存 WeakMap，撤权重绘。`textFloat.syncBookTheme` 在新建与签名命中时同步 `data-aw-book-theme`，`getAwBookThemeCss` 为图鉴和正文书架、展卷共用 journal / parchment / archive / minimal 四组令牌；仅换肤不重建书卡。

3. **交互书单卡 `.aw-book-shelf-card`**（`src/ui/units/bookShelfCardUnit.js`、`src/textFloat.js`、`src/ui/styles/textFloatStyles.js`）：
   - 流式结束后由 `renderBookShelfCardsInMesText` 直读原生消息解析 `<world_book_shelf>场景名</world_book_shelf>`（支持 `场景名｜《书名》` 显式子集，兼容 DOM 字面与转义态；`textFloatUnclosedDisclosureTag` 同步保护未闭合 `<world_book_shelf>` 防止流式期误插）；
   - 核对当楼 `api.codex.getFloorBookShelf(floor)` 的 `shelfIds` 白名单与本地合法目录：不存在或不在本轮白名单内的虚构书名一律静默剔除，全伪造或空池时整卡不渲染并同步剥离被酒馆剥壳后的残留裸文本；残留文本替换具独立行界保护与句尾拼接清理，不误伤普通叙事段落；
   - 羊皮纸左黄铜线紧凑书单卡：仅展示书名、当地装帧品质、期刊状态与表层 `publicSummary`，严禁泄露 `hiddenSummary`、正文章节与 `readingGain`；100% 单色 SVG 图标（`src/icons.js`），零彩色 Emoji，卡片根节点由 `textFloat.js` 同步注入 `--aw-font-scale`，`<12px` 字号统一乘 `var(--aw-font-scale, 1)`；
   - 按钮交互：城内显示「购入 / 询问新刊」，野外或非可购典藏孤本显示「拾取翻阅」，点击联动 `api.codex.queueBookShopIntent`（`buy / latest / pickup`）弹出 `#__aw_book_shop_toast__` 并在 `#send_textarea` 追加/再次点击精准撤销行动短句（顶部浮条点击取消同样同步撤回输入框短句，且 `#__aw_book_shop_toast__` 已纳入 `src/main.js` `cleanupTopMountedUiNodes` 清理列表）；同时提供「收录图鉴 / 查阅图鉴 ▸」按钮，严格走 `opts.onOpenCodex(termName, 'book')` 契约直达书籍图鉴详情；`.aw-book-shelf-card` 与 `[data-aw-book-shelf="1"]` 纳入 `isProtectedNode` 保护跳过列表，兜底插入仍严格走 `appendBeforeProtectedTail` 位于 `.TH-render` 之前。
4. **典籍展卷 / 书刊收录横幅 `.aw-book-read-banner`**（`src/ui/units/bookReadBannerUnit.js`、`src/ui/units/bookTagDomUnit.js`、`src/textFloat.js`、`src/ui/styles/textFloatStyles.js`）：
   - 严禁复用魔物/植物专用的 `<books_info>`（防管道符协议串台、防分节门控与整书解锁+`hiddenSummary` 独立遮罩异构冲突、防 `《》` 书名号词条高亮误包书籍）；使用独立随文标签 `<world_book_read>书名</world_book_read>`（紧跟在描写翻阅该书的叙事段落后立即输出，不拖到全文最末尾；`textFloatUnclosedDisclosureTag` 同步保护流式未闭合标签）；
   - 流式结束后由 `renderBookReadBannersInMesText` 直读原生楼层文本，剥离思考块与隐藏注入块，经 `api.codex.resolveFloorBookReadItems(floor, titles)`（按 `cutoff = floor` 截断重放当楼白名单）校验：未剥壳宿主按原始 `tagIdx` + 文本精确替换对应 `<world_book_read>` 节点（杜绝“前伪造+后合法”多标签下标错位），DOMPurify 剥壳宿主依托 `bookTagDomUnit` 前后文锚点支持独立成段、`<br>` 分行及同行内联残留的原位拆段挂载与清理，虚构书名、`失传` 书、`仅图鉴` 书及不在当楼 `readEligibleIds` 的场外未持有书一律静默丢弃且绝不误删段落正文中正常提及的书名；
   - 羊皮纸左黄铜竖线轻量横幅（100% 单色 `book_tome / periodical_issue / stk_scroll` SVG，零彩色 Emoji，同步注入 `--aw-font-scale`）：固定章节书显示「典籍展卷 《书名》 · N 节正文章节已收录图鉴 ── 翻阅真本 ▸」，期刊或无固定章目书显示「书刊收录 《书名》 · 档案已点亮 ── 查阅图鉴 ▸」；
   - 点击或焦点下按 `Enter / Space` 直调 `opts.onOpenCodex(item.id, 'book')` → `openCodexForTerm(termName, 'book')`：非空 `termName` 深链自动设置当次 `UI._codexHeroDeferred = true` 暂缓首次开幕扉页 `.aw-codex-hero` 遮罩（关闭弹窗复位，不提前消耗首次标记，下次常规打开图鉴仍正常展示双幕扉页），使目标书籍的正文章节与阅读收获立即可读，同时 `hiddenSummary` 暗层真意保持 `.aw-book-mask-block--masked` 默认防剧透遮罩；纳入 `SKIP_CLASSES` 与 `isProtectedNode`，全程局部 DOM 原位挂载与撤回，`.TH-render` iframe 零重建。

### 5.3 局部 DOM 原位更新与 `.TH-render` 零覆写红线（最高优先级！）
角色卡的酒馆助手状态栏/地图 iframe 挂载在 `.mes_text` 内的 `.TH-render` / `.TH-collapse-code-block-button` 容器中。**一旦对 `mesText.innerHTML` 做整块覆写，浏览器会瞬间销毁并重建内部 `<iframe>`，导致状态栏/地图闪烁、丢失上下文或彻底崩溃！**

为此 `src/textFloat.js` 严格执行以下隔离红线：
1. **`mesText.innerHTML` 零覆写**：全文件严禁对 `.mes_text` 执行 `mesText.innerHTML = ...` 赋值！所有卡片插入、更新、撤回与书名号高亮全部采用局部 DOM 原位操作（`parent.insertBefore` / `parent.removeChild` / `appendBeforeProtectedTail`），原地更新已有卡片时保留同条目 `.is-flipped` 翻面态（`src/ui/units/textFloatDisclosureUnit.js`）。
2. **全链路保护跳过列表**（`src/textFloat.js:52-56,105-106`、`src/ui/units/textFloatDisclosureUnit.js:59`）：
   - `SKIP_CLASSES` 包含 `'TH-render'`、`'TH-collapse-code-block-button'`、`'aw-world-appear-card'`、`'aw-books-info-banner'`、`'aw-book-shelf-card'`、`'aw-book-read-banner'` 以及思考链类名；
   - `SKIP_TAGS` 包含 `'IFRAME'`、`'PRE'`、`'CODE'`、`'DETAILS'`、`'SUMMARY'`、`'THINK'`、`'THINKING'`、`'THOUGHT'`、`'REASONING'`、`'COT'`、`'RECORDER_THINKING'`、`'RECORDER-THINKING'`、`'SCRIPT'`、`'STYLE'`、`'SVG'`、`'CANVAS'`、`'IMG'` 等；
   - `isNodeSkipped`、`isProtectedNode`、`walkPlainTextNodes`、`collectTextNodes`、`cleanupPureWrapperParagraphs` 全链路跳过上述节点，绝不侵入或破坏状态栏、代码块与已有卡片；
   - 兜底追加走 `appendBeforeProtectedTail`（`src/ui/units/textFloatDisclosureUnit.js:394`），始终将新卡片插入在首个 `.TH-render` / `.TH-collapse-code-block-button` **之前**，保持状态栏稳定垫底。
3. **随文书名号高亮与浮窗**：`highlightMesText`（`src/textFloat.js:1147`）先调用 `renderDisclosureCardsInMesText`，再用 TreeWalker + 跨行内节点扫描高亮书名号词条，弹出可拖动缩放的即时浮窗（同样受 `imageUnmasked` 与 `sectionFloors` 门控）。

### 5.4 流式传输冻结与稳定后一次性渲染

正文增强只允许在宿主消息稳定落地后执行，流式期间不得与上游 chunk 争夺 `.mes_text` DOM：

1. **统一流式状态**：`readHostStreamingState` / `readMesTextStreaming` 综合读取 `GENERATION_STARTED` / `STREAM_TOKEN_RECEIVED` / `GENERATION_ENDED` / `CHARACTER_MESSAGE_RENDERED` 事件、`streamingProcessor.isFinished`、`is_send_press`、聊天行 `complete / is_streaming / streaming / extra.is_streaming / extra.streaming`、`.mes[is_streaming]` / `.is_streaming`、可见 `.mes_stop` / `#mes_stop`，并防御性跳过原生文本中尚未闭合的 `<world_appear>` / `<books_info>` / `<world_book_shelf>` / `<world_book_read>`。
2. **流式全冻结**：`scanNow`、`scheduleScan`、`highlightMesText` 与 `renderDisclosureCardsInMesText` 在流式期间直接返回；不插卡、不撤卡、不替换标签、不拆包或重包词条高亮。MutationObserver 在流式期间只记录 pending，不安排 220ms 扫描。
3. **结束稳定恢复**：生成结束事件清除流式状态并启动 500ms 稳定定时器；定时器再次核验宿主状态后才执行一次最终扫描。若结束事件漏发，1600ms 轮询与 DOM/聊天状态变化仍能恢复，不会永久卡死。显式结束后不再被陈旧的 `is_send_press` 单独阻塞。
4. **避免自身 Observer 回环**：每轮扫描结束后调用 `MutationObserver.takeRecords()` 丢弃本轮自身插入/撤回产生的记录；上游真实 chunk 仍会触发下一次流式门控。
5. **回归契约**：模拟多轮分片重绘时，流式期间卡片与 `.aw-lore-term` 必须始终为 0；结束后只允许一次性生成最终卡片、横幅与高亮，且 `.TH-render` 节点身份不变。

---

## 6. XSM 系统、`[总控]`、大地图星历 HUD 与热加载衔接

### 6.1 XSM 系统：共享顶栏的只读子视图

- **唯一入口**：`splitShellUnit.updateWorkbenchShellHeader` 在共享顶栏「重温扉页」之后放置一个 `[data-aw-cx="xsm-system"]`。天象、生物、现象、材料、书籍、总控共用此按钮；进入后同一动作改为「返回图鉴」，`aria-pressed` 反映状态。它不是第七个耳签、注册域、独立弹窗或总控开关。自带完整顶栏 HTML 的脚本页不自动插入共享动作。
- **进入与退出**：确认层锁定或已销毁时不响应。进入时关闭样式菜单，调用 `resetEphemeralPeeks` 和 `clearCreaturePeek`，再 `pushSubview('xsm')`，不把 `UI.codexDomain` 改成 `xsm`。返回时 `popSubview()` 并请求重绘。点击耳签（包括当前签）、切换域、深链打开条目或关窗时清空子视图栈。
- **渲染路径**：`ui.js:63-70` 先同步顶栏 Token 公示，检查视图激活时直接调用 `codexPageRegistry.renderActivePage` 并同步耳签。注册表在域页面分发前调用 `renderXsmInspector(ctx, shell)`，不在检查页背后挂载原域阅读器。`data-aw-book-view="xsm"` 关闭手机抽屉；`xsmInspectorStyles.js` 隐藏筛选、中缝、移动翻页栏及抽屉遮罩，`.aw-xsm-inspector` 跨两页独立纵向滚动。
- **数据契约**：`xsmInspectorUnit.js` 只调用同步 `opts.api.debug.getSystemInspector()`。后端 `src/systemInspector.js` 从同一次推演投影深冻结 `{ sections: [{ stage, title, rows: [{ label, value }] }] }`，按 **In 宿主输入与世界书 → Decide 环境修正与候选抽选 → Out 注入槽与蓝灯回执** 排列。只显示有效非空节；首开仅展开 In 与其首节。环境、池和回执来自本轮实际计算，不用下一轮 Token 预演推导，也无需开启 `debugInjectionLog`。待机或失效仅展示返回的 In，不能补造未执行阶段（引擎手册 §4.1）。
- **显示边界**：前端检查 DTO 顶层 `Object.isFrozen`，只接受已知阶段和非空字符串，拒绝尖括号、控制字符、含 `://` 或 `data:`、`javascript:` 的文本，其余用 `esc` 转义。接口缺失、抛错、结果未冻结或无可显示行时给出「本轮系统数据暂不可用。」不回退到详细审计、原始快照、目录、宿主变量或异常文本。
- **刷新保状态**：`ui.js` 的 store 订阅在检查页不跳过 `rollback / debug / wakeQuota / geo / frequency`，也不套用总控的频率延迟刷新。`masterControlCodexPage.js` 阻止异步版本检查回调覆盖检查页。同一根节点的 `WeakMap` 缓存先比较 DTO 引用，再比较渲染文本；相同则不重建。变化时按阶段及「阶段:公开节标题」保存两级 `<details>` 展开态，恢复仍存在的 `summary` 焦点（`preventScroll`）和 `scrollTop`，内容短暂变短时保留截断前的目标位置。状态只属于当前根节点，不承诺切出重进或跨聊天持久化。
- 图鉴 Token 公示的 `<details>` 收起态必须强制 `display:none` 明细节点，不能只依赖浏览器默认样式；否则 `.aw-token-breakdown` 的 flex 覆盖会撑出透明明细并压到书页上。展开态随文档流推挤书页，不得绝对定位覆盖正文。共享书页 `.aw-book-spread` 只允许 inset 阴影，禁止任何向外偏移的 `box-shadow`，否则四角都会像脱离容器一样凸出；外层书壳 `.aw-book-case` 负责立体边界。

### 6.2 `[总控]` 筒子页（`masterControlCodexPage.js`）

- 门面统一订阅总控事件；有快照时，频率保存先标记修订，待回合快照发布再刷新，未发布则由常规 tick 补刷。`tokenStatsUnit.updateCodexTokenBar` 按书壳顶栏、偏好与修订缓存结果，随页面渲染参数传给总控；当前预演已有总数，补取槽位明细使用 `slotsOnly: true`，不再重算；独立页仍可自行订阅、预演与退订。
- 玩家界面称「关键词联动」；「减少已收录出现」调天象与魔物的再抽策略，和地图隐藏名称、短期去重相互独立。天象、生物、现象、材料页不提供顶栏批量重置，保留详情单条重置和手动补录。

- 现有四档按钮已作用于后端抽样。`store.getTriggerFrequencySummary()` 返回冻结的 `config`、`caps`（默认值、上界）、`quota`、`passiveCooldownTurns`（null 表示被动关闭）与最近一次 `lastEvaluation`（待机为 null；`monsterGatePct` 为百分数，冷却另读 `monsterCooldown`，`plantChance / phenologyChance` 为 0–1）。配置变化监听 `frequency`，实抽更新监听 `snapshot`。书店按目标回复楼、区域传闻每两日、天象与现象按时段；后两域不参加被动蓝灯。材料无随机池，不应显示刷新拉条。
- `store.getPrefs / patchPrefs` 提供 `disclosureCardsEnabled`（默认 true）与 `disclosureCardsMax`（1–6，默认 2）。仅改这两项不重演回合、不截断标签解析或账本。`[data-aw-disclosure-enabled]` 与 `[data-aw-disclosure-max]` 立即更新；布局保存保留这两项。`textFloat.renderFloorCards` 每楼独立分配 `textFloatCardBudget`，先按原文顺序计远景与点亮，再按书单卡、去重展卷横幅计数。签名命中仍占额度；关闭时撤回四类卡片，重开从原文重建，不改宿主消息或图鉴。
- `[data-aw-frequency-details]` 含 7 个倍率与 8 个独立上限，拖动更新读数、松手保存单字段；切档保留上限，丰富档保留 1.35×。天象分开汇总快照大区、局地候选概率，不二次乘倍率；未演算时不编造概率。`[data-aw-wake-quota-details]` 中总量、分域与伴生共 7 个滑块沿用配额草稿和显式保存，12 项参数共用修订号校验。
- 采用双列独立书页栈 `.aw-master-col`（左：模块与推演 + 入口与界面；右：高级偏好 + 版本与热更 + 问题反馈），`.aw-master-workbench` 为唯一滚动层；同页重绘恢复展开状态与键盘焦点。
- **模块开关与六域「图鉴启用」按钮组**：在「模块与推演」卡片顶部提供统一「图鉴启用」六域按钮组（`天象 / 魔物 / 植物 / 现象 / 材料 / 书籍`，复用 `.aw-chip / .aw-chip--on` 与 `api.pool.setDomainEnabled(domain, next)` 持久化，地图/浮窗/手账 UI 级开关保持独立行不变）。关闭任一域后立即隐藏对应右侧书签与各处 UI 快捷入口（魔物与植物共享「生物」书签，两者均关闭时隐藏、任一开启即重现；总控始终可见，一键恢复后书签立即重现）；关闭天象为软关闭，提示口径固定为「保留基础天气预报，仅关闭特殊天象与偶遇注入」，基础天气底盘与静态天象图鉴浏览（「唤醒已关闭」）均保持正常；关闭植物真正在后端停止植物采样、采集池评估与关键词联动注入而不影响材料域。唤醒与伴生配额面板对齐 `aw_wake_quota_v1` 全部 12 项参数（含 `capBook` 书籍上限 `0–2`）。
- **神秘学开关与正文完整保留**：默认关闭（`occultSystemEnabled === true` 才开启），按 `api.store → opts → store.getPrefs()` 顺序读写。书籍、材料与植物图鉴在神秘学开关关闭时仅隐藏独立的「性质与神秘学定性」栏（或 `occultNote === '无'` 时不渲染），绝不剥离或删减其他正文字段中的魔法、星曜、炼金等超凡叙述。
- **CDN 热更控制与安全衔接**：展示当前运行版本 `SCRIPT_VERSION`，支持检查更新、切换目标版本与手动触发热更；热更新期间由后端 `cdnUpdater.js` 先验证新包挂载接管成功再卸载旧实例（旧 UI 控制器 `destroy()` 自动清理顶层弹窗、监听与定时器，`src/ui.js` 的 `destroy()`）。
- **静默版本检查与红点**：打开图鉴、展开工具栏或切入总控均触发非强制 `checkUpdates(false)`；HUD 与总控各自维护 inflight 去重，时间戳只在 Promise `finally` 落笔，同步抛错与失败均不会永久上锁。缺少 `api.cdn` 时优先保留旧式 `checkVersionUpdates` 返回的已缓存版本状态；彻底无版本桥接时明确标记 `remoteOk:false`，不得伪装成“已确认最新”。总控订阅 `version` topic，后端广播后即时刷新版本卡、页签与工具栏红点。
- **红点可见性**：`#__aw_toolbar__` 明确 `overflow: visible`，`.aw-red-dot` 不接收指针事件；折叠态、横排/竖排与手机端均不得被上级裁切。
- **扩展投递槽与顶栏「下一轮Token上传公示」实时同步**：域注册后可通过 `opts.api.injection.registerDeliverySlot` 绑定其 `vglDomain.receiptSlot` 对应的 `delivery.slotTexts`；未实际渲染的内容不计入回执。典籍外壳顶栏 `shell.tokenBarDiv` 统一由 `ui.js` + `tokenStatsUnit.js` 驱动，订阅 `prefs / snapshot / catalog / pool / codex / cues / memo / bookShop / tokenBudget / pendingNear`，将内置 `植物与风物材料 (<world_materials>)`、`书籍按需唤醒 (<world_books>)`、`书店/遗迹引导 (<world_book_shop> / <book_shop_prompt>)`、仅当检测到启用任务助手协议条目（`questAssistantMounted === true`）时才动态挂载并与生物槽严格去重拆算的 `冒险手记委托桥接`（未搭载时完全隐去）以及真实第三方 `自定义扩展汇总槽 (≤450 Tokens)` 分行独立展示；未挂载自建域时明确显示 `未挂载自建扩展域（0 字）`，`data-aw-custom-budget-warn="1"` 熔断警告严格仅在真实自建汇总槽发生截断或 `extensionsTokens >= 440` 时亮起，彻底杜绝内置风物/书店槽混入误报。
- **开发者注入审计**：开启 `debugInjectionLog` 后读取 `opts.api.debug.getLastTurnReport()` 冻结报告，展示真实非空注入槽、归因、跳过原因与估算 Token。

### 6.3 大地图 HUD 与菲欧娜实时星历（`mapVeilAndFx.js` + `mapHudPanels.js` + `mapChangelogModal.js`）
- **左下角星历、天象横幅与现象条**（`mapVeilAndFx.js:791-880`）：
  - 优先只读识别 `snap.ephemeris`（社区菲欧娜实时星历世界书，展示二十二项天体实时状态与流星雨预报）；
  - 未挂载星历世界书时自动回落经典阿斯塔利亚星象历小窗；
  - 天象横幅只读 `snapshot.globalPhenomena`（天气域全大陆极端天象）；现象横幅只读 `api.domains.getEvaluatedState('phenology').bannerItems`（快照已有 `phenology` 时优先使用快照，空列表不得被 API 旧值复活）。后端仅在「本轮抽中 + 已实际写入 `<weather_current>` + `extreme`」时生成现象横幅；前端严禁从 `active` / `eligible` / `picked` 补造。
  - 现象横幅的持续时间与范围只展示后端 `durationText` / `scopeText`，为空时不补写「全大陆」「广域显现」。底部 `现象 ·` 横条的五槽水位继续读 `phenology.slots`，显现名只从 `globalPhenomena + bannerItems` 去重取得。
- **大区详情与子区天气预报同源契约**（`mapHudPanels.js`）：
  - 实况、今日四时段、未来三日趋势、局部偶遇与可遇候选统一消费 `api.environment.getRegionDetailView(regionId, subRegionId, snapshot)` 的冻结 DTO；实况优先 `detail.subRegion.base`，其次 `detail.base`；日程只读 `detail.schedule.{todayPeriods, forecast, forecastNext}`。
  - 今日四时段当前格只由 DTO 的 `isCurrent` 标识，其 `type` / 图标 / 文案与该地点 `base` 同源；前端不再调用 `buildRegionSchedule` 或独立重算其他子区日程。手动浏览非当前子区时展示该子区 DTO，不套用玩家当前地点实况。
  - 局部偶遇只读所选 `detail.localSurprise`，即使 `overridesBase === false` 也展示名称、层级与简述，并标注未覆写基础天色；绝不回退读取全局 `snapshot.localSurprise`。只有实际覆写（`overridesBase === true` 或 `overrideBy + overriddenFrom` 且原底色不同）才显示「突发覆写 · 原预报」胶囊。
  - 可遇候选只读 `detail.candidates`，保持后端 `probPct` 不变；`channel === 'local' && picked === true` 明确标记「本轮命中」。子区抽屉同样以 DTO 的 `subRegions` / `base` 为准，当前子区可显示本轮局部偶遇。
- **地图双坐标空间、无 viewer 同步、天气徽章随图缩放与手机避让契约**（`docBridge.js` + `ui.js` + `mapSubRegionHighlight.js` + `mapVeilAndFx.js` + `mapCustomLandmarks.js` + `hudAppletRegistry.js` + `mapHudStyles.js`）：
  - **严格区分 `canvas` 局部空间与 `anchor` 空间**：
    - `UI.k / UI.ox / UI.oy` 始终保持在 **`.openseadragon-canvas` 局部坐标系**（严禁预乘 `canvas.style.transform` 或 `canvas.offsetLeft/Top`），供挂载于 `canvas` 内部的子区 `#__aw_geo_svg__`（`<g class="aw-geo-transform-group" transform="translate(ox, oy) scale(k)">`）、气候罩 `#__aw_veil_svg__` 与天气粒子 `#__aw_fx_canvas__` 消费，杜绝 CSS `transform` 二次叠加；标签字号、描边与光晕半径按 `1 / (UI.anchorK || UI.k)` 反向补偿。
    - 挂载于 `anchor`（`canvas.parentElement`）的天气卡 `#__aw_badges__` 与自建标点 `#__aw_custom_pins__` 统一经 `docBridge.normToAnchorPx(UI, nx, ny)` / `getCanvasToAnchorTransform(UI)` 映射（实机优先 `canvas/anchor.getBoundingClientRect()`，模拟 DOM 回退 `offsetLeft/Top + canvas.style.transform + transformOrigin`），并同步写入 `UI.anchorK / UI.anchorOx / UI.anchorOy`，确保在任意 `canvas.offsetTop` 与 `canvas` CSS `transform` 下四层图元对齐误差 `< 1px`。
  - **无 global `viewer` 实时同步、零帧延迟与无重排防抖动**：`collectMapRefs` 优先零重排读取内联 `style.left/top` 与 `style.transform`（`translate/translate3d/matrix/matrix3d`），仅在纯 CSS 类定位时回退 `getBoundingClientRect()`，并与地图主图交叉校验；`getCanvasToAnchorTransform()` 在常规无 `canvas` CSS `transform` 且 `offsetParent === anchor` 场景直接走零重排整数快路径，在 `positionOverlayElements()` / `customLandmarks.position()` 写循环前仅读取一次并缓存至 `UI.anchorTransform`，杜绝逐徽章触发同步重排；`observeMapTransformTargets()` 在已有 `UI.refEls >= 2` 时仅监听参考标点 `style`（避免 `ov` 子树悬停/动效触发风暴），`syncNow()` 在 `getMapTransformSignature(UI)` 变更时**同帧同步**调用 `veilAndFx.positionOverlayElements()`（不额外包 `requestAnimationFrame` 导致落后 OSD 一帧），`renderGeoOverlay()` 对结构未变的实机 DOM 直接原位更新 `<g data-aw-geo-transform="1">` 的 `transform` 与缩放属性（零 `svg.innerHTML` 反复销毁重建），`.aw-region-badge` 禁止对 `transform` 加 CSS `transition`（杜绝缩放时 140ms 弹簧回弹鬼畜）。
  - **Tier4 守卫**：`estimateMapTransform()` 严禁覆盖 `osd-viewport` / `dom-refs` / `canvas-style` / `img-rect` 在 1500ms 内有效观测到的 `UI.k / UI.ox / UI.oy`（有效期内仅写入旁路 `UI.estK / UI.estOx / UI.estOy`）。
  - **天气徽章随地图缩放与手机 `390×844` 布局避让**：`mapVeilAndFx.js` 按 `UI.anchorK / UI.estK` 计算有界平滑倍率 `--aw-badge-map-scale`（桌面 `[0.72, 1.45]`、窄屏 `<=720px` 紧凑基准 `[0.64, 1.35]`），与用户 `--aw-badge-scale` 叠乘，并在越出视口时隐藏半截徽章；`hudAppletRegistry.applyCardSizing()` 与 `renderAstroBar()` 在窄屏动态实测 `#__aw_astro_bar__` 高度并写入 `--aw-detail-bottom-clear`，保证区域详情卡 `#__aw_detail_card__` 与底部星穹栏重叠面积恒为 `0`。
- **图鉴全中文枚举、魔物第一视角手记门控、左栏舒适字号与植物/材料详情折叠收束**：
  - 全域图鉴清零后端英文枚举直出（`creatureMonsterCompanionStatus` 映射 `CREATURE_COMPANION_REASON_CN`，`formatCodexMonthsDisplay` / `formatCodexPeriodsDisplay` / `formatCodexBiomesDisplay` / `formatCodexEntryIdentity` 统一将 `all / any / every / geography / site / not_evaluated / macroCategory` 及未知地貌 ID 转为纯中文）。
  - `formatCreatureSections` 补齐魔物第一视角手记引用块（优先使用 `entry.travelerNoteLabel || '旅人手记'`，如 `水手手记`、`猎魔人手记`、`捕雾者手记`，`.aw-lore-quote.aw-creature-note`）：严格受防剧透门控保护，未收录且未处于 `[全览]`（`browseAll`）或 `[偷偷看]`（`peek`）时渲染斜线遮罩按钮（`data-aw-codex-fragment="travelerNote"`），绝不泄露手记原文；已收录、全览或偷看时完整展示第一视角叙述。
  - 左栏目录采用舒展双行卡片结构：分组头 `.aw-dir-group-hdr` 升至 `calc(12.5px * var(--aw-font-scale, 1))`（`padding: 5px 10px; margin-top: 4px`），条目 `.aw-codex-item` 放宽至 `padding: 8px 10px; gap: 8px; contain-intrinsic-size: auto 56px`，主标题 `.aw-codex-item > .aw-codex-item-main` / `> b` 为 `calc(14px * var(--aw-font-scale, 1))`（`line-height: 1.48`），副标题 `.aw-codex-item > .aw-codex-item-main > .aw-note-muted` 独立换行（`display: block; font-size: calc(12px * var(--aw-font-scale, 1)); line-height: 1.45; margin-top: 3px`），胶囊 `calc(11.5px * var(--aw-font-scale, 1))`（窄屏等比缩放不缩水）；`splitShellUnit.js`、`masterControlCodexPage.js` 与 `mapModulesAndSettings.js` 三处统一复用四档字号预设（`0.9 小 / 1 标准 / 1.12 大 / 1.25 特大`）及 `applyCodexFontScale` / `isCodexFontScalePresetMatch`。
  - `creatureResourceBuildPublicSummaryHtml` 默认可见区收束为单组紧凑摘要（池状态行 + `.aw-resource-compact-summary`「出没范围 · 地貌 · 时令 · 频度」），将完整「出现大区 / 出现子区 / 出现城市/区域 / 出现地貌 / 时令 / 地貌软加权 / 生态频率」收进默认折叠的 `<details class="aw-lore-details aw-resource-geo-details" data-aw-resource-geo-details="1"><summary class="aw-resource-geo-summary">...展开产地与演算详情...</summary><div class="aw-lore-meta">...</div></details>`。
- **更新日志弹窗**（`mapChangelogModal.js`）：内置 `v2.2.7` 公告，经 `mountOverlayPortal(..., { zLayer: 'CHANGELOG_MODAL' })` 挂载，版本切换时仅备份旧自定义覆盖稿而不强覆盖未变版本，受限 Markdown 先 `esc` 再解析。

---

### 6.4 前端销毁闭环与热更新卸载
- `createMapUiController().destroy()` 必须幂等：释放主 store 订阅、地图 Observer、FX/HUD/图鉴资源与全部定时器，并只删除/恢复本次实例拥有的 `AstariaWeather.ui` SDK 句柄。地图宿主或文档切换时必须立即断开旧 Observer，禁止等待新地图凑齐 refs 才清理。
- 总控页 `destroy()` / `dispose()` 必须退订 store、清空 `activeShell` 与 inflight 版本检查句柄；销毁后到达的 store 回调或 Promise 续体不得再渲染。
- `MemoBook` 的宿主事件、拖拽会话、幽灵拖影、字体样式、文件选择器与超时必须全部纳入控制器清理列表；`TextFloat` 的文档 click/keydown、注入样式与宿主流式事件按文档登记 disposer，切文档与销毁均执行精确移除。
- 图鉴书壳的 250ms 视口 interval、window/`visualViewport` 监听、Escape keydown、拖拽会话、正文委托 click 与 `MutationObserver` 由 `destroyWorkbenchShell()` / `disposeCodexModalHost()` 统一释放；shell 重建先销毁旧句柄，最终销毁必须先于 modal 节点移除执行。docBridge 的主题 `storage` / `focus` 监听须保存回调与捕获窗口并按原引用移除。
- 灯箱关闭与 HUD 销毁统一走 `closeAwImageLightbox()` / `destroyAwImageLightboxes()`，禁止直接隐藏或移除节点绕过 keydown 清理。HUD 原生脚本按钮 `eventOn` 按 scope 去重并保存回调/disposer，销毁时调用 `eventOff` / `eventRemoveListener` 或返回的 disposer；第三方 applet/portal 在替换、注销与控制器销毁时只派发一次 `dispose()` 或 `destroy()`，portal `mount()` 返回的卸载函数必须保留至注销。
- HUD 销毁路径必须先派发第三方 applet 的 `dispose()` / `destroy()`，再删除 registry 创建的 `spec.elementId` 与 `__aw_applet_${id}__` 容器（含跨 document 的 `getElementById` / 属性选择器兜底）并清空 Map；无 disposer 的合法第三方 applet 也必须在 `ensureCustomLayers → destroyShortcuts` 后 0 DOM 残留。
- `destroyWorkbenchShell()` 清理资源后必须清空 `codexModal._awShell`；直接销毁后对同一 modal 再次 `ensureWorkbenchShell()` 必须创建新壳并重新绑定 keydown/Observer/拖拽等资源，禁止复用死壳。
- `createMapUiController` 销毁后，旧 `uiSdk` 的注册与注销方法返回 `false`，控制器的 `openCodexForTerm` 返回 `null`，不得再写全局注册表或挂载 DOM；`TextFloat.start()` 在 `TF.destroyed` 后直接返回，禁止复活 store 订阅、文档监听或轮询。
- 销毁回归必须显式追踪 interval、Observer、keydown、主题监听、HUD `eventOn`/`eventOff` 与第三方插件 disposer，并验证连续 `mount → destroy → remount` 不叠加；`tests/ui_teardown_closure.test.js` 是宿主级销毁闭环的独立门禁。
- 地图自定义地标与开发版套索的锚点、命中层、文档键盘监听和 RAF/timeout 必须在 `unmount()` 中成对释放，并清空所有 bound 标志，支持反复 `mount → destroy → remount`。

---

## 7. 前端施工红线、构建产物同步与测试验收矩阵

### 7.1 既有单测硬契约（改码前必查）
1. `tests/run_tests.js`：打开图鉴后 `codexModal.style.display === 'flex'`（靠 CSS `display: grid !important` 接管真实布局）。
2. `tests/ui_units_registry.test.js`：`codexStyles.js` 头部 `shellCss` 切片契约（开本、双列、中缝 `28px`、总控中缝 `opacity: .32`、不含 `data-aw-cx` 与 `--theme-primary-bg, #8b3a2b`）、开幕扉页同步移除、五域七槽顺序与 `.aw-lore-hook === cardRoot.lastElementChild`。
3. `tests/unification_anti_split_frontend.test.js`：抽查 `Z_LAYER` 的 11 个层级单调递增（完整 16 级见 §2.1）、`mountOverlayPortal`、`.aw-creature-child` 布局及统一反分裂门禁。
4. `tests/master_tabs_and_xsm.test.js`：桌面和手机六页共享唯一 XSM 顶栏动作、无词条编辑按钮；`tests/system_inspector.test.js` 核对实际采样、深冻结、提交与楼层失效。`tests/ui_units_registry.test.js` 覆盖等价刷新复用 DOM、分节重排、焦点与滚动恢复、失效降级和切签退出；`tests/run_tests.js` 与 `tests/build_contract.test.js` 核对两种版本的接线。`tests/m1_m2_map.browser.cjs` 从真实包顶栏打开系统页并比对 In 运行状态。

### 7.2 构建产物同步规范
1. 执行 `npm run build`（即 `node build.js`）；
2. `dist/` 保留全部 **6 个发布文件**：
   - `astaria-weather.bundle.js`
   - `astaria-weather.dev.bundle.js`
   - `阿斯塔利亚 · 世界.json`
   - `阿斯塔利亚 · 世界 [开发版].json`
   - `阿斯塔利亚 · 世界 [云端热更加载器].json`
   - `version.json`
3. 仓库根目录保留 **3 个正式镜像**：`astaria-weather.bundle.js`、`阿斯塔利亚 · 世界.json`、`version.json`，清理根目录多余的开发版/云端加载器副本，并用 `cmp -s` 校验三对文件逐字节一致。

### 7.3 必跑测试与真机验收闭环
```bash
node --test tests/*.test.js
node tests/run_tests.js
node tests/ui_units_registry.test.js
node tests/creature-fragment-prompts.js
```
涉及 UI / 样式 / 正文卡片改动时，必须同步运行无头 Chrome E2E（设置 `AW_PLAYWRIGHT` 指向已安装 Playwright），确保 **0 Page Error / 0 Console Error**，并在桌面（`1280×800`）与手机（`390×844`）双视口下核验布局、滚动条、剪影遮罩与 `.TH-render` 状态栏完好性。

### 7.4 TauriTavern（tt 酒馆）与高 DPI 宿主经典显示 Bug 排查与防坑规范
1. **tt 酒馆 / 高 DPI 小字发糊（亚像素光栅化与缩放变量断链）**：
   - **成因真相**：① 图鉴/总控曾存在 `<12px` 硬编码字号（如 `9px / 9.5px / 10px / 10.5px`）且未接入 `calc(Npx * var(--aw-font-scale, 1))`；② `--aw-font-scale` 过去只注入了地图 HUD，从未注入到 `#__aw_codex_modal__` 图鉴/总控弹窗根节点；③ `#__aw_codex_modal__` 启用 `text-rendering: optimizeLegibility` 在 Chromium / WebView2 下会对小字启用分数像素字距微调（fractional kerning）与连字，使笔画落入半像素栅格；④ Windows WebView2 若系统未安装 `Noto Sans SC` 会回退至 `Microsoft YaHei`，在 `<11px` + 亚像素偏移下极易糊成一片。
   - **防坑铁律**：图鉴与总控最小字号基线保持 `>= 10px~11px` 并统一乘算 `var(--aw-font-scale, 1)`；弹窗打开、书壳同步、Top-Portal 挂载与 `applyCardSizing` 必须同步向 `#__aw_codex_modal__` 注入 `--aw-font-scale`；弹窗容器统一使用 `text-rendering: auto` 并保持偶数像素尺寸与整数坐标（桌面端禁止残留 `translate(-50%, -50%)` 合成层缩放）。
2. **tt 酒馆图鉴“不显图 / 看似未抓到图链”假象（网络隔离 + `onerror` 静默删节点）**：
   - **成因真相**：`TauriTavern` v2.5.1（`tauri.conf.json` 中 `security.csp: null`）并无 CSP 外链封锁，但独立 WebView2 客户端不继承浏览器代理扩展，访问 `i.ibb.co` 等受限图床或遇 CDN 抖动时会触发图片加载失败；旧版 `bindCodexIllustrationEvents` 在 `img.onerror` 中直接执行 `wrap.remove()` + `box.remove()`，把整个图片容器与「点击黑影偷偷看一眼」按钮连根销毁，造成“图鉴压根没抓到图链”的误判假象。
   - **防坑铁律**：严禁在大图鉴（`bindCodexIllustrationEvents`）及正文悬浮窗/小图鉴（`textFloat.js` 的 `bindLegacyCreatureSilhouetteError` / `bindImageFallback`）的 `img.onerror` 中静默 `.remove()` 删除 `.aw-codex-img-box` / `.aw-codex-img-wrap` / `.aw-pop-img-wrap`！必须原地切换为单色可观测降级提示块并提供「重试/重试加载」按钮：未收录剪影态（`concealed && !isPeekedImage`）显示「未收录剪影加载失败（宿主网络或图床受限）」、清空失败 `img[src]` 且**严禁泄露图片 URL、图床域名、文件号或条目真名**，同时保留下方「点击黑影偷偷看一眼」入口；已收录或偷看原图态显示「配图加载失败（宿主网络或图床受限）」（大图鉴可附注图床主机域名）与「重试加载」按钮。后端 `extractImageUrls` 仅在配图专属字段（`图鉴配图 / 配图 / 插图 / 图片`）及缩进续行内同时兼容纯 URL、Markdown `![...](url)` 与 `<img src="url">`。


---

## 8. 地图 / 天气 HUD 性能铁律（P0 → P2，回归见 `tests/perf_map_weather_opt.test.js`）

本节记录已落地的性能契约，**任何后续改动不得把下列开销放回热路径**。

### 8.1 合成层与逐帧 GPU 预算
1. **`.aw-region-badge` 严禁 `backdrop-filter`**：13 个大区胶囊随平移/缩放每帧移动，每个模糊合成层都会击穿整帧 backdrop。胶囊背景本身已 ~92% 不透明，去掉模糊后视觉无损。`.aw-global-banner` 同理（它叠在实时 FX Canvas 之上）。
2. **徽章定位走纯合成属性**：CSS 固定 `left:0; top:0; will-change: transform`，`transform: translate3d(var(--aw-bx), var(--aw-by), 0) translate(-50%,-50%) scale(...)`；`positionOverlayElements()` **只写 `--aw-bx` / `--aw-by`，永不写 `left` / `top`**（避免 layout）。`tests/ui_map_transform.test.js` 断言同步改为读取这两个 CSS 变量。
3. **装饰性脉冲必须是合成属性**：`awPulseDisaster` 不再动画 `box-shadow`；灾难光圈改由 `.aw-region-badge--disaster::after` 承担，`awPulseDisasterRing` 只动 `opacity` / `transform`。`@keyframes awPulseDisaster` 内的缩放必须乘全 `var(--aw-badge-scale) * var(--aw-badge-map-scale)`（历史版本漏乘 map-scale）。`@media (prefers-reduced-motion: reduce)` 下暂停 `.aw-region-badge--disaster::after` / `.aw-here-pulse` / `.aw-here-dot`。

### 8.2 动态天气 FX 循环
1. **`stepFx()` 入口守卫**：`doc.hidden` 或 `isMapViewportVisible()` 为假时立即返回且**不再重排 rAF**（置 `UI.fxPaused = true`）；`tick()` / `positionOverlayElements()` 通过 `wakeFxLoop()` 重新唤醒。视口探针按 400ms 节流，避免每帧 `getBoundingClientRect()`。
2. **零 `ctx2d.clip()`**：13 个大区的 `ctx2d.arc(...) + ctx2d.clip()` 已移除。云团 / 风线改为边缘透明度渐隐（`fade`），雷暴闪光由 `fillRect` 改为等半径 `arc + fill`。
3. 新用户默认 `fxLevel: 'dynamic'` 保持不变。

### 8.3 拖拽 / 缩放热路径的布局读取（实测修正）
1. **`awComputeContainFit()` 惰性化**：只有 `UI.estSize` 未初始化、`UI._estSizeStale === true`（`resizeFxCanvas()` 检测到容器尺寸变化）或真正进入 fallback / canvas-style 分支时才读 `clientWidth/clientHeight`，Tier 1 热帧不再每次重算 contain-fit。
2. **OSD 挂钩只监听 `'update-viewport'`**（历史上 `'animation'` + `'update-viewport'` 同帧双触发）；当 `UI._hookedOsdViewer` 生效时，`observeMapTransformTargets` 的 `MutationObserver` 回调降级为每帧最多一次（rAF 去抖）。
3. **`positionOverlayElements()` 内的 `getCanvasToAnchorTransform(UI)` 不可删除**：
   - 该读取必须留在 `renderGeoOverlay()` 之后。它是每帧唯一一次同步布局刷新；删掉后（无论是把 anchor transform 缓存到热帧复用，还是把它透传给 `customLandmarks.position(at)` 而不再测量）53 个 SVG `<text>` 的 `font-size` 改写会全部堆进帧末的一次延迟布局。
   - 无头 Chrome 实测（390×844，60 帧平移+缩放，CDP `Performance.getMetrics`）：`LayoutDuration` 由 **49ms 暴涨到 830ms（约 16×）**，主线程 `TaskDuration` 由 290ms 涨到 1050ms；rAF 帧间隔由 16.6ms 劣化到 19.2ms。
   - 结论：保留一次测量，`customLandmarks.position(at)` 复用这唯一一次测量结果（不再自己再测一遍），既不重复求解也不破坏布局分批。
4. **子区描边**：`path.aw-geo-envelope` / `circle.aw-geo-pin-halo` 使用 `vector-effect="non-scaling-stroke"`，描边宽与虚线为常量屏幕像素，缩放时**不再逐帧重写 53 个多边形**；pin 光圈改用 8% 相对阈值 + 140ms 停稳补齐。

### 8.4 轮询、主题同步与渲染缓存

> 性能对照口径：真实 `dist/` 包与基线包同场 A/B，无头 Chrome，0 Page Error / 0 Console Error。
> 实测 180 帧平移+缩放帧间隔（桌面 1280×800）：均值 **26.9ms → 21.2ms**、p95 **49.9ms → 33.8ms**、最大 **57.7ms → 38.3ms**；手机 390×844 两版均稳定 16.6ms（60fps），最大帧 53.6ms → 20.0ms。

1. **顶层 `message` 主题监听已拔除**：`ensureCodexModalHost()` 只在 `UI.codexOpen` 为真时绑定 `storage` / `focus`（并按 1s 节流），不再注册无过滤顶层 `message` 监听，也不再挂 `pointerdown` 重扫。`tests/ui_teardown_closure.test.js` 断言同步更新。
2. **`tick()` 降频**：自有 `UI.canvas` / `UI.toolbar` 仍连接时，每 6 拍才跑一次跨 iframe `findMapInHost()` 全扫，且同轮只调用一次 `findMap()`；`!UI.refEls.length` 的 300ms 快重试上限 6 次后回落到 850ms。
3. **`store.subscribe` 按 topic 分发 force**：仅 `catalog` 变更或主题 / 图标模式（`iconMode` / `codexTheme` / `fontScale`）实际变化才 `renderAll(true)`，其余 `'snapshot' | 'pool' | 'codex' | 'cues' | 'version'` 一律 `renderAll(false)`；渲染后置 `_skipNextTickRender`，避免下一拍 `tick()` 重复再渲染；`notifyUpdated()` 消费 `_storeRenderedJustNow` 去重「先 publish 再 notifyUpdated」的双刷。
4. **`renderAstroBar()` 同 HTML 短路**：`ab._awLastHtml === html` 时直接返回，不再重建 DOM；内部不再调用 `applyCardSizing()`（统一由 `renderAll` 末尾算一次）。
5. **`applyCardSizing()` 后置**：`renderDetailCard()` / `renderSubRegionPop()` 只在 `_awKey` 未命中（真正重建）之后才测布局。

## 7. 世界包切换、三档扉页、主题美化包与触发机制导读（Phase 1）

- **低侵入式顶栏世界包切换、无框灯箱画廊与五域拓展隔离（`src/ui/units/codexPackSwitcherUnit.js` + `codexPackEmblemsUnit.js`）**：
  - 顶栏品牌面包屑 `阿斯塔利亚 · <包名 ▾> <第三级标题>图鉴`（若第三级标题已含 `图鉴 / 志 / 录` 后缀则不重复拼接）采用与羊皮/深色纸卷融为一体的低侵入式细线透明按钮（`1px` `var(--aw-book-line)` 细描边 + 微弱主题色悬停底 + 单色 `chevron_down` SVG，严禁高亮抢眼色框）；仅单包无第三方世界包时自动退化为纯静态文本 `阿斯塔利亚 · 世界`。
  - `>= 2` 个包时点击左上包名按钮直接复用 `overlayManager.mountAwFramelessLightbox`（`#__aw_lightbox__`，`LIGHTBOX_STYLE_VER = 'frameless-gallery-v4'`，`backdrop-filter: blur(8px)` 压黑模糊背景、`hideCloseBtn: true` 隐藏右上关闭按钮、`Esc`/点空白遮罩秒关；图鉴看图 `openAwImageLightbox` 默认行为保持不变），直接悬浮展示无外层深色黑框的圆角方徽标（仅徽标本体带阴影、hover 轻微浮起与选中暖金光环）+ 低侵入居中包名/简介（`text-wrap: balance` 防孤行）+ `当前`/未读圆点，底部状态行精简为 `阿斯塔利亚 · 世界包 · 当前：<名称> · 共 N 卷`；无自定义 `包封面` 时原生《阿斯塔利亚 · 世界》使用专属暮蓝星典 `v1.svg`，所有非原生拓展包（含《命定之诗》整合包）统一使用中性深灰蓝几何星纹矢量徽标兜底。
  - 原生 `世界` 包下内置五域默认严格按包隔离（已移除搜索栏冗余 `含拓展` UI 胶囊）；右侧耳签按当前激活世界包聚合，右下 `总控` 始终常驻，且 `总控` 内按世界包分组并将当前激活包置顶。
- **三档扉页状态机（`src/ui/units/codexHeroUnit.js` + `src/ui/styles/codexPackHeroStyles.js`）**：
  - 支持 `large`（全屏双页揭幕，仅保留居中主按钮、多幕圆点与重温链接，不设冗余右上跳过/关闭按钮，同时保留无视觉侵入的点空白背景与 `Esc` 秒关兜底并同步写入已读哈希，无强制倒计时）、`medium`（`.aw-book-spread` 内居中双线书笺，保留顶栏与耳签可点，支持右上关闭/点背景/`Esc`/`知悉`/切耳签速关）、`small`（`.aw-codex-reader` 顶部黄铜左竖线非阻塞导读条）。
  - 100% 向后兼容 `aw_codex_hero_seen_v2_0_0`（内置双幕基准哈希未变时对老玩家零重复弹窗），全局开屏播完当次对首域置 `UI._skipDomainHeroForTurn` 免连环弹窗（切域或返回后再按 `aw_codex_domain_hero_seen_v1` 增量 FNV-1a 哈希触发）；第三方世界包自带 `开屏:` 仅在玩家首次从顶栏包切换按钮切入该包时播放一次。
- **安全主题美化包与四级覆盖优先级（`src/ui/host/codexPageTheme.js`）**：
  - 扩充至 7 套内置调色板（含 `abyss-crimson` 暗红深渊风），将文字强调色 `--aw-book-brass`（强制对纸面 `WCAG >= 3.0:1`）与选中胶囊实心底色 `--aw-book-active-bg`（强制对选中字色 `WCAG >= 4.5:1`）正交解耦，同步派生书壳 `--aw-book-jacket / --aw-book-jacket-solid`，严守 `#8b3a2b` 黑名单与 CSS 变量禁 `url()` 红线；HTTPS 底纹图仅经受控 `<img class="aw-book-watermark">` 渲染。
  - 生效优先级：`总控 / 样式 ▾` 手动锁定皮肤 > `跟随世界包` 下单页 Manifest 局部声明 > 当前世界包主题 > 酒馆宿主采样/默认羊皮；`syncCodexPageTheme` 通过 `_awAppliedSkinSig` 实现 O(1) 签名短路，杜绝 `850ms tick()` 与搜索打字期间重复样式重算。
- **登场与唤醒途径白话导读（`src/ui/units/codexTriggerGuideUnit.js`）**：
  - 详情卡内挂载单行可折叠 `<details class="aw-trigger-guide-details">`（零新增标题胶囊，严守标题下 `<= 4` 枚胶囊上限），基于现有冻结 `presentation` DTO 用纯白话透明呈现植物「野外荒野盲刷 vs 花房/温室/室内点名引入」双轨制、材料三轨登场、魔物四硬门与远景解盲、书籍分级唤醒及本轮现场门控状态。
