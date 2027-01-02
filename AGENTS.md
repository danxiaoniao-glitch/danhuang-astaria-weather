# AGENTS.md — 《阿斯塔利亚 · 世界》仓库开发宪法

## 1. 项目定位与当前基线（脚本版本以 `src/versioning.js` 为准）

- **项目名称**：阿斯塔利亚 · 世界（SillyTavern / TavernHelper 确定性世界推演、双线生态披露与交互图鉴系统）
- **当前基线**：脚本版本以 `src/versioning.js` 的 `SCRIPT_VERSION` 为唯一手工信源，`package.json` 由正式构建自动同步；配套世界书 `2.2.6`、最低兼容世界书 `2.0.0`
- **工作分支**：直接在当前工作分支（含 `main` 或指定特性分支）上开发与提交；未经明确指令严禁擅自切到无关旧分支或执行 `git push` / 强制推送 / 动 `git tag`。
- **核心目录地图**：
  - `src/`（136 个 `.js` 源文件 = **66 个后端模块** + **70 个前端模块**）：
    - 后端：`src/catalog/*.js`（10 个 SSOT 静态目录，含发布与公开资源端点真源 `releaseEndpointCatalog.js`）+ 56 个非 UI 引擎/池/规则/编译/存储/热更/协调器模块（详见 `docs/ENGINE_REFERENCE.md`）
    - 前端：`src/ui.js`（薄门面）、`src/icons.js`、`src/textFloat.js`、`src/memoBook.js` 与 `src/ui/{host,styles,units,registry,pages,map}/`（67 个正式版模块 + 3 个开发版专属套索模块，详见 `docs/FRONTEND_ARCHITECTURE.md`）
  - `build.js`：将 `ORDER_PLAYER`（133 模块）/ `ORDER_DEV`（136 模块）平铺拼装进单文件 IIFE 并执行 `assertNoTopLevelCollisions` 顶层符号冲突检查（根目录仅自动镜像 3 件玩家正式产物并自动清理开发版/云端加载器残留）。模块只允许解构 `require` 与末尾单一 `module.exports = { ... };`，顶层私有符号必须带模块前缀。
  - `tests/`：116 个单测、浏览器验收脚本与夹具文件（含 110 个 `*.test.js`）。
  - `roming/`：临时分析脚本、测试夹具、截图与草稿唯一存放区（已被 `.gitignore` 忽略），严禁在仓库其他位置留存临时文件，严禁在 `roming/` 下建影子代码目录再搬回 `src/`。
  - `docs/`：**严格洁净区，仅保留 5 个文件**：`ENGINE_REFERENCE.md`、`FRONTEND_ARCHITECTURE.md`、`阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`、`世界书扉页写法指南.md`、`命定拓展-魔兽拓展_已配图.json`。
- **构建产物映射（6 件 `dist/` + 3 件根目录镜像）**：
  - `dist/` 保留全部 6 件：`astaria-weather.bundle.js`、`astaria-weather.dev.bundle.js`、`阿斯塔利亚 · 世界.json`、`阿斯塔利亚 · 世界 [开发版].json`、`阿斯塔利亚 · 世界 [云端热更加载器].json`、`version.json`。
  - 仓库根目录仅保留 3 件正式镜像：`astaria-weather.bundle.js`、`阿斯塔利亚 · 世界.json`、`version.json`（删除根目录多余的开发版/云端加载器副本），且与 `dist/` 同名文件逐字节一致。

---

## 2. 前后端架构与管线铁律

> **动手前必先通读**：改后端前先通读 `docs/ENGINE_REFERENCE.md`，改前端前先通读 `docs/FRONTEND_ARCHITECTURE.md`，涉及世界书条目/规则写法对照 `docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`。

### 2.1 后端三段式管线与生态纪律
1. **三段式统一管线（In → Decide → Out）**：所有世界书内容与域逻辑必须按正规管线（`loreScanner / xsmYamlCompiler` → `envKernel / engine / creatures / phenology / floraMaterialPool / virtualGreenLight` → `turnCoordinator / injectionRegistry / storageAdapter`）接入，遵守无环单向依赖（`engine.js` 严禁反向依赖 `phenology.js`）。
2. **XSM 规则引擎与三层编译纪律**：自然 YAML 与显式规则块统一经 `xsmYamlCompiler`（`parseSafeNaturalYaml` → `normalizeToXsmIR` → `validateXsmIR` → `mergeThreeLayerRules`）编译并在正文展示前剥离规则段，严禁在各域自造平行 YAML 解析器或绕过 IR 校验。
3. **严禁硬编码内容**：严禁在引擎或提示词中硬编码具体地域名、星穹名、魔物/植物/材料名；星穹为静态典藏，实时星历只读识别社区菲欧娜星历世界书。
4. **严禁旁路破坏门控与预算**：生物四道硬门控全失败或候选全暂退时必须返回空池、注入 0 token，绝不跨区硬捞兜底；严禁旁路泄露未解锁字段，严禁绕过双线互斥、虚拟蓝灯配额（`greenLightMaxTotal` / 分域上限）与冷却预算。
5. **楼层一致性与只读 `stat_data`**：所有楼层状态与披露账本必须严格支持 `floor <= cutoff` 同步回滚（删楼/重骰/离线截短）；宿主 `stat_data` 仅被动只读，绝不写回。

