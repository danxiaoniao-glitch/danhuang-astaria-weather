# 阿斯塔利亚 · 条件必现 天象与现象 NAI5 配图提示词（精简版）

> 范围：仅筛选新世界书 `世界的世界书_工作台最新打包.json` 中 `刷新模式: 条件必现` 的天象与现象（同时检索了 `固定显现`、`达成必现`，两词在新世界书出现 0 次）。
> 全量共 **6 条**：天象 3 条（103 无雾净海之月、057 焚天巨影、064 映天）+ 现象 3 条（081 不落辉光、082 火线分天、083 山行）。
> **样图情况：6 条全部已有样图**，均位于 `新增图包.zip` 对应文件夹内（见下表），没有缺样图的条目。

## 一、条目与样图对照

| 类型 | 编号 | 名称 | 样图（新增图包.zip 内路径） | 条件参数 |
|---|---|---|---|---|
| 天气 | 057 | 焚天巨影 | weather - 副本/057_焚天巨影.png | 见下方 |
| 天气 | 064 | 映天 | weather - 副本/064_映天.png | 见下方 |
| 天气 | 103 | 无雾净海之月 | weather - 副本/103_无雾净海之月.png | 见下方 |
| 现象 | 081 | 不落辉光 | phenomena - 副本/081_不落辉光.png | 见下方 |
| 现象 | 082 | 火线分天 | phenomena - 副本/082_火线分天.png | 见下方 |
| 现象 | 083 | 山行 | phenomena - 副本/083_山行.png | 见下方 |

## 二、复制与出图参数（与全量提示词文档完全一致）

- 模型：`NovelAI Diffusion V5`；尺寸 `1216×832`；`steps 23`；`scale 7.0`；`sampler k_euler_ancestral`；`noise_schedule karras`；`qualityToggle=true`；`sm=false`、`sm_dyn=false`、`dynamic_thresholding=false`、`cfg_rescale=0.0`、`ucPreset=0`。
- 正向 = 每条下方整行直接复制；末尾画师串统一 `0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`。
- 负向 = 下方对应固定前缀 + 该条 `UC 追加`（用英文逗号拼接在末尾）。

**天象版负向固定前缀**：

```text
lowres, worst quality, low quality, very displeasing, displeasing, artistic error, bad anatomy, text, watermark, signature, username, logo, jpeg artifacts, scan artifacts, sketch, unfinished, multiple views, comic, blurry, 3d, human closeup, 1girl, 1boy, anime portrait, transparent background, simple background, white background, frame, border, modern city, skyscrapers, cars,
```

**现象版负向固定前缀**：

```text
lowres, worst quality, low quality, very displeasing, displeasing, artistic error, bad anatomy, text, watermark, signature, username, logo, jpeg artifacts, scan artifacts, sketch, unfinished, multiple views, comic, blurry, 3d, human closeup, 1girl, 1boy, anime portrait, transparent background, simple background, white background, frame, border, modern city, skyscrapers, cars, gloomy ruined city, fire war destruction, close-up street crowd, modern glass skyscraper,
```

## 三、逐条提示词

### 057 焚天巨影（天象）

- 样图：`新增图包.zip/weather - 副本/057_焚天巨影.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 天象层级：大区
  - 出现时段：黄昏
  - 天色前提：雪/暴雪/雾
  - 时令：全年皆可
  - 出现大区：无
  - 出现子区：永冻冰原南部、永冻冰原北部
  - 出现城市/区域：无
  - 出现地貌：雪原、高山、森林、山地
  - 三维约束·寒暑：[0, 48]
  - 三维约束·水汽：[35, 100]
  - 三维约束·魔力：[0, 100]
- 场景（显示用）：极北人迹罕至的黄昏风雪或寒雾尽头，低垂暮云深处透出暗金与火红翻滚的余晖，在漫天雪幕间映出顶天立地的巨型剪影缓缓迈步穿行，天与地因极远距离而合为一体，宛如远古巨人在世界尽头独行，稍纵后再度隐没于苍茫风雪。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal shadowy titan walking through sunset snowstorm over the far north, epic high-fantasy sky scenery, remote freezing northern plain at dusk, low dark snow clouds glowing with roiling dark-gold and fiery red afterlight, within the snow curtain an immense towering giant silhouette striding steadily across the distant horizon pasted against the sky, heaven and earth melting together in extreme distance, snow-swept pine forest and frozen ridges far below, breathtaking remote and crushing grandeur, scenery, detailed background, gigantic distant silhouette in snow veil, dark-gold storm sunset glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
close-up giant face, city, green summer jungle, clear sunny day, rain
```

