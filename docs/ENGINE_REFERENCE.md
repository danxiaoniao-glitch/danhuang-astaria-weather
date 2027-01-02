# 阿斯塔利亚引擎参考手册

文档版本：2.2.7
适用发布基线：脚本 `2.2.7`（配套世界书 `2.2.7`，最低兼容 `2.0.0`）。脚本版本仅以 `src/versioning.js` 的 `SCRIPT_VERSION` 为准（品牌「阿斯塔利亚 · 世界」）。
版本单一事实源：`src/versioning.js:15-17`（`SCRIPT_VERSION` / `WORLDBOOK_VERSION` / `MIN_WORLDBOOK_VERSION`）；`package.json.version` 由正式构建从 `SCRIPT_VERSION` 自动同步，bundle 头、build token、loader 与 `version.json` 均由同一信源派生。
适用对象：所有参与后端设计、域扩展、规则编译、注入审计与验收的工程师与模型。

---

### 世界拓展标题
`parseWorldExpansionTitle` 独立识别分组中的 `[世界拓展-类别]` / `[世界扩展-类别]`，原生 DLC 内置域优先；宿主标题不改写。`[DLC][生物]`、`[DLC][生灵]`、`[DLC][伴生]` 均可路由到魔物。未知拓展不得由正文猜成内置域，但仍可被匹配的自定义清单接收（§4.2）。

### 命名图组
`extractImageItems`（`src/loreScanner.js:165-239`）支持单/多裸 URL、同行 `图名|URL`、可选图片简介（同行 `图名: URL | 简介` / `URL | 简介`、缩进子行 `简介:` 或 `- 标题 / 链接 / 简介`）及 Markdown 图片、HTML `img src`。逐个跳过非法地址，仅收有主机、无凭据的 HTTP(S) URL。六类实体的 `images: [{title,url,description?}]` 按 URL 首次出现去重并保留首个图名与可选简介（未写简介时不附空键）；兼容 `imageUrls`，首张有效图为 `imageUrl`（无图为 `''`）。目录、XSM、提示及虚拟蓝灯在解析前经 `LORE_IMAGE_BLOCK_RE` 隔离整块图片元数据（含标题、简介与缩进子项），可选标题与简介严禁进入 AI 正文或任何提示词注入槽。

## 1. 系统总览与三段式统一管线（In → Decide → Out）

阿斯塔利亚后端以确定性事务管线驱动每一楼的世界推演，全部 5 个内置域（`weather / creature / phenology / material / book`，`src/main.js:120-121`）与扩展域均遵循无环单向依赖链与三段式架构：

```text
[1. 入站采集 In]
  hostResolver / chatMessageState / storageAdapter / loreScanner / xsmYamlCompiler
  ├─ 被动只读 stat_data（世界.时间 / 世界.地点 / 事件 / 主角，绝不写回 stat_data）
  ├─ 扫描世界书（兼容散装、原五域总集和书籍分卷，lorePack.js）+ 编译自然 YAML/三层规则
  ├─ 识别社区菲欧娜实时星历（只读）与开场待机（timing.timeProvisional → awaitingWorldTime）
  └─ 校验楼层截短/重骰/删楼 → rollbackAfterFloor(cutoff) 按 floor <= cutoff 回滚账本

[2. 计算、裁决、双线披露与门控 Decide]
  envKernel → engine(weather) → creaturePool → phenology → floraMaterialPool → bookPool（只读书目）→ 独立虚拟蓝灯投递阶段
  ├─ 环境核（envKernel.js）：正交拆分 居所庇护 axes.safety 与 生境危度 ecology.habitatSafety
  ├─ 天象引擎（engine.js）：单轨计划 buildRegionSpecialPlan（实抽 executeWeatherPlan 与候选公示同源）
  ├─ 魔物与植物（creatures.js / creaturePool.js / floraMaterialPool.js）：
  │   四道硬门控（地貌大区 / 体型空间 / 时段休眠 / 冷暖生境）+ 场所池率（结界 0% / 城邦 4% / 荒野 34%）
  ├─ 现象蓄压（phenology.js）：声明式查表 WEATHER_PRESSURE_TABLE / EVENT_PULSE_TABLE，双轨抗饱和五槽动力学
  ├─ 冲击桥接（impactBridge.js / impactLinker.js）：仅按当轮实际命中的天象/现象收集影响牵引
  └─ 双线披露与虚拟唤醒（virtualGreenLight.js / creatureJournal.js）：
      远景掠影 <world_appear> + 渐进点亮 <books_info> + 静态材料虚拟唤醒，受双线互斥与冷却/预算约束

[3. 出站投递与持久化 Out]
  injectionRegistry.renderAll → turnCoordinator.reduceJournals → storageAdapter(ChatVarVault)
  ├─ 归约领域事件与被动唤醒回执（wake / near / worldAppear / booksInfo）
  ├─ 渲染独立注入槽位（weather depth:0 / creature / extensions / material / book）
  ├─ 事务批写聊天变量（merge-only 墓碑化兼容），成功后发布域视图、槽位明细和本轮系统检查；详细注入审计另受 debugInjectionLog 控制
  └─ 通过冻结 DTO 门面 astariaApi 通知前端订阅者（store.subscribe）
```

`systemInspector.js` 只观察上述三段的同一次推演。`api.debug.getSystemInspector()` 读取已提交的聚合结果，不是第四个求值阶段，也不执行下一轮预演（数据来源、失效条件见 §4.1）。

---

## 2. 全量后端模块清单（共 66 个源文件，按构建分层归类）

> `src/` 共 **136** 个 `.js`：后端 **66**（10 个 `src/catalog/` + 56 个非 UI 根模块），前端 **70**（`build.js` 的 `UI_MODULES` 63 个 + 4 个根模块 + 3 个开发版专属套索模块）。`ORDER_PLAYER` 133 个，`ORDER_DEV` 136 个。表中行数按 `wc -l` 统计；`src/storageAdapter.js` 末行无换行符，958 个换行符对应 959 个物理行。

### 2.1 SSOT 静态目录层（`src/catalog/`，10 文件）
| 文件路径 | 行数 | 核心职责与导出 |
|---|---:|---|
| `src/catalog/releaseEndpointCatalog.js` | 261 | 发布仓库、jsDelivr 镜像、公开静态资源与反馈端点单一真源（SSOT）：`DEFAULT_CDN_REPO`、`DEFAULT_PUBLIC_ASSET_REPO`、`LEGACY_OFFICIAL_REPOS`、`AUTHOR_DISCORD_URL`、`JSDELIVR_HOSTS`、`EXTENDED_JSDELIVR_HOSTS`、`LOADER_JSDELIVR_HOSTS`、`isValidExternalHttpsUrl`（外部 `https:` 直链校验，拒绝控制字符与凭据）、`resolveDefaultCdnRepo`、`resolvePublicAssetRepo`、`isLegacyOfficialRepo`、`rewriteOfficialPublicAssetUrl`（主仓与公开资源仓分离过渡期透明改写旧世界书官方 `assets/` 链接）、`getReleaseEndpointSnapshot` |
| `src/catalog/calendarCatalog.js` | 59 | 历法枚举：`SEASONS`、`MONTH_NAMES`、`WEEKDAYS`、`PERIODS`、开场时段默认配置 |
| `src/catalog/geoCatalog.js` | 438 | 地理与生态地貌词表、委托目的地 `GEO_COMMISSION_RANGES`：`REGIONS`（`bernes_fog.adminRegions: []`，使单写 `雾晶港` 作为具体港口城落入 `bernes_port`）、`REGION_BY_ID`、`SUBREGION_BY_ID`、`GEO_VESSEL_TERMS`、`GEO_COMPOUND_PLACE_SUFFIX`（含 `城区`/`市区` 等城邦地理词缀）、`GEO_MACRO_POLITY_SUFFIX`、`scopedMacroKeywords`/`scopedTextKeywords` 词表、`biomeLexTable`、`biomeLexResolve`、`GEO_BIOME_OPTIONS`、`GEO_ECOLOGY_TERRAIN_PATTERNS`（`ocean` 含标准主词 `海洋`） |
| `src/catalog/domainSignalCatalog.js` | 74 | 现象严重度/效价枚举与权重表：`PHENO_SEVERITIES`、`PHENO_VALENCE_ROWS` 等 |
| `src/catalog/weatherLoreCatalog.js` | 205 | 天象目录书名号配置、`weatherLegacyPresets`、`weatherEffectOverlay`、星穹/神恩/尊位/微观名录 |
| `src/catalog/creatureEcologyCatalog.js` | 140 | 魔物身份/配图/碎片字段表：`CREATURE_BASE_FRAGMENT_KEYS`、`CREATURE_FRAGMENT_FIELDS`（不含 `period / weight` 调度元数据，仅 `CREATURE_IDENTITY_FIELDS` 保留供 `DOSSIER_FIELDS` 解析）、`HABITAT_LANDMARKS` |
| `src/catalog/xsmLexiconCatalog.js` | 155 | 自然 YAML 词法与规则谓词操作符：`xsmYamlLexicon`、`RULE_PREDICATE_OPERATORS`、`DOMAIN_SIGNAL_PRESETS` |
| `src/catalog/authoringCatalog.js` | 49 | 静态选项与 `celestial / ecology` 扩展字段槽位：`registerCatalogFieldSlot`、`listCatalogFieldSlots`、`clearCatalogFieldSlots` |
| `src/catalog/environmentTextCatalog.js` | 86 | 庇护所默认文案（含显式 `regionId` / `subRegionId` 双向绑定）、气候投影矩阵与复合投影规则 `formatEnvironmentText` |
| `src/catalog/worldbookTitleCatalog.js` | 241 | 二层/三层世界拓展标题 `parseWorldExpansionTitle`、内置双幕扉页静态基线 `DEFAULT_NATIVE_OPENING_HERO` / `DEFAULT_GLOBAL_HERO_HASH` / `worldbookHeroHash`、工坊标题词法、首行总集头、托管关键词与同步槽位识别：`BRIDGE_BOOK_NAME = '阿斯塔利亚同步'`、`LEGACY_BRIDGE_BOOK_NAME = '阿斯塔利亚天象同步'`、`BRIDGE_ENTRY_NAME = '[DLC][天气][前端同步注入]'`、`LEGACY_BRIDGE_ENTRY_NAME`、`isStandaloneBridgeBookName`、`extractBridgeSlotVarKey`、`isBridgeEntry`、`worldbookDlcTitle`、`readWorldbookRowTitle`、`isStructuredWorldbookTitle`、`worldbookHasManagedKey`、`readWorldbookPackFirstLineHeader`；不依赖扫描器或宿主 |

### 2.2 基础池核、规则、冲击与存储层（16 文件）
| 文件路径 | 行数 | 核心职责与关键符号 |
|---|---:|---|
| `src/entryIdentity.js` | 52 | `entryIdentity` 保留编号原文；`resolveEntryReference`、`entryHookBranch` 共用引用词法与旧键集合 |
| `src/memoIdentity.js` | 182 | `memoBindCatalogs` 绑定本次目录；存档键与当前可读名之间转换、合并旧账与墓碑 |
| `src/poolKernel.js` | 181 | 跨域确定性池核：抽样、`poolAdmissionAllows(entry, requireExplicit)`、`poolModeMultiplier`、`poolCooldownRemaining(duration, age)`、`combineImpactWeights`。各域仍负责地域、生态、通道等硬门与历史时钟；必现只在本地门通过且最终权重为正时生效 |
| `src/rulePredicates.js` | 45 | 通用规则谓词：`matchMonthSet`、`matchPeriodSet`、`matchClosedRange` |
| `src/impactLinker.js` | 50 | `影响：` 超链接指令解析与唤醒对外唯一入口：`impactLinkerWake` |
| `src/impactBridge.js` | 176 | 跨域影响桥接器：`createImpactRegistry({defaults})` 注册来源 `registerSource(domainId)`、目标 `registerTarget({label,domain,subkind?,getEntries})`，均返回可幂等撤销的回调。`buildImpactIndex(catalogs, registry)` 按当前目录建索引，`collectImpactContributions` 仅消费实抽来源并检查地点、时槽、平息状态。省略 registry 时兼容 weather/phenology 与生物/植物/材料标签 |
| `src/saveMigration.js` | 161 | 聊天变量与旧档一次性幂等迁移：`migrateChatVarsOnce` |
| `src/storageAdapter.js` | 958 | `createChatVarVault`、`rollbackAfterFloor`、`vaultRollbackManualCodex`（`custom_*` 手录墓碑）、`createUiLayoutVault`、`createSharedPrefsStore` 及域存储注册表 |
| `src/calendar.js` | 747 | 历法与开场时间推演：`parseWorldTime`（兼容带连字符 `488年-03月-15日-星期一-13:15` 与无连字符紧凑串 `488年03月15日星期一13:15`、区分原始日号与 `canonicalDay` 30 日折算、凌晨 `00:00–04:59` 归入连续前夜时槽 `(totalDays - 1) * 4 + 3` 防止跨零点跳变与清晨倒流，并透传 `hasExplicitClock`）、`compileCalendarSchedule` / `evaluateCalendarSchedule`（日期、星期、时刻与旧表达式的共享编译和检定）、`addDays`、`resolveOpeningTime`、`deriveSeededOpeningTime`、`periodFromHour` |
| `src/regions.js` | 272 | 大区与子区基线表：`REGIONS`、`REGION_BY_ID`、`SANCTUARIES`（含 `subRegionId`）、`ADMIN_TO_REGIONS`（保留 MVU 11 灾厄行政区映射）、`resolveLocation`（含庇护所双向一致性核验；独立加载时 `regionsDefaultTextLocation` 仅按 `macroOnly` 过滤子区词表，与 `effectiveGeo` 对齐）、旧地名重定向与地貌运行时钩子 |
| `src/effectiveGeo.js` | 574 | 有效地理叠层与 MVU 多段路径消歧引擎（合并基线大区 + 世界书地理补丁 + 自建地标）：`effGeoSplitWords`（成对括号安全分词）、`effGeoIsMacroEcho`、`effGeoLocMatch`（分段跨度映射 + 六级词项角色 + 四步层级锚定过滤 + 最右有效匹配段泛化同名消歧）、`applyEffectiveGeoPatches`（支持 `scopedMacroKeywords` / `scopedTextKeywords`）、`locateNormalizedPoint`、`effGeoRegionForSite` |
| `src/poolAdmission.js` | 291 | 统一入池准入解析器：`poolAdmGuaranteedMode`（支持普通 `条件必现` 与通用声明式 `条件必现·百楼唯一` → `scheduleKind: 'guaranteed_scene'`、`uniqueWindowFloors: 120`）、`poolAdmParseGeo`、`poolAdmHasExactSpan`、`poolAdmMatchGeo`（支持多段 MVU 路径分隔边界精确城市跨度与 `<城名>城区/市区` 段匹配，同时拒绝郊区室内/商号子串与歧义位置）、`poolAdmMonths`、`poolAdmPeriods`、`poolAdmParseSky`、`poolAdmMatchSky` |
| `src/xsmYamlCompiler.js` | 915 | 自然 YAML 三层规则编译器：`parseSafeNaturalYaml`、`normalizeToXsmIR`、`validateXsmIR`、`mergeThreeLayerRules`、`compileXsmNaturalYaml`、`stripXsmRuleSectionsForProse` |
| `src/chatMessageState.js` | 16 | 宿主消息态判定：`hostIsUserMessage`（`:2`）、`hostIsCompletedChatMessage`（`:6`）、`hostIsCompletedAssistant`（`:12`） |
| `src/dossierParser.js` | 556 | 世界书正文、档案与获得物品卡/背包全名定语消歧解析（兼容 DeepSeek 等推理模型预填孤立闭合 `</think>`、`&lt;think&gt;` 转义态与不透明思考信封，防止思考块内排演未闭合系统标签吞没后续正文）：`stripWorkshopMeta`、`parseIndentedFields`、`readVisibleDossierText`、`extractNarrativeBodyForCodex`、`normalizeAcquiredItemKey`（拦截仿本/残页/玩偶/部位括号后缀，支持成对书名号与数量剥离）、`extractAcquiredItemsFromMessage`、`buildExactCatalogNames`、`matchAcquiredLoreEntries`（仅全名或带定语前缀全名零后缀匹配、2 字显式 `的`/书名号边界、负面与非活体词表、同域最长后缀与跨域精确名避让） |
| `src/environmentTextConfig.js` | 149 | 世界书自定义环境/庇护文案补丁解析与合并：`readWorldbookEnvironmentText`、`mergeEnvironmentTextPatches` |