### 2.2 前端直读方案二与 `.TH-render` 局部 DOM 隔离红线
1. **方案二直读原生消息文本**：`<world_appear>` 与 `<books_info>` 双卡片渲染必须由 `src/textFloat.js` 直读原生楼层消息文本（`TavernHelper.getChatMessages` → `SillyTavern.getContext().chat`），**严禁要求用户外挂酒馆正则脚本**。
2. **`.TH-render` 与局部 DOM 隔离红线（最高优先级）**：
   - **严禁对 `.mes_text` 执行整块 `innerHTML` 覆写**（否则会瞬间销毁并重建酒馆助手状态栏/地图 iframe）。
   - 所有卡片插入、原位更新、撤回与词条高亮必须走局部 DOM 操作（`insertBefore` / `removeChild` / `appendBeforeProtectedTail`），并**全链路跳过 `.TH-render`、`.TH-collapse-code-block-button`、`IFRAME`、`PRE`、`CODE`** 及已有卡片/思考块节点。
3. **Top-Portal 与美学禁令**：浮层层级严格服从 `Z_LAYER` 11 级单调秩序；全前端 **100% 零彩色 Emoji**（一律用 `src/icons.js` 单色 SVG），严禁暗红棕 `--theme-primary-bg` 回归；打开图鉴保持行内 `cm.style.display = 'flex'` 由 CSS `display: grid !important` 接管。

### 2.3 遮罩与防剧透唯一真理门控红线
- 魔物与植物的图鉴详情页、正文随文浮窗及远景卡片，**必须严格以 `sectionFloors`（含魔物 `fragmentLights`）与 `imageUnmasked` 为唯一真理门控**：
  - 未解盲插画一律纯黑剪影（`filter: brightness(0)`、`alt=""`、`aria-hidden="true"`、无 `title`、禁开原彩灯箱）；
  - 未解锁段落保留小标题并渲染遮罩，严禁泄露真名或未解锁档案正文。
- 仅允许显式 `[全览]`（`browseAll`）与单节/整卡 `[偷偷看]`（`peek`）作为纯前端内存只读临时例外，关闭或切页立即清空，**绝不回写持久化存储、绝不回流污染后端 Prompt**。

### 2.4 启动只读、向后兼容简约原则与安全热更新红线
1. **启动期只读**：冷启动严禁自动改写用户世界书、严禁自动写入宿主脚本库、严禁自动触发远端脚本接管（仅允许显式用户操作触发热更）。
2. **向后兼容必须保证最新版简约干净（最高 UX 纪律）**：
   - 做旧版兼容的前提是**保障最新版本流程丝滑、界面极简、零多余操作与告警**，严禁为了迁就旧版堆叠屎山状态机、冗余提示框或无意义的手动按钮。
   - **读到新版主世界书（已内置合并槽位）**：无论冷启动还是切书刷新，直接静默自动解绑旧版全局独立同步书（`阿斯塔利亚同步` / `阿斯塔利亚天象同步`）；**仅当自动解绑失败时**才显式提示失败原因并提供重试按钮，正常情况下保持干净无感。
   - **读到旧版世界书（未内置合并槽位）**：默认不动（零自动新建、零强行全局挂载），只在版本管理设置栏用一句话简洁提示「更新至最新世界书即可消除旧版全局同步书」。
   - **未进卡/待机态（无激活的阿斯塔利亚世界书）**：严禁触发多余检查、自动建书或挂载任何同步书，保持彻底静默待机。
3. **先新后旧 Staged-v1 接管**：热更新必须要求 `// @astaria-activation staged-v1` 握手，先执行新包并验证版本与 `activate` 回调注册成功，再卸载旧实例；任何失败必须保留旧实例完好。
4. **固定版本防漂移**：目标为固定语义化版本时，缺失或拉取失败**绝不静默回退至 `main` 分支**，且必须核验脚本头声明版本与目标标签一致。

---

## 3. 强制维护核心三文档条款（双表 + 写卡规范）

- **同任务闭环强制同步**：任何新增/删改模块、调整三段式管线边界、改动存储结构、修改前端页面/渲染契约、更新 `astariaApi` 命名空间、调整卡片标签协议，或涉及世界书条目格式/字段/枚举/校验与写卡口径变更，**必须在同一次开发任务闭环内同步更新以下 3 个文档**：
  1. `docs/ENGINE_REFERENCE.md`（后端引擎参考手册）
  2. `docs/FRONTEND_ARCHITECTURE.md`（前端设计架构工程书）
  3. `docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`（拓展写卡总规范）
