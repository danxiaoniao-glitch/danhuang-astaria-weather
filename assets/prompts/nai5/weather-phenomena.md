# 阿斯塔利亚 · 天象与现象 NAI5 重写提示词（v1，基于新增图包真实元数据）

## 0. 真实格式基线（取自 `新增图包.zip` 61 张 PNG 的 `Comment` JSON，全部为 NovelAI Diffusion V5）

- 模型：`NovelAI Diffusion V5`；尺寸 `1216×832`；`steps 23`；`scale 7.0`；`sampler k_euler_ancestral`；`noise_schedule karras`；`sm=false`、`sm_dyn=false`、`dynamic_thresholding=false`、`cfg_rescale=0.0`、`ucPreset=0`、`qualityToggle=true`。
- 正向固定结构：
  `masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, {主体短语}, {画类短语}, {长场景描写}, {情绪短句}, scenery, detailed background, {构图/光影补充}, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- 负向固定前缀（天象版 UC）：
  `lowres, worst quality, low quality, very displeasing, displeasing, artistic error, bad anatomy, text, watermark, signature, username, logo, jpeg artifacts, scan artifacts, sketch, unfinished, multiple views, comic, blurry, 3d, human closeup, 1girl, 1boy, anime portrait, transparent background, simple background, white background, frame, border, modern city, skyscrapers, cars,`
- 负向固定前缀（现象版 UC）：
  `lowres, worst quality, low quality, very displeasing, displeasing, artistic error, bad anatomy, text, watermark, signature, username, logo, jpeg artifacts, scan artifacts, sketch, unfinished, multiple views, comic, blurry, 3d, human closeup, 1girl, 1boy, anime portrait, transparent background, simple background, white background, frame, border, modern city, skyscrapers, cars, gloomy ruined city, fire war destruction, close-up street crowd, modern glass skyscraper,`
- 每条下面的 **UC 追加** 接在上述对应固定前缀末尾即可；正向为可直接复制的整行。
- 040 交融天象论为停用说明条，不出图。6 张现有天象/现象样图中 4 张（081、083、064、103）使用 `mocha (cotton)/rella/liduke/monokubo` 画师串，另 2 张（082、057）用 `liduke/mocha (cotton)/monokubo/ebora`；本表 166 条统一采用 4/6 主导的 `mocha (cotton)/rella/liduke/monokubo` 串与同一参数，保证整套同一画风。

---

## 一、天象（83 条）

### 101 云瀑
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal cascading cloud waterfall pouring off a mountain ridge, poetic high-fantasy mountain scenery, vast silvery-white sea of clouds driven by mountain wind over a high pass and sheer cliff edge, a wide silent waterfall of white mist spilling down the rock face into the deep valley far below, jagged dark peaks rising above the cloud river, pale morning light illuminating drifting vapor, awe-inspiring serene alpine grandeur, scenery, detailed background, vertical mist cascade, soft diffused highland lighting, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`close-up rock wall, dry desert, dark stormy night, city street`

### 102 落叶暴
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, autumn leaf storm sweeping through maple and birch forest, poetic natural seasonal scenery, powerful autumn wind lifting thousands of dry crimson and amber leaves in swirling spirals above a winding forest path, red maple and white birch trunks lining the road, golden-red leaf waves burying the trail, crisp golden autumn sunlight filtering through branches, dry bittersweet autumn air, dynamic swirling leaf vortex, scenery, detailed background, low-angle windswept composition, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`spring green leaves, rain, snow, flowers, night`

### 103 无雾净海之月
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, cloudless clear winter sea under brilliant aurora, poetic magical seascape, tranquil dark mirror-like ocean surface totally free of floating colored mist spheres, glowing emerald violet and rose aurora curtains spanning a vast starry sky, a colossal pure white alchemical sphere of the Burens hub hovering high above the horizon with its barrier expanded, distant frost-covered coastal cliffs and quiet harbor town lights, cold crisp glassy reflections on the polished black water, hushed otherworldly stillness, scenery, detailed background, seamless sea-sky reflection, aurora glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`warm summer sun, tropical beach, heavy fog, colorful mist balls, stormy waves, heavy clouds, people on ships, daylight firework smoke`

### 104 无雨无云晴空的夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, pristine cloudless star-filled night sky over quiet highland coast, poetic astronomy scenery, deep indigo heavens utterly free of cloud and rain with an immense ancient silver star-ring arching across the sky, winding streams of colored wandering stars, densely clustered deep-space constellations rendered razor sharp, cold clear starlight spilling across highland stone steps, silent observatory spires and calm distant sea cliffs, dry crisp transparent night air, gentle silver-white and sapphire palette, scenery, detailed background, wide open sky composition, star-ring arc, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clouds, rain, fog, mist, sunrise, bright daylight, city lights, buildings in foreground`

### 105 雾雨朦胧
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, misty rain-drenched magical harbor city, poetic atmospheric cityscape, fine cold drizzle mingled with soft low sea fog drifting over an old stone seaport, glowing pale blue rune inscriptions carved along city walls, enchanted fog-crystal shop signs floating above narrow streets and diffusing into blurred warm halos in the rain, slender arcane academy spires wrapped in a gentle rain-softening barrier, warm glowing windows against cool grey-blue wet stone, quiet serene damp twilight mood, scenery, detailed background, layered rain veils, reflections on wet cobblestones, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright sun, clear blue sky, snow, people in foreground, cars`

### 001 流星雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, spectacular meteor shower streaking across a silver star-ring, poetic celestial night scenery, countless luminous streaks cutting through a deep starry heavens and an ancient silver ring, one rare fire meteor dragging a blazing emerald-gold tail across the sky and lighting up rolling hills and dark sea surface below, glowing embers fading into calm midnight blue, quiet mountain silhouettes beneath a vast open sky, reverent wish-filled wonder, scenery, detailed background, diagonal meteor trails, luminous tail glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright daytime, city skyline, clouds covering sky, drawing comet tail on ground`

### 002 台风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, violent typhoon battering a tropical harbor, dramatic high-fantasy natural disaster scenery, lead-black low clouds racing just above the sea, screaming winds whipping an entire wall of rain across dockside warehouses and bending palm groves sideways, muddy towering waves shattering against a stone breakwater, salt spray filling every empty pier street, dark churning ocean seen from a sheltered harbor view, ferocious storm atmosphere, scenery, detailed background, diagonal rain streaks, towering wave compression, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm sea, clear sunny sky, boats safely sailing, people on docks, bright cheerful lighting`

### 003 龙卷风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, monstrous tornado funnel descending over endless grassland, dramatic high-fantasy storm scenery, a dark twisting vortex column dropping from a heavy charcoal cloud base and connecting sky to grass sea, shredded grass clippings, yellow soil and broken branches torn high into the air, flat endless steppe and scattered wooden watchtowers beneath a bruised violet-grey sky, immense ominous scale, lone distant windmill bending in the gale, scenery, detailed background, towering funnel composition, debris swirl, dramatic storm lighting, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`urban downtown, skyscrapers, clear calm weather, rainbows, people in foreground`

### 004 沙尘暴
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, massive sandstorm wall engulfing a desert city, dramatic high-fantasy desert scenery, a towering wall of dark red and ochre sand rolling across the horizon and swallowing the sun, fierce wind lashing grit against stone ramparts and a camel caravan wrapped in cloaks, the sky turning murky dark orange and rust color, blurred dark silhouettes fading within billowing dust only a few steps away, dry palms and mud-brick towers half lost in the haze, oppressive blinding atmosphere, scenery, detailed background, giant dust wall composition, swirling sand sheets, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear blue sky, rain, snow, green forest, modern city`

### 005 暴风雪
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, raging blizzard whiting out a frozen northern plain, dramatic high-fantasy winter scenery, violent wind driving thick snow sideways across an endless snowfield, sky and land fused into one blinding white haze, dense freezing fog and driving ice grains, dark bare pine trunks and a lone snow-buried stone shelter barely visible in the whiteout, sharp hard rime ice coating every rock and branch, bitter deadly cold, scenery, detailed background, horizontal snow streaks, whiteout depth layers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green grass, warm sunlight, rain, clear visibility, people in foreground`

### 006 飓风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, fierce hurricane wind tearing across coastal cliffs and grasslands, dramatic natural fantasy scenery, relentless violent gale under pale sunlit sky and low racing cloud fragments, grass and young trees bent almost flat to the ground, seabirds and raptors struggling to stay airborne, windmill sails locked and creaking, tattered flags and ship ropes snapping taut in the wind, pale choppy sea beyond a rock headland, invisible power made visible through bent trees and flying spray, scenery, detailed background, strong wind-swept motion, dynamic cloud streaks, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm still air, rainstorm darkness, snow, city skyline, fire`

### 007 干热风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dry hot foehn wind sweeping over golden wheat fields, poetic natural agricultural scenery, warm dry wind sliding down from snowy mountain ridges across open farmland, translucent heat shimmer over rolling golden wheat like waves of hot oil, pale clear sky with harsh sunlit haze, distant snow-capped peaks with rushed meltwater streams and swollen creeks, wooden grain carts and rustic barns under wide blue-gold sky, warm hay and sun-dried grain scent, scenery, detailed background, wind ripples in the wheat, heat haze over fields, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snowstorm, green lush forest, night, city`

### 008 雾天
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, milky dense fog blanketing old harbor town, poetic atmospheric scenery, thick white mist creeping low over stone bridges, quays and reed marshes, distant clock tower and rooflines melted into pale grey silhouettes, street lamps and oil lanterns diffusing into soft warm halos in the fog, wet cobblestones and indistinct moored boats fading into the haze, quiet mysterious muffled mood, scenery, detailed background, strong silhouette layering, glowing mist halos, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain streaks, clear blue sky, sun rays, bright colors, people in foreground`

### 009 太阳雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, golden sun shower falling under a bright sky over green hills, poetic natural seasonal scenery, warm brilliant sunlight and fine silvery rain falling together, every droplet sparkling like scattered gold as light passes through the rain curtain, wet leaves glistening with clear oily highlights, a vivid complete double rainbow arching over rolling meadows and a little wooden footbridge, fresh warm soil and green grass scent, joyful dreamlike mood, scenery, detailed background, rainbow arch, sparkling rain and sunbeams, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, dark storm, snow, fog, people with umbrellas in foreground`

### 010 冻雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, freezing rain encasing a northern town in clear ice, poetic winter scenery, cold drizzle freezing instantly into glass-smooth transparent shells, streets shining like polished mirrors, tree branches, ship ropes, iron railings and roof eaves hung with crystal ice casings and long slender icicles, pale winter sun beginning to break through after the storm, whole street transformed into an ice palace, crisp brittle silent mood, scenery, detailed background, glassy ice reflections, backlit icicles, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green plants, warm summer light, heavy snowdrifts, rainbows, city skyline`

### 011 冰雹
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, violent hail storm pounding a market town, dramatic natural weather scenery, churning black cumulonimbus clouds with sudden gusts dropping dense sheets of pea- to egg-sized ice chunks, white hailstones hammering tiled roofs, awnings and cobblestone square with splashes and shattering spray, panicked empty marketplace with overturned baskets and wooden stalls, cold blue-grey storm light over half-flooded streets as the sun begins to break through in the distance, scarred battered mood, scenery, detailed background, streaking hailstone trails, wet impact splashes, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow drifts, hot desert, clear sunny sky, people in foreground, cars`

### 012 雷暴
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, massive thunderstorm with purple lightning over mountain and coast, dramatic high-fantasy sky scenery, towering stacked black clouds, branching violet-white lightning tearing through gaps between cloud walls, distant thunderheads glowing from within, dark rolling storm sea and jagged mountain silhouettes under a purple-grey sky, curtain of heavy rain over the horizon, crackling electric atmosphere, scenery, detailed background, branching lightning bolts, layered storm clouds, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear blue sky, sunshine, snow, fire, city street`

### 013 漫谷云海
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sea of clouds flooding a deep mountain valley, poetic highland fantasy scenery, thick soft billowy cloud layer filling the valleys beneath towering peaks and surging slowly like a pale tide with the mountain wind, summit sanctuaries, stone watchtowers and ridge lines rising out of the white waves like floating islands, pale golden morning light touching the highest spires, ancient mountain pines on rocky outcrops, vast serene elevation, scenery, detailed background, layered cloud sea, summit silhouettes, soft highland lighting, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`lake surface, ocean beach, city below, dark storm, people`