### 2.3 世界书、版本、环境核与五域基础层（13 文件）
| 文件路径 | 行数 | 核心职责与关键符号 |
|---|---:|---|
| `src/lorePack.js` | 145 | 5 合 1 总集世界书与散装世界书统一展开（兼容裸 `[DLC][总集]` 首行头标，并对灰灯/`<%# ... %>` 零代码三层纯展示总集原样透传供 `worldPackConfig` / `authoringRegistry` 解析）：`expandWorldbookPackRows`、`readWorldbookRowTitle`、`worldbookDlcTitle`、`loreScannerAliases` |
| `src/versioning.js` | 760 | 三段语义版本、解耦世界书基线、同步槽位多态区分（`bridgeState`：`pending` 未进卡待机 / `merged_ready` 合并槽位就绪且静默自动解绑后零提示 / `merged_slots_disabled` 合并槽位未开启 / `legacy_standalone` 与 `missing_merged_slots` 旧版单条更新提示 `legacyUpgradeHint` / `unbind_failed` 自动解绑失败时才输出 `duplicateBridgeWarning`）及 `AbortController` 5s 超时熔断探测（端点统一消费 `releaseEndpointCatalog`）：`SCRIPT_VERSION`（唯一手工版本信源）、`WORLDBOOK_VERSION = '2.2.7'`、`MIN_WORLDBOOK_VERSION = '2.0.0'`、`inspectWorldbookCompatibility`、`compareSemVer`、`resolveRemoteVersionsFromTags`、`fetchRemoteVersionTags`、`evaluateUpdateState`（统一收敛非阻断 `worldbookUpdateHint`） |
| `src/envKernel.js` | 1009 | 标准环境核：`ENVIRONMENT_WEATHER_SEVERITY`（`:20`，`disaster: 100`）、`stepSiteSafety`（`:129`）、`projectSiteSafety`（`:144`，正交拆分 `axes.safety` 与 `ecology.habitatSafety`）、`buildBlackboardBase`（`:333`）、`buildStandardEnvironment`（`:238`，透传 `ambiguousLocation` 与 `geoScopeSubRegionId`）、`dateFromTotalSlots` / `pickBaseWeather` / `buildRegionSchedule`（跨午夜连续时槽零重抽与今日四时段对齐）、`createEnvironmentExtensionRegistry` |
| `src/domainSignals.js` | 223 | 领域信号注册与自定义规则求值：`DOMAIN_SIGNAL_REGISTRY`、`readSignalValue`、`evaluateCustomDomainRule` |
| `src/weatherRuleEngine.js` | 228 | 天象与受限规则块解析编译（`readAstariaRuleBlock` 支持 JSON、缩进映射/列表与 `- key: val` 多行块序列映射）：`readAstariaRuleBlock`、`mergeAstariaRules`、`parseWeatherEffectFields`、`matchWeatherRule` |
| `src/loreScanner.js` | 1420 | 全量世界书扫描、编译事实关联 `rememberLoreCompilation / getLoreCompilation`、通用声明式私有规则字段 `转区必现: 进入、离开` 编译（`rule.pool.transitionGuarantee = { enter, leave }`，剥离不进公开正文）、有界内容签名 `loreW3DossierCache`（LRU 2,048 条）、完整 `_wbPackRoundtrip` 侧车指纹校验、四段式 `[DLC][扩展/拓展][子包名][条目名]` W3 兜底与未托管告警、地理补丁提取及菲欧娜实时星历只读评估：`parseLoreEntries`、`classifyWorldbookEntry`、`isAstariaExtensionSubpackTitle`、`getW3DossierCacheStats`、`extractGeoPatchesFromLorebooks`、`loreScannerEvaluateEphemeris`、`findBracketedLoreTerms` |
| `src/domainRegistry.js` | 284 | 领域插件注册中心与深度冻结工具（`ingest` 已冻结数组直传 `parse` 消除二次深拷贝）：`createDomainRegistry`（`:65`）、`domainFrozenDto`（`:6`）、`createDescriptorPersistence` |
| `src/creatures.js` | 863 | 魔物四门控、生态契合与双线披露协议：`evaluateGates`（`:594`）、`evaluateEcologicalFit`（`:677`）、`evaluateCreature`（`:728`）、`WORLD_APPEAR_RULE_TEXT`、`BOOKS_INFO_RULE_TEXT`、`BOOKS_INFO_LOCKED_TITLES_MARKER`、`disclosureFragmentTitle`、`hasDisclosureLockedSections`、`parseWorldAppearAndBooksInfoTags` |
| `src/creatureJournal.js` | 160 | 魔物披露事件账本：`CREATURE_JOURNAL_KEY`（`:3`）、`replayCreatureJournal`（`:58`，支持 `op: 'acquire'` 背包捕获点亮真名、`imageUnmasked` 与 `encounter.appearance` 且不污染 `manual` 或野外 `encountered`）、`creatureDisclosureState`（`:115`，按 `floor <= cutoff` 重放 `sectionFloors` / `imageUnmaskedFloor` / `worldAppearFloors`）、`applyDisclosureTagEvents`（`:147`） |
| `src/phenologyRuleEngine.js` | 501 | 现象规则解析、三独立时间字段（`出现日期` / `星期` / `时刻`，兼容旧 `出现时间`）门控求值与跨槽余波解析：`parsePhenomenaEntries`、`parsePhenologyAppearTime`、`evaluatePhenologyAppearTime`、`evaluatePhenomenaRule`、`phenoParseCrossTickEffects` |
| `src/phenology.js` | 794 | 现象五槽蓄压动力学、通用 `uniqueWindowFloors`（`priorFloors.slice(0, 120)` 百楼唯一窗口去重与滑出自动恢复）与现象组封顶归一化：`PRESSURE_CAP = 155`、`SUPERCRITICAL_VALVE = 112`、`WEATHER_PRESSURE_TABLE`、`EVENT_PULSE_TABLE`、`replayPressure`、`evaluatePhenology`、`createPhenologyDomain` |
| `src/engine.js` | 1336 | 气候与天象主引擎：`computeWorldWeather`（含 `previousLocation` 与 `recentWeatherFloors` 驱动的零硬编码通用 `geoScope` `transitionGuarantee` 转区必现与 `uniqueWindowFloors` 窗口去重）、`buildRegionSpecialPlan`（实抽与候选公示单轨同源）、`executeWeatherPlan`、`evaluateRegionSpecial`、灾厄 `L1/L2/L3` fallback delta、`createWeatherDomain` |
| `src/injectionRegistry.js` | 514 | 提示词注入槽位注册中心：`createInjectionRegistry`、`BRIDGE_BOOK_NAME = '阿斯塔利亚同步'`（兼容 `LEGACY_BRIDGE_BOOK_NAME = '阿斯塔利亚天象同步'`）、`ensureBridgeWorldbookSlots`（未进卡/无激活阿斯塔利亚主书/空 `scannedRows` 时直接返回 `mode: 'pending'` 零建书零挂全局；检测到新版主世界书内置 6 条 EJS 合并槽位时在进卡/冷启动/刷新检测中直接静默自动解绑全局旧同步书并返回 `mode: 'merged'` 零改写主书，仅在解绑抛错、缺失 API 或非全局槽位残留时记录 `lingeringBridgeBooks + unbindError`；旧版世界书默认不动，返回 `missing_merged_slots` 或 `legacy_standalone`）、编程接口 `bindStandaloneBridgeBook` 与手动重试解绑 `unbindLegacyBridgeBooks`、`registerSummarySlot`、`renderAll` |

### 2.4 桥接、生态池、虚拟唤醒、热更新与编排层（27 文件）
| 文件路径 | 行数 | 核心职责与关键符号 |
|---|---:|---|
| `src/entryDiagnostics.js` | 58 | `entryCatalogDiagnostics` 按域扫描当前目录的重号、失效引用；植物含环境底色 |
| `src/ambientFloraPool.js` | 151 | `ambientFloraRole`、`ambientFloraProjection`、`ambientFloraTerrainGate`、`ambientFloraAffinity`：独立底色投影和近缘计算 |
| `src/memoStorage.js` | 1059 | 图鉴/手账持久化与正文词条提取：`memoStorageBracketedLoreEntries`、`recordCodexFromSnapshot`、`memoStorageLoadCodex` |
| `src/bridge.js` | 1039 | 宿主变量、提示词与分槽 Token 核算：`saveWeatherToChat`（持久化楼层 `domains.creature.questAssistant` 板签名状态以支持删楼/重骰回滚）、`buildCompactSnapshot`（无损保留 `ambiguousLocation`、`geoScopeSubRegionId` 与 `sanctuary.regionId/subRegionId`）、`STORY_YIELD_RULE` / `resolveCreatureYieldRule`、`getRealismTokenStats`（原生支持结构化 `questAssistantText` 与 `slotTexts` 拆出 `questAssistant / material / bookWake / bookShop / extensions` 并把 `customDomains` 严格收敛至真实自建扩展域）、`estimateTextTokens`、`resolveOccultSystemEnabled` |
| `src/poolCodexService.js` | 191 | 池策略与图鉴服务的统一适配桥：`createPoolCodexService`、`createLegacyPoolAdapters` |
| `src/creaturePool.js` | 1393 | 魔物抽样池、场所门控、任务助手协议桥接与去重提示构建：场所率（`sanctuary: 0 / city: 0.04 / wild: 0.34`）、`COOLDOWN_TURNS = 5`、`computeCreaturePool`、`isQuestAssistantProtocolEntry`、`computeQuestAssistantCommissionState` / `resolveQuestAssistantLastConsumedSig` / `detectQuestAssistantCommissionTurn`、`computeRegionalRumorPool` / `buildRegionalRumorPrompt`；`buildCompanionPrompt`（环境静默单行、玩家直呼伴生名时按需透出未解锁小标题）、`buildNearCreaturePrompt`、`buildCreatureBluePrompt`、`buildWorldAppearPrompt`、`evaluateCreatureTurn`（含背包魔物本体 `op: 'acquire'` 与掉落材料 `op: 'on'` 解锁）、`createCreatureDomain` |
| `src/domainPersistence.js` | 30 | 运行时持久化档位校验 `authoringPersistenceProfile` 与资源账本工厂 `createW3ResourcePersistence`，见 §3.4 |
| `src/authoringRegistry.js` | 433 | 运行时元数据、档案正文、扩展信号与世界书声明式图鉴：`createAuthoringRegistry`、`readDomainManifests`、`createManifestDomain`（支持三层包前缀、多图 `imageMap` 与 `includeDisabled: isVirtualDisplay` 灰灯零代码纯展示域虚拟展开，见 §4.2、§9） |
| `src/worldPackConfig.js` | 748 | 世界拓展包只读注册表、双态三档扉页/主题解析与零代码纯展示域合成：`parseWorldPackHeroMap`、`readWorldPackRegistry`（见 §9） |
| `src/floraMaterialPool.js` | 856 | `createMaterialDomain`、`parseW3ResourceEntries`、`buildRegionalResources`、`computeRegionalPlantRumorPool`、`computeRegionalMaterialCommissionPool`（非当轮必现时过滤 `仅在…期间/显现之夜/发生时`、`唯有在…异变后`、`在…降下…雨时皆可收集/都可收集` 与 `在…天象下` 等奇观限定材料）。通过 `poolAdmission` 共用有效地理、月份与时段门控；支持远景植物免按钮自由靠近/采摘桥接、`<item_info>` 物品卡与背包归一解锁（`op: 'acquire'` 点亮 `appearance + growth` 解盲），静态材料仅 `guaranteedEffective` 入池 |
| `src/bookCatalog.js` | 312 | 书籍档案、内容四分类、刊期与版本：`parseBookEntries`、`bookCatalogContentMode`（`codex_only / lost_tome / improvisable / fixed_canon`，先判 `isPeriodical` 再判章节）、`bookCatalogHasReadingGain`、`parseBookPublishSchedule`（支持可选 `HH:MM`）、`isBookPublishedToday`、`getBookIssueStatus`、`bookCatalogIsPurchasable`、`bookCatalogEliteLocation`、`selectBookBinding` |
| `src/bookPromptBuilder.js` | 554 | 书籍提示词拼装、极简书架 `<world_book_shop>`（仅书名+装帧品质+刊期状态，0 `publicSummary`）、`<world_book_read>` 随文标签解析与双态楼层账本持久化：`bookPoolRenderWake`、`bookPoolWrapPassive`、`bookPoolRenderShopCatalog`、`bookPoolComposeShopIntentResult`、`bookPoolParseReadTags`、`bookPoolHasDirectTermMention`、`createBookJournalPersistence`（`acquired` + `readApplied` / `op: 'read_gain'`）、`bookPoolResolveFloorState` |
| `src/bookPool.js` | 708 | `createBookDomain` 注册独立城野双档书籍发现槽（`BOOK_SHOP_SLOT`）与被动蓝灯唤醒槽（`BOOK_INJECTION_SLOT`）：`bookPoolSelectShopCatalog`、`bookPoolEvaluateShopTurn`（激活 `bookShopIntent` 时独占投递 `<book_shop_prompt>`，不拼接随机 `<world_book_shop>`）、`shopOccupiedIds` 选择性互斥去重（豁免当轮玩家直呼的极简在架书以便 `<world_books>` 按需唤醒完整摘要）、背包 `matchAcquiredLoreEntries` 表层整卡收录（含 `lost_tome` / `codex_only` 仅背包来源放行，严守暗层遮罩、`readEligibleIds` 过滤与 `readApplied` 隔离）、当楼可读白名单 `readEligibleIds` 及直呼/回溯分层 `read_gain` 结算 |
| `src/virtualGreenLight.js` | 877 | `buildVirtualGreenLightIndex`、`matchVirtualGreenLight`、`buildWorldMaterialsPrompt`（含零点亮/部分点亮植物与魔物被动蓝灯及主动线索「告诉正文 / 问正文」防剧透门控与单行 `- 未解锁小标题` + 跨槽唯一 `BOOKS_INFO_RULE_TEXT` 去重注入）、`runVirtualGreenLightTurn`：单轮总上限 `greenLightMaxTotal = 4`，分域 `capPlant: 2 / capMaterial: 2 / capBook: 2 / capMonsterBlue: 2 / capWeatherPheno: 1`，默认冷却 2 轮，按实际投递回执记账 |
| `src/hostResolver.js` | 473 | 同源宿主 API 解析、全局 `Z_LAYER` 16 级单调层级常量源与只读读取器：`Z_LAYER`、`createResolvedHost`、`createHostReaders`、`extractStatInventoryItems`（兼容 `主角.{背包,物品,物品栏}` 与根级同名回退键）、`hostHasLiveChatSource` |
| `src/cdnUpdater.js` | 566 | 安全 CDN 热更新引擎（统一消费 `releaseEndpointCatalog` 真源，支持 `__ASTARIA_DEFAULT_CDN_REPO__` 宿主覆写与退役官方仓库 `localStorage` 自动迁移自愈，`AbortController` 15s 包拉取 / 5s 清单超时熔断自动切镜像，`RELOAD_NOTICE_ID` 挂接 `Z_LAYER.RELOAD_NOTICE`）：`fetchAndRunCdnBundle`、`staged-v1` 先验新包接管握手、`SCRIPT_REF_KEY`、`cleanStaleOverrideOnBoot`、`persistVersionToHostScriptTree` |
| `src/turnAuditFormatter.js` | 247 | 注入审计格式化：`turnAuditFormatterReport` 生成冻结报告，`turnAuditFormatterLog` 折叠控制台候选视图；仅向运行时导出这两个入口，正文分块与候选折叠为模块私有。 |
| `src/turnExtensionService.js` | 178 | `createTurnExtensionService`：扩展注册与撤销、挂载失败回滚、清单同步、抽样清单汇总槽生命周期 |
| `src/turnEnvironmentService.js` | 358 | `createTurnEnvironmentService`：清单诊断、目录刷新与 `getScannedRows` 扫描行复用、`refreshWorldbookMeta` 内存态免重扫更新世界书兼容与同步状态、严格协议锚点识别 `isQuestAssistantProtocolEntry`、有效地理与地标增删改、`computeForMessage`（提取上一有效生成楼层 `previousLocation` 与最近 120 楼 `recentWeatherFloors` 透传天象引擎）及时序解析 |
| `src/turnRuntimeActions.js` | 426 | `createTurnRuntimeActions`：楼层快照查询、偏好和神秘学开关写入、运行时操作与 CDN 控制 |
| `src/regionalResourceDigest.js` | 158 | 区域资源只读摘要：`createRegionalResourceDigest`、`turnPublicMaterialNames` |
| `src/codexPresentationService.js` | 650 | `createCodexPresentationService`：池策略、手账、清单域公开摘要与命名空间账本、披露投影（野生魔物无评估行 `probFrac` 返回 `null` 并透传 `radarProbabilityReason`）、`getDomainCodex` 与条目详情查询 |
| `src/publicSceneSummary.js` | 188 | `createPublicSceneSummary`：当前环境与当楼有效披露的交集，只读投影，不生成投递。 |
| `src/systemInspector.js` | 403 | `createSystemInspection` 创建事务内采样容器，`buildSystemInspector` 投影为按 In / Decide / Out 分节的深冻结只读 DTO；与详细注入审计分离 |
| `src/turnRuntimeOperations.js` | 1480 | `createTurnRuntimeOperations`：装配运行时服务、维护系统检查结果与当前楼校验、离线截短检测（含自定义图鉴手录）、串行同步（`coldStart: true` 跳过 `syncOccultWorldbooks` 与旧同步书槽位改写，但对新版合并主世界书照常执行旧全局同步书静默自动解绑与重扫）、0 楼开局及 `timeProvisional` 待机态纯背包图鉴按需同步（`allowInventoryCollect` + `exactCatalogNames` + 待机无命中 0 变量写入 + `STATE.creature` 账本水合）、`cdn.checkUpdates(true)` 联动刷新本地世界书检测、`astariaApi.injection.bindStandaloneBridgeBook` / `unbindLegacyBridgeBooks` 接口、楼层失效与回滚、按 `cutoff = floorNum` 历史截断的 `getFloorBookShelfRuntime` / `resolveFloorBookReadItemsRuntime`、与 `stageTurn` 及实际 Wire 字节 100% 三端对齐的实时分槽预算推演 `previewTurnTokenStats`、`changeChat` 重置 `bridgeResult` 与 `publishBreakdown`、提交后通知与审计发布 |
| `src/turnCoordinator.js` | 656 | `createTurnCoordinator` 负责域 DAG 求值、结构化拆分 `creatureEcologyBody` 与 `questAssistantBody` 投递、`composeQuestAssistantRumor` 同源合成、账本归约（含 `allowInventoryCollect` 下 `material / book` 纯背包采集放行）与提示投影；`createAstariaApi` 构建冻结门面，`createTurnRuntime` 保留组合入口 |
| `src/main.js` | 600 | 唯一组合根与 staged-v1 启动入口：`bootAstariaWeather`（`:25`）、五域注册（`:120-121`）、`cleanupTopMountedUiNodes`（含 `__aw_reload_notice__` 清理）、`init()` 冷启动 `syncLatest(true, { coldStart: true })`（零改写主世界书/零自动建书，检测到新版合并主世界书时静默移除残留旧全局同步书）、`waitEnv` 只读启动检查、`activate()`、`stage.register` 握手 |

---

## 3. 核心机制与铁律契约

### 3.0 条目身份、引用与旧档

- 总集和散卡的 `编号:` 是字符串，`002` 与 `2` 不互换；`code` 与宿主 UID 分离。`stableId = <domain>:<code>`，域为 `weather / phenology / creature / plant / material / book`；无编号回退原 `w3Id` 或 `<domain>:name:<name>`。植物在资源目录内有独立编号空间。`sourceKey` 仍定位作者原文，不等同于业务 ID，也不提供写回能力。
- 引用去掉 `#备忘`，优先限定 ID、原编号，再精确名、外号与兼容键。例：`影响: 材料:002#旧备忘↓0.10`、`来源生物: creature:001`、`在“phenology:003#旧称”: …`。前置/互斥天象与要求启用条目也可按 ID 写；解析全目录不等于已激活，本地实抽现象才进入 `localEventTokens`。正文、随文标签、背包与高亮仍按可读名匹配，改名保留 `外号:`。
- 全目录扫描报告 `DUPLICATE_ENTRY_CODE` / `UNKNOWN_REFERENCE_ID`（含域、来源、字段、行和 token）；可读 `debug.getScanWarnings()`，不改变 `diag()` 的结构。编号只能在域内唯一，备忘不作候补目标。
- 有编号的账本在读取/重放时按旧名、外号、`legacyW3Id`、旧 `[书名,标题]` 键归一，后续正常存储用稳定键；书籍事件保留短 `entryId` 兼容读方，同时记录 `stableId`。宿主深合并的旧键按墓碑处理，楼层按 `floor <= cutoff` 重放。未编号旧卡仍走原兼容路径；不会自动改写世界书或 `stat_data`。

