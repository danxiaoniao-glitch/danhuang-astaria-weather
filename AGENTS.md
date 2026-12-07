# AGENTS.md — 《阿斯塔利亚 · 世界》仓库开发宪法

## 1. 项目定位与当前基线（`v2.1.1`）

- **项目名称**：阿斯塔利亚 · 世界（SillyTavern / TavernHelper 确定性世界推演、双线生态披露与交互图鉴系统）
- **当前基线**：脚本 `2.1.1`（`src/versioning.js`）、配套世界书 `2.0.0`、最低兼容世界书 `2.0.0`
- **工作分支**：仅在当前工作分支（如 `feat/unification-anti-split`）上开发与提交，严禁自行切回/修改 `main` 或切换其他旧分支。
- **核心目录地图**：
  - `src/`（102 个 `.js` 源文件 = **50 个后端模块** + **52 个前端模块**）：
    - 后端：`src/catalog/*.js`（8 个 SSOT 静态目录）+ 42 个非 UI 引擎/池/规则/编译/存储/热更/协调器模块（详见 `docs/ENGINE_REFERENCE.md`）
    - 前端：`src/ui.js`（薄门面）、`src/icons.js`、`src/textFloat.js`、`src/memoBook.js` 与 `src/ui/{host,styles,units,registry,pages,studio,map}/`（详见 `docs/FRONTEND_ARCHITECTURE.md`）
  - `build.js`：将 `ORDER_PLAYER` / `ORDER_DEV` 平铺拼装进单文件 IIFE 并执行 `assertNoTopLevelCollisions` 顶层符号冲突检查。模块只允许解构 `require` 与末尾单一 `module.exports = { ... };`，顶层私有符号必须带模块前缀。
  - `tests/`：42 个单测与夹具文件。
  - `roming/`：临时分析脚本、测试夹具、截图与草稿唯一存放区（已被 `.gitignore` 忽略），严禁在仓库其他位置留存临时文件，严禁在 `roming/` 下建影子代码目录再搬回 `src/`。
  - `docs/`：**严格洁净区，仅保留 4 个文件**：`ENGINE_REFERENCE.md`、`FRONTEND_ARCHITECTURE.md`、`世界书写作规范.txt`、`命定拓展-魔兽拓展_已配图.json`。
- **构建产物映射（6 件 `dist/` + 3 件根目录镜像）**：
  - `dist/` 保留全部 6 件：`astaria-weather.bundle.js`、`astaria-weather.dev.bundle.js`、`阿斯塔利亚 · 世界.json`、`阿斯塔利亚 · 世界 [开发版].json`、`阿斯塔利亚 · 世界 [云端热更加载器].json`、`version.json`。
  - 仓库根目录仅保留 3 件正式镜像：`astaria-weather.bundle.js`、`阿斯塔利亚 · 世界.json`、`version.json`（删除根目录多余的开发版/云端加载器副本），且与 `dist/` 同名文件逐字节一致。

---

## 2. 前后端架构与管线铁律

> **动手前必先通读**：改后端前先通读 `docs/ENGINE_REFERENCE.md`，改前端前先通读 `docs/FRONTEND_ARCHITECTURE.md`，涉及世界书条目/规则写法对照 `docs/世界书写作规范.txt`。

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

### 2.4 启动只读与安全热更新红线
1. **启动期只读**：冷启动严禁自动改写用户世界书、严禁自动写入宿主脚本库、严禁自动触发远端脚本接管（仅允许显式用户操作触发热更）。
2. **先新后旧 Staged-v1 接管**：热更新必须要求 `// @astaria-activation staged-v1` 握手，先执行新包并验证版本与 `activate` 回调注册成功，再卸载旧实例；任何失败必须保留旧实例完好。
3. **固定版本防漂移**：目标为固定语义化版本时，缺失或拉取失败**绝不静默回退至 `main` 分支**，且必须核验脚本头声明版本与目标标签一致。

---

## 3. 强制维护前后端核心双表条款

- **同任务闭环强制同步**：任何新增/删改模块、调整三段式管线边界、改动存储结构、修改前端页面/渲染契约、更新 `astariaApi` 命名空间或调整卡片标签协议，**必须在同一次开发任务闭环内同步更新**：
  1. `docs/ENGINE_REFERENCE.md`（后端引擎参考手册）
  2. `docs/FRONTEND_ARCHITECTURE.md`（前端设计架构工程书）
  （注：`docs/` 已被主仓库 `.gitignore` 忽略且内部为独立嵌套目录，源码改动后直接在 `docs/` 内原位更新该文件即可，**不要**试图用 `git add -f` 将 `docs/` 塞入主仓库提交。）
- **保持 `docs/` 洁净**：严禁在 `docs/` 中新建临时设计稿、审计报告或过程文档；临时文档一律放入 `roming/<任务目录>/`。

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
   - **严禁让 GPT 系列模型修改任何前端文件**（`src/ui/**`、`src/ui.js`、`src/textFloat.js`、`src/memoBook.js`、`src/icons.js`）；GPT 子代理只用于后端或只读调查。
   - 同名模型优先使用 `CATFREE/` 渠道；**严禁擅自启用高价 `CAT/*` 与 `vertex/*` 渠道**。
4. **Git 提交红线**：
   - 默认只做干净的本地 `git commit`（不含 `roming/` 临时文件）；
   - **严禁未经用户明确指令执行 `git push`、强制推送或打 `git tag`**。
