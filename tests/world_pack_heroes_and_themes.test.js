const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseWorldExpansionTitle,
  DEFAULT_GLOBAL_HERO_HASH,
  DEFAULT_NATIVE_OPENING_HERO
} = require('../src/catalog/worldbookTitleCatalog');
const { inspectWorldbookCompatibility } = require('../src/versioning');
const { expandWorldbookPackRows } = require('../src/lorePack');
const { createDomainRegistry } = require('../src/domainRegistry');
const { readDomainManifests, createManifestDomain } = require('../src/authoringRegistry');
const { parseWorldPackHeroMap, readWorldPackRegistry } = require('../src/worldPackConfig');

test('parseWorldExpansionTitle supports 2-tier backward compatibility and 3-tier pack titles', () => {
  const twoTier = parseWorldExpansionTitle('[世界拓展-生物][霜牙狼]');
  assert.equal(twoTier.packLabel, null);
  assert.equal(twoTier.label, '生物');
  assert.equal(twoTier.domain, 'creature');
  assert.equal(twoTier.name, '霜牙狼');
  assert.equal(twoTier.metaKind, null);

  const threeTierBio = parseWorldExpansionTitle('[世界拓展-白砂教区-生物][红雾眷属]');
  assert.equal(threeTierBio.packLabel, '白砂教区');
  assert.equal(threeTierBio.label, '生物');
  assert.equal(threeTierBio.domain, 'creature');
  assert.equal(threeTierBio.name, '红雾眷属');
  assert.equal(threeTierBio.isDisplayOnly, false);

  const heroRow = parseWorldExpansionTitle('[世界拓展-白砂教区-扉页]');
  assert.equal(heroRow.packLabel, '白砂教区');
  assert.equal(heroRow.metaKind, 'hero');

  const themeRow = parseWorldExpansionTitle('[世界拓展-深渊美化包-主题]');
  assert.equal(themeRow.packLabel, '深渊美化包');
  assert.equal(themeRow.metaKind, 'theme');

  const pureDisplay = parseWorldExpansionTitle('[世界拓展-世界-地理][诺斯加德王都]');
  assert.equal(pureDisplay.packLabel, '世界');
  assert.equal(pureDisplay.label, '地理');
  assert.equal(pureDisplay.domain, null);
  assert.equal(pureDisplay.isDisplayOnly, true);
});

test('inspectWorldbookCompatibility exempts hero, theme, and 3-tier pure display entries from lore conflict checks', () => {
  const rows = [
    {
      uid: 1,
      world: '主世界书',
      comment: '[DLC][天气][世界天象总览] v2.2.6',
      key: ['世界脚本托管中'],
      content: '版本: 2.2.6'
    },
    {
      uid: 10,
      world: '主世界书',
      comment: '[DLC][天气][晴空]',
      key: ['世界脚本托管中'],
      content: '晴空:\n  天气基底: 晴'
    },
    {
      uid: 2,
      world: '白砂扩展包',
      comment: '[世界拓展-白砂教区-扉页]',
      key: ['世界脚本托管中'],
      disable: true,
      content: '<%#\n生物: 魔堕狂潮下的异化眷属\n  扉页样式: 中\n%>'
    },
    {
      uid: 3,
      world: '白砂扩展包',
      comment: '[世界拓展-白砂教区-主题]',
      key: ['世界脚本托管中'],
      disable: true,
      content: '<%#\n主题预设: 暗红深渊\n%>'
    },
    {
      uid: 4,
      world: '原卡地理扩展',
      comment: '[世界拓展-世界-地理][诺斯加德王都]',
      key: ['世界脚本托管中'],
      disable: true,
      content: '<%#\n分类: 北境\n地理风貌: 寒渊白银之城。\n%>'
    },
    {
      uid: 5,
      world: '白砂扩展包',
      comment: '[世界拓展-白砂教区-势力][红雾教廷] v0.10.0',
      key: ['世界脚本托管中'],
      disable: false,
      content: '// @version v0.10.0\n<%#\n分类: 教廷\n简介: 白砂飞地枢机院。\n%>'
    }
  ];
  const meta = inspectWorldbookCompatibility(rows);
  assert.equal(meta.status, 'matched');
  assert.equal(meta.anomalies.length, 0);
  assert.equal(meta.loreCount, 1);
  assert.equal(meta.enabledLoreCount, 1);
});