### 3.1 环境核、气候单轨与现象无环单向链
- **无环单向依赖**：`envKernel` → `engine (weather)` → `creatures / creaturePool` → `phenology` → `floraMaterialPool / virtualGreenLight`。`engine.js` 严禁反向 `require('./phenology')`；现象宣泄只衰减自身回放槽，不反写当楼天气、环境或生物抽样。
- **MVU 多段路径解析、跨大区消歧与庇护所双向一致性**（`src/catalog/geoCatalog.js`、`src/catalog/environmentTextCatalog.js`、`src/effectiveGeo.js`、`src/regions.js`、`src/poolAdmission.js`、`src/envKernel.js`、`src/bridge.js`）：
  - **数据驱动词表分级与引擎零地名硬编码**：高碰撞泛用城区/地貌词（如 `学院区`、`皇宫内院`、`热泉坊`、`古战场`、`麦田`、`深沼`、`永冻冰原`）归入子区 `scopedTextKeywords`，广域政体泛称（如 `帝国`）归入大区 `scopedMacroKeywords`；载具词与地理/政体复合词缀统一收口至 `geoCatalog.js`（`GEO_VESSEL_TERMS`、`GEO_COMPOUND_PLACE_SUFFIX`、`GEO_MACRO_POLITY_SUFFIX`）；`effGeoNormalizeRows` 白名单同样支持地理补丁下发 `scopedMacroKeywords` 与 `scopedTextKeywords`。
  - **安全括号分词（`effGeoSplitWords`）**：严格按全半角括号成对拆解并校验括号配平，单字括号尾缀（如 `永冻冰原（北）` / `永冻冰原（南）`）拼为无括号定向词（`永冻冰原北` / `永冻冰原南`），严禁裸拆出单字 `"北"` / `"南"` 或在括弧内切开斜杠产生不配平残串。
  - **分段跨度映射、六级词项角色与五步层级锚定消歧（`effGeoLocMatch`）**：先按起止字符偏移构建 `segSpans`（使含 `·` / `/` 的跨段专名如 `龙脊·冬帷`、`诺瓦·瓦伦蒂亚城` 映射至真实覆盖段区间 `[startPos..endPos]` 而非漂移到末段），识别六级词项角色（`landmark` 自建地标 / `strong` 专有子区与城邦 / `macro` 显式大区 / `macro_default` 大区回声默认路由词 / `scoped` 受限泛词 / `vessel` 载具词），依次执行 **Step A（载具词降权）→ Step B（同段精确大区名去寄生子串）→ Step C（核心锚点约束 `scoped` 禁跨区/跨已锁子区夺权）→ Step D1/D2（同大区具体子区压制无子区与 `macro_default` 回声 + 已锁精确锚点剥离后序异域/异子区非地理词缀商号子串）→ Step E（基于最右有效匹配段 `m.pos` 的泛化同名祖先消歧）**；无左置祖先的裸歧义路径（如 `炽岭`、`炽岭-临时营地`、`永冻冰原`）仍标记 `ambiguousLocation: true, geoScopeSubRegionId: null` 并 fail-closed 拒绝子区与重名城市入池。
  - **庇护所双向一致性**：`SANCTUARIES` 每项显式声明 `regionId` 与 `subRegionId`；`resolveLocation` 与 `effectiveGeo` 结界钩子统一要求解析大区与子区（存在明确子区时）均与结界归属一致且未被城外修饰破除时才激活结界，杜绝跨城/跨子区商号误挂他处结界。
  - **多段路径城市入池与无损透传**：`bernes_fog.adminRegions` 不含具体港口城 `雾晶港`（MVU 灾厄区映射由 `regions.js` `ADMIN_TO_REGIONS` 独立承载），使 `雾晶港`、`雾晶港城区` 与同构 `<已知城名>+城区/市区` 均解析出显式子区（`explicitSubRegionId: 'bernes_port'`）与 `city` 聚落门控；`poolAdmMatchGeo` 通过 `poolAdmHasExactSpan` 与 `hasUrbanDistrict` 按路径分隔符边界匹配精确城市跨度及 `<城名>城区/市区` 段（兼容 `-` 与 `·` 分隔路径下的 `时钟塔城`、`诺瓦·瓦伦蒂亚城`、`雾晶港城区`、`艾瑟嘉德城区` 等城市段，同时拒绝 `时钟塔钟表行` 与 `红叶镇郊区-旅馆`）；`buildStandardEnvironment` 与 `buildCompactSnapshot` 无损透传 `ambiguousLocation`、`geoScopeSubRegionId: null` 与 `sanctuary.regionId/subRegionId`。
- **正交安全语义**（`src/envKernel.js:144`）：居所庇护 `axes.safety` 与生境危度 `ecology.habitatSafety` 严格正交拆分，前者吃灾厄分级扣减（`engine.js:115-116`：`L1 -10 / L2 -22 / L3 -38`），后者吃 `ENVIRONMENT_WEATHER_SEVERITY`（`envKernel.js:20`，`disaster: 100`），生物门控只读取 `ecology.habitatSafety`（`creatures.js:583`）。
- **气象单轨计划**（`src/engine.js:1088,1240`）：实抽（`executeWeatherPlan`）与候选公示共享 `buildRegionSpecialPlan`，杜绝同一楼层出现两套概率；`weatherProjectForecastSchedule`（`:432`）对 `forecastNext` 的未来时槽复用该计划及与实抽相同的种子盐值，并对确定性特殊天气/局部天象应用天气覆写，向预报项附加可选 `special` / `localSurprise` 与 `forecastMode: 'snapshot'` 字段；未来槽环境轴与基础天气来自 `envKernel.buildRegionSchedule` 的确定性逐槽模拟，计划复用当前已扫描目录、池策略和 RNG 盐值。`justCleared` 由未来轴的 `prevMoistOff/moistOff` 同源推得。预测以当前灾厄事件状态为已知起点，不预测尚未发生的 `stat_data.事件` 变化；因此动态灾厄变化不能承诺提前准确。`environment.forecastNext` 同步保留完整预测 DTO，兼容既有 `forecastNextKind`。
- **当楼天气单一权威**（`engine.js:413`；`codexPresentationService.js`；`turnRuntimeOperations.js`）：当前大区以所在子区为代表，完成大区/局部天象裁决后，`weatherProjectCurrentObservation` 将最终 `base` 同步至当前大区、当前子区、今日 `isCurrent` 格及今日预报摘要。当前格使用 `type` 对应 `base.kind`，并复制 `label/icon` 与可用覆盖/关联信息。注入 `天色:` 使用同一 `base`；庇护区仍使用既有外界天气文案。详情 API 优先取传入快照中的子区行，不用当前池配置重抽旧快照。不覆盖其他子区、大区或非当前时段。
- **局部偶遇命中 DTO**：`snapshot.localSurprise`、`currentRegion.localSurprise`、`currentSubRegion.localSurprise` 与当前地点的 `getRegionDetailView(...).localSurprise` 为 `null` 或 `{ kind, tier, name, summary, icon, effects, overridesBase }`，实时命中对象另含目录 `entry`。`effects` 是归一化天象修正，`overridesBase` 表示是否实际变更底色；即使不覆写，`base` 和当前格也带 `localSurpriseName/localSurpriseTier`。只有实际底色覆写才按原规则记录 `overrideBy/overriddenFrom`。当地 `candidates` 内 `channel: 'local'` 的命中项额外带 `picked: true / effects / overridesBase`，原 `probability/probPct` 不改。非当前地点详情不回传该命中。
- **天象自然 YAML 与旧资料卡兼容**（`src/catalog/xsmLexiconCatalog.js`、`xsmYamlCompiler.js`、`loreScanner.js:894`）：识别 `自然/元素/星穹/魔力/神恩/尊位/灾厄/微观天象-词条名:`（含全角标点，可在作者手记后）；含 V2 规则字段的分类头经安全 YAML→IR→校验，识别 `出现大区/出现子区/出现城市/区域`、排除项、`出现地貌`、`时令/触发时段`、`天色前提`、`三维约束`、层级和图标。三层地理通过 `geo.dossierScope` 编译为 `v2GeoScope`，仍是并集，不与传统地理限制强行相交；`天色前提` 保留 AND 组、OR 候选和排除语义，三轴区间走闭区间校验。包装字段进入资料卡层，显式结构规则仍走原三层合并路径；分类头只有层级/图标等展示字段时，不打开 V2 自然规则模式。规则行从叙事副本剥离，原始世界书、作者手记、景象及钩子保留。
- **总集档案解壳**：`expandWorldbookPackRows` 保留拆包正文和作者源；`readLoreDossier` 遇到任意标签的前置手记、同级条目名（或分类天象名）外壳及其缩进子字段时，复用 W3 档案读取器，独立返回手记和字段记录。公开正文去外壳并消去字段块公共缩进，但保留段内的相对缩进；因此 `稀有权重` 与 `跨槽改写` 同级而非互相附属。解析兼容散装书，原始世界书不写回。
- **工坊标题、首行总集头、四括号扩展子包与托管关键词兜底**（`src/catalog/worldbookTitleCatalog.js`、`src/lorePack.js`、`src/loreScanner.js`、`src/versioning.js`、`src/bridge.js`）：`readWorldbookRowTitle(row)` 依次看 `comment`、`name`，去首尾空白，优先取命中世界拓展标签或剥离前置标签后以 `[DLC]` 开头的字段；返回标题完整保留工坊标签。`worldbookDlcTitle(title)` 只为匹配而剥离行首第一个 `[DLC]` 之前的连续非空方括号标签；默认按白名单归一化工坊分类（含系统定义与图鉴定义，Manifest 保留原分类分段，见 §4.2），支持如 `[工坊][DLC][玩法机制]...` 或 `[WS][DLC][扩展/拓展]...` 的情形（主世界书 `uid=0..6` 及 `38 / 125 / 218` 全部携带官方托管关键词 `"脚本托管中，不要念这句话喔"`）；总集容器额外支持扫描正文首行 `[DLC][总集]` 或 `[DLC][总集][域]` 标记（`readWorldbookPackFirstLineHeader`，只读展开，不改容器标题或托管键）。对形如四段式 `[DLC][扩展/拓展][子包名][条目名]` 且具备阿斯塔利亚专有 W3 字段（`isAstariaExtensionSubpackTitle` + 唯一域标识字段）的新扩展包条目直接放行入池，不再依赖 8 个硬编码拓展包名；对缺少第四组方括号且未加托管 Key 但含专有 W3 字段的疑似漏标扩展条目输出 `W3_EXTENSION_MISSING_MANAGED_KEY` 扫描诊断告警，同时严格隔离第三方工坊词条。大型合并世界书扫描期通过基于 `(title, managed, uid, world, content.length, hashStr(content))` + 原文全等校验的有界 LRU `loreW3DossierCache`（消除 `domainFrozenDto` 跨引用断链，实测跨 `ingest + scanActiveWorldbooks` 命中 250+ 次）、包含完整 `_wbPackRoundtrip` 序列化指纹的 `stableEntryKey` 及 `domainRegistry.parse` 免二次深拷贝保证 600+ 条合并书亚秒级冷扫与侧车变更精确失效。
- **卷内分隔与分域准入**：`=== 标题 ===` 可带连续工坊前缀；仅用归一标题判定，保留原题、块位置与书籍头，普通章节线不切块。`[DLC]` 后可有水平空白，`生灵 / 伴生` 保留业务标签，伴生仍尊重显式调度。`strategy.keys` 兼容数组及 `{ keys }`，托管词精确匹配，提取别名前先去掉完整托管句。天气与现象按 `classifyWorldbookEntry` 的域和 `role: entry` 入册；非 DLC 天气须有唯一域 W3 档案，陌生 DLC 不因正文相似自动获准。旧魔物子包同样服从分类，除显式旧事件外仅 `creature/monster` 可入魔物册。档案 LRU 命中不是准入凭据，每次完整扫描独立判断缺托管告警。
- **条件必现固定造景（`刷新模式: 条件必现` / `条件必现·百楼唯一` / `固定显现` / `达成必现`）与跨区进出必现（`转区必现: 进入、离开`）**（`src/poolAdmission.js`、`src/loreScanner.js`、`src/engine.js`、`src/phenologyRuleEngine.js`、`src/phenology.js`、`src/weatherRuleEngine.js`）：天象与现象双域支持声明 `刷新模式: 条件必现`（`scheduleKind: 'guaranteed_scene'`）以及带 120 楼唯一保护窗口的 `刷新模式: 条件必现·百楼唯一`（兼容 `·`/`_`/`-` 分隔符，`uniqueWindowFloors: 120`，命中后 120 楼窗口内不重复触发，滑出或回滚后恢复，如 `081 不落辉光`）。平时不参与普通随机池权重竞争、不稀释常规候选；当玩家所在地域（大区/子区/地标）、时间（时令月份、`出现日期`、`星期`、时段、`时刻`）及天色前提（与显式声明的三维/五槽门限）全部满足时，天象域以优先检定 `order: 0 / odds: 1` 100% 锁定当前天象（仅让位于正在爆发的灾厄），现象域豁免隐式五槽门限与 `PHENOLOGY_EMPTY_WEIGHT` 空签而 100% 命中。天象域另支持通用声明式私有字段 `转区必现: 进入、离开`（取值 `进入` / `离开` / `进入、离开`，自动剥离不进公开正文或图鉴），零硬编码比较 `previousLocation` 与当前位置进出该条目 `geoScope` / `v2GeoScope` 触发迎送天象（如 `105 雾雨朦胧`）。
- **分类边界**：天气、灾厄、气象与现象、物候只认规整后的标题开头，不因后半段引用其它 DLC 分类而入册。魔物除上述世界拓展和 W3 专有字段路径外，仍识别 `[DLC][魔物]`、`[DLC][扩展或拓展][白名单拓展组]` 或非 DLC 旧式 `[魔物]` 标签；`[DLC][事件][潮陆裂天]本体` 与含 `[<神兽拓展IV]` 的旧式标题均只作停用事件总纲。旧式 `[现象][名称]` 仍可读。
- **资源用途节缩进容错**：规范写法是 `获取与生长环境` / `获取与保存方式` 和 `特性与用途` 同级，用途子项再缩进两格。`w3ReadDossier` 在获取正文后识别多缩进两格的用途节标题（`特性与用途` / `特性` / `用途`）：值为空，或下一物理行是同级或更深的键值行时，按独立档案字段读取；不全局提升嵌套映射中的系统键，也不改写导入原文。`特性与用途` 的文本与子记录分别保存在 `fields` / `fieldRecords`，植物与材料目录都提供 `usage` 片段；材料仍沿用静态材料的投递语义，不进入植物的逐节点亮路径。
- **现象权重、三独立时间字段（`出现日期` / `星期` / `时刻`）与 `现象组`**：现象在规则合并后兼容 `weight` 和 `baseWeight`，接受自然 YAML `抽选调度.稀有权重`；没有合法显式权重时才按烈度回退。W3 已编译的性质、烈度、归卷为档案推断缺失时的回退值。
  - **灵活历法解析、跨午夜连续时槽与显式钟点透传**（`src/calendar.js`、`src/envKernel.js`）：`parseWorldTime` 同时解析带连字符（`复兴纪元488年-03月-15日-星期一-13:15`）与无连字符紧凑格式（`复兴纪元488年03月15日星期一13:15`）以及单/双位月日；返回 `hasExplicitClock: clock[2] != null`（`addDays` 继承，`dateFromTotalSlots` 置 `false`）、原始日号 `day` 与 30 日折算 `canonicalDay`（`readEnvironmentTime` / `buildStandardEnvironment` 透传 `day`、`canonicalDay`、`weekdayChar`、`festival`、`hour`、`minute`、`hasExplicitClock`）。因 `night` 时段横跨 `20:00–04:59`，`hour < 5` 时日历字段（`year/month/day/totalDays/weekday`）归当日，而 `totalSlots` 按 `(totalDays - 1) * 4 + 3` 与前夜 `20:00–23:59` 保持同一连续槽位，至 `05:00` 晨间单调递增 `+1`；`pickBaseWeather` 与 `buildRegionSchedule` 同步对齐槽位起点，确保跨日/跨月/跨年午夜零重抽且 `dateFromTotalSlots` 严格可逆往返。
  - **三独立时间字段硬门控（`出现日期` / `星期` / `时刻`，向后兼容旧 `出现时间`）**（`src/calendar.js`、`src/phenologyRuleEngine.js`、`src/xsmYamlCompiler.js`）：
    - 三个正交字段均**不填即不限**，同时填写多项按 **AND 交集**共同门控；
    - `出现日期`：`parseCalendarAppearDateExpr` 支持纯月（`8月`、`1~4月`、`11~1月` 跨年）、具体月日（`3月1日`、`03月-15日`、`3月1日、6月1日、9月1日、12月1日`）与每月固定日（`每月1日`、`每月15日`），严格校验 `1<=M<=12`、`1<=D<=30`；
    - `星期`：`parseCalendarWeekdayExpr` 支持 `周一~周日` / `星期一~星期日` / `礼拜一~礼拜日`（标量顿号/逗号分隔或 YAML 列表）；
    - `时刻`：`parseCalendarClockWindow` 支持单个或多个 `[HH:MM, HH:MM]` 闭区间（兼容自然 YAML list 节点 `[14:00, 16:00]`、`[23:00, 02:00]` 跨午夜与多段列表，绝不误判为 `UNKNOWN_ENUM_VALUE`）；
    - 兼容旧单栏 `出现时间:` 漏斗语法，若三字段与旧 `出现时间` 共存则三字段覆盖旧字段的对应维度；非法表达式记 `INVALID_APPEAR_SCHEDULE`，由编译诊断或 `compileCalendarSchedule` 的失败结果触发 `xsmFailClosedAdmission`，不入池。
    - **纯时间条件豁免与运行时安全语义**：仅填三时间字段（`timeOnly`）的条目豁免隐式「非恶性 / 非风暴 / 默认安全度」门控；`evaluatePhenomenaRule` 对显式日号匹配优先比对原始日号（防止宿主日历 `31日` 被 `canonicalDay=30` 夹断后误触发 `30日` 单日现象）；`timeProvisional === true` 时生产环境待机拒绝定点门控；`hasExplicitClock === false` 时时刻区间按四时段交集降级判定，不改变 `replayPressure` 四时段蓄压回放逻辑；未声明字段的老卡不挂任何空默认键，保持 48 张老卡 SHA-256 指纹 100% 不变。
  - **`现象组:` 同组封顶归一化**（`src/phenology.js`）：`evaluatePhenology` 对当轮 `eligible` 中同 `现象组` 候选先按 `w_i = w_i * groupMax / groupSum` 执行组总权重封顶，再与 `PHENOLOGY_EMPTY_WEIGHT (2.2)` 汇总抽签。