### 014 海浩
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, steaming sea of warm vapor rising off freezing water, poetic winter coastal scenery, dense columns of white steam billowing above black ice-cold sea surface and a still lake, vapor drifting low for miles along the shore, low dawn sunlight turning the edges of the mist soft gold, dark wooden sailing ship gliding out from the cloud bank like crossing a sea of clouds, frosted shoreline reeds and dark stone pier, cold quiet wonder, scenery, detailed background, steam columns on dark water, golden backlight edges, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`summer heat, tropical beach, heavy rain, city skyline, fire`

### 015 极光爆发
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, explosive aurora borealis over frozen northern coast, poetic celestial night scenery, enormous curtains of emerald violet and magenta light unfurling across the northern sky in luminous ribbons, bright reflections on snow peaks, black icy sea and harbor masts, full moon overlapping the glowing veil with snowy ground catching dreamlike colored shimmer, deep starry backdrop behind translucent aurora folds, quiet reverent grandeur, scenery, detailed background, sweeping aurora curtains, moon behind aurora, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daylight, desert, green forest, city lights, rain clouds`

### 016 幻日
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, three suns parhelion shining in frigid pale blue sky, poetic winter celestial scenery, a pale cold sun flanked by two bright crisp mock suns on either side above an endless snowfield, faint rainbow halo and diamond-dust ice crystal shimmer in the icy air, frost-covered pine ridge and distant blue-white mountains, sparse frozen plain with soft morning glow, uncanny sacred stillness, scenery, detailed background, symmetrical three-sun alignment, ice crystal halo, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`warm summer sky, storm clouds, rain, city buildings, sunset red`

### 017 钻石尘
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, diamond dust sparkling in frozen morning air, poetic winter scenery, countless tiny ice crystals floating invisibly fine beneath a perfectly clear pale sky, whole air glittering with golden and silver specks of light where low morning sun and a small campfire catch them, smooth snowfield with crisp footprints, distant frozen trees and a tiny snow-dusted camp, silent crystalline brightness, extremely cold clean atmosphere, scenery, detailed background, glittering airborne ice dust, sparkling bokeh highlights, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clouds, snowfall, fog, rain, warm green landscape, city`

### 018 雾凇
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, rime frost coating forest trees and harbor ropes in white, poetic winter scenery, thick fluffy white frost flowers grown across branches, ship rigging and eaves after a calm freezing fog overnight, forest belt and shoreline transformed into an intricate silver-white crystal world, low sunrise light catching on feathery frozen branches and sparkling softly, pale blue-white palette with warm faint dawn glow, quiet crisp air, scenery, detailed background, feathery frost coverage, backlit icy branches, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green leaves, warm rain, heavy snowstorm, city skyline, melting ice`

### 019 海市蜃楼
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, mirage of floating oasis and towers above a desert horizon, poetic high-fantasy desert scenery, clear yet unreal reflection hanging above the dazzling horizon, a turquoise lake, slender pale towers, an ancient fleet or upside-down city suspended over shimmering heat haze, tall dunes and distant dry mountains in blazing midday light, wavering distortion along the edges of the vision, mirage beginning to dissolve into the hot air, lonely thirsty vastness, scenery, detailed background, shimmering mirage silhouette, heat distortion lines, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, ocean storm, night sky, green forest`

### 020 绿闪
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, rare green flash at sunset over the ocean horizon, poetic coastal twilight scenery, the instant the sun edge slips into the sea, a pure emerald green radiance bursting as a single crisp flare at the horizon line, dark calm ocean with long golden-violet and emerald reflections, silhouetted palms and harbor lighthouse on distant shore, deep crimson and indigo evening sky fading above, fleeting precious moment, scenery, detailed background, horizon glow flare, long reflections on water, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunrise overhead, daytime, storm, snow, city street`

### 021 云海光环
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, giant shadow and rainbow glory halo cast onto a sea of clouds, poetic high-mountain scenery, a long human silhouette projected from a cliff edge onto billowing cloud layers below, encircled by soft luminous seven-colored ring of light, cloud waves drifting beneath the peak as the shadow follows toward the top of the cloud mirror, golden sun behind the clouds rimming the halo, mountain cliff with wind-bent pines and a stone cairn, sacred quiet marvel, scenery, detailed background, colored glory ring around shadow, cloud sea below, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear blue empty sky, airplane, city, night, rain`

### 022 霞光
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, layered six-fold twilight afterglow flooding the sky over city and fields, poetic sunset scenery, dense radiant bands of rose crimson, molten orange gold and deep violet surging across cloud waves, the whole sky like paint spilled from a temple vessel, roofs, lake surface and wide wheat fields drenched in flowing molten gold and violet shadows, long soft dusk light, tiny lit windows and gentle wind-bent trees, rich warm sorrowful beauty, scenery, detailed background, dramatic layered color bands, glowing cloud edges, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night sky only, midday sun, grey overcast, rain, modern city`

### 023 花瓣雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm spring wind scattering drifts of pink and white flower petals, poetic agricultural seasonal scenery, countless pale pink and snow-white blossoms whipped into a gentle dry snowstorm by a soft spring breeze along an orchard and forest edge, petals swirling through afternoon sunshine and settling on country road, tiled rooftops and an old stone bridge, flowering fruit trees in full bloom rolling across golden-lit hills, sweet fragrant spring air, delicate dancing mood, scenery, detailed background, drifting petals in sunbeams, blossom canopy, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`autumn leaves, snow, heavy rain, night, city buildings`

### 024 火山灰雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm volcanic ash falling like dry grey snow over a dark landscape, dramatic high-fantasy volcanic scenery, sky hung heavy with lead-grey ash cloud, fine warm pale dust drifting silently down and coating rooftops, tree canopies and stone walls in a thin grey layer, distant volcano ridges half hidden in grey haze, faint sulfur-yellow tint in the dull noon light, quiet desolate choking atmosphere, scenery, detailed background, falling ash particles, ashen haze depth, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green forest, rain, snow white winter, bright blue sky, city skyline`

### 025 白夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, midnight sun hovering over a northern ice sea, poetic polar scenery, pale golden sun skimming just above the horizon line over a calm steel-blue ocean, never setting and painting the whole night in soft clear orange-gold and pearl-grey twilight, harbor town with quiet docks, masts and stone quays under eternal dusk, stars absent from the luminous sky, glassy ice floes drifting faintly near the snowy shore, hushed sleepless calm, scenery, detailed background, low midnight sun, soft dusk gradient sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark starry night, sunset red, tropical heat, storm, city crowds`

### 026 不落黄昏
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, unnatural golden dusk frozen over a majestic imperial capital, grand high-fantasy royal scenery, thick clouds arrested in mid-drift, sky soaked in austere dark-gold twilight as if dusk had stopped permanently over the land, soaring palace fronts, tall twin-headed griffin banners standing rigid, broad stone avenues empty and silent under a solemn amber hush, windless and heavy with authority, distant white marble spires rimmed in cold gold, oppressive majestic stillness, scenery, detailed background, frozen clouds, dark-gold gradient sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, bright blue noon, rain, fire, modern city`

### 027 声浪
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, rhythmic wall of bright silver waves marching into a sunlit harbor, poetic magical seascape, rank after rank of silver-white crests rising without any wind and without storm clouds, waves leaping into midair and refracting tiny rainbows in bright sunlight, long elegant arcs of foam and shimmering resonance haze above the sea, calm harbor town with bobbing moored boats and swaying docks, whole waterfront trembling gently, festive unreal spectacle, scenery, detailed background, regular rhythmic wave ranks, prismatic spray highlights, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark storm clouds, night, rough muddy waves, tsunami ruins, snow`

### 028 沙寂夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, eerily silent desert night under deep indigo starfield, quiet high-fantasy desert scenery, endless rolling sand dunes with wind-swept ripples under cold moonlight, starry heavens and three moons glimmering brightly while the vast sand sea feels terribly still, distant dark caravan silhouettes crouching low against dunes with bells muffled, long soft blue-violet shadows across the sand, a lone dark shadowy figure with a falcon far on the ridge, uncanny hush where all sound has vanished, scenery, detailed background, enormous starry sky over dunes, deep shadow layering, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daytime, sunrise, snow, rain, city street`

### 029 垂天
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, single beam of dawn sunlight splitting a black cloud sea from high above, grand celestial high-fantasy scenery, a straight, soft lance of warm golden dawn light opening silently through the very top of vast dark cloud layers, pale luminous dust motes drifting slowly down through the bright shaft, soft golden radiance briefly touching distant mountain ranges and dark plains far below, thin luminous thread piercing the heavy night cloudbank, sacred quiet hope, scenery, detailed background, vertical light shaft, glowing dust particles in beam, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rainbow, fire, lightning, full sunset, city buildings`

### 030 蚀日
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, eclipsed sun swallowed by crimson shadow over scorched wasteland, ominous high-fantasy celestial scenery, the sun above darkened as if devoured by shadow and thin red miasma, the entire land drowned in eerie dark-red gloom, boiling billows of dark cloud with purple lightning flickering within, faint sulfur haze and heat distortion, long distorted silhouettes of dead trees and twisted rocks stretching across ash plains, oppressive draconic dread, scenery, detailed background, eclipsed sun disc, crimson-black sky palette, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright blue sky, green meadow, snow, rain, cheerful colors`

### 031 眠霜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, silent wave of frost blooming across a frozen plain under clear cold sky, poetic high-fantasy winter scenery, pale wintry light over a calm snowless frost-covered land, cold mist rolling low in slow waves, intricate feathered frost patterns unfolding across bare trees, stone walls and dark metal surfaces with crystalline elegance, a few dim distant hearth fires glowing weakly through frosted shelters, thin pale blue-white palette with faint violet shadows, dreamlike cold calm, scenery, detailed background, detailed frost crystals, soft cold mist layers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`fire, warm summer, rain, snowstorm, city crowd`

### 032 焦梦
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, drifting golden-red embers rising into a smoldering night sky, vivid high-fantasy volcanic scenery, deep dark red furnace glow suffusing the whole night sky above dark forested ridges and a distant volcanic silhouette, tens of thousands of tiny gold-red embers floating up from the ground like fireflies, hot shimmering air and warm ground haze, dry smoke curling around charred pine trees and glowing fissured rocks, distant lights of an empty village under a dark crimson canopy, restless ominous warmth, scenery, detailed background, rising ember swarm, red glow on cloud undersides, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, blue dawn, green spring, clear day`

### 033 地雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, cold blue-grey rain soaking an immense deep rainforest, poetic high-fantasy nature scenery, sky sunk into deep teal-slate grey, fine cold dense rain penetrating the towering forest canopy and dripping through layers of leaves, flooded streams and rivers running high with muddy water, thick white mist between giant tree roots, waterproof green foliage gleaming wetly in the dim teal light, muffled deep humming presence in the air, heavy chill and quiet awe, scenery, detailed background, layered rain veils in jungle, rising stream water, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunny, snow, autumn red leaves, city, desert heat`

### 034 彩影之夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, three moons rising together painting every shadow in red white and teal, poetic celestial night scenery, a vast night sky where three distinct moons glow with warm white, pale red and cool cyan light, buildings, trees and hills casting three overlapping colored shadows across ground and water, a quiet lakeside town with tiled roofs and still harbor under soft violet night, luminous beams and pools of mixed silver-pink-cyan light, hushed enchantment, scenery, detailed background, triple colored shadows, three distinct moons in night sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`single moon, sunrise, clouds hiding sky, rain, city neon`

### 035 火龙吐息之夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, enormous rust-amber moon with a fresh pale crack glowing over desert and sea, grand high-fantasy celestial night scenery, a giant copper-red moon hanging low in a warm starry sky, a bright pale fissure-like new scar spreading across its surface, strong copper-gold moonlight pouring over dunes, dark mountain ridges and calm sea, rippling copper sheen across sand waves and water, huge dramatic moon disc dominating the composition, restless warm electric awe, scenery, detailed background, enormous copper moon, glowing surface fissure, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`silver cold moon, daytime, rain, cloud cover, city skyline`