test('parseWorldPackHeroMap parses dual-state inline prose + indented properties + multi-stage opening hash', () => {
  const nativeContent = `<%#
开屏:
  扉页样式: 大
  第一幕: 项目创作者
    蛋黄鸟派 · 鼠鼠剧终
    小字: 喜欢《阿斯塔利亚 · 世界》的话，记得去帖子和创意工坊点个心哦
  第二幕: 致谢帮助者
    宇宙设定支持：fiona
    魔兽系统支持：hkg3
    图鉴立绘提供：大白兔泡芙

生物: 魔力潮汐重塑了荒野血脉——本次大更新新增 200+ 种生态演化记录与亚种档案。
  扉页样式: 大
  副标题: 第二卷 · 万物争渡

植物: 从冻土微光苔到火山灰烬蕨，每一株草木都铭刻着产地的四时风霜。
  扉页样式: 小
%>`;
  const parsed = parseWorldPackHeroMap(nativeContent);
  assert.equal(parsed.heroes.opening.tier, 'large');
  assert.equal(parsed.heroes.opening.stages.length, 2);
  assert.equal(parsed.heroes.opening.stages[1].detail, '宇宙设定支持：fiona\n魔兽系统支持：hkg3\n图鉴立绘提供：大白兔泡芙');
  assert.equal(parsed.heroes.opening.hash, DEFAULT_GLOBAL_HERO_HASH);
  assert.equal(DEFAULT_NATIVE_OPENING_HERO.hash, DEFAULT_GLOBAL_HERO_HASH);

  assert.equal(parsed.heroes.creature.tier, 'large');
  assert.equal(parsed.heroes.creature.subtitle, '第二卷 · 万物争渡');
  assert.match(parsed.heroes.creature.detail, /200\+ 种生态演化记录/);
  assert.equal(parsed.heroes['creature:plant'].tier, 'small');
});