- **保持 `docs/` 洁净**：除上述核心文档与已收录的专题作者速查（如 `docs/世界书扉页写法指南.md`）外，严禁在 `docs/` 中新建临时设计稿、审计报告或过程文档；临时文档一律放入 `roming/<任务目录>/`。若后续新增多份作者指南，再按需统一归入子目录并同步本表。

---

## 4. 构建、测试、模型调度与 Git 协作门禁

1. **构建与逐字节校验**（改动源码后必做）：
   ```bash
   npm run build
   rm -f "astaria-weather.dev.bundle.js" "阿斯塔利亚 · 世界 [开发版].json" "阿斯塔利亚 · 世界 [云端热更加载器].json"
   cmp -s astaria-weather.bundle.js dist/astaria-weather.bundle.js
   cmp -s "阿斯塔利亚 · 世界.json" "dist/阿斯塔利亚 · 世界.json"
   cmp -s version.json dist/version.json
   ```
2. **四套 Node 测试必全绿 + 前端无头 E2E**：
   ```bash
   node --test tests/*.test.js
   node tests/run_tests.js
   node tests/ui_units_registry.test.js
   node tests/creature-fragment-prompts.js
   ```
   涉及图鉴、浮窗、样式或卡片改动时，必须以 `AW_PLAYWRIGHT` 指向本机 Playwright 运行真实 `dist/` 产物的无头 Chrome 验收并保证 **0 Page Error / 0 Console Error**。
3. **模型分工与渠道纪律**：
   - **严禁让 GPT 系列模型修改任何前端文件**（`src/ui/**`、`src/ui.js`、`src/textFloat.js`、`src/memoBook.js`、`src/icons.js`），**`gpt-6.3-astra`（6.3 astra 全能例外，如 `XC/gpt-6.3-astra`）除外，可兼顾前后端**；其他 GPT 模型（`6.2-sol`、`6.1-sol`、`5.6-sol` 等）只用于后端或只读调查。
   - 同名模型优先使用 `CATFREE/` 渠道；**严禁擅自启用高价 `CAT/*` 与 `vertex/*` 渠道**。
4. **Git 提交红线**：
   - 默认只做干净的本地 `git commit`（不含 `roming/` 临时文件）；
   - **严禁未经用户明确指令执行 `git push`、强制推送或打 `git tag`**。

---

## 前端导航与施工速查（新增索引）

> 本节按改动主题指向可执行代码入口，不替代架构手册；定位后从入口追调用者及其 `module.exports`，避免只改渲染结果而漏掉状态、样式或事件绑定。行号为本次核实基线，代码变动后以符号名为准。

### 5.1 主题 → 文件与关键入口

| 主题 | 首要文件 / 入口 | 路由提示 |
|---|---|---|
| UI 生命周期、刷新与公开扩展 API | `src/ui.js:27` `createMapUiController`；`src/ui.js:124` store 订阅；`src/ui.js:160-178` SDK 与导出 | 门面编排 page/HUD registries、地图与图鉴；具体页面行为在 `src/ui/pages/`，不要把页面实现塞回门面。 |
| 图鉴弹窗、跨 iframe/顶层浮层 | `src/ui/host/docBridge.js:370-422` `Z_LAYER` / `mountOverlayPortal`；`src/ui.js:48-97` 打开、关闭及渲染 | DOM 宿主解析与浮层挂载先查 `docBridge`；交互遮罩、偷看和灯箱查 `src/ui/host/overlayManager.js`。 |
| 图鉴页面注册、切页与扩展页 | `src/ui/registry/codexPageRegistry.js` `createCodexPageRegistry`；`src/ui.js:34-45` 装配 | 内置页面在 `src/ui/pages/`；动态挂件/聊天入口则是 `src/ui/registry/hudAppletRegistry.js`。 |
| 图鉴详情卡、目录/书壳、样式 | `src/ui/units/loreArticleUnit.js:1447` `renderCodexDetailCard`；`src/ui/units/splitShellUnit.js`；`src/ui/units/directoryTreeUnit.js`；`src/ui/styles/codexStyles.js` | 五域共用卡片结构从 unit 改，域数据/动作去对应 page；主题汇总入口是 `src/ui/styles/uiStyles.js`。 |
| 魔物/植物/材料详情与防剧透 | `src/ui/pages/creatureCodexPage.js`；`src/ui/units/creatureResourceUnit.js:168,726-742` | 植物按 gate keys 查询 `sectionFloors` / `imageUnmasked`；逐节策略入口 `creatureResourcePlantSectionUnlocked`，门控不能只改 CSS 或卡片标题。 |
| 正文远景卡、点亮条、随文词条 | `src/textFloat.js:1050` `readRawFloorMessage`；`:1085` `renderDisclosureCardsInMesText`；`:1427` `appendBeforeProtectedTail`；`:1782` `highlightMesText` | 原文读取、标签解析、节点插入/撤回、高亮均在此文件；定位 `<world_appear>` / `<books_info>` 协议改动须同时追踪解析与渲染。 |
| HUD 地图/星历/设置/公告 | `src/ui/map/mapHudPanels.js`、`mapVeilAndFx.js`、`mapModulesAndSettings.js`、`mapChangelogModal.js` | 地图几何高亮在 `mapSubRegionHighlight.js`；套索 `mapDevLassoTool.js` 是开发版模块，先确认 `build.js` edition 顺序。 |
| 制作台表单与域插件 | `src/ui/studio/devStudioSubview.js`；`src/ui/units/schemaFormUnit.js`；`src/ui/studio/*StudioPlugin.js` | 公共校验/条目构建查 `studioShared.js`，域专属表单查 authoring adapter/preview/plugin 配套文件。 |
| 手账、图标、宿主偏好及手势 | `src/memoBook.js`；`src/icons.js`；`src/ui/host/domUtils.js`；`src/ui/host/gestureKit.js` | SVG 图标复用 `renderUiIcon` / `renderWeatherIcon`；跨窗样式/文档另查 `docBridge.js`。 |