### 036 弓与翼的霜辉
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, slender silver moon with twin icy-blue wing-shaped rays over a dark lake, poetic celestial landscape scenery, a thin pale silver crescent moon unfurling two delicate frost-blue feathered glows from its northern and southern horns, unearthly bow-with-wings shape suspended in deep indigo starfield, perfect mirror reflection of the winged moon in still black lake and calm bay, rim of snow-dusted hills and thin frost mist over the water, luminous pale blue-silver palette, serene lonely beauty, scenery, detailed background, mirrored lunar reflection, feathered light rays, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`full round moon, daytime, clouds, rain, city lights`

### 037 星环连闪
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, ancient silver star-ring glittering with continuous sparkling ripples across the night sky, poetic celestial scenery, an immense thin ring arching from horizon to horizon, its surface sparkling with countless sequential silver-white glints like a slowly flowing river of crushed diamonds, deep black-blue starry sky behind it, dark mountain silhouettes and quiet coastal cliffs beneath, pale silver shimmer washing over the whole landscape, luminous and hushed wonder, scenery, detailed background, glowing ring arc, sparkling diamond-like points, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rainbow, fire, day, city skyline, clouds`

### 038 金丝垂星
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, thin golden-orange thread of light arcing up from the horizon into deep purple night, poetic celestial sky scenery, a delicate slender golden silk-like streak rising diagonally from the horizon into the dark violet and ink-black twilight sky, faint warm orange glow along the wisp, distant fading embers and pale stars emerging around it, silhouettes of treetops and low hills along the horizon, the thin glowing curve slowly fading into the star field, delicate ephemeral quiet, scenery, detailed background, slim diagonal golden arc, deep purple night gradient, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright daytime, sunrise, thick clouds, rain, city`

### 039 夜之眼
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal pale cosmic eye formed by bent starlight in the night sky, eerie high-fantasy celestial scenery, background stars around a pale distant body distorted into brilliant arc-shaped rings and doubled images, outlining a clear and silent giant eye shape in the deep black sky, cold pale glow washing over an empty plain and frozen hills, thin starlight halos and faint ghost images around the central pupil-like core, desolate sky-dominated composition, uncanny cosmic watchfulness, scenery, detailed background, eye-shaped star distortion, arc lensing patterns, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daytime, rainbow, fire, city lights, clouds`

### 041 魔力涨潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, faint drifting motes of luminous mana over a quiet town, poetic fantasy atmosphere scenery, almost invisible streams of fine white-gold light dust floating through the air, hearth flames and street lanterns glowing uncommonly bright and clean, pale silver sheen on falling drizzle or drifting snowflakes, leaves shimmering as if polished under a gentle breeze, soft translucent shimmer across rooftops and garden trees, clear refreshed air, gentle buoyant vitality, scenery, detailed background, subtle glowing dust streams, luminous air layers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark storm, night blackout, fire, city traffic, rain storm`

### 042 魔力落潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dimmed city under a dry dull sky where arcane lights fade, poetic quiet fantasy scenery, muted pale daylight over a town whose blue magic lanterns and wall runes are turning dim, streets and rooftops looking slightly dusty and drained, faint cold absence of shimmer in the air, still trees and slack banners, pale desaturated beige-grey palette with lonely soft light, a breath-held stillness as if the land is holding its breath, scenery, detailed background, muted washed-out lighting, dimmed arcane lamps, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright neon lights, fireworks, night festival, rain, snow`

### 043 暖雪
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm golden snow falling over steaming mountain hot springs, poetic winter fantasy scenery, large fluffy snowflakes drifting down yet glowing faintly warm as they land, snow melting on dark soil into thin white steam wandering low over the ground, faint steam and pale sulfur mist rising around stone hot-spring pools, snow-laden pine branches and warm lantern light from a wooden bathhouse, gentle steam and soft golden-white palette, cozy uncanny warmth in freezing air, scenery, detailed background, melting snow with low mist, hot spring steam layers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bitter cold blue fog, dry desert, rain, summer heat, city street`

### 044 翠雷
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, vivid emerald lightning glowing inside low clouds above a green forest, poetic elemental fantasy scenery, intense jade-green electric arcs flickering lightly between low cloud and treetops, soft glowing green thunderhead glow without fire or destruction, lush crowns and wet leaves tinted emerald by the strange light, fresh rain-scented forest air with rising spring grass, glowing green filaments reflected in puddles along a winding path, gentle powerful renewal, scenery, detailed background, emerald lightning veins, green cloud illumination, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`red-orange fire, burnt trees, desert, night fireworks, city`

### 045 生之雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gentle warm rain making young green shoots unfurl, poetic nature fantasy scenery, soft slanting rain threads glowing with faint tender green light where sunlight and leaf shadows pass through, wet leaves and opening flower buds lifting toward the rain, fresh moist air over fields and a garden path, pale silver-green sparkling drizzle, translucent green sheen drifting over the landscape, renewed peaceful joy, scenery, detailed background, green glowing rain streaks, young leaves unfurling, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`autumn brown, snow, scorching sun, night, storm destruction`

### 046 祝圣恩典日
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm golden blessing motes drifting through clear sunlight over a white sanctuary, poetic sacred fantasy scenery, fine warm golden light dust floating across the air in shafts of clear daylight, dissolving softly where it touches pale stone steps, carved holy statues and open hands, sunlit temple plaza and quiet village streets bathed in a clean luminous golden veil, crisp blue sky above graceful white domes, gentle sacred calm and hope, scenery, detailed background, golden falling light dust, sunbeams across stone plaza, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark storm, night, rain, red fire, modern city`

### 047 地动
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal beast silhouette walking along the far horizon shaking the earth, epic high-fantasy landscape scenery, clear bright sky over wide gravel desert, sand dunes trembling in slow rhythmic ripples, sand ridges sliding down and raising sheets of pale dust, water pools dotted with fine concentric rings, a mountain-like silhouette of an immense moving creature far on the horizon with a faint tall dust plume, walking-titan scale and low rumble, scenery, detailed background, giant distant silhouette, rippling sand waves, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`fire, explosion, rain, storm, near buildings`

### 048 球中雪景
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, soft snow falling beneath a dome of glowing aurora-like cloud, poetic magical winter scenery, drifting snow clouds pressed into a smooth gently luminous curved sky like the inside of a snow globe, warm-glowing snowflakes drifting without wind, peaceful houses and wide fields wrapped inside the soft arc, curling low snow veils and faint golden light glowing under the dome edge, quiet enchanted hush, scenery, detailed background, curved glowing cloud dome, slow drifting illuminated snow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`harsh wind, blizzard streaks, rainy storm, modern city, bright summer sun`

### 049 蒲公英天
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sky filled with giant dandelion seed puffs drifting on a bright wind, poetic whimsical landscape scenery, countless fluffy white dandelion seeds sailing in layered waves over village roofs, wooden windmills and a country highway, warm sunlit softness, occasional tiny flower sprites and winged fairies perched on the seed parachutes in the distance, deep blue sky with pale clouds, bright floating white umbrella seeds catching golden light, buoyant playful wonder, scenery, detailed background, drifting seed parachutes, layered bright sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`autumn leaves, rain, snow, dark storm, city skyscrapers`

### 050 浮鲸云
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gigantic translucent whale silhouette swimming through a sea of clouds, poetic aerial fantasy scenery, thick billowing cloud ocean with a long flowing wake trailing behind a vast ethereal whale form gliding below the cloud surface, a brief clear mist-rain falling from under the cloud body, delicate faint glowing cloud threads dissolving in the wake, distant mountain peaks piercing the cloud sea, far horizon under pale blue high sky, dreamlike deep-toned ethereal wonder, scenery, detailed background, enormous submerged whale shadow in clouds, sweeping cloud wake, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`ocean storm, sunset red, city skyline, snow, fire`

### 051 兽祖的风息
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, wide gentle steppe wind bowing endless grasses into waves, poetic high-fantasy plains scenery, steady long wind rolling over open grasslands, grass blades bending in soft silver-green waves toward the horizon, faint warm golden haze in the air and a low haunting harmonic shimmer like distant singing light, a lone ancient stone totem on a hill and long shadows of clouds drifting across the plain, vast peaceful melancholy, scenery, detailed background, sweeping grass waves, broad sky and horizon, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`storm, rain, city, desert heat, snow`

### 052 彩鳞风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, prismatic dust and shimmering butterfly flock drifting on a warm breeze, poetic sunny fantasy scenery, long streaming veil of tiny floating rainbow-tinted light particles wrapping through warm daylight and weaving scattered flecks of broken rainbow across open sky, distant clouds of mirror-winged butterflies flipping silver flashes as wave upon wave, sun-catching particles above green hills and a dusty trail, bright halcyon air, dazzling gentle delight, scenery, detailed background, shimmering rainbow dust ribbons, butterfly swarms in distance, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, night, dark clouds, city skyscrapers`

### 053 龙迹云
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, long burning wound-like trail torn across high clouds, epic high-fantasy sky scenery, a vast high cloud deck sliced by a straight, glowing dark-red ember-lined rift stretching dozens of miles, lingering open cloud scar with heated bright edges, high-altitude cloud chasm glowing dim red from within, dry hot wind-distorted sky above barren ridges below, a few pale warm ash flakes drifting down, heavy distant subsonic rumble and dragon-scale terror, scenery, detailed background, massive cloud rift, hot red cloud-edge glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`lightning bolts, rain, snow, city, sunset beach`

### 054 血色残阳
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, late-autumn dusk blood-red and iron-grey over old ruins, poetic high-fantasy scenic scenery, sky soaked in dark red and ash-grey heavy cloud, dying sun sinking behind ancient broken walls and abandoned battlements, long heavy dark shadows across wild grass and fallen stones, faint cold steel tint and dust in the wind, almost invisible ghostly figures flickering between distant ruins under the crimson dusk, ancient battlefield echo, ominous solemn beauty, scenery, detailed background, heavy red cloud bands, long shadows over ruins, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright daylight, green spring meadow, snow, city traffic, fire`

### 055 紫梦晚风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gentle lilac evening breeze with faint purple glow over sleeping town, poetic twilight scenery, warm soft wind gliding over street lanes, water surfaces and grassy slopes, floating pale violet light halos suspended in the air, sweet grass and blossom fragrance drifting in soft twilight, gentle ripples in canal water catching lavender glints, tile roofs and flower boxes in calm amber-purple dusk, soft tender peaceful enchantment, scenery, detailed background, violet glow haze, softly rippling water and grass, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`storm, rain, harsh sun, snow, neon city`

### 056 虚海倒影
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, alien landscape and another world ghosting across a patch of blue sky, poetic dimensional celestial scenery, a clear patch of sky rippling faintly like disturbed water, in which a distant otherworld with jagged lilac mountain ranges, turquoise alien seas and a giant pale moon is sharply mirrored, ripples spreading outward from its edges as the vision begins to dissolve, ordinary pale day sky and soft clouds around the window-like reflection, quiet brief miracle and awe, scenery, detailed background, water-like sky ripple, otherworld reflection in patch of sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`normal full sky, rainbow, storm clouds, city buildings, night`

### 057 焚天巨影
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal shadowy titan walking through sunset snowstorm over the far north, epic high-fantasy sky scenery, remote freezing northern plain at dusk, low dark snow clouds glowing with roiling dark-gold and fiery red afterlight, within the snow curtain an immense towering giant silhouette striding steadily across the distant horizon pasted against the sky, heaven and earth melting together in extreme distance, snow-swept pine forest and frozen ridges far below, breathtaking remote and crushing grandeur, scenery, detailed background, gigantic distant silhouette in snow veil, dark-gold storm sunset glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`close-up giant face, city, green summer jungle, clear sunny day, rain`

### 058 旅者的金风
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm golden tailwind blowing gently down a sunny country road, poetic fantasy road scenery, a soft radiant golden breeze gliding along a quiet road, dust lying flat on the ground while roadside grasses and wildflowers bend lightly in the direction of travel, bright clear or lightly overcast sky, open road winding toward distant hills, warm sparkling air and faint golden motes following the path, fresh sweet air of good fortune, scenery, detailed background, wind-flowing grasses, sunlit golden breeze haze, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dust storm, rain, night, city highway, fire`