test('readWorldPackRegistry groups multi-book White Sand extensions, preserves multi-image arrays, and synthesizes pure display pages', () => {
  const rows = [
    {
      uid: 1,
      _world: '阿斯塔利亚主书',
      comment: '[DLC][天气][世界天象总览] v2.2.6',
      content: '版本: 2.2.6'
    },
    {
      uid: 2,
      _world: '[DLC][扩展][魔女复仇之夜]v0.10_原生配图',
      disable: true,
      comment: '[世界拓展-白砂教区-扉页]',
      content: `<%#
包ID: white_sand
包简介: 魔女复仇之夜 · 白砂自治教区飞地扩展
关联世界书: [DLC][扩展][白砂教区奇物目录]v0.10, [DLC][扩展][白砂教区势力名册]v0.10
主题预设: 暗红深渊

开屏: 圣座历七百四十年，白砂飞地的晚钟在红雾中再度敲响。
  副标题: 魔女复仇之夜 · 卷一
  扉页样式: 中

白砂奇物: 教区秘库封存的禁忌圣遗物。
  扉页样式: 小
%>`
    },
    {
      uid: 3,
      _world: '[DLC][扩展][魔女复仇之夜]v0.10_原生配图',
      comment: '[DLC][魔物][白砂魔狼]',
      content: '生物分类: 异种\n生命层级: 2'
    },
    {
      uid: 4,
      _world: '[DLC][扩展][白砂教区奇物目录]v0.10_原生配图',
      disable: true,
      comment: '[DLC][图鉴定义][白砂奇物]',
      content: `<%# astaria-domain-manifest:v1
id: custom_ws_devices
label: 白砂奇物
entryPrefix: "[世界拓展-白砂奇物]"
mode: codex_only
fields:
  - key: 分类
    label: 分类
    type: text
    slot: pill
    visibility: public
  - key: 图鉴配图
    label: 配图
    type: text
    slot: illustration
    visibility: public
  - key: 描述
    label: 描述
    type: textarea
    slot: section
    visibility: public
%>`
    },
    {
      uid: 5,
      _world: '[DLC][扩展][白砂教区奇物目录]v0.10_原生配图',
      comment: '[世界拓展-白砂奇物][绯红圣匣]',
      content: `分类: 圣遗物
图鉴配图:
  - 正面: https://img.example.com/box1.png | 匣身铭刻着旧日圣徽
  - 展开: https://img.example.com/box2.png | 内衬暗红丝绒
描述: 封存教区誓约的秘银圣匣。`
    },
    {
      uid: 6,
      _world: '阿斯塔利亚主书',
      disable: true,
      comment: '[世界拓展-世界-地理总集]',
      content: `<%#
=== [世界拓展-世界-地理][诺斯加德王都] ===
所属大区: 北境王庭
副标题: 白银与凛冬铸就的王城
风景配图: https://img.example.com/city1.png | 寒渊峡湾远眺
地理风貌: 耸立于寒渊之畔的古老都城。
暗层: 王城地下封印着旧纪元龙骨回廊。

=== [世界拓展-世界-地理][禁断灰塔] ===
默认遮罩: 是
所属大区: 北境王庭
地理风貌: 外人罕至的秘仪高塔。
%>`
    }
  ];

  const warnings = [];
  const explicitDefs = readDomainManifests(rows, warnings);
  assert.equal(warnings.length, 0);
  const { registry, virtualManifests } = readWorldPackRegistry(rows, explicitDefs);

  const wsPack = registry.packs.find(p => p.id === 'white_sand');
  assert.ok(wsPack);
  assert.equal(wsPack.label, '白砂教区');
  assert.ok(wsPack.builtinDomains.includes('creature'));
  assert.ok(wsPack.customDomainIds.includes('custom_ws_devices'));
  assert.equal(wsPack.heroes.custom_ws_devices.tier, 'small');
  assert.equal(wsPack.theme.preset, '暗红深渊');
  assert.equal(registry.worldToPackId['[DLC][扩展][白砂教区奇物目录]v0.10_原生配图'], 'white_sand');

  const wsDomain = createManifestDomain(explicitDefs.get('custom_ws_devices'));
  const wsEntries = wsDomain.worldbook.parseEntries(rows);
  assert.equal(wsEntries.length, 1);
  assert.equal(wsEntries[0].imageMap['图鉴配图'].length, 2);
  assert.equal(wsEntries[0].imageMap['图鉴配图'][0].title, '正面');
  assert.equal(wsEntries[0].imageMap['图鉴配图'][1].description, '内衬暗红丝绒');

  assert.equal(virtualManifests.length, 1);
  const geoSpec = virtualManifests[0];
  assert.equal(geoSpec.label, '地理');
  assert.equal(geoSpec.mode, 'codex_only');
  assert.equal(geoSpec.codexView.hideWhenLocked, false);
  const geoDomain = createManifestDomain(geoSpec);
  const geoEntries = geoDomain.worldbook.parseEntries(rows);
  assert.equal(geoEntries.length, 2);
  assert.equal(geoEntries[0].name, '诺斯加德王都');
  assert.equal(Boolean(geoEntries[0].defaultMasked), false);
  assert.equal(geoEntries[1].name, '禁断灰塔');
  assert.equal(geoEntries[1].defaultMasked, true);

  // Regression: loreScanner pre-expands via expandWorldbookPackRows before syncManifests
  const scannerExpanded = expandWorldbookPackRows(rows);
  const postScanPack = readWorldPackRegistry(scannerExpanded, readDomainManifests(scannerExpanded, []));
  assert.equal(postScanPack.virtualManifests.length, 1);
  const domReg = createDomainRegistry();
  domReg.ingest(scannerExpanded, {}, { upsert: [createManifestDomain(postScanPack.virtualManifests[0])] });
  const postScanGeoEntries = domReg.getCatalog(postScanPack.virtualManifests[0].id).all;
  assert.equal(postScanGeoEntries.length, 2);
  assert.equal(postScanGeoEntries[1].defaultMasked, true);
});