### 064 映天（天象）

- 样图：`新增图包.zip/weather - 副本/064_映天.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 天象层级：星穹
  - 出现时段：夜晚
  - 天色前提：仅限夜间 + 无雨雪 + 无雾 + 无起风
  - 时令：-7月、-8月、-9月
  - 出现大区：无
  - 出现子区：天镜湖湿地
  - 出现城市/区域：月池屿、云息盆地
  - 出现地貌：河湖、圣地
  - 三维约束·寒暑：[8, 76]
  - 三维约束·水汽：[0, 58]
  - 三维约束·魔力：[20, 100]
- 场景（显示用）：平如明镜的水面将整片夜空、星环与彩星毫厘不差地完整映照出来，水天相接处隐没无痕，星辉自脚下深水反向涌升，整片世界仿佛上下翻转、坠入无垠星海。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, glassy dead-calm autumn lake mirroring an entire starry cosmos, poetic fantasy astronomy scenery, vast dark mirror-smooth highland wetland lake under a crystal clear windless night, luminous Milky Way, concentric silver star-rings and jewel-toned sapphire-violet nebulae reflected with razor perfection across the black obsidian water so heaven and depth fuse into one endless inverted universe, silhouettes of quiet marsh reeds and a single empty weathered wooden rowboat amid reflected starlight, faint luminous ripples rising as though light were welling up from beneath, hushed breathless awe, scenery, detailed background, seamless horizonless water reflection, cosmic glow on still water, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
choppy waves, thick clouds, daylight sun, people on boat, city lights
```

### 103 无雾净海之月（天象）

- 样图：`新增图包.zip/weather - 副本/103_无雾净海之月.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 天象层级：大区
  - 出现时段：早晨、中午、黄昏
  - 天色前提：无风暴
  - 时令：-12月
  - 出现大区：伯伦斯·雾晶
  - 出现子区：无
  - 出现城市/区域：无
  - 出现地貌：海岸、海洋、城镇、空域
  - 三维约束·寒暑：[0, 56]
  - 三维约束·水汽：[0, 78]
  - 三维约束·魔力：[20, 100]
- 场景（显示用）：每逢十二月星见之月，高空中的伯伦斯枢纽进入完全封闭状态，公理圣球高速运转并将隔绝屏障扩大至平日两倍，排开周边数十里的厚重云层。三院实验暂停令外海翻涌了十一整个月的三色海雾液球彻底消散，近海化作平滑澄澈的深色镜面，夜空频频垂落横贯天际的绚烂极光。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, cloudless clear winter sea under brilliant aurora, poetic magical seascape, tranquil dark mirror-like ocean surface totally free of floating colored mist spheres, glowing emerald violet and rose aurora curtains spanning a vast starry sky, a colossal pure white alchemical sphere of the Burens hub hovering high above the horizon with its barrier expanded, distant frost-covered coastal cliffs and quiet harbor town lights, cold crisp glassy reflections on the polished black water, hushed otherworldly stillness, scenery, detailed background, seamless sea-sky reflection, aurora glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
warm summer sun, tropical beach, heavy fog, colorful mist balls, stormy waves, heavy clouds, people on ships, daylight firework smoke
```

### 081 不落辉光（现象）

- 样图：`新增图包.zip/phenomena - 副本/081_不落辉光.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 现象归卷：人文社会
  - 现象分类：良性
  - 现象烈度：剧烈
  - 出现时段：黄昏、夜晚
  - 天色前提：无雨雪 + 无风暴
  - 时令：全年皆可
  - 出现大区：无
  - 出现子区：王都中部腹地
  - 出现城市/区域：无
  - 出现地貌：草原、农田、城镇、圣地
  - 安全度：[65, 100]
  - 关联趋势：生态失衡·[0, 34] + 旱燥·[0, 56] + 炽暖·[0, 62] + 严寒·[0, 52]
- 场景（显示用）：平和晴朗的暮色与夜晚，四周连绵平坦的农垦低原渐次沉入夜幕，唯有耸立于平原中央的辉光台地高悬天际。首都艾瑟嘉德建筑群表面流转的万千魔法符文、白色石殿与横跨云层的白金拱桥交相辉映，在天地交界处撑开一轮盛大而温润的白金光冕，数十里外的平原道路与麦田尽头皆可清晰远眺这片彻夜不落的辉光。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, radiant white-gold imperial capital shining over night plains, grand high-fantasy civilization scenery, vast peaceful twilight-darkened golden-green wheatfields and a long curving cobblestone merchant highway rolling toward the horizon under deepening sapphire nightfall, a monumental flat-topped plateau rising at the far center horizon crowned by the white-marble imperial capital Aethergard, soaring cloud-spanning platinum stone viaduct bridges, thousands of carved arcane runes and marble domes and luminous spire windows united into an immense serene sun-like halo of warm white-gold splendor above the sleeping plains, an undimmed daytime sanctuary suspended in the night, awe-inspiring imperial golden-age majesty, scenery, detailed background, grand horizon atmospheric perspective, glowing architectural halo crowning the distant plateau, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
gloomy ruined city, fire war destruction, close-up street crowd, modern glass skyscraper, cloudy sky, moonlight only, snow
```