### 059 铁火云幕群
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, low copper-gold furnace clouds glowing above a smithing district, poetic fantasy industrial scenery, rows of low heavy copper and grey-gold clouds hanging over forge roofs and glowing kilns, soft dim-red firelight churning inside the clouds, faint rhythmic hammer-like pulse in warm shimmering air, chimneys and stone forge halls below venting ember sparks, clouds slowly thinning as the hearths die down into night, warm metallic glow against deep blue evening, quiet smithy wonder, scenery, detailed background, furnace cloud walls, red glow within clouds, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, bright daylight, modern factory, fire destruction`

### 060 彩绘色天穹
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, stained-glass colored clouds floating across a radiant sky, poetic magical sky scenery, scattered clouds glowing like cathedral glass in clear full colors of jade, sapphire, rose and amber, shafts of sunlight falling through them and washing town roofs, wheat fields and narrow lanes with slowly sliding pastel light patches, gentle wind and thin drifting cloud edges, everything bathed in soft rainbow-like luminous color, warm artistic wonder, scenery, detailed background, jewel-toned stained-glass clouds, roaming colored light patches, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`grey overcast, night, rain, dark storm, monochrome`

### 061 天帷大彗
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gigantic three-layered comet blazing across the sky like a divine brushstroke, epic celestial scenery, a monumental comet with three separately colored tails sweeping across the heavens, platinum-white and cyan-blue comet head blindingly bright, gold-dust rain of meteors falling back along its great arc, visible even in pale daylight sky over mountains and sea, children-like silent awe on a vast empty horizon, world-shaking scale and quiet sacred hush, scenery, detailed background, vast triple-tail comet, streaming golden meteor rain, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`ordinary single shooting star, full moon night, city, storm`

### 062 星钟归中
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, twin blue-white stars meeting exactly overhead like a celestial clock, poetic astronomical scenery, a pair of bright sapphire-white twin stars almost touching at the exact zenith of a clear deep blue noon or midnight sky, several smaller cyan star-pendulums and faint star-trails arranged around them in a wide ring like a giant ghostly clock dial, thin pale light rays radiating from the star pair, distant quiet tower rooftops at bottom edge, absolute precision and tranquil rhythm, scenery, detailed background, aligned twin stars, circular star-dial arrangement, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rainbow, sunset clouds, storm, city skyline, moon`

### 063 掩映双星之摆
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, orange-red and deep blue wandering stars swinging past each other, poetic celestial scenery, two bright planet-like stars drifting in slow alternating arcs across a clear twilight sky, the warm orange star flaring bright while the cool blue star turns dim behind it then swapping roles, soft passing mutual eclipse, smooth rhythmic elliptical trails between them, faint starlight over dark ridges below, gentle eternal seven-day beat, calm cosmic order, scenery, detailed background, two contrasting stars in slow dance, soft eclipse glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`single star, moon, sunset band, rain, city`

### 064 映天
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, glassy dead-calm autumn lake mirroring an entire starry cosmos, poetic fantasy astronomy scenery, vast dark mirror-smooth highland wetland lake under a crystal clear windless night, luminous Milky Way, concentric silver star-rings and jewel-toned sapphire-violet nebulae reflected with razor perfection across the black obsidian water so heaven and depth fuse into one endless inverted universe, silhouettes of quiet marsh reeds and a single empty weathered wooden rowboat amid reflected starlight, faint luminous ripples rising as though light were welling up from beneath, hushed breathless awe, scenery, detailed background, seamless horizonless water reflection, cosmic glow on still water, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`choppy waves, thick clouds, daylight sun, people on boat, city lights`

### 065 怜生之慈雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gentle warm drizzle with glistening dew over quiet roadside thickets, poetic compassionate nature scenery, cold wind receding under soft mild silver rain, fine droplets and clear dew gathering on leaves, bramble thorns and wild grasses, tender pale rain threads drifting through mild light, fresh damp wood and gentle herb scent, a winding path through a quiet meadow with dew-beaded branches shining like small lamps, soft soothing mercy and peace, scenery, detailed background, glistening dew beads on thorns, warm faint rain glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`heavy storm, snow, hot sun, desert, city traffic`

### 066 裂云之光瀑
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, blinding light pouring like a waterfall through a huge rift in dark clouds, epic celestial scenery, a thick roof of black and dark-red clouds torn open by a long crisp slit, dazzling warm radiance cascading down from the gap and spreading over the land as a soft golden tide, faint golden rim glowing where the light touches fields and rooftops, rolling dark storm ceiling around the opening, the luminous flow washing outward across distant hills, dramatic hope breaking through darkness, scenery, detailed background, massive cloud gap, luminous waterfall of light over land, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, fire, lightning bolts, night, city`

### 067 海天回流
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal water columns connecting sea and clouds, epic high-fantasy seascape, twin towering spiraling waterspouts rising from the storm-tossed ocean up into heavy low cloud, other reversed vortex pouring water down into the waves, white rotating columns with torn mist swirling around them, churning dark teal sea and foam rings at their bases, stormy coastal cliffs and tiny silhouetted ships for scale, distant rumble through heavy cloud-wrapped sky, awesome elemental power, scenery, detailed background, giant waterspout columns, rotating mist spirals, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm sea, clear blue sky, sandy beach, snow, city port`

### 084 凝露
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, tiny dew droplets condensing on leaves at dawn, poetic micro nature scenery, first pale morning light through a green forest edge, delicate water beads forming on leaf tips, flower petals and a woven traveler backpack strap, cool damp air glistening with faint vapor, clear dew sphere magnifying leaf veins in the soft light, pale golden-green palette with silver highlights, fresh dewy dawn quiet, scenery, detailed background, macro dew droplets, soft morning sunbeams through foliage, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rainfall, noon sun, snow, night, city`

### 085 圣艾尔摩之火
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, blue-white electric flames dancing on ship masts and tower tops under storm clouds, poetic maritime fantasy scenery, heavy lead-black thunderclouds pressing low with no lightning striking yet, cold bright blue-white luminous plasma flames leaping from iron finials, mast tops, tower spires and metal railings, fine crackling sparks along wet rigging, dark boat silhouettes on a restless slate-grey sea, eerie unnatural illumination in the storm dark, tense quiet before thunder, scenery, detailed background, cold electric corona flames on mastheads, storm-dark sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`fire, warm orange glow, clear blue sky, snow, city`

### 086 游光
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm golden sunlight beams drifting like silk through a whistling forest, poetic forest light scenery, soft golden-white shafts of sunlight bending and swaying with the forest breeze instead of standing rigid, tiny dust motes dancing in the glowing bands, leaves and ferns parting gently around the shifting beams, a forest path with mossy trunks in layered green-gold light, dreamy fluid rays, gentle wonder, scenery, detailed background, flexible glowing light beams, layered forest depth, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, rain, snow, city, harsh white spotlight`

### 087 瞬霜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sudden crystalline frost blooming across puddles and railings at cold dawn, poetic micro winter scenery, delicate silver-white ice crystal patterns racing across a shallow frozen puddle, a stone windowsill, an iron railing and a wooden trough in the pale blue-gray light before sunrise, feathers of frost spreading in intricate knife-like patterns, tiny cold mist settling, crisp morning shadows across a quiet yard, ephemeral and finely detailed crystalline beauty, scenery, detailed background, feather-like frost crystal growth, cold pale dawn lighting, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snowstorm, green grass, warm sunlight, city`

### 088 纱虹
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, translucent rainbow veil of light drifting in fine mist, poetic fantasy scenery, a close, soft, luminous seven-colored gauze of light floating within pale spray of a waterfall and morning mist, delicate translucent colored threads swaying gently with the wind, faint rainbow shimmer curling around dark rocks and moss in soft morning light, the misty veil dissolving and re-forming in the sun, near and softly glowing, magical delicate tenderness, scenery, detailed background, fine rainbow mist gauze, layered luminous spray, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain shower, night, snow, city, whole-sky rainbow`

### 094 日晕
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, wide pale-ring solar halo around the sun in thin high cloud, poetic sky scenery, fine ice crystals in a veil of light cloud sketching a broad soft rainbow-tinted circle around the bright sun, the inner edge faintly flushed dusty red while the outer rim fades to transparent pale cyan, thin cirrus bands passing across the ring, quiet open landscape of hills and treetops far below the luminous sky disc, serene cold luminous wonder, scenery, detailed background, concentric solar halo, fine ice-crystal cloud arcs, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunset, night, storm clouds, heavy rain, city`

### 095 雪卷
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, natural snow rollers rolling across fresh snowfields, poetic winter play scenery, steady gentle wind rolling soft hollow cylindrical snow rolls across a wide untouched snow slope, each snow roll dragging a shallow curved groove behind, a little line of different-sized white rolls scattered over the open white field, pale blue-grey winter sky and distant dark forest edge, soft cold sparkling air, whimsical natural wonder, scenery, detailed background, cylindrical snow rolls with shadowed grooves, soft wind-shaped snow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`blizzard, deep snowdrifts, summer, rain, city`

### 096 天帷的流梦
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, three streams of starlight falling into a sea of colored mist, poetic high-fantasy celestial scenery, three clear beams of starlight descending from the night sky into the misty outer sea, floating golden, purple and emerald sea-mist spheres gently rippling and turning into platinum-white, cyan-blue and golden-orange comet tail hues, the entire sea of fog glowing softly like a nest prepared for a distant passing star, a great dim comet with flowing tails far above in the starry sky, affectionate quiet cosmic tenderness, scenery, detailed background, three colored starlight beams meeting mist, recolored glowing mist spheres, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daytime, heavy storm, city, fire, muddy waves`

### 097 海尔菲雅的玫瑰网夜·晴
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, web of petal-shaped magenta lightning woven high across a rainless night sky, dramatic high-fantasy night scenery, restless mana in clear cloudless dark blue night resonating with a far dark violet wandering star, electric discharges deflecting and leaping between high cloud layers instead of striking ground, jagged magenta and violet arc branches weaving an irregular glowing rose-shaped net spanning the whole sky, faint rose-violet light reflected on quiet roofs, ridges and sea horizon below, eerie gorgeous tension, scenery, detailed background, vast magenta lightning web, starry rainless night, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, daylight, city skyline, green leaves`

### 098 海尔菲雅的玫瑰网夜·雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, magenta spiderweb lightning glowing above rain-soaked coastal town at night, dramatic high-fantasy night scenery, wet night rain washing over stone alleys and dark shore, a huge web of magenta and violet arcs spread high above low clouds, dense rain threads catching the colored glow, occasional thin rose lightning streaks descending through the rain curtain to touch wet mud and cracks with a brief spark, neon-like violet light reflected on slick roofs and puddles, cold electric rain scent, eerie glowing dreariness, scenery, detailed background, web of violet lightning above rainy night, glowing rain streaks, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear dry night, snow, bright day, fire, city neon signs`

### 099 密米尔的归潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, rain streams bending upward around a hovering ring of water above the sea, epic high-fantasy seascape, a pale white alchemical sphere hanging high over a storm-gray ocean like a second eye, vast rain curtains streaming upward in tilted sheets toward the hovering sphere, gathering into a suspended ring of shimmering water in midair, dark waves and a rain-wrapped coast below, the collected water beginning to collapse and storm downward in a shimmering cascade, awe-struck strange magnetism, scenery, detailed background, upward-flying rain and suspended water ring, pale sphere hovering over sea, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunny clear day, snow, desert, city street, fire`