### 5.2 不可破坏契约及原因

- **构建是平铺作用域**：`build.js:72-131,567-595` 按 `ORDER_PLAYER` / `ORDER_DEV` 展开 CommonJS；仅用解构 `require` 与单一末尾导出，顶层私有符号须唯一/带模块前缀。否则可能撞名或在浏览器留下 `require`。新增 UI 文件还需纳入正确构建序列；开发工具不得无保护地被正式版引用。
- **跨 iframe 浮层统一 Top-Portal + `Z_LAYER`**（`docBridge.js:370-422`）：避免 UI 被消息 iframe 裁切、层级互相覆盖；不要私设 z-index 或把顶层控件绑死在地图 iframe 生命周期。
- **图鉴开关行内 `display:flex` 不可“修正”**：`src/ui.js` 打开弹窗处设置，CSS `display:grid !important` 负责真实双页布局；保持既有 DOM/API 兼容。不要用删除行内值的方式调整 Grid。
- **正文 `.mes_text` 仅做局部 DOM 操作**：`textFloat.js:29-37,56-65,1085-1122,1427` 跳过 `.TH-render`、折叠按钮、iframe/代码及现存卡片；整块 `innerHTML` 重写会销毁酒馆助手 iframe 和状态。插入兜底必须在受保护尾部之前，更新/撤回保留宿主节点。
- **真实消息文本优先且跳过不完整楼层**：`textFloat.js:1050-1082` 依次读取 TavernHelper 与 SillyTavern chat，排除用户/系统/流式消息；不能退回依赖酒馆正则脚本，也不可把未完成生成内容当成稳定披露。
- **披露唯一由后端状态决定**：魔物/植物的 `sectionFloors`（魔物含 `fragmentLights`）及 `imageUnmasked` 决定正文、图鉴、图片可见性；未解盲图必须剪影，未解锁段落保留标题并遮罩。`browseAll` / `peek` 是关闭或切页清理的内存态例外，不写持久化、不回流 Prompt。
- **单一渲染/缓存职责**：`renderCodexDetailCard` 统一详情结构，页面通过 registry 声明式注册；避免在多个域复制卡片模板或让通用 `units/` 反向依赖 `pages/`。修改节点顺序时同步校验七槽与末尾 hook。
- **图标与主题边界**：全前端无彩色 Emoji，使用 `src/icons.js` 单色 SVG；不要恢复暗红棕 `--theme-primary-bg`。遮罩不能通过隐藏节点本身而丢失解锁提示/动作。

### 5.3 边界、常见陷阱与验收路由

- **依赖边界**：页面、地图、制作台、`textFloat`、`memoBook` 可消费 `opts.api` 冻结 DTO 与桥接回调；前端不写后端内部状态、不读写裸聊天变量。通用 unit 不 require 具体 page；样式只管呈现，不承担权限/披露判定。
- **常见陷阱**：
  - 同 HTML 周期刷新会重建 DOM、重置滚动或事件；检查 `directoryTreeUnit` 同内容跳过覆写及 `ui.js` 缓存签名/850ms 刷新路径。跨窗节点用 `ownerDocument`/portal，不假设 `window.document` 即宿主文档。别名键缺失时按资源单元实际回退逻辑处理，不自行另造门控。
  - **tt 酒馆 / 高 DPI 小字发糊**：根因是 `<12px` 硬编码字号未接入 `--aw-font-scale` + `#__aw_codex_modal__` 弹窗根节点未注入缩放变量 + `text-rendering: optimizeLegibility` 触发 Chromium/WebView2 半像素字距 + WebView2 缺 `Noto Sans SC` 回退微软雅黑；小字必须接入 `calc(Npx * var(--aw-font-scale, 1))`、弹窗根节点同步注入 `--aw-font-scale`、保持 `text-rendering: auto` 与整数像素对齐。
  - **tt 酒馆图鉴不显图假象**：`TauriTavern` v2.5.1（`csp: null`）无 CSP 主动拦截，但原生 WebView2 客户端不走浏览器代理扩展导致 `i.ibb.co` 等受限图床加载失败，叠加旧版 `img.onerror` 静默 `.remove()` 毁尸灭迹造成“未抓到图链”误判；严禁在图鉴 `onerror` 中静默删容器，必须保留 `.aw-codex-img-box` 展示原地降级提示与重试按钮，且未收录剪影失败态严禁泄露图片 URL、域名或真名。