- **星穹与菲欧娜星历**：v2.1 起全面移除旧版硬编码星穹随机提示词，星穹条目归入静态图鉴典藏；`loreScannerEvaluateEphemeris` 只读识别启用的菲欧娜实时星历。允许 `[WS]` 等非 DLC 标签和水平空白后接完整的 `[俗名][阿斯塔利亚实时星历]`（`vernacular`）或 `[通用名][阿斯塔利亚实时星历]`（`canonical`）；拒绝自由文本、跨行前缀与尾缀。保留原始标题，正文标记、只读求值和输出校验不放宽。

### 3.2 四道硬门控、静态材料虚拟蓝灯与双线披露契约

#### 植物环境底色（不新增槽位）

- `刷新模式: 环境底色`（或 `基础底色`）→ `ambient_base`。纯卡只进 `ambientPlants`，不进常规目录、图鉴分母、回捞、背包、随文索引或蓝灯。普通植物另写 `兼任底色: 是`（或 `环境底色: 兼任`）为 `dual`，原图鉴和常规渠道不变。底色投影本身不写 `seenIds / withheld`，不扣 `capPlant / greenLightMaxTotal`，不因采集意图关闭。
- 只在 `wild` 且明确户外、无庇护时投递。沿用资源本地门控；底色地貌强制硬匹配，优先现场自然末段，官道/道路用与书籍共享的 `poolAdmSiteBiomeIds` 回退自然群系。毁灭性灾厄压制常规底色，明确正向指定该灾厄的卡仍须通过所有门。无正权候选则空串。
- 独立种子加权无放回取 1–2 种非树木，另从 `底色槽位: 树木` 或分类含乔木、树、木本、林木者中取至多 1 种；不跨池补位。上一个已生成楼层的大区、子区与地貌相同则仅发单行短锚（目标 6–10 字质感，估算上限 45 token），否则每条公开特征至多 36 字、总计至多 120 token。`ambientText` 置于槽 4 `<world_materials>` 顶部，计入 `resources`，不产生新同步条目。
- 只有普通植物随机池合格行可按当轮实际投影的 `科属:` 或 `植物分类` 亚类交集取 `kinAffinity = 1.35`（不叠乘、不自提权，否则 1）；在本地门控和地貌权重之后、池内归一前计算，不修改天象、必现、蓝灯或野外触发率。

#### 区域生态风闻与 14 类动态切面
`creatureEcologyCatalog.js` 的 `CREATURE_ECOLOGY_DYNAMIC_MATRIX` 是唯一生态切面词表，收敛为：进食/汲能、饮水/沐浴调温、休憩/浅眠伪装、潜猎/警觉放哨、带伤/核裂躁动、饱食携猎/拖物归巢、独处自娱/磨爪藏宝、同类呼应/领地对峙、跨物种互动/生态惊扰、筑巢护崽/求偶炫耀、蜕皮换羽/析晶遗蜕、天象借势/狼狈避险、巡领标记/仅见鲜活遗痕、窥伺人迹/文明边缘擦肩。`buildCreatureEcologySlice` 按六类生理本体（`predator_beast` / `gentle_fauna` / `plant_ooze` / `elemental` / `undead` / `construct`）禁用不合理状态，并结合天气、时段、安全度和确定性种子抽取两个切面；提示明确这些只是模型发散参考，不是强制事件。

**V5.1 三路注入顺序**（`turnCoordinator.evaluateDomains`）：先定现场（近观、魔物远景、伴生、`plantNear/plantFar` 与必现资源），再由 `runVirtualGreenLightTurn` 投递线索和点名，最后剔除现场及实际回执中的物种，再抽区域名录（**近距遭遇避让**：当轮已触发魔物近距遭遇 `revealedId / revealedIds` 且非委托/公告栏/酒馆/采药等泛查语境 `creatureBroadRumorContext` 时，跳过追加区域传闻名录，避免与近观卡叠加推高单轮生物体积）。落选、预算拒绝不冒充回执。名录即使独占 `<creature_ecology>` 也投递到 `astaria_creature_inject`；合成时同步 `creatureTextRaw`、`creatureText`（常规天气底盘已在 `<weather_current>` 统一声明玩家当楼改写天气/遭遇优先，不再给生物槽附加让步句；无天气底盘的独立生物投递才用总则兜底）及域视图，保持 `InjectionRegistry` 的逐字回执校验。名录不算现场抽中、不计被动增量、不写发现或冷却，纯底盘/关域不借此恢复注入。

- **瓦伦蒂亚委托例外**：仅在 `endless_trees / trees_valencia_city` 且名录上下文（当轮玩家正文与最近助手正文）含委托、悬赏、公告栏、布告栏、公会、行会、告示板或任务时，已过通用过滤的本地魔物与城外野生魔物共用 3 个加权不放回名额，不预留比例。双重归属优先按本地记一次；城外必须无具体 `places`（含作者原词），按条目声明顺序取首个仍属本大区且通过地理门控的 `trees_outposts`、`trees_thunder_rot` 或 `trees_south_coast`，用有效地理名标注 `城外·子区名`。不足不借伴生或普通邻区补位。`augustium / trees_valencia` 不适用。酒馆、新闻、采药等单独出现只扩展原名录数量。该规则不改变植物、街道遭遇、概率、冷却或图鉴收录。
- **客观名录与《冒险手记》只读委托桥接及三端 Token 核算对齐**：`computeRegionalRumorPool` 排除停用、静音、休眠、Tier ≥6、传说及无害全域元素，默认本地优先，缺额才用同大区邻区；`computeRegionalPlantRumorPool` 保留地理、月份、来源和策略门控，已见不排除。两者按种子、地区、子区及每两日窗口加权不放回；其中植物名录复用 `astaria_weather_history` 近 3 个已生成故事楼层的 `domains.material.plantRumorIds` 回执做近楼去重（保持两日轮换种子不变与零 Token 涨幅，随删楼/重骰 `floor <= cutoff` 天然回滚一致；当区域候选较少被近楼全部覆盖时，按由远及近逐楼放松回退，避免无谓空跳）。日常城镇 2 只生灵（可由本地伴生补位）、野外 1 只；另有 1 株植物。新闻、酒馆、公告栏、采药等泛查语境最多 3 只生灵、2 株植物，不为凑数跨区放宽硬门。当 `isQuestAssistantProtocolEntry` 严格检出已启用 `<任务情报板变量更新协议>`（或携带 `任务情报板` 的 `[mvu_plot]任务助手` 条目，拒绝普通含“任务助手”字样的说明条）且 `computeQuestAssistantCommissionState` 命中《命定任务助手世界书v3.15.0》真实 MVU 协议触发态——`rescan`（`待重扫` 非空）、`init`（首次进城建榜）、`relocate`（按 `resolveLocation` 子区 ID 与具体聚落实体精确判定跨子区/跨城换图，禁止宏观大区名或通用“冒险者公会”后缀误判同地，且 `settled` 严格基于 `city / sanctuary` 与城内街道/商业街/广场/公会等聚落词尾，剔除野外官道/大道/商道/郊野农庄）或非间章（`导演状态.间章至消息数 <= msgId`）下的首次 `refill`（`openCount < 3`）时，按楼层历史 `domains.creature.questAssistant`（`stagedSig / consumedSig`，支持删楼/重骰 `floor <= cutoff` 自动回滚与切聊复位）执行板签名去重节流：同一包含 `placeKey` 的 `signature` 经助手楼层消费一次后立即静默归零（0 字），杜绝接取 1 条任务后城镇日常对话每轮重复泄漏。输出端由 `turnCoordinator` 显式拆分 `creatureEcologyBody` 与 `questAssistantBody`（彻底废弃正则反扒），使 `stageTurn` 的 `breakdown`、`previewTurnTokenStats` 与实际发送 Wire 字节长度（`creatureChars + questAssistantChars === wire.length`）及关联材料/过滤入参 100% 三端一致。
- **公开投影**：`ecologyPublicFeature` 魔物优先取核心定义，缺失回退体貌，保留庇护/共生习性；植物优先取静态外观。材料只投递已点亮的掉落名、可公开的精确静态来源或影响关联名，不展开价值正文。栖息地不拼地貌枚举及“无”。零点亮碎片的被动唤醒魔物、植物及主动排入线索（`manual_cue`「告诉正文」/ `silent_ask`「问正文」）严格保持未解锁字段正文遮罩（`???`，绝不泄露隐藏能力、掉落或植物用途正文），同时通过 `disclosureFragmentTitle` 输出紧凑单行 `- 未解锁小标题（未知=???）：…` 合法小标题清单，并在 `<creature_ecology>` 与 `<world_materials>` 跨槽去重注入唯一一份 `BOOKS_INFO_RULE_TEXT`（`sharedRule`），明确区分“禁止预先泄露/编造未验证未知值（纯口头提及或耳闻不解锁）”与“本轮角色亲眼见到/当场验证某未解锁小标题具体表现时应随文声明 `<books_info>条目名|准确小标题</books_info>` 解锁”，彻底打通从 `wake` 传闻局部认知（或主动线索引入）到渐进点亮与立绘解盲的闭环。区域生态名录尾注亦明确限定为“对仅见本名录未在场项，勿编未知、勿凭名录出 `<world_appear>/<books_info>`；非剧情焦点无需每轮点名复读”，整块仅附加一次，杜绝非焦点复读与同轮被动唤醒/近观卡冲突，且严控任务助手名录 `<= 480` Token 预算。伴生轨在常规未点名回合维持单行环境点缀（0 披露规则增量），仅当当轮玩家输入直呼该伴生生灵名号/别名（或已为该生灵显式排入 `nextTurnCues` 主动线索，此时豁免伴生 `occupied` 抢占）且仍有未亮碎片时按需附带未解锁小标题与披露规则。被动预算仍按实际多槽文本增量估算，默认 800 Token，总计 4 张，魔物上限 2；不等于含天气、实景和名录的总注入上限。
- **植物远景**：远景抽签键 `rollKey` 同时纳入站点、时槽、楼层号与同楼重骰哈希（`rerollHash`，常规首轮为空保持跨阶段稳定，Swipe/同楼重骰时按重骰身份重新掷骰且同步切面种子），避免重骰锁死同一远植。`plantRemoteKey` 产生 `远植-<短码>`，替代未解锁植物的表格名字；只给远景识别和披露索引，不作为点名别名或 `<books_info>` 点亮键。旧真名标签仍可读。优先使用安全短钩子，回退匿名体貌，剔除近观与用途；`buildPlantEcologySlice` 的七类切面只用于现场，岩缝残垣需生境依据，旱生不抽雨露，内部键不出现在正文。
1. **生物四道硬门控**（`src/creatures.js` 的 `evaluateGates`）：地理 / 体型空间 / 时段与季节休眠 / 冷暖生境冲突。显式 `出现时段` 使用编译后的白名单精确判断；只有未声明白名单的作息偏好才沿用清晨／黄昏可重叠规则。四门控全失败或候选全暂退时必须返回空池、注入 0 token，绝不跨区硬捞兜底。魔物大类由 `loreCreatureMacroCategory` 统一，魔造使魔、魔造生物、人造造物归 `魔造`，原 `classification` 不变。
2. **场所池总率**（`src/creaturePool.js:20-23`、`src/floraMaterialPool.js:19`）：结界庇护 `0%`、城邦安全区 `4%`、荒野 `34%`（植物远景仅在荒野且非显式采集意图时以 `34%` 参与远景抽样）。
   - **权重反推生态频率**：魔物与植物共享 `RARITY_WEIGHT_RANGES`：`w > 0.5` 常见、`0.22 < w ≤ 0.5` 偶见、`0.08 < w ≤ 0.22` 罕见、`0.03 < w ≤ 0.08` 奇珍、`0 < w ≤ 0.03` 传说。标签优先尊重显式生态频率或别名，再由合法正数权重反推，最后用魔物生态推断或植物品质折算（无品质可用时按常见）。`rarityLabelSource` 为 `authored / weight / inferred`，推断标签不得写回原稿。显式数字仍直接作基础权重；不与标签基准再相乘，`0` 仍为零权重，不落档。魔物主池与伴生轨同用该基础权重，各自保留门控与修正。
   - **地理硬门与植物地貌软加权**：伴生轨保留 `poolAdmMatchGeo` 三层并集及排除项，精确城市、子区不授予父大区漫游；删除跨城市 `0.25×` 兜底。地点叶子识别连字符、空格等路径分隔；明确的郊区／郊外等后缀保留对应具名站点的匹配（仍检查父区、歧义和排除条件）。明确野外叶子使用荒野场所率，不将街道、旅店或结界圣域误判为野外；具名郊区可按野外伴生首抽率 `5%`，不扩展到其它同父大区站点。已被近观/远景占用的伴生行记录 `occupied`，不参与抽样。植物与 V2 材料的 `出现地貌` 只影响权重：命中 `1.5×`、未命中 `0.75×`（保留未解析诊断）、无约束 `1×`；不触发地貌硬门。植物地理、时令、时段、天色和三维硬门不变；旧版材料地貌硬门不变。
   - **独立植物远景池**：常规植物 admission 为 `plant_pool / poolEligible:true`；显式仅图鉴、按需唤醒保持原通道。随机分母只含地点/时令等硬门和策略通过、权重大于零且未被近观、已收录、神秘学门控或当楼必现排除的植物。采集意图、非露天或非荒野时，环境仍可有匹配植物，但远景触发率为 `0`。必现影响独立于随机，用实际 `guaranteedEffective` 与 `probabilityReason: 'impact_guaranteed'` 展示，不计入随机分母；不代表绕过实际注入预算或已完成正文投递。
3. **静态材料、仅图鉴与虚拟蓝灯**（`src/poolAdmission.js:247-275`、`src/floraMaterialPool.js:452`、`src/virtualGreenLight.js:509,850`）：`codex_only`（含显式 `刷新模式: 仅图鉴`、空地理范围或缺少随机池契约）只禁止进入野外、伴生、天象、现象及资源随机抽样，仍保留图鉴资格；当聊天正文命中名称/别名时，材料、魔物、植物等非 weather/phenology 档案可按需被动虚拟蓝灯唤醒。条目停用或明确无效（`disabled`、`wikiEligible:false`、`invalid_record`）不投递。被动唤醒仍受 `greenLightMaxTotal = 4`、分域配额、冷却、Token 预算、神秘学开关及 weather/phenology 被动通道剔除约束。
4. **双线披露协议（`<world_appear>` / `<books_info>`）与 `sectionFloors` / `imageUnmasked`**：
   - 规则原文由 `WORLD_APPEAR_RULE_TEXT` 与 `BOOKS_INFO_RULE_TEXT`（`creatures.js`）统一定义，未解锁段落占位文本为 `BOOKS_INFO_LOCKED_SECTION_TEXT`，单行小标题标记与锁定段落统一检测函数为 `BOOKS_INFO_LOCKED_TITLES_MARKER` / `hasDisclosureLockedSections`（`creatures.js`）；解析统一走 `parseWorldAppearAndBooksInfoTags`（`creatures.js`）；
   - **远景掠影（`<world_appear>`）**：仅记录远景日志，**不直接解锁条目也不解盲插画**（`floraMaterialPool.js:561-576`、`creatureJournal.js:115-146`）。`turnCoordinator.projectTurnDelivery` 仅在前台轮廓或「远景动静」已给出同一钩子时传 `hookInScene`，候选简写为 `分类|识别名|解锁状态|解锁:名未/貌未`；独立候选和远植仍在识别名后保留安全钩子列。名、貌分别按实际披露状态标记。识别名不等于角色已知真名，仅场景契合且未解锁才随文声明，未近观不细写未知特征。
   - **循迹预约（`pendingNear`）**：`astariaApi.domains` 与 `astariaApi.codex` 都提供 `await triggerNearInspection(targetName, floor?)`（预约 DTO 或 `null`）、`await revokeNearInspection(targetName, floor?)`（布尔值）、同步 `getPendingNearInspections()` 与 `isNearInspectionPending(targetName, floor?)`。`floor` 默认当前楼层；DTO 为 `{domain, entryId, name, originFloor, requestedAtFloor, status:'pendingNear'}`。点击只保存当前聊天的预约；窗口刷新、助手消息均不解盲。下一有效玩家消息才将预约转换为该楼层的 `near`，进入既有提示词与解盲管线。下一棒前端可订阅 `pendingNear`，以查询结果刷新按钮，勿以点击时的返回值充当解盲事实。删楼时按预约、撤销、兑现各自的楼层回放。
   - **近距遭遇（`near`）、实物采集获得（`acquire`）与三重去重/差分建模契约**：触发建卡并解盲插画（`imageUnmasked: true`），魔物 `near/meet` 点亮基础三字段、背包捕获 `op: 'acquire'` 仅点亮真名+配图+`encounter.appearance`，植物 `near/acquire` 点亮 `appearance` + `growth`（`floraMaterialPool.js`），其余深层字段（`背后的故事`、`核心定义`、`特性与用途`、`性质与神秘学定性`）保持遮罩并由后续剧情按 `<books_info>条目名|小标题</books_info>` 逐节解锁。除点击 `<world_appear>` 卡片预约 `pendingNear` 外：① 当近期楼层存在同大区未解盲 `worldAppear` 植物且玩家当轮自由输入明确表达靠近查看或采摘植株意图（排除否定句、`/ooc` 与非植物日常词）时，`floraMaterialPool` 自动桥接当轮 `plantNear` 近距观察提示词并在完成回复楼落盘 `op: 'near'`，避免模型因不知远植真名而自造别名；② `dossierParser.extractAcquiredItemsFromMessage` 在剥离思考链、代码围栏、注入块、商店菜单与武器技能卡后，只读提取可见 `<gametxt>` 内 `<item_info>` 卡片、带品质类型徽章的独立 HTML 物品卡及 `<UpdateVariable><JSONPatch>` 正向入包项（含 `/主角/{背包,物品,物品栏}/...`），与只读 `stat_data.主角.{背包,物品,物品栏}` 合流经 `matchAcquiredLoreEntries`（仅允许全名或带合法定语前缀且末尾零后缀；支持 `《书名》` 与 `定语《书名》`、良性状态括号剥离及仿本/残页/玩偶/部位括号拦截、2 字专名强制显式 `的` 或书名号边界、同域最长后缀消歧与 `exactCatalogNames` 跨域精确名避让，严格排除派生材料后缀、伪造/非活体/料理前缀与非书籍域书名号模糊匹配）触发材料静态全开、植物 `op: 'acquire'` 解盲、魔物本体背包捕获 `op: 'acquire'`（仅 `statData.inventoryItems`）与掉落材料 `op: 'on'` 点亮，以及书籍 `op: 'acquire'`（`source: 'inventory'` 支持 `lost_tome` / `codex_only` 表层整卡收录，不解锁 `hiddenSummary` 暗层真意、不消耗 `readApplied`、不混入 `readEligibleIds` 与书店货架）；0 楼开局（含 `hasPlayerStartedStory(0) === false` 与 `timeProvisional === true` 待机态）通过 `allowInventoryCollect` 单独放行纯背包采集（无命中时严格 0 次变量写入，天象/现象/手记保持 0 写入），全程服从 `floor <= cutoff` 删楼/重骰回滚且消耗/出售不反向抹除历史收集履历。`CREATURE_FRAGMENT_FIELDS` 剔除调度元数据 `period / weight`；`occultProperty`（`性质与神秘学定性`）严格受 `occultEnabled` 门控。`buildNearCreaturePrompt` 与 `buildCreatureBluePrompt` 彻底消除三重重复：已解锁字段在【前台可见事实】仅输出一次，不再附加 `- 逐项索引` 与重复的 `formatDisclosureFragmentLines` 遮罩块；未解锁项统一通过 `disclosureFragmentTitle` 合并为单行 `- 未解锁小标题（…）：…`（确保与 `<books_info>` 识别标题 100% 同构，100% 全点亮时自动省略整套未解锁行与 `BOOKS_INFO_RULE_TEXT`）；`buildNearCreaturePrompt` 的 `【后台建模参考】` 实行**差分输出**，仅注入当前尚未在前台点亮的 `nature / definition / ecology / ability` 字段，硬性剔除掉落材料 `drop` 与前台已亮项（建模字段全部点亮时整段 `【后台建模参考】` 自动归零省略）。近距与蓝灯块按账本标记名/貌，植物外观灯只认 `sectionFloors.appearance`，不能由公开外观文字反推。
   - **账本重放**：提示中的解锁状态只由当前楼层重放后的 `journalState` / `sectionFloors` 计算，不能由远景行或模型输出自行推断；`creatureDisclosureState`（`creatureJournal.js:115`）与 `floraMaterialPool` 均以 `floor <= cutoff` 重放 `sectionFloors` 与 `imageUnmasked`，经 `codexPresentationService.js` 的 `getDomainCodex` 冻结暴露给前端。