### 100 双子的相追
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, two luminous currents of white-gold and dark violet light chasing each other along a night sea, poetic celestial seascape, a starry night over an elven coast where twin bright stars cast two distinct tracks of light across the dark water, one shining like warm platinum starlight, the other flowing with deep ink-violet shadow, both currents running parallel with a narrow calm strip of dark sea between them, curving in slow spirals and passing each other again and again, faint starlight reflections over distant cliffs and pale harbor, bittersweet eternal chase, scenery, detailed background, twin parallel glowing currents on sea, reflected twin stars in night sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daylight, sunrise, rough storm, snow, city skyscrapers`

---

## 二、现象（83 条）

### 001 天之泪雨·平息
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gentle silver-lit warm rain falling from a soft twilight sky, poetic soothing fantasy scenery, delicate teardrop-shaped raindrops glowing faintly with pale silver and warm white light inside, falling silently over quiet green hills, a peaceful lake and tiled village roofs, thin shimmering rain veil, silver threads turning briefly golden near warm glowing windows, calm restorative tranquil air, gentle blessing of settled mana, scenery, detailed background, glowing teardrop raindrops, fine translucent rain curtains, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`heavy storm, dark clouds, floods, lightning, snow`

### 002 冰川消融
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, collapsing ancient glacier pouring meltwater into a northern sea, dramatic high-fantasy climate disaster scenery, a massive blue-white glacier calving into the ocean with towering icy shelves cracking and plunging, surging gray waves and rising coastal water, snowfields and permafrost melting across dark mountains, muddy iceberg-laden torrents grinding through former ice roads, warm haze over a frozen world in rapid collapse, stark blue-white and muddy brown palette, overwhelming thawing scale, scenery, detailed background, calving glacier wall, surging meltwater flood, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green summer, dry desert, city, fire, calm intact ice sheet`

### 003 地火涌现
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, glowing molten fire streams breaking through cracked earth, dramatic high-fantasy volcanic scenery, dark red molten rock welling up through natural fissures in a cracked mountain valley, glowing lava rivers winding between black rocks and dead trees, thick white steam rising where hot flow meets cold water, orange-red glow and sulfur haze over scorched black ground, cooling dark-crimson fire stones along the flow edges, intense searing heat and raw power, scenery, detailed background, luminous lava fissures, steam billowing from molten rock, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, green forest, city, night sky`

### 004 霞彩大迁徙
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, river of countless rainbow-winged butterflies streaming across a valley sky, poetic fantasy ecology scenery, thousands of butterflies with wings shimmering pink-orange, pale violet and gold rising from a deep forest valley, forming a glowing river of color arcing over golden orchards and warm river bends, iridescent scale dust drifting down through sunbeams in shimmering curtains, bridges, windmills and blossoming fruit groves dusted with luminous pollen, sweet soft air and floating color, breathtaking graceful migration, scenery, detailed background, vast butterfly light river, floating iridescent pollen glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, rain, snow, city crowds, dark storm`

### 005 魔力病涌现
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sickly glowing crystal-veined mist crawling through alleys and dense magical smog, poetic dark fantasy cityscape, thick clinging sweetish fog mixed with alchemical residue drifting low over wet cobbled lanes and shabby workshop roofs, faint multicolored luminous crystal veins creeping along walls and puddles where the haze settles, sickly greenish-violet glow in the fog, sluggish emaciated stray cats and dogs crouched in corners, twisted pale trees and toxic honey-colored vapor haze, heavy oppressive contamination, scenery, detailed background, dense magical residue fog, glowing crystal-vein patterns, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright sunny day, green healthy park, snow, fire, crowded street`

### 006 沙海融化
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, half-molten sand dunes glowing like lava under scorching sun, dramatic high-fantasy desert scenery, scorching cloudless blazing sun over vast dunes whose surfaces soften into thick glowing orange desert lava, bubbling semi-molten sand pools and blazing hot slides, shimmering heat waves rising off the horizon, cracks of glowing amber between dark crusted sand, cracked dry air and searing glare, a burning hellish desert furnace, scenery, detailed background, glowing molten sand flows, blazing heat haze over dunes, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, green forest, night, ocean`

### 007 三色海雾膨胀
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, gigantic golden purple and emerald alchemical mist spheres swelling over the sea, dramatic high-fantasy seascape, towering floating spherical vapor masses massive as rolling mountains expanding over the ocean, luminous sun-gold, dusk-purple and emerald-scaled surfaces boiling from within, misty sphere edges glowing across the sky and reflecting on dark sea, a pale glowing white ring hub calmly hovering high above, harbor lights swallowed by the encroaching colorful fog, both magnificent and terrifying pressure, scenery, detailed background, enormous colored vapor spheres, glowing reflective sea under giant mist balls, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear pale sky, ordinary clouds, snowy mountains, city fire, rain`

### 008 炼金过载
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, alchemical district exploding in multicolored smoke and glowing overflow, dramatic high-fantasy industrial scenery, dense swirling magenta, emerald and golden smoke blooming from workshop chimneys above a tilted roofscape, copper alembics, distillation towers and glass vats cracking with vapor, glowing multicolored liquid running down stone gutters, vivid colored sparks and strange magic steam hanging over the streets, scorch marks and toasted copper needles glowing along the walls, wild uncontrolled transformation in the air, strange fragrant haze, scenery, detailed background, multicolored smoke bursts over rooftops, glowing runoff in medieval alleys, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clean calm city, snow, green countryside, night sky, water`

### 009 城市魔力网断裂
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, midnight street lanterns cracking and dying under overloaded arcane wires, poetic high-fantasy cityscape, dark rain-wet cobbled alleys where glowing magic street lamps, crystal messaging stones and wall runes have collapsed in rows, black scorched marks along stone walls, faint blue electric arcs and orange sparks hissing across gutters and puddles, windows darkened in poor outer quarters, a few warm ripples reflected in still puddles, breath-holding dark silence, scenery, detailed background, scorched wall runes, dying blue arc light in dark alleys, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright daylight, fire, snow, modern city, green forest`

### 010 森林疯长
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal overgrown forest swallowing ruined stone paths and outposts, dramatic high-fantasy ecology scenery, enormous trees and thick glowing vines exploding across a dense forest, giant pale flower buds and luminous moss spreading in emerald light, old road markers, abandoned watchtowers and mossy stone bridges wrapped in thickening stems, towering green canopy closing overhead with faint emerald sparkle, deep sweet plant fragrance, raw violent overgrowth, scenery, detailed background, giant twisting vines over ruins, glowing emerald forest canopy, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dead trees, autumn leaves, snowfield, dry desert, city`

### 011 魔力乱流潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, swirling iridescent mana currents and reversed waves churning the sea, dramatic high-fantasy seascape, vast ocean roiling with glowing pale-blue and violet phosphorescent currents, many huge spiral whirls and counter-flowing waves curling in unnatural opposite directions, dark water churning like a boiling pot below, luminous floating coral fragments and magical particles whipped up across shallow reefs and shore, damp glowing sparkles in the sea air, wild elemental confusion, scenery, detailed background, swirling luminous sea currents, chaotic glowing wave spirals, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm sea, sunny beach, snow, city, rain clouds`

### 012 高天坠落
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, heavy glowing storm cloud mountains sinking onto high mountain peaks, epic high-fantasy weather scenery, huge dense masses of cream-white and dark-gold cloud dropping from the high sky like collapsing snowy mountains, crushing down over ridges, cliff terraces and winding mountain roads, heavy wet glowing fog pressing low against the stone peaks, faint pale holy structures high on the topmost summit above the cloud weight, breathless crushing gravity and silver-gold glow, scenery, detailed background, heavy sinking luminous cloud masses, overburdened mountain passes, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`clear sunny sky, sea level, green valley, city, desert`

### 013 地上魔晶涌现
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, fields of giant glowing crystal clusters erupting from frozen ground, epic high-fantasy natural scenery, countless sharp-angled ice-blue, deep violet and radiant white crystal formations bursting up through cracked permafrost, hillsides and open wilderness like a crystal forest, crisp facets glowing from within, cold mist curling around the crystal bases, frozen mountains and dark pine slopes behind, night-like luminous beauty under cold light, overwhelming mineral splendor, scenery, detailed background, dense crystal spires piercing frozen soil, internal crystal glow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`forest fire, city, summer farm, rain, brown dirt only`

### 014 流沙晶体化
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, desert dunes crystallizing into glittering amber gold and emerald glass, poetic high-fantasy desert scenery, rolling sand dunes half transformed into translucent amber-gold, peacock-green and copper-colored crystalline crusts stretching to the horizon, blazing sunlit facets sparkling like a floor of jewels, cracks between the crystal plates glowing with bright golden magical sand, natural crystal clusters blooming along the dune ridges, heat reflections and rich jewel-like radiance, gorgeous surreal transformation, scenery, detailed background, jewel-toned crystallized dune surface, glowing golden fissures, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, ocean, green forest, night, dark storm`

### 015 吞噬海岸线
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, enormous storm tide flooding over seawalls and coastal towns, dramatic high-fantasy seascape, swollen gray-green ocean surging over breakwaters and harbor quays, waves pouring through streets and across low coastal flats, only a few high stone sanctuaries and thin magical seawalls still standing, roofs, boats and drowned docks half submerged under muddy rolling water, tall storm clouds and driving spray over a coastline retreating inland, terrifying vast inundation, scenery, detailed background, waves breaking over sea walls, flooded harbor streets, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm beach, sunny day, snow, desert, city skyline`

### 016 地区撕裂
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal glowing fissure splitting a whole region apart, epic high-fantasy catastrophe scenery, deep jagged fault rift tearing through fields and mountains from horizon to foreground, cracked earth edges glowing red from below, rocks sliding down collapsing slopes, rivers draining abruptly into the chasm, steam and molten-colored light rising from the deep opening, dark dust clouds rolling across the trembling land, mountains broken along the line, world-ending scale and heat, scenery, detailed background, kilometer-long fault canyon, red inner glow and rising steam, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`intact city, snow, green peaceful meadow, ocean, rain`

### 017 世界树盛放
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, colossal world tree blooming in radiant silver and emerald light, epic high-fantasy landscape scenery, a titanic ancient tree towering to the heavens covered in countless luminous silver-white flowers and soft cool-green moonlit radiance, glowing silver patterns along its huge trunk like shimmering veins of light, floating pale flower-dust covering an elven forest, glowing streams and roots around its base, petals of light drifting down over mountain ridges, overwhelming sacred grandeur and fertile blessing, scenery, detailed background, gigantic glowing world tree crown, luminous flower dust in the air, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark night, fire, storm, city, bare dead tree`

### 018 天之泪雨·哀伤
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, cold gray-blue violet-glowing rain falling in a restless twilight, poetic sorrowful scenery, thin chilling rain falling from heavy air over grey hills, pale gray-blue and faint lavender droplets glowing dimly as they fall, distant village lights and daytime skies both looking cold and muted through the rain veil, thin restless wind moving grass and bare branches, remote misty hills under a low heavy sky, quiet mournful chill, scenery, detailed background, dim lavender raindrops, cool muted rain veil, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright sunshine, warm golden glow, snow, smiling flowers, city`

### 019 内涝
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, flooded town streets and knee-deep muddy water after heavy rain, dramatic natural scenery, low-lying stone lanes, farm hollows and outer roads submerged in murky standing water, muddy foam bubbling up out of overflowing drainage cracks, floating debris and leaves, soaked dark roofs and waterlogged foundations, pale grey rain cloud light overhead, distant houses rising directly from muddy water, heavy humid muddy smell and miserable dampness, scenery, detailed background, muddy floodwater streets, overflown drains and floating debris, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, fire, sunny dry day, desert, clean dry road`

### 020 大雪堆积
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, deep snow burying mountain roads and town streets under white walls, poetic winter scenery, thick accumulated snow piled knee-to-waist high along frozen country roads and between stone houses, tall white snow walls flanking narrow lanes, heavy snow-capped roofs and tree crowns, frozen white silence across the fields, only thin lines of chimney smoke rising straight into the cold pale sky, glowing warmly against endless white, quiet isolated winter stillness, scenery, detailed background, deep closure snow layers, snow-piled roofs and roads, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, green grass, sunny summer, melting ice, city skyline`

### 021 鱼汛季
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dense migrating silver fish shoals crowding sunny harbor waters, poetic lively coastal scenery, calm near-shore sea boiling with countless leaping silver-scaled fish, circling seabirds and gulls sweeping low over the surface, packed fishing boats moored along wooden jetties, harbor lamps and stalls lit day and night, wooden barrels brimming with fresh silver fish and sea goods on the quay, bright mild blue sky with soft sun glitter, rich joyful abundance, scenery, detailed background, leaping fish shoals, busy lantern-lit fish market quay, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`storm, empty sea, snow, night darkness, orange fire`