- **回归测试路由**：通用 UI/页面/样式/门控与 `.TH-render`：`node tests/ui_units_registry.test.js`（其中 `V2.1 TH-render isolation` 断言保留 iframe 对象）；`node tests/run_tests.js` 覆盖弹窗行内 `flex` 等集成契约；Top-Portal / z-index：`node --test tests/unification_anti_split_frontend.test.js`；全套：`node --test tests/*.test.js` 与项目规定的其余 Node 测试。
- **真实浏览器验收**：改动图鉴、浮窗、样式或卡片时，以 `AW_PLAYWRIGHT` 指向本机 Playwright，运行真实 `dist/` 包的无头 Chrome；桌面 `1280×800`、手机 `390×844` 检查布局/滚动、剪影遮罩及 `.TH-render` iframe 身份，必须 0 Page Error / 0 Console Error。源码变更再按第 4 节构建、逐字节校验正式镜像；仅编辑本速查文档不触发构建。

---

## 5. 后端按需路由、契约速查与排障（改后端先看这里）

### 5.1 后端主题 → 真实入口 → 权威文档

不要为一个小改动通读全部引擎代码。先按主题定位入口，再阅读 `docs/ENGINE_REFERENCE.md` 对应章节并核对源码：

| 主题 | 先看源码 | 主要契约 / 权威文档 | 修改后重点验证 |
|---|---|---|---|
| 世界书扫描、总集展开、自然 YAML | `src/lorePack.js`、`src/loreScanner.js`、`src/xsmYamlCompiler.js`、`src/dossierParser.js` | `ENGINE_REFERENCE.md` §1、§2.2、§3；`docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt` | `tests/xsm_natural_yaml.test.js`、`tests/w3_books_and_rules.test.js`、真实世界书夹具 |
| 地理、地貌同义词、有效地理 | `src/regions.js`、`src/catalog/geoCatalog.js`、`src/effectiveGeo.js`、`src/poolAdmission.js` | `ENGINE_REFERENCE.md` §2.1、§3.1；先核对真实世界书地标值域 | `tests/formal_geography.test.js`、`tests/m1_m2_effective_geo_landmarks.test.js`、`tests/w3_v21_geo_biome_rules.test.js` |
| 环境核、天气与候选公示 | `src/envKernel.js`、`src/engine.js`、`src/weatherRuleEngine.js` | `ENGINE_REFERENCE.md` §1、§3.1；环境安全与生境危度必须正交 | `tests/engine_weather_authority.test.js`、`tests/weather_disaster_tiering.test.js`、`tests/forecast_celestial_sites.test.js` |
| 魔物池、四门控、双线披露 | `src/creatures.js`、`src/creaturePool.js`、`src/creatureJournal.js`、`src/catalog/creatureEcologyCatalog.js` | `ENGINE_REFERENCE.md` §3.2；四门控全失败必须空池/0 token | `tests/w3_v21_pool_admission.test.js`、`tests/creature-fragment-prompts.js`、真实世界书验收 |
| 现象、冲击与跨域影响 | `src/phenology.js`、`src/phenologyRuleEngine.js`、`src/impactLinker.js`、`src/impactBridge.js` | `ENGINE_REFERENCE.md` §1、§3.1；现象不得反写当楼天气/生物抽样 | `tests/phenology_r1_contracts.test.js`、`tests/phenology-backend-bugs.test.js`、`tests/w3_impact_resources.test.js` |
| 植物、材料、虚拟蓝灯 | `src/floraMaterialPool.js`、`src/virtualGreenLight.js`、`src/poolKernel.js` | `ENGINE_REFERENCE.md` §3.2；`greenLightMaxTotal` 与分域配额不能旁路 | `tests/w3_v21_wake_delivery.test.js`、`tests/w3_impact_resources.test.js`、`tests/throttle_calibration.test.js` |
| 存储、账本、楼层截短/删楼/重骰 | `src/storageAdapter.js`、`src/memoStorage.js`、`src/saveMigration.js` | `ENGINE_REFERENCE.md` §3.4；所有重放按 `floor <= cutoff`，`stat_data` 只读 | `tests/codex_floor_rollback.test.js`、`tests/w3_v21_dossier_versioning.test.js`、`tests/w3_turn_contracts.test.js` |
| 注入、回合编排、对外 API | `src/turnCoordinator.js`、`src/injectionRegistry.js`、`src/domainRegistry.js`、`src/main.js` | `ENGINE_REFERENCE.md` §1、§3.3、§4；先核对实际 API 命名空间，不凭旧文档猜 | `tests/w3_turn_contracts.test.js`、`tests/w3_v21_debug_audit.test.js`、`tests/w3_v21_wake_delivery.test.js` |
| 热更新、启动与版本 | `src/main.js`、`src/cdnUpdater.js`、`src/versioning.js` | `ENGINE_REFERENCE.md` §3.5；staged-v1 必须先新后旧且固定版本不可回退 `main` | `tests/v21_unification_and_hotupdate.test.js`、`tests/ephemeris_and_standby.test.js` |
| 制作台/作者扩展/域注册 | `src/authoringRegistry.js`、`src/devEditor.js`、`src/domainRegistry.js`、`src/catalog/authoringCatalog.js` | `ENGINE_REFERENCE.md` §2.1、§4；扩展走注册表，不能复制内核 | `tests/w3_domain_extensions.test.js`、`tests/studio_w3_image_roundtrip.test.js` |