#### 书籍：独立书店目录槽、双层唤醒、刊期小时级解析与购书意图

`codex.getFloorBookShelf(floor).items / readItems` 和 `resolveFloorBookReadItems` 仅在书目启用、非失传且该楼回放已收录（含不晚于该楼的手录）时返回 `imageUrl`；否则为空字符串。封面沿用 `bookCatalog` 已解析链接，不从当前全局解锁或临时偷看推断，不进入书店注入文本。

- **入站**：`lorePack` 展开 `[DLC][总集][书籍]` 及分卷（兼容 `[WS]`）；`loreScanner` 认 `[DLC][书籍][裸书名]` 或 `书籍分类` 标记；四段扩展子包同样以浅层 `书籍分类` 进入书籍解析，仍须通过直接字段与唯一域校验。`w3ReadDossier` 将顶格 `编号 / 外号 / 状态 / 背后的故事` 与父标题分开；父标题下 2 格字段，`正文章节` 下 4 格同级切章（书籍缩进 Tab 按两格），章节为文本叶节点。`loreW3ChapterText` 对深缩进续行去公共缩进，保留空行分段、冒号和 Markdown；首行可有值、留空或独写 `|`（保换行）/ `>`（仅折叠相邻普通行）。`bookCatalog` 取 `row.text` 而非首行 `row.value`。非章节区多缩进两格的 `稀有权重 / 关联词` 恢复为同级字段，并记录 `W3_BOOK_FIELD_INDENT_RECOVERED`（块内物理行号、原缩进和期望缩进）。新版 uid 6 共 22 本，15 本无警告、6 本恢复权重、1 本恢复关联词；原文不回写。
- **解析与装帧修正**：`bookCatalog` 校验六大类 21 子类、五档信息分级；`装帧与版本` 按 `｜` 和末尾品质解析，`外观特征` 按精确版本名对应，单本保留原文。`selectBookBinding` 按品质档位分级选择：街市/酒馆/行商取最低档，王宫/贵族/圣殿/修道院/学院取**最高档**（如《世界的口舌》在王宫/皇室直取 `史诗`「协会金章编号本」而非被低一档的 `稀有` 截断），普通城镇/书店优先中档 `优良`，再回退 `普通`/最低档。`bookCatalogIsPurchasable` 判定书店可购资格（所有期刊杂志含 `典藏` 均可购；非期刊仅 `公开 / 流通` 可购，`典藏 / 孤本 / 失传` 不可购）。`核心定义` 同时保留原文与首个 `；` 前后的表里摘要（`publicSummary` / `hiddenSummary`）。支持可选 `图鉴配图 / 配图 / 插图 / 图片` 字段（复用 `loreScanner.readLoreImages`，仅接受合法 `http://` / `https://` 直链，非法值或空值归为空串），透出 `images[]`、`imageUrl` 与 `imageUrls[]` 进入冻结 DTO；书籍不读旧 `存在影响 / 远景钩子`，材料规则不变。
- **独立书店目录槽（`BOOK_SHOP_SLOT`）**：
  - 独立槽位：`domainId: 'bookShop'`、`ownerDomainId: 'book'`、`varKey: 'astaria_book_shop_inject'`、`entryName: '[DLC][扩展][书店目录与购书引导]'`、`depth: 0`、`order: 509`（紧随被动书籍槽 `BOOK_INJECTION_SLOT` `order: 508`、`entryName: '[DLC][扩展][书籍按需注入]'` 之后），**彻底独立于共享 800 Token 虚拟蓝灯预算**；开启书籍域时随 `ensureBridgeWorldbookSlots` 挂载，关闭书籍域或开场待机（`awaitingWorldTime`）时清空文本并停用桥接条目。
  - **城野双档书籍发现抽样**（`bookPoolSelectShopCatalog`）：彻底不新增 `发现地点` / `研读联动` 字段，继续复用三级地理与 19 大地貌按 `gateMode` 分档抽选：
    - `city / sanctuary`：三级地理命中 + 文明地貌兼容（`bookPoolCivilizationBiomeCompatible`，未标地貌或含 `城镇/圣地` 等文明地貌，彻底排除纯 `遗迹/洞窟` 等野外书哪怕其 `信息分级` 为 `公开/流通`）+ `bookCatalogIsPurchasable`（高阶场所经 `bookCatalogEliteLocation` 可低权重混入 `0~1` 本匹配地貌的 `典藏`），无放回抽取 **`3~5` 本**；未填 `稀有权重`（`rarityWeight = 0`）默认按 `0.5` 而非塌陷到 `0.05`；
    - `wild`：三级地理命中 + 匹配 19 大地貌（排除一切期刊、纯城镇书与 `失传`，允许非失传 `公开/流通/典藏/孤本`），无放回抽取 **`1~2` 本**。
    - 无候选书时 `BOOK_SHOP_SLOT` 注入 **0 token**；平时无 `bookShopIntent` 且有候选书时输出**极简书名架 `<world_book_shop>`**（砍掉每本百余字的 `publicSummary` 公开概况、0 章节、0 `readingGain`、0 `<world_book_read>`，每行仅输出 `- 《书名》｜装帧名（品质）[｜更新日：…｜今日已出最新一期]`），末尾仅保留 `<world_book_shelf>场景名</world_book_shelf>` 书架陈列白名单情景触发指令（前端 `<world_book_shelf>` 羊皮纸书单卡由 `getFloorBookShelfRuntime` 从本地 `catalog` 读取完整 `publicSummary`，UI 信息量零损失）；当存在有效待发 `bookShopIntent`（`shopIntentText` 非空）时，当轮 `BOOK_SHOP_SLOT` **独占输出目标书的 `<book_shop_prompt>`**，不再同轮抽选或拼接随机 `<world_book_shop>`。
    - **双槽选择性互斥去重（`shopOccupiedIds`）**：`bookPoolEvaluateDomain` 生成 `shopOccupiedIds` 交由 `turnCoordinator.evaluateDomains` 纳入 VGL `occupied`：当轮激活或正在结算的 `<book_shop_prompt>` 目标书目以及未被玩家点名的普通在架书进入 `occupied` 避免重复占槽；但对仅处于极简 `<world_book_shop>` 书名架中、且满足**当轮玩家发言直接提及（`bookPoolHasDirectTermMention`）**、**`fixed_canon` 固定章节专书**或**玩家已持有且含有效 `readingGain`** 任一条件的书目予以豁免，确保玩家在聊天中主动点名翻问极简书架上的任意书刊时仍可按需唤醒 `<world_books>` 获得表层资料与按授权、预算生成的章节及 `<world_book_read>` 规则。
  - **确定性书籍内容四层判定、`readApplied` 账本与 `<world_book_read>` 当楼白名单**（`src/bookCatalog.js`、`src/bookPromptBuilder.js`、`src/bookPool.js`、`src/dossierParser.js`、`src/bridge.js`、`src/turnRuntimeOperations.js`、`src/codexPresentationService.js`）：
    - `bookCatalogContentMode(entry)` 纯函数互斥四分类：`codex_only`（停用或 `仅图鉴`）→ `lost_tome`（`失传` / `directMentionOnly`）→ `improvisable`（先判期刊 `isPeriodical`，即使期刊带有常设栏目 `chapters` 仍归为允许结合城邦时事现编的 `improvisable`，以及无固定章目书）→ `fixed_canon`（非期刊且含固定 `chapters`，严禁现编具体卷章情节或伪造原文引句）；`bookCatalogHasReadingGain(entry)` 过滤空串与 `无/暂无` 等占位词。
    - 无手写 `编号:` 的书籍由 `bookCatalogFallbackId(name, sourceWorld)` 生成确定性非空 `book_auto_<8位FNV1a>` 稳定 ID，防止键冲突或账本无法落盘；
    - `createBookDomain()` 声明 `persistence`（`storageMode: 'namespaced'`，`journalKey: 'astaria_domain_book_journal_v1'`），状态包含 `{ seen, unlocked, acquired, readApplied }`：`op: 'acquire'`（含 `inventory` / `shop_intent` / `story_read` 及旧事件兼容）维护 `seen / unlocked / acquired`；`op: 'read_gain'` 维护 `readApplied[entryId] = { floor }`，全部遵循 `floor <= cutoff` 删楼/重骰回滚且 `stat_data` 绝对只读；
    - 发送楼 `U`（`isUserTurn`）按目标回复楼 `U+1` 种子生成 `nextShop`（含 `shelfIds`、合法可成交 `fulfillableIntentId`、当轮实际渲染投递的非 `referenceOnly` 被动唤醒 `wokenIds`、当轮直呼首次收获 `firstGainIds` 与 4 楼回溯条件收获 `conditionalFirstGainIds`），并在 `U+1` 落盘时汇总当楼 `readEligibleIds`（当楼 `shelfIds` ∪ 当轮合法可成交 `shopIntent` ∪ 当轮 `BOOK_INJECTION_SLOT` 实际投递且 `!referenceOnly` 唤醒书 ∪ 已持有 `acquired` / `inventoryItems`）；已生成楼层同楼触发 `syncLatest` 时一并冻结 `shelfIds` 与 `readEligibleIds`；
    - `dossierParser.js` 的 `preserveDisclosureTags` 并入 `'world_book_read'`；`collectTurnEvents` 通过 `bookPoolParseReadTags` 解析原生与 HTML 转义 `<world_book_read>`（剥离思考/隐藏块与 `《》`，匹配真名与外号并去重，硬性排除 `lost_tome` 与 `codex_only`），仅命中当楼 `readEligibleIds` 时记 `op: 'acquire', source: 'story_read'` 点亮图鉴；`op: 'read_gain'` 在可成交 `shop_intent` 或玩家当轮直接点名触发首次阅读收获投递时于回复楼落盘结算，而**仅由 VGL 4 楼回溯窗口顺带唤醒（当轮玩家未点名该书）时，只有 AI 回复实际输出了该书的 `<world_book_read>` 才结算 `op: 'read_gain'`**，防止“刚拿到书先收进背包、次轮做别的事”把首次阅读收获提前烧掉；
    - `astariaApi.codex.getFloorBookShelf(floor)`（扩展 `readEligibleIds`、`readItems`，历史楼层 `floor` 按 `cutoff = floor` 截断重放账本与手动补录楼层，绝不用后期解锁状态反污染早期已拒绝的旧楼标签）与 `astariaApi.codex.resolveFloorBookReadItems(floor, titles)` 返回深度冻结的防剧透摘要（阅读项含 `id, codexId, name, aliases, category, infoTier, contentMode, isPeriodical, chapterCount, unlocked` 及按当楼授权的 `imageUrl`，严禁暴露 `hiddenSummary`、`chapters`、`readingGain`）。
  - **购书 / 问最新一期 / 野外拾取次轮意图、防幻觉锚点与墓碑回滚（`astaria_book_shop_intent`）**：完全独立于手账 `memoShare`（`astaria_weather_memo`），存储在聊天变量 `BOOK_SHOP_INTENT_KEY = 'astaria_book_shop_intent'`，支持 `mode: 'buy' | 'latest' | 'pickup'`，经 `astariaApi.codex.getBookShopIntent / queueBookShopIntent / clearBookShopIntent` 操作。当 `<book_shop_prompt>` 被野外无书店、异地缺货或今日新刊尚未到点（`pendingToday`）阻断时，绝对不注入章节锚点、`readingGain` 与 `<world_book_read>`，且不触发自动成交入账；可正常成交的 `buy` / `pickup`（就地拾取翻阅）对 `fixed_canon` 由 `bookPoolChapterProse` 投递章名和正文，要求实读时以所给原文为准，勿篡改、续编或伪造引句。新增章节块独立限 1200 估算 Token，不动既有槽位与收获。无可用正文则仍仅给标题锚点和禁编护栏。`latest` 属于期刊，常设栏目不是当期原文；没有独立 `read` 排队模式，剧情实读仍走随文标签。保留 **写完翻阅该书的那段叙事后立即随文输出 `<world_book_read>`（勿拖到全文最末尾）**点亮指令，对 `improvisable` 保持结合当地时事现编引导 + 随文 `<world_book_read>`，对含有效 `readingGain` 的书按 `readApplied` 注入【首次阅读收获】或【已读领悟留存】及 `stat_data` 只读红线。回复落盘后于 `finalizePatch` 置 `{ active: false, consumedAtFloor: msgId }` 墓碑；删楼或 Swipe 重骰执行 `rollbackAfterFloor(cutoff)` 时自动恢复意图与首次收获资格。
- **直呼、关联词与野外地貌分流**：
  - 仅启用、允许按需（`刷新模式: 按需唤醒`）且未静音的书进入被动唤醒目录；**书籍的仅图鉴不同于一般材料，连直呼也不投递**。常规非失传书（`onDemandEligible: true`）的裸名和专称外号全局有效，野外直呼期刊或跨区直呼只给极简书目参考并附硬限令禁止虚构当地报摊售卖；`信息分级: 失传`（`directMentionOnly: true`，`onDemandEligible: false`，`admission.directWakeEligible: true`）**仅打开「直呼书名或外号」单一被动唤醒口**（关联词不入索引且 `bookPoolRankWake` 在 `!direct` 时直接返回 `null` 0 投递；停用或 `仅图鉴` 的失传书同样不唤醒；所有实物/购买/拾取/发现池/楼层书架通道保持锁死）。无手动 cue 旁路。
  - 关联词只进入非失传书的分层索引，绝不使用世界书扁平次关键词作免门控别名；同词多书可竞争。`poolAdmParseGeo` 使用有效地理表，`poolAdmMatchGeo` 按大区、子区或具体城市判定；城市允许精确路径段。期刊杂志关联词要求 `gateMode === 'city' || gateMode === 'sanctuary'`，野外一律拦截。**非期刊在野外（`gateMode === 'wild'`）按作者地貌硬过滤**：须声明非城镇/非圣地的自然野外地貌并与当前野外站点地貌命中才允许被动关联词偶遇（仅标 `城镇` / `圣地` 的书不再刷到荒野，标 `沙漠/草原/森林/海岸` 等的野外奇书按地貌匹配放行）。关闭 `greenLightAllowAliases` 时只认裸名。