### 022 金麦浪海
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, endless golden wheat fields rippling like a warm sea, poetic agricultural scenery, vast ripe wheat and grain fields glowing rich golden under gentle sun, heavy ears swaying in rolling waves with the warm wind, dirt farm roads crowded with grain carts, wooden windmills, threshing yards and spinning wooden water wheels in full motion, big barns and haystacks along the field edges, warm hazy gold light and faint dust of harvest, abundant comforting rural warmth, scenery, detailed background, rolling golden wheat sea, harvest carts and windmills, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, desert, industrial factory, night`

### 023 清泉涌现
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, crystal-clear spring bursting from mossy rocks in a quiet glade, poetic fresh nature scenery, cold clear mountain spring welling up and forming a small blue-green pool, glassy transparent water with stones visible on the bed, gentle ripples and pale sunlight glinting, soft emerald moss and water plants around the rocks, filtered bright forest light, clean cool air, pristine and sweet stillness, scenery, detailed background, transparent spring water over colorful stones, soft glade light, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`muddy water, dry cracked earth, snow, storm, city`

### 024 夜集灯潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sprawling night market river of warm lantern light, poetic lively fantasy cityscape, countless lamps of many colors lighting up along narrow streets, canals and market stalls, forming a glowing tide of amber and soft gold, colorful awnings and hanging paper lanterns, stalls with steaming baskets of food, roasted smells and flower buckets, warm light reflected in dark canals, gentle evening breeze under a calm blue night, cheerful cozy bustling life, scenery, detailed background, dense river of market lanterns, glowing canal reflections, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`empty dark city, rain, daytime, snow, neon signs`

### 025 回馈予露蜜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, golden honeydew droplets hanging from leaf tips at dawn, poetic micro nature scenery, luminous translucent drops of sweet dew glittering at the tips of leaves in a lush and flowery forest, soft honey-colored glow inside the drops, tiny bees, birds and gentle forest creatures gathering around to sip, fresh cool morning light through green foliage, sweet moist air, delicate sweet abundance, scenery, detailed background, glowing honey-dew drops on leaves, soft backlit forest morning, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, winter snow, dry desert, city, night`

### 026 无风静海
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, utterly windless glassy harbor under a pale sky, poetic serene seascape, perfectly smooth mirror-like sea stretching to the horizon, no whitecaps and no ripples, completely still translucent water, drooping banners and slack ship sails on mastheads, moored ships reflected sharply on the water, quiet harbor between stone quays, pale gentle overcast-soft light, absolute silent calm, scenery, detailed background, mirror-flat sea surface, perfectly still moored ships, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`waves, storm, sailboats speeding, snow, city street`

### 027 冰封的通途
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, broad rivers and wetland frozen into mirror-smooth ice highways, poetic winter landscape scenery, wide frozen river, shallow sea inlet and marshland covered in thick crystal-clear ice, mirror-like surface glowing cool blue in the sun, heavy loaded sledges and pack animals crossing long straight ice tracks, snow-dusted banks with reeds and dark rocks, pale winter sky and far snowy hills, crisp deep cold stillness, scenery, detailed background, mirror ice surface with sled trails, frozen river winding between snowy banks, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`open water, green summer, rain, city, desert`

### 028 冰棱叮当当
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, hundreds of sparkling icicles hanging from snowy village eaves, poetic winter seasonal scenery, long clear icicles fringing rooftops, stone bridge arches, water wheel and window sills after melting daytime snow refreezing overnight, delicate crystal chains catching morning sunlight, tinkling and glinting softly, warm pale winter sun over a sleepy snow-covered town street, roofs edged with bright silver rims, crisp small winter joy, scenery, detailed background, dense icicle fringes on eaves, sparkling backlit ice chains, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`summer green, heavy snowstorm, rain, night, city neon`

### 029 饥兽巡边
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, hungry frost wolves and ice beasts prowling outside snowy village fences, dramatic high-fantasy winter scenery, pack of lean winter predators roaming a frozen forest edge and snow-covered slopes outside a timber village palisade, gaunt wraithlike ice beasts with pale icy breath moving between dark pines, deep claw tracks and trampled snow around the fence line, dozens of cold animal eyes glowing faintly in the dark forest beyond firelight, snow-laden hut roofs and a lonely lantern-lit gate, tense starving menace, scenery, detailed background, packs of gaunt frost beasts in snowy forest, low distant firelight against cold blue night, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`green summer forest, sunny warm day, city, fire`

### 030 大地冻裂之夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, wintry plain splitting open with deep frost cracks in the night, dramatic winter disaster scenery, dry bitter cold under a starry clear cold night sky with no snow, bare frozen earth cracking deeply in intersecting ravines glowing pale blue-grey, shattered stone walls and cracked ice sheets split open with dark crevasses, burst frozen water troughs and hoarfrost-coated brittle dead branches, cold pale moonlight over a broken white-and-black landscape, harsh deathly chill, scenery, detailed background, vast intersecting ground cracks, frozen shattered wells and brittle trees, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow drifts, summer green, rain, city street, fire`

### 031 港口封冻
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, entire harbor sealed by thick expanding sea ice, dramatic high-fantasy winter disaster scenery, dense grey-white sea ice crawling from the shore across the bay, frozen piers and breakwaters locked in jagged ice, trapped wooden ships gripped and tilted by expanding ice plates, frost-rimmed harbor buildings and frozen mast ropes, pale overcast cold light and snow-dusted roofs, everything sealed in a still frozen grip, scenery, detailed background, encroaching sea ice sheets with trapped ships, frozen harbor piers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`open flowing sea, summer sun, palm trees, rain, fire`

### 032 飘雪凝霜晚夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, giant luminous six-pointed frost flowers falling instead of snow at night, poetic high-fantasy winter scenery, crisp winter night snowstorm where drifting flakes have turned into large translucent ice-blue hexagonal frost blossoms with real crystalline weight, glowing in layers through snow-light and lantern glow, frost stalks and bare branches catching the huge intricate ice stars, deep indigo sky and snow-covered roofs below, shimmering delicate crystalline snowfall, magic quiet, scenery, detailed background, large ornate glowing snowflake crystals, dense floating frost blossoms, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, summer flowers, ordinary light snow, city, fire`

### 033 荧光海潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, glowing blue bioluminescent surf washing over a night beach, poetic fantasy coastal scenery, waves stirring up electric blue phosphorescent foam along dark wet sand, glowing specks trailing on curl and foam, leaping fish sparking points of light, the whole curved shoreline glittering like fallen star dust under dark sky, deep indigo water with glowing curling streaks, faint moonlit mist, dreamy quiet enchantment, scenery, detailed background, luminous blue surf lines, glowing plankton trails in waves, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daytime, red lava, snow, city, storm`

### 034 咸糖与盐
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, white coastal salt pans crystallizing under bright dry sun, poetic agricultural coastal scenery, shallow sea-water pans divided by low banks, bottom covered with thick brilliant white grain salt like fields of white sugar, rows of white salt piles stacked beside wooden walkways, bright sunlight sparkling on the salt crust, dark blue-green sea visible beyond the low embankment, clear dry sky and faint sea breeze, clean bright orderly abundance, scenery, detailed background, geometric white salt pans, sparkling white salt mounds, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, green forest, night, city`

### 035 晒药好日子
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sunlit courtyards crowded with trays of drying herbs and berries, poetic rural scenery, bright dry clear daylight pouring down on village rooftops, courtyard drying racks and woven bamboo trays filled with colorful drying herbs, sliced roots and bright berries, rows of glass jars and pressed bundles in neat lines, gentle wind carrying warm herbal fragrance, a quiet herb garden and clustered stone village houses, golden sun-dried abundance, scenery, detailed background, colorful drying herb trays, sunlit rustic courtyards, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, night, city buildings, industrial factory`

### 036 黄尘漫道
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dusty yellow haze hanging over an empty country road, poetic dry plains scenery, parched packed earth roads turned to loose thick dust by long dry weather, dry wind lifting long curtains of dusty yellow-brown clouds along the road, roadside bushes and milestone stones coated in grey dust, distant hills and trees fading into the yellow blur, harsh dry pale sunlight, hoarse hazy drought air, scenery, detailed background, rolling ground dust clouds over road, dust-coated roadside markers, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, green grass, snow, city, night`

### 037 枯水期
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, withered riverbeds and cracked dry fields under harsh heat, dramatic drought scenery, a shallow muddy stream winding through wide pale gullies of cracked clay and rounded stones, dead reeds and dry fallen leaves along the banks, dried-out water wells and empty irrigation channels, curled yellow grass across burning fields and hills, harsh heat haze and pale glaring sky, sick desert-like dryness, scenery, detailed background, dried cracked riverbed mud polygons, withered fields and empty wells, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`full river, rain, snow, green forest, night`

### 038 森林火灾
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, raging wildfire sweeping across dry hills and pine forest, dramatic high-fantasy fire scenery, roaring orange walls of flame consuming tinder-dry grass and brush, dense rolling smoke and flying embers rising toward a smoke-clogged glowing sky, silhouettes of black pines bursting into fire, a scorched slope and burning valley behind, searing orange-red light cutting through heavy grey-black smoke, terrible destructive heat, scenery, detailed background, towering wildfire wall, thick smoke and ember-filled sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, green lush forest, calm sea, city`

### 039 风沙吹开的古迹
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, wind stripping desert sand to reveal ancient sunken ruins, epic high-fantasy archaeology scenery, strong sand-bearing wind peeling vast sheets of desert sand away from buried ruins, half-exposed stepped temples, ancient broken columns and weathered stone walls emerging from behind sliding dunes, crumbling carved pediments still dusted in gold sand, long wind-carved streaks across the sand and rising dust clouds, warm dawn light across an ancient lost place, awe and mystery, scenery, detailed background, half-buried ancient ruins emerging from sand, streaming sand plumes over stone, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, jungle, modern city, night, rain`

### 040 温泉涌流
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, steaming mineral hot springs overflowing in a quiet valley bathhouse town, poetic relaxing fantasy scenery, milky white and pale cyan hot spring water bubbling gently in rock pools, dense warm white steam rising against cool air, snow dusted stone edges around the steaming pools, wooden bathhouse buildings and red lanterns glowing softly, lush green medicinal herbs thriving in the warm steam, calm warming comfort and gentle beauty, scenery, detailed background, thick steam rising from blue-white hot pools, snowy stone bath edges, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`cold dark desolate, dry desert, rain, summer beach, city`

### 041 大锤叮铃哐啷
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, lively forge district pouring copper-red smoke above bright furnaces, poetic high-fantasy craft scenery, tall stone chimneys venting thick rust-red hot smoke into a pale sky, rows of blazing forge hearths glowing orange along a street of smithies, metal sparks flying from heavy anvils and hammering silhouettes, glowing iron bars and layers of bright firelight painting stone walls warm orange, strong powerful ringing heat, proud craftsman vigor, scenery, detailed background, glowing forge fires and flying sparks, dense copper-red chimney smoke, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, night, quiet empty street, modern factory`

### 042 热浪滚滚
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, blistering heat waves shimmering over sun-baked town and fields, dramatic summer scenery, scorching clear sunlit day with visible distorted heat shimmer above dry roads and parched fields, sunburnt warm stone walls and cracked earth radiating stored heat, wilted dusty trees and faded dry grass, building facades and streets distorted into wavy mirage-like lines, air heavy and shimmering past all sense of refuge, oppressive sweltering oven heat, scenery, detailed background, heat haze distortion over rooftops and fields, cracked dry ground and blazing sun, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, night, cool blue colors, storm`

### 043 腐瘴云弥漫
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, drifting yellow-green and dark purple miasma clouds over swamp, dramatic high-fantasy ecological disaster scenery, sultry heavy heat over a steaming rainforest swamp, thick clotted clouds of sickly yellow-green and dark violet rot haze creeping low along the trees and water, bubbling dark marsh below with produced swirling vapor, bare roots and fungi slime shining wetly along the bank, blighted pale foliage along the forest edge, choking sour stench filling the air, scenery, detailed background, creeping poison mist walls over swamp, dense purple-green vapor over water, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`fresh snow, clear blue sky, green flower garden, city`

### 044 失效的磁场
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, disoriented flock of migrating birds circling under an odd pale sky, poetic magical sky scenery, vast clear rainless sky over quiet hills with dozens of migrating birds and pigeons circling aimlessly in confused spirals, some swooping to perch early on roofs and forest canopy, faint pale-blue wavy shimmer of unseen mana distortion bending the air, a compass needle lying askew next to a traveler pack on a stone wall, sense of lost direction, scenery, detailed background, circling confused bird flocks, faint bending light shimmer in sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night stars, rain, storm, city skyscrapers, fire`

