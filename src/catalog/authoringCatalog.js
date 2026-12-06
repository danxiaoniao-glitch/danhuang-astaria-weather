// Authoring catalog defaults and extension slots.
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
module.exports = { registerCatalogFieldSlot, listCatalogFieldSlots, clearCatalogFieldSlots };