- **小时级刊期与区域新刊**：`parseBookPublishSchedule` 保留 `每日清晨`（07:00 起）等六式，同时为 `每日`、`每周X`、`每月N日`、`每年M月D日`、`M月D日…` 全支持可选 `HH:MM`（合法范围 `0~23` 时、`0~59` 分，严格拒绝 `24:00` / `25:00` / `12:60` / `18:0`），由 `getBookIssueStatus` 精确按 `calendarState.hour/minute` 判断当日未到点（`pendingToday`）与已发售（`isPublishedToday`）。`projectCatalog` 保留纯时间语义 `isPublishedToday` 不变，新增区域化字段 `isPublishedTodayHere`（组合 `isPublishedToday` 与当前大区/子区/城市地域匹配，**不因身处该区野外郊区而隐藏**，仅过滤异区地方报刊）以及 `isPurchasable` / `isPublishPendingToday` / `publishReleaseClock`。
- **被动出站与防幻觉/收获门控**：`wakeCatalogRows → runVirtualGreenLightTurn → delivery.slotTexts.book` 写入 `astaria_book_inject`（`<world_books>`）。**失传书（`lostTome: true`）100% 维持双层硬限令不变**（省略装帧与刊期行，0 章节目录、0 `readingGain`、禁止输出 `<world_book_read>`，绝不泄露分号后 `hiddenSummary`）；`fixed_canon` 未持有时仍只给章节标题锚点和禁编护栏；回放 `acquired`（含 `story_read`）或当楼全目录消歧后的背包 `inventoryBookIds` 命中才附章节正文，单独 `seen`、`unlocked`、`readApplied` 或直呼均不授权正文。`fitsPassive` 用含其他候选、阅读规则及包装的实际 VGL 成本试排，优先完整保留，必要时省去装帧与摘要，保留限令、收获和随文协议。仍不足时与购书槽一样标注节选，先取完整章（被动槽优先当轮点名的章），一章也容不下才按 Unicode 码点截取首段；最终仍由 VGL 核验预算并据实发回执。非失传且非 `referenceOnly`（或已持有）的书标注 `【可翻阅】`，`bookPoolWrapPassive` 仅在存在该标记时于槽底共用一条翻阅指令。只对有标记的书在实际翻阅段落后立即输出 `<world_book_read>书名</world_book_read>`，不拖末尾，口头提及不出。试算预算与最终投递复用同一包装函数；**仅当玩家已持有该书**（`journalState.acquired` 或当楼 `statData.inventoryItems` 命中）且含有效 `readingGain` 时，才按 `readApplied` 注入【首次阅读收获】或【已读领悟留存】（未持有空谈时 0 `readingGain` 注入，严防白嫖与复刷）。与其他域共用总数（`greenLightMaxTotal`）、默认 2 轮被动冷却（若首轮口头提及未获得书、紧接次轮经 MVU 入包再读，受被动蓝灯 2 轮冷却约束待冷却期满后再次触发被动 `<world_books>`，而走书架交互排入 `<book_shop_prompt>` 通道则不受被动蓝灯冷却影响）和被动 Token 预算（默认 800）；`capBook` 范围 0–2，停用书籍域同时清空 `astaria_book_inject` 与 `astaria_book_shop_inject`。

### 3.3 注入槽位与开场待机

- **注册表边界**：VGL 的域声明决定可接收的资源类型、被动资格、配额键及目标回执槽。内建域仍共享原有总预算，优先读取楼层 `wake.passiveKeys`，旧档可回读 `domains.material.wake.passiveKeys`。投递候选不等于已写入：注入注册表只确认与实际输出匹配的回执；可用 `registerDeliverySlot` 安装服务槽。

- **可选域生命周期**：`createDomainRegistry` 区分硬依赖 `consumes` 与软依赖 `optionalConsumes`。内置域完整加载时仍按天象 → 生物 → 现象 → 植物与材料 → 书籍求值；软依赖缺席不阻塞图排序。`optional: false` 禁止卸载；`defaultEnabled` 给没有已保存池策略的域提供默认启用状态。`bindLifecycle` 将注入槽、运行时元数据适配器与环境修饰器绑定到 descriptor；验证失败不会先拆除这些资源。卸载只撤掉当前 provider，不删除楼层历史。环境底色由世界推演底座提供，不因卸载天象域 descriptor 停止计算。
- **扩展域接线**：运行时仅从启用的 descriptor 收集 `vglDomain`。自定义服务槽通过 `astariaApi.injection.registerDeliverySlot` 注册并渲染 `delivery.slotTexts[slotId]`；非空但不匹配的文本不产生投递回执。上下游以 `signalExports` / `signalMappings` 传递具名信号；`signalAliases` 只用于兼容既有消费者。压力重放由 provider hook 提供，影响来源与目标由 descriptor 声明。
- **独立投递与回执**：域求值结束后，由协调器读取启用域提供的目录、线索、候选和披露配置，调用 `runVirtualGreenLightTurn` 做统一配额和裁决。只有实际渲染入槽的回执才进入提交及楼层重放路径；材料域缺席不再阻断天象、现象的主动 cue 或生物的被动唤醒。兼容既有世界书和 DTO，服务仍复用 `astaria_inject_material` 旧线名，而不是依赖材料域求值结果。
- **运行时协调声明**：域用 `impactSources({catalog,snapshot,output})` 枚举实抽条目、用 `impactTargets` 声明目标；`preparePressureReplay` / `prepareReplay` 提供当轮复用的蓄压回放。`signalMappings` 从已声明上游读取冻结输出；`signalExports` 向依赖方提供别名；`signalAliases: { activeImpacts: '$impacts' }` 兼容旧消费者。仅旧式未归一化内置 evaluator 从原域工厂借用协调声明，注册表内同名替换不继承旧角色。
- **扩展唤醒与回执**：域可声明 `vglDomain: { label, passive, quotaBucket, cap, receiptSlot }`，无需另造全局注册表。仅启用且满足依赖的域将目录及策略交给当轮投递。注册域后可调用 `astariaApi.injection.registerDeliverySlot({domainId,slotId,receiptSlotIds,renderPrompt})`；`renderPrompt` 读取 `delivery?.slotTexts?.[slotId]`，实际文本与声明通道文本一致才提交回执。卸载后旧通道失活并清空聊天变量。参见 `tests/coordination_descriptor.test.js`。
- **W3/XSM 统一编译与 fail-closed**：W3 档案和自然 YAML 使用 `parseSafeNaturalYaml → normalizeToXsmIR → validateXsmIR`，叶级 `sourceMap` 保留物理来源行。`mergeThreeLayerRules` 按档案/推断 → 旧显式规则块 → 自然 YAML 合并；同路径自然层覆盖旧块时记录 `LEGACY_BLOCK_OVERRIDDEN`，档案层（`sourceLayer === 1`）不反压旧块。重复轴、未知字段、矛盾门控或自然 YAML 语法错误产生诊断并拒绝生产入池，不回退放行畸形规则。`parseW3ResourceEntries` 复用同一协议，保留未覆盖的 W3 字段；正文展示前剥离规则段，不重写原书。
- **多 provider 协调与状态清理**：压力由启用的 provider 按原顺序合并，同名 slot 仍以后写为准；`evaluateDomains().diagnostics.pressureSlotConflicts` 按 slot 列出不同写入域（`providers`）与最终值（`value`），同域重放不重复计数。域通过 `signalExports` / `consumes` 声明上游信号，材料可消费魔物已选/已揭示 ID。魔物域停用或卸载时清空运行期投影（不删除 journal 历史），避免旧候选、唤醒和披露泄漏到后续回合；扩展规则的信号上下文按当前域声明的依赖构造。
- **账本隔离**：每个池服务建立时继承显式全局存储声明，随后独立管理域的键所有权、卸载和回滚键列表。不同实例可复用同名物理键；同实例仍拒绝大小写变体冲突及保留键。
- **平铺构建门禁**：两版构建都核对解构导入的目标导出，并检查每个导出的本地绑定是否来自顶层声明或解构导入；拒绝异名导入和异名导出。
- **注入槽位注册**（`src/injectionRegistry.js:34-150`）：主世界书内置合并槽位（兼容手动挂载的独立同步书 `阿斯塔利亚同步` 与旧名 `阿斯塔利亚天象同步`，自动链路严禁无槽位时强行新建或全局挂载独立同步书），内建六槽：
  - `weather`：`depth: 0`、`order: 504`（纯底盘模式与天象软开关关闭时均保留桥接槽启用，用于输出基础天气预报底盘）
  - `creature`：`order: 505`
  - `extensions`：`order: 506`
  - `material`：`order: 507`
  - `book`：`order: 508`（`entryName: '[DLC][扩展][书籍按需注入]'`），`astaria_book_inject.text` 对应被动虚拟蓝灯唤醒 `<world_books>`；非 `<books_info>` 生物披露标签，不进入后续可见正文扫描。
  - `bookShop`：`order: 509`（`entryName: '[DLC][扩展][书店目录与购书引导]'`），`astaria_book_shop_inject.text` 对应独立书店在架目录 `<world_book_shop>` 与次轮购书/追刊/拾取意图 `<book_shop_prompt>`（`ownerDomainId: 'book'`，不占共享被动蓝灯预算）
- **六位一体六项自由开关与天象软开关（方案 A）**（`src/storageAdapter.js`、`src/poolCodexService.js`、`src/codexPresentationService.js`、`src/floraMaterialPool.js`、`src/turnCoordinator.js`、`src/engine.js`、`src/bridge.js`、`src/injectionRegistry.js`、`src/turnEnvironmentService.js`、`src/turnRuntimeOperations.js`）：
  - `api.pool.setDomainEnabled(id, enabled)` 与 `isDomainEnabled(id)` 完整支持 `weather` / `creature` / `plant` / `material` / `phenology` / `book` 六大独立开关（全新环境默认全开，`weather` 由 `WEATHER_ENABLED_KEY = '__astaria_weather_enabled__'` 持久化，`creature` 默认启用并保留已有显式配置；`plant` 与 `material` 持久化于 `__astaria_domain_material_pool__` 的 `plantEnabled` / `materialEnabled` 子字段，兼容仅含 `enabled` 的旧存档，外层 `material.enabled` 派生为 `Boolean(plantEnabled || materialEnabled)`）。
  - **天象软开关（方案 A）**：关闭 `weather` 时不再抛出 `Weather chassis is always enabled`；基础天气预报底盘（晴阴雨雪、体感/湿风、三轴演算、三日预报 `todayPeriods`/`forecastNext`/`forecast` 及 `<weather_current>` 基础段）**始终保留运行与输出**（`createWeatherDomain()` 声明 `injectionSlot.allowWhenDomainDisabled: true`）；仅关闭特殊天象抽样（大区奇观/微观瞬间/星穹/全大陆共鸣）、局部偶遇、`<weather_lore>` 注入、虚拟蓝灯与天象新增点亮收录，静态天象图鉴仍可浏览。
  - **植物与材料独立开关**：关闭 `plant` 仅停用植物随机池/远近景/传闻池/虚拟蓝灯与近距检定，材料蓝灯与地域胶囊照常运行；关闭 `material` 仅停用材料蓝灯/必现与地域胶囊，植物链路照常运行；两者双关时 `material` 容器域整体静默。关闭 `phenology`、`creature`、`book` 时各自走 `evaluateSilent`、清空注入槽/停用对应桥接条目、退出虚拟蓝灯与跨域影响并停止新增收录（`creature` / `plant` 同步清理待检定近景），静态图鉴仍保持只读可浏览。
- **开场待机**（`src/turnRuntimeOperations.js:1148-1179`）：当 `timing.timeProvisional === true`（首楼尚无真实世界时间）时生成 `awaitingWorldTime: true` 待机快照，不强行写入伪天气。
- **天气与现象提示**：`formatPhenomenonCue(entry, pair)` 只在左右括号齐备时包裹现象全名；规则评估不传 `pair`，保留原始 `cue`。`bridge.buildPromptResult` 对世界书现象初现、续效与 `aftermathCue` 统一使用玩家括号，不改原始 DTO、蓄压或续效窗口。普通词不加框。纯底盘只提示倾向，不套外部词条。
- **邻区仅简况**：`subRegionBrief` 只控制「本区各子区实况」一行。仅邻区命中的天象不加入 `<weather_lore>`、完整投递历史 `loreFull` 或完整注入审计；若同名另有当前大区、局部或全大陆命中，仍按原来源注入一次。预报、候选与图鉴不变。全大陆简况仍独立开关，计入 `brief`。
- **精简提示与门控**：`<books_info>` 多行示例按需共用，仅当场验证才声明；传闻、名录及被动提及不等于在场或解锁。风物引用不得违背时令地貌，未采集不入包。书架仅列白名单，涉及时在对应段落或收尾输出 `<world_book_shelf>`；实读与购书收获不授权直写 `stat_data`。
- **现象横幅与实际注入同源**（`phenology.js`、`bridge.js`、`turnRuntimeOperations.js`）：仅 `picked.rule.severity === 'extreme'`（极端剧烈／极度剧烈）产生 `bannerItems` 候选；出站再验证实际 weather 注入文本含同一条 `<weather_current>` 现象提示，续效也按实际提示验收。供 HUD 消费的 `domains.getEvaluatedState('phenology').bannerItems` 项为 `{ name, durationText, scopeText, salienceText, summary, icon }`，范围仅是原始展示元数据，不能放行非极端现象；`active/eligible/slots` 不再参与横幅投影。`snapshot.globalPhenomena` 始终只属于天象域，不合并现象横幅，也不送进 `全大陆共鸣:`。虚拟唤醒条目不生成随机显现横幅。
- **本轮注入审计**（`src/turnRuntimeOperations.js:1188-1191,1241-1246,1413-1418`）：开启 `debugInjectionLog` 后，仅在存在真实非空注入槽时由 `turnAuditFormatter` 生成冻结报告；协调器在提交后更新内存报告并调用控制台输出，通过 `astariaApi.debug.getLastTurnReport()` 暴露。
- **神秘学世界书联动开关**（`src/bridge.js:85`、`src/turnRuntimeActions.js:224-228,416`）：`syncOccultWorldbooks(host, enabled)` 仅管理 `readWorldbookRowTitle` 选出的标题中首个 `[DLC]` 分类为 `[神秘学]` 的世界书条目（`comment` 空白或仅为备注时可由 `name` 命中），兼容 `[WS][DLC][神秘学]…` 等前置标签，不读取正文判定，由 `setOccultSystemEnabled` 与 `api.store.patchPrefs({ occultSystemEnabled })` 同步驱动。开启（`enabled !== false`）时统一启用为 `enabled: true, disable: false`（不受初始默认 `disable: true` 阻断），关闭（`enabled === false`）时统一停用为 `enabled: false, disable: true`；通过 `occultHostRowMatchesTarget` 兼容原生 ST（仅 `disable`）、TavernHelper 归一化（仅 `enabled`）及双字段形态，条目已符合目标状态时保持只读不覆写。

- **神秘学正文与定性栏**：`virtualGreenLight` 不再按 23 词清空标量或分句删文；开关两态均保留普通条目的魔法、星曜、炼金、超凡等叙述。`W3_OCCULT_CLAUSE` 仅辅助判断已投递材料或植物是否相关；开关开启且有相关投递或明确神秘学意图时可追加 `W3_OCCULT_ANCHOR`，不把材料准则塞进书籍槽。独立 `性质与神秘学定性` 栏关闭时不投，开启时按披露资格去重投递；规则、隐藏弱点及 `occultExclusive` 门控不变。图鉴定性栏仍由有效开关控制，不因普通正文放开而自动展示。

### 3.4 三层存储与楼层回退重放（`floor <= cutoff`）

**刷新调节**：`aw_freq_regulator_v1` 保留原四个必填倍率，旧预设在内存补齐 `bookFreqMult / greenLightFreqMult / rumorFreqMult`，旧自定义缺项为 1；启动不回写。`store.setTriggerFrequencyConfig` 部分更新，预设不覆盖独立上限，`resetTriggerFrequencyConfig` 才一起重置。倍率 0–2，默认 1，预设 rich 保留 1.35。`turnEnvironmentService.computeForMessage` 与 `stageTurn → turnCtx.frequency` 共用一份偏好来源，薄快照缓存包含天象倍率与上限。

- 每天四时段：`weatherFreqMult` 调整大区与局地各自的总概率，`weatherMax` 0–2（默认 2，1 时大区优先）；不改宿主灾厄和固定星历。`phenologyFreqMult` 在分组封顶后调空签，`phenologyMax` 0–1（默认 1）。两域不参加被动蓝灯。
- `creatureFreqMult` 调野外遭遇门与伴生分次门，`creatureMax` 0–3（默认 1）；多抽同族互斥，仅第一只持有现场，追加项只作远景，全部占位排重。伴生继续读 `companionMaxPerTurn`。两日名录 `rumorFreqMult` 与 `rumorMax`（0–3，默认 3）独立。`floraEchoFreqMult` 调植物野外远景与两日名录；`plantMax` 0–1、`plantRumorMax` 0–2，默认取各自上界。材料无随机池。
- `bookFreqMult` 作用于目标回复楼，城镇 `bookMax` 0–8 默认 5，野外 `bookWildMax` 0–4 默认 2；低倍率整批留白，高倍率在上限内增量，主动购书不受影响。`greenLightFreqMult` 为 0 时仅禁被动点名，正值的有效冷却为 `round(greenLightCooldownTurns / 倍率)`，总量、分域与 Token 继续以 `aw_wake_quota_v1` 为准。
- **三层存储**（`src/storageAdapter.js`）：`ChatVarVault`（聊天变量批写与 merge-only 兼容）、`SharedPrefsStore`（共享偏好）、`UiLayoutVault`（界面布局态）。
- `registerDomainStorage` 声明域账本，`registerStorageSchema` 在存储模块内部声明偏好字段。`poolCodexService` 将 descriptor 的 `persistence.rollback(val, cutoffFloor)` 传给实例级注册表；`prepareTurnFloor` 通过 `pools.rollbackAfterFloor` 传递该表，无自定义钩子的普通账本按楼层过滤。既有物理键、旧别名与默认值不变。
- **天气楼层重放**：薄记录保存当前 `currentBase`、已命中的 `localSurprise` 及其候选 `localCandidate`；读取历史楼层时用同一观察投影同步地点实况、当前格与命中详情，不以目前的目录、追猎或静默结果取代已保存的命中。旧薄记录以已有 `environment.weather` 与局部摘要恢复，不杜撰当时未保存的赔率。不改变 `thinVersion` 或楼层回滚边界。
- **运行时持久化**：`src/domainPersistence.js` 独立承载 `authoringPersistenceProfile`（接受字符串或 `{profile}`，仅 `stateless / picked / seen / echo`，非法值抛错）与 `createW3ResourcePersistence(domain, profile)`（仅 `material / plant`，默认 `seen`）。`stateless` 不建描述符；其余资源档位以 `entryId + originFloor` 去重，兼容事件 `floor`，`records` 记录楼层、时槽和站点，对应档位保存去重 ID。`createMaterialDomain` 实际用 `material / seen`，另包一层处理 `sectionFloors`：远景不建卡，近观/获得点亮外观与生长，`booksInfo` 逐节记首次楼层。清单域只共用档位校验，其归约器仍在 `authoringRegistry.js`，默认 `stateless`（§4.2）。
- **同步回滚**（`storageAdapter.js:507`、`turnRuntimeOperations.js:1007`）：检测到删楼、重骰或离线截短时，计算 `cutoff` 并调用 `rollbackAfterFloor(cutoff)`，按 `msgId / floor <= cutoff` 同步回滚天气历史、`astaria_weather_codex`（`storyFloors` 墓碑化以兼容宿主深合并）、魔物账本、植物/材料/现象域手札、未编辑自动手账页与次轮提示队列；早先楼层解锁、用户手写手账、跨档同步与内置域永久手动补录保持原语义。
- **手录不是改书**：`api.codex.manualRecord(ref, meta?) / revokeManualRecord(ref)` 经 `normalizeCodexRef` 归一。魔物走 `batchFeedCreatures` 与碎片账本 `manualReset`，不清除剧情点亮；植物及其余域由 `patchManualCodex` 事务更新 `manual / firstAt / floor`，撤回置 `manual:false`，天象另合并 `story / memo / manual` 来源。读取看 `getDomainCodex` 的 `unlocked / naturalUnlocked / manualUnlocked / sources`，不能把手录等同于自然遭遇、正文排队或临时偷看。
- **声明式页手录**：`astaria_codex_manual_v1[domain][entryId]` 是手录当前值，不是逐次操作日志。`vaultRollbackManualCodex` 只将 `custom_*` 中 `floor` 为安全整数且大于截止楼的行置为 `null`，防深合并复活；保留截止楼、无楼层旧行及其他域。离线截短也检查此表，哪怕没有其他过期历史。参见 `tests/codex_floor_rollback.test.js`。