### 045 动物的预兆
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, uneasy animals bolting and starting up across a nervous landscape, poetic high-fantasy fauna scenery, flocks of birds rising abruptly from treetops and scattered herds of deer and wild creatures fleeing across hillsides, horses and pack beasts plunging and rearing against reins, dogs stiff-legged watching the horizon with fur raised, thin unnatural ripples in the grass and trembling leaves, pale distorted light over the far ridge, collective animal alarm, scenery, detailed background, frightened bird flocks exploding into sky, rearing pack animals and fleeing deer, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`calm sleeping herd, city street, snow, rain`

### 046 昼夜倒错之日
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, astrological inversion where black midnight sky shines above a blazing sunlit land, epic high-fantasy celestial scenery, split-sky world where stars and three pale moons blaze inside a pitch-black zenith while the land below burns under broad white-gold noon sunlight, long shadows falling in unnatural inverted directions, patches of bright starry sky low over dark forests, luminous night flowers blooming at midday and glowing under both light and dark, breathless cosmic wrongness, scenery, detailed background, dark starry sky with blazing sun over lit landscape, contradictory shadows and light, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`ordinary sunset, simple night, rain, city neon`

### 047 亡灵出土
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, ancient bones clawing out of cursed battlefield soil, dark high-fantasy necromancy scenery, pale blue and sickly green cold mist soaking abandoned graveyards, battlefields and dead marshes, clusters of yellowed bones and monstrous skulls assembling and climbing out of churned mud, old rusted armor and mossy headstones half torn from their roots, countless shambling skeletal shapes dotting the hillsides, cold eerie light under a dead grey sky, uncanny creeping dread, scenery, detailed background, skeletal remains rising in cold glowing fog, dense grave-broken battle plain, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunny green field, fire, snow, city, rain`

### 048 符石微鸣
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, faint luminous runes and charm stones humming across a quiet town, poetic high-fantasy cityscape, street lantern posts and carved wall blessings glowing with fresh pale blue-white light, tiny bright magic-script strokes rising softly from stone charms and idly humming, hanging talibans, pendants and displayed enchanted objects sparkling along workshop windows, small pale sparkles drifting through the air like distant bells made visible, calm twilight streets of warm stone houses, gentle vibrating resonance, scenery, detailed background, softly glowing charm stones and rune light, fine shimmering magic particles over old streets, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark night, fire, snow, modern city, loud red neon`

### 049 我们为夜所绽
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, luminous night flowers opening across a moonlit forest meadow, poetic fantastical nature scenery, long beds of pale silver, light blue and moon-white glowing flowers unfolding petals under a starlit sky, soft light reflecting on moss and calm pools, pointed meadow grass and dreamy night haze over an enchanted river bend, faint gentle fragrance in the cool air, serene quiet nocturnal enchantment, scenery, detailed background, glowing pale-blue night blossoms, silvery moonlit meadow, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daylight sun, snow, autumn brown, city street`

### 050 回馈予芬芳
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, flower meadows glazed in translucent honey sheen under soft light, poetic nature scenery, thousands of open flower crowns coated in a thin gleaming transparent film of honey-like nectar, soft sugar-glaze highlights on every petal under sun or moon glow, small bees, butterflies and tiny glowing flower sprites hovering among the blossoms, gentle breeze carrying pale golden shimmer over a whole flower plain, rich sweet fragrance, soft dreamy light, scenery, detailed background, translucent honey-coated flower petals, sparkling flower-field glitter, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, desert, city, night`

### 051 萤火虫之夜
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, clouds of fireflies drifting above stream and reeds on a summer night, poetic nature scenery, countless tiny yellow-green fireflies rising among reeds, low grass and old willow trees, faint luminous moss glowing along the riverbank path, soft bright dots reflected in dark slow water, warm humid summer night air, fairy-like secret world of light, scenery, detailed background, dense drifting firefly bokeh, glowing riverbank reeds and moss, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, rain, daylight city, fire`

### 052 魔力失衡
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, fragments of rock and water floating weightlessly in a distorted sky, epic high-fantasy magic anomaly scenery, a landscape under pale stormy sky where pebbles, splinters, rocks and even whole patches of ground drift slowly upward, a sparkling floating globule of spilled water and inverted streams hanging in midair, frozen snowflakes or stalled rain drops suspended in thin air, distorted bending light and streaks of wind, tents and banners drifting slowly upward from a camp in the distance, gravity breaking down, scenery, detailed background, floating rocks and suspended water spheres, weightless debris over landscape, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`normal gravity landscape, snowstorm, city, fire, rain`

### 053 银叶潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, forest leaves glowing silver in waves across a dark night, poetic magical nature scenery, countless leaf veins lighting up in soft silver across the tree canopy, rolling with the wind like gentle silver tides, faint luminous mist hanging over moss paths and low ferns, deep indigo night sky seen through glinting branches, glow softly illuminating the forest floor, hush and shimmering breath, scenery, detailed background, silver glowing leaf veins in canopy waves, silver-lit moss paths, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`autumn red leaves, daytime, snow, city, fire`

### 054 妖精迷岚
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, thin pastel-colored mist floating around tree trunks and forest floor, poetic fairy-tale scenery, translucent pale pink and light blue mist curling close to the ground and tree bark, tiny dreamlike forest deer and tiny glowing flower sprites wandering through the quiet haze, fairy lights drifting in the soft fog, dappled shimmer and faint woodland fruits among roots, gentle honey-sweet scent in the air, playful enchanted secrecy, scenery, detailed background, delicate pastel mist at ground level, soft glowing woodland sprites, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`dark storm, snow, daylight city, rain, fire`

### 055 亮闪闪菌群
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, low clouds of glittering multicolored fungal spores pulsing in a dark forest, poetic eerie magical scenery, dense star-like clouds of flashing rainbow spores drifting above the forest floor, pearlescent glowing mushroom shelves climbing tree trunks, faintly pulsing colored powder haze over shadowy silhouettes of trees, heavy humid atmosphere with soft pink, violet and gold shimmer through the gloom, bizarre intoxicating forest beauty, scenery, detailed background, sparkling multicolored spore clouds, glowing fungal shelves in dark woods, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright daylight, snow, city, fire, clear blue sky`

### 056 海灯水母潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, drifting cyan and pale violet glowing jellyfish lights across a calm night sea, poetic fantastical seascape, miles of soft cyan-blue and lavender bioluminescence floating on a mirror-calm sea surface and thin low mist, translucent jellyfish lights pulsing like slow breathing lanterns, gentle warm glow reflected in the dark rippleless water, distant silhouettes of quiet cliffs and a small dock, tranquil dreamlike nocturnal ocean, scenery, detailed background, drifting luminous jellyfish lights on calm sea, soft reflections of glowing blue-violet orbs, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daylight, stormy waves, snow, city, fire`

### 057 微灵游火
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, tiny wandering spirit lights drifting across a dusk plain, poetic fantasy night scenery, strings of small floating light wisps in warm orange, pale gold and soft silver color shifting as they drift, hovering soundlessly past dead tree trunks, old stone markers and tall dry grass, faint glowing trails and soft halo over darkening violet horizon, quiet unhomed fireflies of the dusk, gentle haunting mystery, scenery, detailed background, scattered drifting spirit flames, soft glowing trails over plains at nightfall, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`rain, snow, city lights, bright daylight, fire`

### 058 冷火雾
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, thick cold grey dead-fog with pale ghost flames floating just above the ground, poetic eerie high-fantasy scenery, dense chilling low grey mist covering dark earth and dead trees, clusters of pale cold-blue and sickly green ghost lights hovering slowly, swaying luminescence in the fog, faint bare silhouettes of crooked trees and old fence posts, dead quiet frozen woodland in dim twilight, bone-chilling hostile beauty, scenery, detailed background, floating pale ghost lights in dense low fog, cold blue-green luminescence, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright warm fire, daylight, snow, city, rain`

### 059 归火石息
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, warm afterglow and faint glow resting on stone walls at sunset, poetic twilight scenery, quiet rock faces, low stone walls and sand ridges glowing with gentle stored warmth under a fading orange horizon, faint warm ember-like flecks flickering briefly in rock cracks, thin dust sliding from a dune ridge, calm deep evening stillness with subtle soft light, cozy final warm moment of the day, scenery, detailed background, warm twilight light on old stone walls, faint orange flickers in stone cracks, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright noon, snow, rain, storm, city`

### 060 大地骤醒
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, first raindrops landing on cracked dry earth with faint warm glow, poetic micro nature scenery, heavy drops splashing on parched cracked soil, tiny bubbles and pale warm brown shimmer just under the surface, thin steam rising from soil and dry grass, dark wet patches spreading across pale cracked ground, fresh strong scent of earth after long drought, first relief of rain, magic minute of renewal, scenery, detailed background, macro raindrop splashes on cracked earth, faint warm glow over wet soil, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`snow, heavy flood, night, city, fire`

### 061 曼德拉草大声唱！
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, swarm of mandrake root creatures running and singing wildly through a dark swamp, whimsical dark high-fantasy scenery, dozens of plump little mandrake men with forked root legs and wild green leaf hair sprinting along mossy forest paths and mudflats, dangling roots mid-run and mouths open in chaotic song, dark humid marsh trees and tangled roots behind them, scattered falling leaves and splashes of mud in their wake, strange eerie and comic chaos, scenery, detailed background, many scampering mandrake root creatures with leaf hair, dense damp root-filled swamp, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`sunny meadow, quiet empty forest, snow, city, plain root vegetables`

