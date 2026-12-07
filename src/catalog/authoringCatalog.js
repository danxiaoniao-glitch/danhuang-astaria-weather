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
module.exports = { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots, WEATHER_AUTHORING_MICROTAGS, WEATHER_AUTHORING_CELESTIAL_OPTIONS, WEATHER_AUTHORING_ICON_OPTIONS, RESOURCE_AUTHORING_REFRESH_OPTIONS, AUTHORING_ALL_REGIONS_LABEL };