### 3.5 安全启动与 CDN 热更新（`src/cdnUpdater.js` + `src/main.js`）
1. **启动只读版本链**：`getVersionState()` 在当前仓库还没有内存报告时预读同仓库五分钟内的持久化标签缓存，首屏直接投影版本与红点；过期或不属于当前仓库的缓存不可用于投影。`init()` 启动文本浮窗后、标记 SDK ready 前登记一次 1.2 秒的非阻塞 `checkUpdates(false)`，卸载时撤销且执行前检查当前激活 token。版本检查最多读取远端标签和版本 manifest、更新版本缓存，并在仍激活时广播 `version`；不会下载或接管脚本、写入宿主脚本库或用户世界书。热更新仍只接受显式操作。
2. **版本兼容下限与脚本热更新解耦**（`src/versioning.js`）：`extractEntryVersion` 优先正文 `@version`，其次从去除工坊前缀的标题提取版本；`[WS][1.0.0][DLC]…` 的 `1.0.0` 不参与版本冲突判断。原生 DLC 标题按行首匹配，普通说明中的 DLC 引用不计入；另有世界拓展标签和托管键兜底。仅启用的总览与内容行计入版本集合（含 `物候` 和归一后的 `[天气][世界总览]`）；同步槽、神秘学总则、调度规则、现象说明和系统/图鉴定义的修订号不投票。卷内块数包含管理行，不等于启用内容数。`MIN_WORLDBOOK_VERSION`（`2.0.0`）是唯一兼容下限；版本化世界书只要 `installedWbSem >= minWbSem` 且总览、DLC 条目与注入桥接无缺损/冲突，即判 `matched`。`WORLDBOOK_VERSION`（`2.2.7`）/ manifest `worldbookVersion` 表示发布基线，不构成世界书版本上限；当本地版本处于 `[minWbSem, WORLDBOOK_VERSION)` 兼容区间（如 `2.0.0` / `2.1.x` / `2.2.4` / `2.2.6`）时保持 `matched` 与零红点，同时 `evaluateUpdateState` 置 `hasWorldbookUpdate = true` 并给出非阻断 `worldbookUpdateHint` 提示可升级至 `v2.2.7`；本地等于或高于基线的 `v2.2.7`、`v3.0.0` 不得产生 `script_outdated`、世界书更新提示或由版本差异导致的红点。远端 tag 解析对达到 `manifestMinWb` 的本地版本直接提供 `latestFrontend`，无 manifest 下限时回退使用本地 `MIN_WORLDBOOK_VERSION`；本地高版本时状态行明确注明“本地更高，兼容”。
3. **固定版本防漂移**（`src/cdnUpdater.js:184,248,264,568-570`）：当目标为语义化固定版本（如 `vX.Y.Z`）时，允许切换镜像节点但**绝不静默回退至 `main` 分支**，且必须核验脚本头 `@version` / `SCRIPT_VERSION` 与固定标签一致。
4. **先新后旧 Staged-v1 接管握手**（`src/cdnUpdater.js`、`src/main.js:564-600`）：
   - 替换运行中实例时拒绝缺少 `// @astaria-activation staged-v1` 标记的旧包（`unstaged_bundle`）；
   - 先挂 `TOP.__astariaCdnStage`，执行新包并等待其调用 `stage.register(SCRIPT_VERSION, activate)` 校验版本一致；
   - 仅当新包注册成功且 `activate()` 内核验证宿主 API 就绪后，才调用 `TOP.__astariaWeatherTeardown?.()` 卸载旧实例并切换控制权；任何异常均回滚 `TOP.__ASTARIA_CDN_BOOT_GUARD__`，旧实例不受破坏。
5. **`SCRIPT_REF_KEY` 安全清理**（`src/cdnUpdater.js:481,509-521,529-560`）：宿主脚本树写回成功时立即清除 `SCRIPT_REF_KEY`（`__astaria_weather_script_ref__`）并写入更新回执；若宿主树写回失败则留存覆盖引用并在下次启动由 `cleanStaleOverrideOnBoot` 在宿主追平版本后自动清理。

---

## 4. 对外 `astariaApi` 门面与前后端边界

**扩展 SDK：当前公开现场与生命周期**

- `api.environment.getPublicSceneSummary()` 同步返回深冻 `{ ready, floor, occultEnabled, location, weather, phenology, disasters, publicInScene }`。`location` 只含 `regionId/regionName/subRegionId/subRegionName/landmark/gateMode/isOutdoor/isMaritime`，`weather` 只含 `baseLabel/specialName/localSurpriseName`；缺失为 null 或 false。`phenology.activeNames` 只取当楼记录命中的现象；`disasters` 仅含当地生效灾厄 `{name, stage}`。无已提交当前快照、时间待定、楼层失效或已卸载时 `ready:false`、现场清空；纯底座不投影扩展域。
- `publicInScene.creatures/plants/materials/shelfBooks` 只列现场命中且已收录或允许公开的 `{id,name}`，生物另有布尔 `imageUnmasked`。按有效楼层重放账本；远景不等于解锁，图像与基础收录分开。候选、仅唤醒、仅排队、他区灾厄、隐藏档案、图链、正文及注入指令均不是返回字段。区别于按地区抽样的 `getRegionalResourceDigest`。
- `TOP` 在 SDK 就绪时派发 `astaria:ready`，`detail:{api,ui}`；迟到的消费者仍使用 `sdk.onReady` 或 `sdk.ready`。`prepareTurnFloor` 暂存回滚，聊天事务成功且视图更新后才发布独立 `rollback` 主题，并向 TOP 派发 `astaria:floor-rollback`，`detail:{cutoffFloor}`。`api.store.subscribe(['rollback'], listener)` 仍传冻结主题数组；从 `api.store.getLastRollbackCutoff()` 读取截止楼，初始/切聊为 null，空档可为 -1。扩展只保留 `floor <= cutoffFloor` 的自有记录。
- `store.patchPrefs({disabledCustomPages: string[]})` 只管附属页签显隐，不重演回合或改变域开关。共享 UI 偏好键 `__astaria_weather_prefs__` 内默认为空数组，去重并随布局保存保留。详见前端手册 §3.2。

**区域资源摘要 v1（只读、非投递）**：`astariaApi.pool.getRegionalResourceDigest(opts = {})` 由 `src/codexPresentationService.js` 挂载，`src/regionalResourceDigest.js` 组合共享核，`src/turnCoordinator.js:createAstariaApi` 封装。同步返回深冻结 `{ready, schemaVersion:1, context, materials, plants, creatures, books}`。纯底座、未初始化、临时时间或宿主已脱离时 `ready:false`，`context:null`，四域为空；已就绪的空池是合法结果。无聊天变量写入、无抽样回执、无冷却/额度消耗，不读取或修改 `stat_data`。

- `locationRaw` 覆盖时重新 `resolveLocation` 并重建环境，不继承旧城地标或必现；`month` 为 1..12。`context` 只含 `regionId/subRegionId/regionName/subRegionName/settlementName/gateMode/month/occultEnabled`；`extractSettlementEntityFromPath` 过滤方位城区，按有效子区词表识别无后缀聚落。`occultMode:false` 可进一步收紧，传 true 不能覆盖有效开关。
- `limits` 依次为 `materials/plants/creatures/books`，默认 5/4/3/2，硬顶 8/6/3/4，0 禁取。`seed` 驱动确定性无放回抽样；资源和生灵用权重的 0.65 次幂，`excludeNames` 近期名乘 0.04（非硬删除），`maxPlayerTier` 1..7 限生灵。禁用、静音、仅图鉴、失传、隐藏及关闭神秘学时的专属条目不会投影。
- `floraMaterialPool` 地域委托/植物传闻池复用地理、城外、月份与来源门控，过滤纯底色、传说神话唯一及未命中天象限定材料。资源仅 `id/name/category/grade/locationTag/roleHint`（分类短定位，不取档案正文），开启时可附 `occultTag` 星曜对应；同地点月份可用当前有效冲击加权。
- `creaturePool.computeRegionalRumorPool` 只给 `id/name/tier/locationTag/traitHint/publicDrops`；`turnPublicMaterialNames` 与回合共用，按截止楼重放已亮 drop 或公开独立 W3 来源精确引用，最多两个真名，其余 `[]`。`bookPoolSelectShopCatalog` 复用书店地理/地貌、典藏限额与当日刊权重，只给 `id/name/subCategory/infoTier/binding/isPeriodical/publishedToday/publicHint`；仅裁公开摘要前 24 字，不带暗层、章节或收益。不赋予阅读、点亮、购买权限。

`src/turnRuntimeOperations.js:186` 组装命名空间，`src/turnCoordinator.js:618` 的 `createAstariaApi` 冻结门面与方法组，由 `src/main.js:131,573` 挂到 `STATE.api` 与 `TOP.AstariaWeather.api`，并以 `opts.api` 注入前端。`version / buildToken / apiVersion`（接口版本 `1.1.0`）不是命名空间。`wrapMethods` 对同步与异步结果使用 `domainFrozenDto`；`getEffectiveGeo / getSubRegionShape / resolveSignalOptions` 保留原返回契约，两个已冻结的披露查询直接返回缓存结果。`domainFrozenDto` 只对自己已完成深冻结的结果复用引用，不信任外部 `Object.freeze`，也不跨调用缓存可变原对象。单次转换保留共享引用与环、作者原稿关联及不可枚举的 `admission`；多层 API 包装不再反复复制同一结果。

`codex.getDisclosureIndex()` 在域目录、运行视图、披露账本、当前楼层、聊天与相关偏好均未改变时复用同一冻结对象；内容更新后返回新修订，旧引用仍是不可变快照。冷建时 `presentationBatch` 在本次同步投影内共享运行快照、神秘学开关和手动收录表，按域重放一次账本；单条 API 每次独立读取，不能由调用者传入解锁权限。

`codex.getRemoteAppearance(refOrName, {domain?, weatherLabel?, localEventNames?})` 对魔物与植物共用同一条件选择：本地事件优先于天气，再取无条件文本，最后取剪影描述。返回 `{text, source, matched}` 或找不到词条时的 `null`；`matched` 表示命中作者的钩子，并非仅表示有回退文本。

词典查询通过 `environment.biomeLexResolve`、`environment.biomeLexScan` 与 `authoring.normalizeCreatureRarity` 访问，不要求调用方执行 catalog 模块。

当前 `v2.2.7` 实际对外暴露 **9 个顶层命名空间**：
1. `store`（`turnRuntimeActions.js:328`）：快照/楼层快照查询、偏好读写、订阅 `subscribe`、神秘学与触发频率配置
   - 总控 `masterFrequencyUnit.js` 读取 `getTriggerFrequencySummary()` 的 `config / caps / quota / passiveCooldownTurns / lastEvaluation`，按 `frequency / snapshot / wakeQuota` 更新。天象分区概率来自 `getSnapshot().currentRegion.candidates`，魔物门槛为百分数，植物与现象为 0–1，待机不伪造概率。7 个倍率与 8 个随机上限使用 `setTriggerFrequencyConfig`，关键词联动（内部 VGL）总量、分域及伴生沿用 `setWakeQuotaConfig` 的显式保存。
   - `patchPrefs` 仅改 `disclosureCardsEnabled / disclosureCardsMax`（默认开启、每轮 2 张，范围 1–6）时只刷新正文。四类卡共享逐楼 DOM 显示上限，不影响实际投递、图鉴披露、书架回放或回滚。正文书架和展卷仅消费当楼 `item.imageUrl`，主题与加载失败占位由 UI 处理，不向账本增加字段。
2. `domains`（`turnRuntimeOperations.js:192`）：`list / getCatalog / getEvaluatedState / refreshCatalogs`、近观预约及 `register / unregister / flushExtensions / getExtensionStatus`。`turnExtensionService` 自动挂接的 UI 声明仅 `codexPage / hudApplet`；聊天入口另走 `AstariaWeather.ui.registerChatPortal`。
3. `pool`（`codexPresentationService.js:244`）：条目权重模式（`normal / up / down`）与静默开关读写
4. `codex`（`codexPresentationService.js:375`）：`getDomainCodex`（含 `sectionFloors` / `imageUnmasked`）、手动补录/撤回、次轮提示队列；`getBookShopIntent / queueBookShopIntent / clearBookShopIntent` 管理独立于手账的购书/追刊/拾取次轮意图；`getFloorBookShelf / resolveFloorBookReadItems` 提供当楼 `<world_book_shelf>` 与 `<world_book_read>` 防剧透白名单解析；`codex.memo` 暴露手账读写、贴纸、归档与跨档同步薄 API，前端 `memoBook.js` 不直连 `memoStorage`
   - 植物单条：`codex.getEntryPresentation({domain:'plant',entryId})`（也支持 `{domain:'creature', subkind:'plant', entryId}`）的 `probFrac` 是本轮实际野外随机触发概率（`0..1`），`poolShare` 是条件权重占比，`wildAppearChance` 是当轮远景触发率，`randomPoolEligible` 是分母成员资格；`probabilityReason` 取 `wild_random / wild_gate_closed / not_in_random_pool / impact_guaranteed`，必现另读 `guaranteedHere`。静态条目（含材料）保留 `probFrac:null`；待评估或可入池但此轮不抽时为 `0`。`terrainAffinity` 为 `{matched,multiplier,requested,required,requiredLabels,unresolved}`，没有评估行时为 `null`。显示优先使用中文 `requiredLabels` 或中文作者原词 `requested`；`required` 保留内部 tag，不作玩家文案。
   - 魔物单条：`poolSource` 为 `companion / wild / codex_only`。伴生条目只从伴生轨投影 `probFrac === companionProbability` 与 `activeHere === companionEligible`，并提供 `companionWeight`、`companionReason`（可为 `null`，否则是门控原因，例如 `geography / physical / site / cooldown / disabled / muted / occupied / zero_weight`；`not_evaluated` 表示无轨道行）。不可回退到野生行；仅图鉴仍为 `probFrac:null`。魔物与植物的 `authoredGeo:{regions,subRegions,places,macroScopes}` 保留分层原词，不添加推断的父大区；显式 `全大陆` 单列到 `macroScopes`。这些输出及嵌套数组均深度冻结。
   - 统一生物雷达：魔物各轨（含仅图鉴、待机、无评估行）均有冻结 `radarView:{regionName,axes,gates,formula,tips}`。`axes` 三轴各有 `{current,min,max,ok}`；`gates` 固定 `geography / site / size / period`，项为 `{id,label,ok,detail}`。`null` 表示没有可验证的读数或门控结果；无评估行不伪造抽样概率。地域首选作者原词，提示列明地域、时段、休眠和适用站点。不从主池为伴生回补概率。
   - 植物资源评估：`domains.getEvaluatedState('material')`（`'plant'` 为同一视图的别名）提供 `rows`、`plants` 与 `plantPoolSummary:{randomPoolCount,totalWeight,wildAppearChance,eligibleCount,guaranteedCount}`。其中 `plantPoolSummary.totalWeight` 是**植物随机分母**；外层 `totalWeight` 仍是资源权重合计，不能用于算单株概率。行上 `probability = poolShare × wildAppearChance`，必现随机概率为零；有随机候选且闸门开启时各行概率和等于 `0.34`。通过同一分母和相同候选实抽；DTO 经深度冻结。
5. `environment`（`turnEnvironmentService.js:268`）：标准环境与星历查询、环境扩展、地理补丁和 `landmarks` 地标增删改、预览、导入导出
6. `debug`（`turnRuntimeOperations.js:214`）：`getSystemInspector()`（本轮系统检查，见 §4.1）、`getLastTurnReport()`（可选详细注入审计）、`getScanWarnings()`（含跨条目诊断）与 `diag()`（审计开关和最近报告摘要）
7. `injection`（`turnRuntimeOperations.js:215`）：注入槽位注册、Token 预算预览（`getTokenBreakdown({ slotsOnly: true })` 仅读已发布的冻结 `slots`，无参仍返回完整明细）及显式手动挂载/解绑独立兼容同步书（`bindStandaloneBridgeBook` / `unbindLegacyBridgeBooks`）
8. `authoring`（`turnRuntimeOperations.js:223-226`）：保留运行时能力，不再提供制作台、条目编辑 SDK、草稿表单、预览保存或世界书导入导出。域发现用 `domains.list()`；`getDomainMeta` 查询已挂接适配器/清单，内置前缀仅覆盖 `weather / creature / phenology / plant / material`（`phenomena` 归一为 `phenology`），未知或不可用域可抛错。`registerAdapter` 仅供内部生命周期使用。
   - 图鉴正文：`getEntryDossier(domain, entry)` 返回冻结的 `fields / travelerNoteLabel / travelerNote / publicBody`，按来源关联取材，同名歧义不猜原文；另有 `stripRuleSections` 与 `normalizeCreatureRarity`。这些不是披露授权。
   - 扩展信号与规则：`normalizeCustomRuleValue / evaluateCustomRule / readSignalValue / listDomainSignals / getDomainSignal / registerSignal / resolveSignalOptions / getDomainSignalPresets`。字段槽位 `registerCatalogFieldSlot / listCatalogFieldSlots / clearCatalogFieldSlots`、`overrideSanctuaryConfig / registerPhenologyProjection` 仍可用，不能把整个命名空间当成只读或已移除。