### 062 小动物打架
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, fluffy small animals tussling in a sunlit street corner, whimsical slice-of-life fantasy scenery, puffed-up cats and barking little dogs facing off beneath tavern steps and market stalls, squirrels squabbling over nuts on a low wall, sparrows flapping and pecking in midair, tufts of fur and feathers drifting through warm afternoon light, scattered crumbs and a bright cobblestone corner, lively comic neighborhood bustle, scenery, detailed background, dynamic tumbling cats dogs and squirrels, flying fur tufts in warm sunlight, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, rain, snow, human crowds, city skyscrapers`

### 063 猫咪的午夜会
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, quiet circle of cats gathered beneath moonlit statue at midnight, poetic whimsical fantasy scenery, numerous cats of many colors sitting upright in a neat circle on old stones around a small statue and ancient well, tails swaying in rhythm, heads lifted toward luminous silver-blue moonlight, quiet old town square with clock tower and tiled roofs, soft warm window lights behind them faint against cool silver night, mysterious secretive calm, scenery, detailed background, perfect circular gathering of cats under moonlight, old-town square at midnight, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`daytime, rain, snow, city neon, humans in foreground`

### 064 群星正位之时
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, impossible geometric formation of stars freezing the sky above the land, epic cosmic horror high-fantasy scenery, all wandering planets, distant stars and three moons bent into a rigid symmetrical arrangement around a pale dead-center star along a dark gap in the silver star-ring, entire sky turned into a terrifying perfect cold-white geometric lattice, viscous pale beams of starlight falling straight down to a frozen silent land, long unnatural twisted shadows below, absolute dead hush, immense abstract cosmic dread, scenery, detailed background, starry geometric alignment lattice, piercing pale radial light pillars, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`ordinary night sky, moon, warm sunrise, rain, city lights`

### 065 来和我换亮晶晶！
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, clever ravens displaying shiny trinkets at a sunny market square, whimsical high-fantasy street scenery, several large intelligent black ravens perched on fountain rails, wooden benches and signposts, little rows of polished gemstones, colored glass beads and old metal buttons laid out neatly before each bird, heads tilted and wings spread as if advertising their wares, bright warm daytime town square with banners and a bellowing fountain, sparkles on the tiny treasures, cunning lively charm, scenery, detailed background, ravens with rows of glittering trinkets, bright square fountain and sunlit cobblestones, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`night, storm, snow, dark alley, city skyscraper`

### 066 史莱姆雨
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, torrent of colorful slimes raining down from storm clouds, dramatic whimsical high-fantasy disaster scenery, thousands of gelatinous translucent slimes of many colors falling like pouring rain from heavy mana-saturated clouds, larger shifting blob masses merging midair, splashing gelatin covering streets, swallowing fences and dissolving garden paths, panic-like empty town streets being buried in layered glowing jelly, dark descending rain of viscous jelly masses with glistening highlights, overwhelming surreal catastrophe, scenery, detailed background, dense slime downpour over town, glossy piled-up gelatin pools swallowing rooftops, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`normal clear weather, snow, dry desert, fire, city skyscrapers`

### 067 月帷紫雾潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, vast violet mist tide rolling across a calm sea, poetic high-fantasy seascape, gigantic soft purple mist spheres and mist banks spreading endlessly over the calm sea surface, faint purple-silver glow drifting in damp air, horizon between sea and night sky softly dissolving into amethyst haze, ghostlike faint floating shapes half visible within the mist, delicate pale violet lighting and moonlit glints, mystical dreamy softness, scenery, detailed background, sprawling purple mist tide over still sea, glowing violet haze merging sea and sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`golden mist, green mist, storm waves, snow, city`

### 068 日冕金雾潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, brilliant golden mist tide expanding across the sea under bright sky, poetic high-fantasy seascape, luminous sun-gold harbor fog rolls out over open water in falling golden waves, golden mist spheres swelling into a glowing wall, even a dull clouded sky above tinted warm gold from below by the radiant haze, dark harbor lights and distant masts glowing softly within the haze, dazzling molten-gold palette, elevated power, radiant warm awe, scenery, detailed background, towering golden mist bodies swelling over sea, glowing gold reflection under mist wall, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`purple mist, green mist, dark night, snow, rain storm`

### 069 翠鳞绿雾潮
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, deep emerald-green mist tide spreading oily and bright across the sea, poetic high-fantasy seascape, massive jade-green vapor spheres swelling over open water into a glossy emerald sea mist, low cloud undersides stained cold green, faintly acidic shimmer in the air, dark green-tinged waves with eerie glowing reflections, distant dark coast and rocky islets, ominous mineral beauty, scenery, detailed background, huge emerald mist masses above dark sea, green-lit cloud undersides, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`golden mist, purple mist, clear blue sky, snow, city`

### 070 盲盒中大奖啦！
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dazzling magical light bursting from a freshly cracked crystal orb, poetic high-fantasy shop scenery, a glowing high-grade crystal sphere radiating brilliant prismatic magical light from inside an opened plain mist-crystal blind box, streams of colorful star sparks pouring out, surrounding trade-hall counters piled with other unopened boxes and appraising tools, glass display domes, hanging lamps and ornate wooden shelves bathed in rainbow flash, amber lamps and excited reflected sparkle on polished stone floor, sudden breathless fortune, scenery, detailed background, radiant burst of colored light from cracked crystal orb, merchant hall shelves of mystery boxes, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`open outdoors, snow, night, modern city, fire`

### 071 好赌的下场...
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dejected pawnshop street cluttered with worthless cracked blind-box shards, poetic high-fantasy city scenery, scattered grey rainy street corner outside a gambling house and pawnshop, piles of dull broken gem shells, crumpled tickets and empty metal tokens blowing along wet cobblestones, a shabby pawn counter window with a few family pocket watches and worn staves displayed under cold glass, faded awning dripping, dim grey-blue morning light, lonely rueful atmosphere of ruin and regret, scenery, detailed background, scattered worthless crystal husks and tickets, dim pawnshop window in damp street, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`bright cheerfulness, treasure sparkle, sunny park, snow, fire`

### 072 拐卖孩子
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, empty refuse left behind in a crowded market after a child vanished, dramatic high-fantasy street scenery, bustling crowded marketplace and dockside lane with dense market stalls and awnings, dark alley mouth behind with a hastily turned corner and an unattended covered cart, small dropped half of a baked pastry and a tiny worn shoe lying on the trampled cobbles in the foreground, afternoon light cutting across the scene, gut-wrenching tension and grief, sensory alertness, scenery, detailed background, small abandoned shoe and half biscuit on cobbles, shadowed market alley entrance beyond crowded stalls, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`cheerful festival, children playing, sunny meadow, snow, fire`

### 073 捕奴队出现
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, grim armored slaver wagons blocking a frontier road, dark high-fantasy frontier scenery, heavy iron-caged wagons rolling down a mud-rutted road between ragged pines and wattle fences, armored silhouettes carrying spiked nets and barbed iron collars, locked cage doors and thick chains swaying, black tattered sails and rough shields, low cold sun over bleak border wasteland, oppressive menacing atmosphere, scenery, detailed background, iron-barred wagons and chains along frontier road, grim armored silhouettes with nets and collars, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`festival, smiling crowd, bright city center, snow, fire`

### 074 人潮拥挤时
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, dense sea of people jammed along a long stone bridge and waterfront promenade, poetic high-fantasy cityscape, long broad stone-paved street packed shoulder to shoulder with crowds and jammed carriages, thick forest of market awnings, signs and hanging banners at the edges, congested harbor docks with goods piles and harbor cranes, warm afternoon sunlight on stone facades, wave after wave of dense movement and noise, bustling overwhelming crowds, scenery, detailed background, dense packed crowd mass filling long street, jammed carriages along busy harbor promenade, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`empty street, night, rain, snow, modern city`

### 075 书怎么咬人了！
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, mischievous living spellbooks chomping and scolding in an old library, whimsical fantasy scenery, rows of worn leather-bound manuscripts with tiny short legs standing on reading tables and shelves, covers snapping shut and little golden ink eyebrows frowning, a rolled scroll raised like a tiny teacher ruler, floating sparks of angry golden ink, tall sunlit bookshelves, dust in long warm light shafts, dusty rugs and reading stands, lively comic chaos, scenery, detailed background, living books with tiny legs and facial ink expressions, old library with tall shelves and sunlight shafts, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`modern library, rain, night, snow, fire`

### 076 一群锅的小角落
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, little round cauldrons gathered in a corner puffing colored vapor bubbles, whimsical alchemical workshop scenery, cluster of tiny round three-legged cauldrons of different colors and sizes huddled together in a cool shaded corridor corner by a stone stair and ventilation window, lids gently clinking, little brass valves puffing out puffs of pink, mint and amber vapor bubbles, glowing expression lines flickering on their bellies, workbenches and hanging herb bundles in the background, warm afternoon through window dust, endearing quirky calm, scenery, detailed background, family of tiny round living cauldrons in shaded corner, colored vapor bubbles floating from brass valves, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`large bubbling witch cauldron, snow, city street, night`

### 077 露台冰饮会
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, sunny terrace cafe tables set with iced drinks and chilled fruit, poetic high-fantasy summer town scenery, pale sunshades over a cobbled cafe terrace beside a sunlit lane, wooden tables and wicker chairs, tall glasses beaded with condensation filled with clear lemon water, iced fruit juice and iced coffee, silver spoons idly stirring ice cubes, small porcelain dish of cut fresh fruit and tart fruit jelly, sun-glowing awnings and potted flowers, a cooling refreshing summer noon calm, refreshing high-summer mood, scenery, detailed background, condensation-beaded iced glasses on terrace table, sunlit stone terrace with cafe parasols, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`winter snow, night, hot soup, rain, modern city`

### 078 壁炉红茶会
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, cozy hearthside tea table with hot tea and fresh pastries, poetic high-fantasy winter interior scenery, warm glowing stone hearth with leaping orange fire, misted window glass with frost corners, round cloth-draped table set with polished teapots, steaming black tea, hot cocoa and spiced cider, plate stacked with butter cookies, almond macaroons and cream biscuits, warm wood beams and shelves of jars, soft amber lamp light and faint steam drifting, intimate welcoming warmth, scenery, detailed background, fireplace glow and steaming tea set on cloth-covered table, frosted cafe window warm inside light, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`summer beach, snowstorm outside view, modern cafe, night city`

### 079 糖霜甜点会
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, three-tier silver pastry stand overflowing with cream cakes and fruit tarts, poetic high-fantasy afternoon-tea scenery, bright airy cafe table beside tall windows with lace curtains, three-tier silver pastry tower stacked with honey-glazed mille-feuille, cream puffs and glistening fresh fruit tarts, delicate porcelain cups and plates with spilled sugar dust, glasses of light sparkling drink, soft pastel floral decorations, warm afternoon sunbeams over the sugar-dusted table, gently festive sweet mood, scenery, detailed background, overflowing tiered dessert stand with sparkling sugar glaze, bright pastel cafe interior in warm afternoon light, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`savory meat meal, dark gloomy interior, night, snow, city street`

### 080 薄饼下午茶
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, quiet table with clear herbal tea and plain oat flatbreads, poetic minimal afternoon-tea scenery, calm cafe corner with simple wooden table, glass pot filled with pale golden chamomile tea and translucent elderflower tea, cup with no sugar and a plate of thinly baked rustic oat flatbreads, lightly toasted toast slices and a few small wild herb sprigs, soft muted linen napkin, delicate steam rising in thin threads, subdued gentle afternoon light, lightly austere, calm clear-minded mood, scenery, detailed background, clear glass teapot of herbal tea and thin oat flatbread plate, muted quiet cafe table in soft light, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`cream cake pile, garish sugar decorations, night, rain, snow`

### 081 不落辉光
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, radiant white-gold imperial capital shining over night plains, grand high-fantasy civilization scenery, vast peaceful twilight-darkened golden-green wheatfields and a long curving cobblestone merchant highway rolling toward the horizon under deepening sapphire nightfall, a monumental flat-topped plateau rising at the far center horizon crowned by the white-marble imperial capital Aethergard, soaring cloud-spanning platinum stone viaduct bridges, thousands of carved arcane runes and marble domes and luminous spire windows united into an immense serene sun-like halo of warm white-gold splendor above the sleeping plains, an undimmed daytime sanctuary suspended in the night, awe-inspiring imperial golden-age majesty, scenery, detailed background, grand horizon atmospheric perspective, glowing architectural halo crowning the distant plateau, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`gloomy ruined city, fire war destruction, close-up street crowd, modern glass skyscraper, cloudy sky, moonlight only, snow`

### 082 火线分天
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, unbroken line of frontier beacon fires splitting the arctic dusk sky, epic high-fantasy frontier scenery, vast frozen tundra plain stretching to an endless low lead-grey cloud bank, a colossal dark border wall with watchtower fortresses silhouetted along the northwest horizon, rows of beacon fires blazing to life along the wall crest and outpost towers, a thin straight horizon-long seam of fierce molten-gold firelight cutting between the grey frozen sky and ice sea, snow-scoured plains and sparse dead grass below, cold and solemn borderland grandeur, scenery, detailed background, distant black wall with glowing beacon fire line along horizon, golden light seam splitting grey dusk sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`giant wildfire, close-up fire, modern city, rain, green summer`

### 083 山行
- 正向：
`masterpiece, best quality, very aesthetic, absurdres, year 2025, no humans, mountain-sized colossal creature walking on the distant desert horizon, epic high-fantasy landscape scenery, vast bright cloudless plain of sand and grass stretching to a sparkling far horizon where a towering jagged bluish-brown silhouette rises like a mountain range, the outline visibly striding across the land and trailing banks of low dust, faint tiny city walls and tower shapes perched on its high back, shimmering clear air and immense sense of scale, majestic daunting wonder, scenery, detailed background, enormous walking mountain-like silhouette with distant citadels, huge flat plain under clear bright sky, cinematic lighting, crisp focus, 0.9::artist:mocha (cotton)::, 0.85::artist:rella::, 0.75::artist:liduke::, 0.7::artist:monokubo::`
- UC 追加：`close-up giant monster face, city street, night, rain, storm`
