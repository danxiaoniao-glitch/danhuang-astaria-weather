// Authoring catalog defaults and extension slots.
const { GEO_BIOME_LABELS } = require('./geoCatalog');
const { CELESTIAL_SIGNAL_LABELS, WEATHER_TIER_LABELS } = require('./domainSignalCatalog');
const catalogAuthoringOptions = rows => Object.freeze(rows.map(Object.freeze));
const WEATHER_AUTHORING_MICROTAGS = catalogAuthoringOptions([['forge','锻造'],['battlefield',GEO_BIOME_LABELS.battlefield],['coast',GEO_BIOME_LABELS.coast],['mountain',GEO_BIOME_LABELS.alpine],['forest',GEO_BIOME_LABELS.forest],['swamp',GEO_BIOME_LABELS.swamp],['citySquare','城邦广场']]);
const WEATHER_AUTHORING_CELESTIAL_OPTIONS = catalogAuthoringOptions([['blueMoon.manaTide',CELESTIAL_SIGNAL_LABELS.manaTide],['blueMoon.manaEbb',CELESTIAL_SIGNAL_LABELS.manaEbb],['silverMoon.bowAndWingsWindow','银月弓翼'],['ringVisible',CELESTIAL_SIGNAL_LABELS.ringVisible],['skyClockWindow','星钟归中'],['cometPeak','天帷大彗最盛'],['cometDaylight','大彗白昼可见'],['meteorPeak','流星雨极盛']]);
const WEATHER_AUTHORING_ICON_OPTIONS = catalogAuthoringOptions([['auto','自动推演'],['sun','晴日'],['moon','晴夜'],['partly','间晴'],['cloudy','阴云'],['celestial',WEATHER_TIER_LABELS.celestial],['rain','降雨'],['thunder','雷暴'],['snow','冰雪'],['wind','风系'],['fog','雾岚'],['sand_heat','沙暴'],['magic',WEATHER_TIER_LABELS.mana],['grace',WEATHER_TIER_LABELS.grace],['sovereign',WEATHER_TIER_LABELS.sovereign],['disaster',WEATHER_TIER_LABELS.disaster]]);
const RESOURCE_AUTHORING_REFRESH_OPTIONS = catalogAuthoringOptions([['','默认按需伴生'],['仅图鉴','仅图鉴']]);
const AUTHORING_ALL_REGIONS_LABEL = '全大陆';
const catalogAuthFieldSlots = new Map([['celestial', new Map()], ['ecology', new Map()]]);
function catalogAuthClone(value) {
  if (Array.isArray(value)) return value.map(catalogAuthClone);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, catalogAuthClone(item)]));
  return value;
}
function catalogAuthFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(catalogAuthFreeze); Object.freeze(value); }
  return value;
}
function catalogAuthValidateGroup(slotGroup) {
  if (!catalogAuthFieldSlots.has(slotGroup)) throw new TypeError(`Unknown catalog field slot group: ${slotGroup}`);
  return slotGroup;
}
function registerCatalogFieldSlot(slotGroup, spec) {
  catalogAuthValidateGroup(slotGroup);
  if (!spec || typeof spec !== 'object' || typeof spec.key !== 'string' || !spec.key.trim()) throw new TypeError('Catalog field spec requires key');
  if (!['text', 'textarea', 'select', 'number', 'tags'].includes(spec.type)) throw new TypeError('Unsupported catalog field type');
  const dto = catalogAuthFreeze(catalogAuthClone({ ...spec, key: spec.key.trim(), label: String(spec.label ?? spec.key).trim() }));
  catalogAuthFieldSlots.get(slotGroup).set(dto.key, dto);
  return dto;
}
function listCatalogFieldSlots(slotGroup) {
  catalogAuthValidateGroup(slotGroup);
  return catalogAuthFreeze([...catalogAuthFieldSlots.get(slotGroup).values()].map(catalogAuthClone));
}
function clearCatalogFieldSlots(slotGroup) {
  catalogAuthValidateGroup(slotGroup);
  catalogAuthFieldSlots.get(slotGroup).clear();
  return [];
}
const COVENANT_CLAUSES = Object.freeze([
  Object.freeze({ title: '尊重原著与双创作者署名', desc: '尊重【命定之诗与黄昏之歌】与【阿斯塔利亚·世界】联合创作者「蛋黄鸟派」与「鼠鼠剧终」的设定与架构心血；公开分享二创世界书、扩展条目或自建地标时，清晰并列保留原作者出处与二创衍生说明。' }),
  Object.freeze({ title: '恪守纯粹同人创作与热爱初心', desc: '本工作台仅用于人工灵感书写、世界观共创与同好交流，绝不用于恶意拆包洗稿、冒名套壳或任何形式的商业倒卖牟利。' }),
  Object.freeze({ title: '遵循世界准则与框架共容', desc: '新设天象、现象、生物与风物仅用于丰富阿斯塔利亚的生态风貌与旅途叙事（遵守图鉴与生态约定），不借扩展条目擅改核心数值协议、或强行锁死角色命运与游玩自由。' }),
  Object.freeze({ title: '共护创作者边界与社区温度', desc: '尊重每位作者笔下的角色、审美边界与设定初衷，拒绝违背作者意愿的恶意猎奇消费，以善意和敬意共同守护同人创作者的舞台。' })
]);
const AUTHOR_DEDICATION = Object.freeze({ line1: '你已经可以在我们的世界留下足迹，这里是你的第一个舞台。', line2: '请带着爱去创作吧。', author: '蛋黄鸟派 & 鼠鼠剧终' });
const COVENANT_AUTHOR_TIP = 'Tip：要是让我发现任何侮辱或未授权盗用、商用类似事件，本《阿斯塔利亚 · 世界》相关内容及后续更新将不再更新，并视严重情况直接删除所有内容跑路。请为你的游玩体验以及他人还有创作者着想，需要授权请来问我。';
module.exports = { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots, WEATHER_AUTHORING_MICROTAGS, WEATHER_AUTHORING_CELESTIAL_OPTIONS, WEATHER_AUTHORING_ICON_OPTIONS, RESOURCE_AUTHORING_REFRESH_OPTIONS, AUTHORING_ALL_REGIONS_LABEL, COVENANT_CLAUSES, AUTHOR_DEDICATION, COVENANT_AUTHOR_TIP };