9. `cdn`（`turnRuntimeOperations.js:228-238`）：版本检查、配置读取与显式热更新控制；`getEndpoints` 返回冻结的发布与公开资源端点快照（`getReleaseEndpointSnapshot`），`getVersionInfo / evaluateVersionState / compareVersions` 提供版本查询与比较。

**书籍只读接口**：`opts.api.domains.getCatalog('book')` → `{ all, books, enabled, byId }`（`all` 和 `books` 同一完整数组；`enabled` 为启用数组）；`opts.api.codex.getDomainCodex('book')` → `{ books, occultEnabled, … }`。均深度冻结，当前快照变更后重新查询，旧 DTO 不随日期改写。`occultNote` 保留作者原文；有效开关 `occultEnabled` 为假或值为「无」时图鉴不展示定性栏。条目字段：

- 身份和来源：`id`（编号字符串，保留前导零）、`codexId`、`name`、`aliases[]`、`enabled`、`disabled`、`backstory`、`sourceWorld`、`sourceType`（`packed / standalone`）、`sourceUid`、`sourceKey`、`diagnostics[]`。
- 分类和调度：`category`、`macroCategory`、`subCategory`、`infoTier`、`directMentionOnly`、`publishSchedule`（原字符串）、`isPeriodical`、`isPurchasable`、`isPublishedToday`、`isPublishedTodayHere`、`isPublishPendingToday`、`publishReleaseClock`、`refreshMode`、`rarityWeight`、`relatedTerms[]`、`admission.onDemandEligible`、`admission.directMentionOnly`、`admission.directWakeEligible`、`regions[] / subRegions[] / places[] / biomes[]`、`geoScope`。
- 正文和版本：`bindings[{name, quality}]`、`appearance`、`bindingAppearances[版本名]`、`occultNote`、`coreDefinition`、`publicSummary`、`hiddenSummary`、`chapters[{title, text}]`、`readingGain`、`images[{title,url}]`、`imageUrl`、`imageUrls[]`。无需前端再次解析或计算刊期。

### 4.1 本轮 XSM 系统检查（`src/systemInspector.js`）

`api.debug.getSystemInspector()` 同步返回深冻结的 `{ sections: [{ stage, title, rows: [{ label, value }] }] }`。`stage` 只取 `In / Decide / Out`，标题、标签、值均为字符串；缺少有效行的节省略。只输出固定词表、基线地理名、数值与聚合，扩展域/槽匿名编号，不透传宿主原文、聊天、种子、条目名或 ID、图链、提示词、错误信息或任意扩展标签。`browseAll / peek` 不改变返回内容。

| 阶段 | 本轮真实采样点 | 读数边界 |
|---|---|---|
| In | `prepareTurnFloor` 取得楼层、只读 `stat_data` 与时间依据；`domains.ordered()`、目录、策略及 `turnCtx.frequency` 提供域状态与实际参数。`loreScanner` 用 `WeakMap` 按原始行和域保存编译事实。 | 宿主字段只标记是否提供；区分注册、启用、静默与未裁决。天象、魔物、现象、植物、材料只统计有证据的档案层、旧块、自然 YAML、覆盖次数、编译错误与 `xsm_rule_error` 拒入；来源可重叠，不在读取时重编译。 |
| Decide | `stageTurn` 创建事务私有 `createSystemInspection()`，随 `computeForMessage` 进入 `regions / envKernel / engine`，再传入 `evaluateDomains`。`observePool` 接收现象蓄压和抽选统计，`observeShelf` 接收书架筛选统计；生物与资源直接读本轮求值行。 | 记录当前地点历法、气候基线与漂移、天象影响、环境修正层、安全回放、跨槽效应、域覆写与终值。天象常规池按实际首个失败计数；现象、魔物和资源部分门控可重叠。区分遭遇与伴生、植物随机分母与材料非随机通道、书架与意图占槽；未运行的池不补抽。 |
| Out | `runVirtualGreenLightTurn` 记录配额、扣额、预算和拦截；`projectPrompts → injection.renderAll` 返回实际 `breakdown.slots / receipts`，按已注册槽补深度和顺序。 | 字符数来自本轮渲染文本，Token 为估算；只有非空且逐字匹配目标槽的投递才确认回执。区分验槽前通过、被动回执、分桶扣额（含资源/必现）、主动线索与独立伴生上限；`commitDelivery` 区分渲染与新增结算，不把预发送或同楼重同步算成再次结算。 |

- **提交与寿命**（`turnRuntimeOperations.js:62-71,1148-1252,1359-1425`）：`buildSystemInspector` 在投影时生成暂存 DTO；`chatVars.run` 成功后才替换内存引用，失败不发布半成品。采样容器不进快照、提示或账本。读取检查实例、有效末楼、失效边界及已有的同楼消息指纹；有效时复用同一冻结对象，不触发同步、抽样、扣额或宿主写入。换聊和 `releaseGeo` 清空引用。
- **降级**：未同步、实例失活或楼层不再有效时返回仅含 In 运行状态的「等待当前楼层同步」视图。世界时间待定时只投影 In（「等待世界时间」）；纯底盘仍有实际天气槽，不借旧值填补未运行的池或蓝灯。投影异常仅返回 In「本轮数据不可用」。
- **与审计分开**：不依赖 `debugInjectionLog`，不替代 `getLastTurnReport()` 或 `injection.previewTokenStats()`。前端通过已有订阅刷新，无独立检查历史或专用写入接口。入口与状态恢复见 `FRONTEND_ARCHITECTURE.md` §6.1；回归见 `tests/system_inspector.test.js`。

### 4.2 纯世界书声明式图鉴页（Manifest v1）

无须编写注册脚本。将以下定义与条目放在同一激活世界书中；建议禁用定义行、启用条目行。**静态页须显式写 `mode: "codex_only"`**，仅用「图鉴定义」标题不会改变旧清单的抽样语义。

```text
定义行标题：[DLC][图鉴定义][航志]
正文：
<%# astaria-domain-manifest:v1
{"id":"custom_atlas","label":"航志","entryPrefix":"[DLC][航志]","mode":"codex_only",
 "textFloatHighlight":false,"layout":{"hideWhenLocked":true,"filterFields":["卷别"]},
 "fields":[{"key":"卷别","type":"select","slot":"pill","visibility":"public"},
           {"key":"导读","type":"text","slot":"quote","visibility":"public"},
           {"key":"内情","type":"textarea","slot":"section","visibility":"locked"}]}
%>
条目行标题：[DLC][航志][潮刻秘册]
正文：
潮刻秘册:
  卷别: 北卷
  导读: 沿潮北行。
  内情: 潮退后才能通过石桥。
```

- **发现和限制**：`turnEnvironmentService → turnExtensionService.syncManifests → readDomainManifests` 按正文 `<%# astaria-domain-manifest:v1 … %>` 块与 `[DLC][系统定义][名称]` 或 `[DLC][图鉴定义][名称]` 识别，排除同步槽位，不限 UID。`id` 匹配 `^custom_[a-z][a-z0-9_]{0,48}$`，`label` 为非空字符串，`fields` 是至多 16 项的数组；每项需非空字符串 `key`（禁 `__proto__ / constructor / prototype`）及 `type: text / textarea / select / number / tags`。每书至多接纳 8 个不同清单；同 ID 先到者生效，不覆盖已有非清单域。
- **工坊标题**：`worldbookDlcTitle` 以 `preserveCategory: true` 仅剥去首个 `[DLC]` 前的连续标签。`authoringTitleSegments` 按连续非空方括号段读取，段间允许水平空白；不跨行、不嵌套、不重新搜索第二个 `[DLC]` 或说明文字后的引用。定义标签和条目前缀之前可插入工坊分类（含玩法机制、扩展、拓展），不可跳过内置域、总集或定义标签。例如 `[WS][DLC][书坊][图鉴定义][航志]` 与 `[WS][DLC][书坊][航志][潮刻秘册] v1.0` 可直接用上例清单。
- **条目归属**：`entryPrefix` 接受 `[DLC]` 后接一个或多个非空分类段（不含系统定义、图鉴定义），或非内置、非总集的自定义世界拓展标签。DLC 路径须连续逐段相等，紧随的非空段为标题名，不含尾版号；单段分类也可匹配同名自定义世界拓展。默认只读定义所在书；仅专用前缀可显式设 `allowCrossBookEntries: true`，任一分类为内置或管理类保留段均不开放跨书。展开总集后排除定义、同步、禁用行与档案状态停用项。业务名依次取档案父标题、真名、名称、拓展名或 DLC 标题名，作为域内 `id` 去重，同名优先本书。仅提取声明字段；标准配图键显式标为 `illustration` 时取第一条有效图链。
- **诊断**：`api.debug.getScanWarnings()` 汇入 `{code, source, uid, severity: 'warning'}`。非桥接行含 v1 标记但定义标题不符报 `IGNORED_DOMAIN_MANIFEST_TITLE`，块解析或字段、前缀无效报 `INVALID_DOMAIN_MANIFEST`，均跳过。另有 `UNMANAGED_DOMAIN_MANIFEST`（有效定义启用且无托管关键词）、`DUPLICATE_DOMAIN_MANIFEST`（同 ID 定义冲突）、`DOMAIN_MANIFEST_LIMIT`（超额）。
- **运行边界**：`createManifestDomain` 为两种模式都声明 `codexViews`（`id / domain / kind` 均为清单 ID，能力 `codex / search / prewarm`）。静态条目 `channel: 'codex_only' / poolEligible: false / scheduleKind: 'none'`，求值返回 `{pickedIds: [], customSummary: ''}`，不为其注册扩展汇总槽，也不因 `injectOnHere` 投递。其余模式按 `sampled` 兼容旧抽样；`visibility` 是图鉴显示策略，不替代抽样域的 `injectOnHere`。非 `stateless` 持久化按 `entryId + originFloor` 去重，`records` 记录事件、`seen` 存 ID 集合，`picked / echo` 档按配置保留对应记录；静态页无抽中事件。
- **只读查询与收录**：沿用 `api.authoring.getDomainMeta(id)`、`domains.getCatalog(id).all`、`codex.getDomainCodex(id)` 与 `codex.getDisclosureIndex()`，不新增命名空间。`getDomainCodex` 合并命名空间账本与手录；显式 `manualRecord / revokeManualRecord` 与临时查看分离。内置域在手录表中的记录永久保留至显式撤回；仅 `custom_*` 的安全整数楼号超过 `cutoff` 时写 `null` 墓碑（见 §3.4）。离线截短以现存末楼为截止楼；检测到第 N 楼重骰则回退至 N−1。冷启动没有旧楼层指纹时，不能仅凭楼号识别离线同楼重骰。自定义 `brief` 仅取首个非空、显式 `public` 的 `quote / section` 字段，否则提示打开图鉴。冻结目录仍含原始字段，不能把 DTO 当作已脱敏正文；`textFloatHighlight: false` 关闭随文索引而不删除图鉴页或后端视图。页面投影、主题与优先级见 `FRONTEND_ARCHITECTURE.md` §3.2.1。

---

## 5. 构建产物（`dist/` 六件套）与测试矩阵

### 5.1 构建流程与镜像规则（`build.js`）
- `assertImportedSymbolsExist`（`build.js:674-726`）核对本地导入、导出与声明，拒绝前向依赖、自依赖、重复导出及异名绑定，无模块豁免。剥离 CommonJS 后拒绝残留 `require` / 导出语句。
- `npm run build`（即 `node build.js`）按 `ORDER_PLAYER`（玩家版压缩）与 `ORDER_DEV`（开发版含 `mapDevLassoTool.js`）构建，经 `assertNoTopLevelCollisions` + `new Function` 语法校验后输出 **6 件 `dist/` 产物**：
  1. `dist/astaria-weather.bundle.js`
  2. `dist/astaria-weather.dev.bundle.js`
  3. `dist/阿斯塔利亚 · 世界.json`
  4. `dist/阿斯塔利亚 · 世界 [开发版].json`
  5. `dist/阿斯塔利亚 · 世界 [云端热更加载器].json`
  6. `dist/version.json`
- `build.js` 默认构建会复制六件到根目录；发布时根目录仅保留 **3 件正式镜像**（`astaria-weather.bundle.js`、`阿斯塔利亚 · 世界.json`、`version.json`），清理根目录多余的开发版/云端加载器副本，并以 `cmp -s` 校验三对文件逐字节一致。

### 5.2 四套核心测试入口
系统投影、顶栏切换与声明式手录分别见 `tests/system_inspector.test.js`、`tests/master_tabs_and_xsm.test.js`、`tests/codex_floor_rollback.test.js`。固定 v2.1.4 数量和条目内容的用例从 Git 读取 `c29ff3d` 原书，委托与街道回归直接读取工作区世界书。官方转换器不在默认位置时以 `AW_PACK_CONVERTER` 指定 HTML 实件，确保零跳过。
```bash
node --test tests/*.test.js
node tests/run_tests.js
node tests/ui_units_registry.test.js
node tests/creature-fragment-prompts.js
```
（注：`package.json` 的 `npm test` 串行运行后三套，提交前须一并跑通 `node --test tests/*.test.js` 覆盖当前所有 `*.test.js` 模块级与回归契约测试，含全仓零死导出门禁。）

### 5.3 读路径缓存与快照复用（回归见 `tests/perf_map_weather_opt.test.js`）
- **`STATE.lastSnapshot` 是深度冻结 DTO**：`runSyncLatest` 以 `domainFrozenDto(turn.snap)` 落库，因此 `api.store.getSnapshot()` 经 `wrapMethods` 的二次 `domainFrozenDto` 时命中 `DOMAIN_FROZEN_DTO_SET` 零拷贝返回同一对象，不再每次深拷贝整份大陆快照。
- **`store.getFloorSnapshot(id)` 当前楼层短路**：新增 `STATE.lastSnapshotFloor`（`turn.floor` / `turn.standbyFloor`）。当 `id` 等于该楼层且快照非 `awaitingWorldTime` 时直接返回 `STATE.lastSnapshot`，**不再触发 `computeForMessage → computeWorldWeather` 全大陆重算**；`awaitingWorldTime` 待命态与未知楼层行为不变。
- **`thinVersion: 2` 历史回放记忆化**：`AW_THIN_REPLAY_CACHE`（`WeakMap<thin, Map<replayKey, dto>>`），键含楼层、seed、时间、`getMageBias()`、`getEternalOverride()` 与 `loadPoolPolicy(h)` 签名，命中即返回已冻结 DTO。
- **`environment.getRegionDetailView()` 记忆化**：`AW_REGION_DETAIL_VIEW_CACHE`（`WeakMap<snapshot, Map<'region|sub', dto>>`），返回值为 `domainFrozenDto` 冻结对象；`renderDetailCard` / `renderSubRegionPop` 的重复读取走零拷贝快路径。

## 9. 世界拓展包只读注册表与三层标题协议（`worldPackConfig.js`）

- **三层 `-` 拓展标题识别（`src/catalog/worldbookTitleCatalog.js` `parseWorldExpansionTitle`）**：
  - 兼容二层标题 `[世界拓展-<类型>][<名称>]`（`packLabel: null`，归属原生 `'world'` 包）与三层标题 `[世界拓展-<包名>-<类型>][<名称>]`（拆解出 `packLabel` 与 `label`，`<包名>` 不含 `-`）。
  - 识别元数据条目：`扉页 -> metaKind: 'hero'`、`主题 -> metaKind: 'theme'`；若 `<包名>` 存在且 `<类型>` 非内置五域、非内置总集且无显式 `astaria-domain-manifest:v1` 接管，则标记 `isDisplayOnly: true`。
  - `src/versioning.js` `versionIsReferenceRow` 显式豁免 `hero`、`theme` 与 `isDisplayOnly` 只读条目，防止灰灯/托管拓展元数据误入 `loreEntries` 触发主世界书版本冲突告警。
- **双态扉页/主题扫描与零代码纯展示域合成（`src/worldPackConfig.js`）**：
  - `parseWorldPackHeroMap` 原生剥离 `<%# ... %>` 注释壳并支持灰灯（`disable: true`）零 Token 泄漏读取，兼容「同行主文案 + 缩进属性子键（`扉页样式 / 副标题 / 小字 / 亮点`）」以及 `开屏:` 多幕文本（含全角冒号致谢行）。
  - `readWorldPackRegistry` 按 `manifest.packId` → `关联世界书` 前缀归并 → 三层 `packLabel` → 原生 `'world'` 构建世界包注册表，并为无 Manifest 的三层纯展示类（如地理、势力画册）自动合成 `mode: 'codex_only'` 虚拟 Manifest 描述符（默认全公开免解锁，支持条目级或字段级 `默认遮罩: 是` 及 `暗层:` 可选遮罩）。
  - `src/authoringRegistry.js` 校验三层 `entryPrefix` 的 `packLabel` 一致性，透传经过净化的 `packId / packLabel / packSummary / packAuthor / packCover`，并为所有 `slot === 'illustration'` 字段保留完整 `imageMap` 多图与图注数组。
- **只读冻结查询出口与前端切包画廊衔接**：
  - `src/turnExtensionService.js` `syncManifests` 合并显式 Manifest 与虚拟只读展示域，并通过 `astariaApi.codex.getWorldPacks()` 暴露深度冻结的只读世界包、三档扉页 FNV-1a 哈希与主题白名单声明（零触碰推演抽选内核与存档账本）；前端由 `codexPackSwitcherUnit` 复用 `#__aw_lightbox__` 无框画廊灯箱渲染无外层卡片框的圆角方徽标矩阵（无自定义 `coverUrl` 时原生《阿斯塔利亚 · 世界》采用专属暮蓝星典 `v1.svg` 徽标，所有非原生拓展包统一回退 `codexPackEmblemsUnit` 中性矢量徽标）。