### 5.2 后端不可破坏的高频数据契约

- **入站**：宿主 `stat_data` 只被动读取 `世界.时间`、`世界.地点`、`事件`、`主角`；缺失时走安全回退，插件不得写回。
- **域链**：`envKernel → engine → creatures/creaturePool → phenology → floraMaterialPool/virtualGreenLight → turnCoordinator/injectionRegistry/storageAdapter`。后端模块不得建立横向反向依赖；尤其 `engine.js` 不得反向依赖 `phenology.js`。
- **池门控**：魔物四门控是硬门，不是权重建议；门控全失败或候选全暂退返回空池，注入 token 必须为 0。不得跨区硬捞、不得用旧的软兜底概率复活候选。
- **披露账本**：`sectionFloors`、魔物 `fragmentLights`、`imageUnmasked` 是解锁事实；`world_appear` 只记录远景，不自动解盲；`near` 才按协议建卡/点亮。任何回滚都必须以 `floor <= cutoff` 重放。
- **规则编译**：自然 YAML 和显式规则块必须经过 `parseSafeNaturalYaml → normalizeToXsmIR → validateXsmIR → mergeThreeLayerRules`；正文输出前剥离规则段。禁止在域模块中另写 YAML 解析器。
- **虚拟蓝灯**：默认 `greenLightMaxTotal = 4`，并受 `capPlant / capMaterial / capMonsterBlue / capWeatherPheno`、冷却与 token 预算共同约束；新增投递必须进入统一配额核。
- **持久化**：聊天变量事务通过 `ChatVarVault`，共享偏好通过 `SharedPrefsStore`，布局态通过 `UiLayoutVault`；宿主深合并场景下不能简单删键，需遵守墓碑化兼容策略。
- **API**：对外门面由 `src/turnCoordinator.js` 构造、深度冻结 DTO 后经 `src/main.js` 挂载。新增查询先扩展既有命名空间与注册表，不让前端读后端裸状态；当前真实版本还包含 `debug` 与 `cdn`，不要只按旧的七命名空间记忆实现。

### 5.3 后端施工与验收 SOP

1. 修改后端前：先确认当前分支和工作树；按上表定位源码、文档章节与回归测试，必要时先用真实世界书字段核对 `src/regions.js`、`src/catalog/*` 和 `worldbooks/`。
2. 新增模块：在 `build.js` 的 `ORDER_PLAYER` 拓扑位置插入；开发版专属模块只进 `ORDER_DEV`。模块只能使用可剥离的解构 `require` 与末尾单一 `module.exports`，顶层私有符号必须模块前缀化。
3. 先跑后端回归，再构建：
   ```bash
   node tests/run_tests.js
   node tests/creature-fragment-prompts.js
   node tests/ui_units_registry.test.js
   node --test tests/*.test.js
   npm run build
   ```
4. 构建后执行发布镜像清理与逐字节校验：
   ```bash
   rm -f "astaria-weather.dev.bundle.js" "阿斯塔利亚 · 世界 [开发版].json" "阿斯塔利亚 · 世界 [云端热更加载器].json"
   cmp -s astaria-weather.bundle.js dist/astaria-weather.bundle.js
   cmp -s "阿斯塔利亚 · 世界.json" "dist/阿斯塔利亚 · 世界.json"
   cmp -s version.json dist/version.json
   ```
5. 涉及回合管线、世界书、池、披露、存储、启动或 API 时，必须在最新 `dist/` 产物上跑真实世界书/真实宿主数据验收；不能用孤立单测替代生产 wiring。失败时保留失败现场并写明 `BLOCKED: <reason>`，不得降阈值或伪造通过。
6. 若改动前端、前后端契约或世界书条目/写卡规则，必须同时更新 `docs/ENGINE_REFERENCE.md`、`docs/FRONTEND_ARCHITECTURE.md` 与 `docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`（共 3 个文档）；临时分析只写 `roming/<任务目录>/`，不得污染 `docs/`。

### 5.4 后端常见假象与排障顺序