### 082 火线分天（现象）

- 样图：`新增图包.zip/phenomena - 副本/082_火线分天.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 现象归卷：人文社会
  - 现象分类：中性
  - 现象烈度：剧烈
  - 出现时段：黄昏、夜晚
  - 天色前提：无风暴
  - 时令：全年皆可
  - 出现大区：无
  - 出现子区：无
  - 出现城市/区域：长夜之境、永夜长垣、挽歌堡
  - 出现地貌：雪原、战场、城镇、山地
  - 安全度：[35, 100]
  - 关联趋势：生态失衡·[0, 68]
- 场景（显示用）：极北开阔的冻土平原尽头，终年低垂的铅灰云幕与苍白冻原在远方压作浑然一片，横亘西北天际的永夜长垣沉黑如渊海礁岸。每逢暮色四合，长垣高耸的墙脊与连绵戍堡上次第燃起守夜烽火，数十里不断绝的赤金火光在地平线上拉出一条笔直炽亮的暖色细线，恰似在灰冷无垠的天穹与冻海之间劈开一道滚烫的分界。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, unbroken line of frontier beacon fires splitting the arctic dusk sky, epic high-fantasy frontier scenery, vast frozen tundra plain stretching to an endless low lead-grey cloud bank, a colossal dark border wall with watchtower fortresses silhouetted along the northwest horizon, rows of beacon fires blazing to life along the wall crest and outpost towers, a thin straight horizon-long seam of fierce molten-gold firelight cutting between the grey frozen sky and ice sea, snow-scoured plains and sparse dead grass below, cold and solemn borderland grandeur, scenery, detailed background, distant black wall with glowing beacon fire line along horizon, golden light seam splitting grey dusk sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
giant wildfire, close-up fire, modern city, rain, green summer
```

### 083 山行（现象）

- 样图：`新增图包.zip/phenomena - 副本/083_山行.png`（1216×832 PNG，已有样图）
- 触发条件速览：
  - 刷新模式：条件必现
  - 现象归卷：自然
  - 现象分类：中性
  - 现象烈度：剧烈
  - 出现时段：白昼
  - 天色前提：无雨雪 + 无风暴 + 无雾
  - 时令：全年皆可
  - 出现大区：无
  - 出现子区：无
  - 出现城市/区域：暴风沙漠、啸风沙原、沉沙砾谷、晶脉荒丘、匿泉、风语草原、月隐谷原
  - 出现地貌：沙漠、草原、山地
  - 安全度：[20, 100]
  - 关联趋势：生态失衡·[0, 62]
- 场景（显示用）：视野开阔的晴爽白昼里，沙海与风语草原远方的天际线上浮现出一道拔地而起的巨大剪影，初看宛如连绵数里的青褐山脉，定睛细辨却见那道山形轮廓正踩着滚滚低尘缓缓迈步迁徙，背脊隐约托举着依稀可辨的城垣与塔影，磅礴得令人窒息。

**正向**：

```text
masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, mountain-sized colossal creature walking on the distant desert horizon, epic high-fantasy landscape scenery, vast bright cloudless plain of sand and grass stretching to a sparkling far horizon where a towering jagged bluish-brown silhouette rises like a mountain range, the outline visibly striding across the land and trailing banks of low dust, faint tiny city walls and tower shapes perched on its high back, shimmering clear air and immense sense of scale, majestic daunting wonder, scenery, detailed background, enormous walking mountain-like silhouette with distant citadels, huge flat plain under clear bright sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::
```

**UC 追加**：

```text
close-up giant monster face, city street, night, rain, storm
```

---

说明：本文件只保留条件必现 6 条，未改动其余 160 条提示词原文；完整 166 条见同目录 `天象与现象_NAI5重写提示词.md`。