- **生物池突然为空**：先查 `src/catalog/geoCatalog.js` / `src/regions.js` 的地标同义词映射，再查四门控结果；不要先加跨区兜底。
- **候选公示与实际抽取不一致**：检查是否绕过 `engine.js:buildRegionSpecialPlan`，实抽与公示必须共用同一计划和种子。
- **楼层回滚后旧解锁复活**：检查 `storageAdapter.rollbackAfterFloor`、账本 `storyFloors` 墓碑化与宿主深合并，不要只清当前内存快照。
- **提示词泄露未解锁内容**：检查 `creatures.js` 的标签规则、`creatureJournal` 的 `floor <= cutoff` 重放和统一注入槽位，不要在前端加遮罩掩盖后端已泄露文本。
- **热更新替换后旧实例消失**：检查 staged-v1 标记、`stage.register`、版本核验和 `activate` 回调是否全部成功；任何一步失败都应保留旧实例。
- **新增字段无效**：先查 `lorePack/loreScanner → xsmYamlCompiler → domain parser → domain registry → turnCoordinator` 调用链，确认字段没有被正文剥离、IR 校验拒绝或 DTO 冻结时丢弃。

---

## 6. 架构美学、低耦合与高复用宪章

### 6.1 代码与模块设计美学（低耦合 · 多复用 · 单一职责）

1. **单向拓扑与跨层零直连红线**：
   - 严格遵守 `catalog → 共享核（poolAdmission / poolKernel / xsmYamlCompiler）→ 域模块 → turnCoordinator → astariaApi（冻结 DTO）→ ui.js → registry/pages → units` 单向依赖流，且 `build.js` 的 `ORDER_PLAYER` / `ORDER_DEV` 严禁出现前向拓扑 `require`。
   - 前端（`src/ui/**`、`textFloat.js`、`memoBook.js`）严禁直接 `require` 有状态后端模块（如 `regions.js`、`lorePack.js`、`devEditor.js`）或用 `typeof <后端顶层函数>` 隐式嗅探；静态常量一律读 `src/catalog/*.js`，运行时数据与能力探测一律经 `opts.api` 门面获取。`src/ui/units/` 严禁反向依赖 `pages/` 或 `studio/`。
   - **平铺 IIFE 同名绑定铁律**：因 `build.js` 剥离 `require` 与 `module.exports` 后共享单文件顶层作用域，严禁使用解构重命名 `const { a: b } = require(...)` 或异名导出 `module.exports = { a: b }`，导入名、导出名与顶层声明名必须严格一致。
2. **共享核优先与禁止跨页复制粘贴**：
   - 后端新增或迭代域流水线时，地理准入、时令/时段匹配、冷却与权重抽样必须优先复用 `poolAdmission.js`、`poolKernel.js`、`effectiveGeo.js` 与 `xsmYamlCompiler.js`（参照 `bookCatalog` / `bookPool` 范式），严禁在域模块内自建静态地理索引或平行解析器；跨域扩展优先走 `DomainRegistry` 与 `registerDomainStorage` 钩子，禁止在 `turnCoordinator` / `storageAdapter` 堆叠硬编码域 ID 分支。
   - 前端跨 2 个及以上页面/插件共用的能力（地理范围摘要、手动收录/线索排入确认流、筛选工具栏、详情卡骨架、制作台标准表单挂载、HUD 偏好桥接）必须下沉至 `src/ui/units/` 或对应层级的 shared 单元，严禁跨页面复制粘贴样板代码。
3. **单文件膨胀预警阈值与正交拆分切面**：
   - **体积警戒线**：新增或重构模块默认控制在 `<= 800` 行；单文件超过 `1,000` 行亮黄牌预警，超过 `1,500` 行或单函数超过 `150` 行必须按正交职责切面拆分，禁止继续向巨石文件追加次生职责。
   - **标准拆分切面**：后端按“词法/解析 vs 规则演算/池采样 vs 提示词拼装 vs 存储/协调”切分；前端按“样式表（统一归 `src/ui/styles/` 由 `uiStyles.js` 注入，禁止模块私自向 DOM 塞大型 `<style>` 孤岛）vs 纯数据转换/门控计算 vs 视图模板与局部事件绑定”切分，禁止大规模堆砌 HTML 行内 `style="..."`。
4. **零僵尸导出与零影子代码纪律**：
   - `module.exports` 仅导出跨模块真实消费（或单测显式契约验证）的最小公共接口；重构删减调用方后，必须在同一变更内同步清理零引用导出、废弃私有常量与过渡兼容垫片，禁止留存死代码与 `roming/` 影子源码副本。

### 6.2 前端视觉与交互排版美学（去重 · 留白 · 秩序 · 克制）

1. **单次信息呈现原则（Zero Redundancy）**：
   - 同一业务字段在“左栏目录项 / 顶部标题与胶囊行 / 参数摘要表 / 正文折叠区”中**只出现一次**。顶部纹章仅作纯装饰单色 SVG 压印（零文字）；主标题已展示的名称严禁在首行摘要复读；参数表仅承载不与胶囊重叠的关联信息，无有效行时整表省略；已完整显示的短摘要严禁在紧邻的 `<details>` 折叠框内原样重印。
2. **顶部检索栏两行上限（Two-Row Compact Filter Cap）**：
   - 图鉴左栏检索区高度严格封顶为 **2 行**（推荐第 1 行 2~3 列紧凑单行 `<select>` Grid，第 2 行搜索框与必要的单枚内联快捷开关），严禁铺设多行平铺胶囊墙、二级弹出胶囊抽屉或常驻禁用的死占位按钮，在桌面 `1280×800` 与手机 `390×844` 下均须零横向溢出且最大化目录可视面积。（注：魔物与材料目录须保持扁平列表结构以守护跨分类 `prob_desc` 概率排序与 `codex_only` 沉底契约。）
3. **克制胶囊与左竖线书卷级排版节奏（Anti-Bubble Paper Rhythm）**：
   - 详情卡标题下方的 `.aw-tag-pill` 元数据胶囊严格控制在 `<= 4` 枚核心定性标签，杜绝“万物皆胶囊”的视觉疲劳。
   - 正文分节、装帧导读、地理范围与章节区块优先采用**透明底 + `2px` 黄铜左竖线（`var(--aw-book-brass)`）+ `1px dotted` 细分隔线 + 衬线小标题 + `1.7` 级舒适行高**的纸卷呼吸感排版，避免多层圆角灰底卡片套娃。
4. **高保密渐进遮罩（Progressive Anti-Spoiler Mask）**：
   - 严格恪守后端唯一真理门控（魔物/植物以 `sectionFloors`、`fragmentLights`、`imageUnmasked` 为准；分级典籍以公开层/暗层与受限分级为准）：未解盲插画一律纯黑剪影且禁开灯箱、零 URL/真名泄露；未解锁或受限文本区块**保留小标题/章节名以维持目录秩序，仅遮罩正文与核心收益/弱点**。
   - 单块偷看（`peek`）与顶部全览（`browseAll`）一律为纯前端内存临时态，切条、切页或关窗即刻自动复位，绝不写持久化、绝不回流后端 Prompt。
5. **零彩色 Emoji 与统一视觉令牌纪律（Tokens & Layering）**：
   - 全仓 UI 渲染、默认贴纸兜底与导出文本 **100% 零彩色 Emoji**，且禁止裸用易被 Windows/iOS WebView2 彩色化的 Unicode 杂项符号（`⚙ / ⚒ / ☁ / ☂ / ⭐` 等），图标一律调用 `src/icons.js` 单色 SVG。
   - 所有 `< 12px` 的精致小字号必须写成 `calc(Npx * var(--aw-font-scale, 1))` 并确保顶层 Portal 根节点同步继承 `--aw-font-scale`；所有跨窗/固定定位浮层必须统一引用 `docBridge.js` 的 `Z_LAYER` 单调常量（拖拽代理层必须高于所属宿主弹窗），严禁私设魔法 `z-index` 或回退暗红棕 `#8b3a2b` / `--theme-primary-bg`。

### 6.3 改动前自检清单

每次落笔写码与提交前，逐条核对以下硬核门禁：
- [ ] **查复用与边界**：新逻辑是否已先检索 `src/catalog/`、`poolAdmission` / `poolKernel` 或 `src/ui/units/`？是否做到了零跨页复制粘贴、零前端直连有状态后端模块、零 `const { a: b } = require(...)` 异名解构？
- [ ] **控体量与死码**：目标文件是否仍在 `1,000` 行警戒线内（若已超限是否先行拆出独立子单元而非继续堆砌）？本次删改是否顺手清除了不再被外部引用的导出符号、死常量与多余内联样式？
- [ ] **审排版与去重**：图鉴检索栏是否严守 **2 行上限**？详情卡是否存在同一字段跨槽位复读或 `> 4` 枚胶囊堆砌？遮罩是否“保标题遮正文、切页即复位”？
- [ ] **验令牌与兼容**：是否 100% 零彩色 Emoji / 零裸杂项 Unicode 图标？`< 12px` 字号是否全部乘算 `var(--aw-font-scale, 1)`？浮层层级是否全部走 `Z_LAYER` 且无 `#8b3a2b` 回退色？正文渲染是否严守 `.TH-render` 零 `innerHTML` 局部 DOM 隔离？
- [ ] **锁三文档与门禁**：模块增删、前后端契约或写卡规则变动是否已同步更新 `docs/ENGINE_REFERENCE.md`、`docs/FRONTEND_ARCHITECTURE.md` 与 `docs/阿斯塔利亚 · 五大拓展写卡总规范 (v2.2 源码全对齐版).txt`？四套 Node 测试、构建镜像 `cmp -s` 逐字节校验及（涉及 UI 时）Playwright `1280×800` / `390×844` 双视口无头验收是否全绿？

