function createStudioPluginRegistry() {
  const plugins = new Map();

  function normalizeDefinition(definition) {
    if (!definition || typeof definition !== 'object') throw new TypeError('Studio plugin definition is required');
    const id = String(definition.id || '').trim();
    if (!id) throw new TypeError('Studio plugin id is required');
    const plugin = definition.plugin;
    if (!plugin || typeof plugin !== 'object') throw new TypeError(`Studio plugin "${id}" is missing its implementation`);
    if (typeof plugin.mountPane !== 'function') throw new TypeError(`Studio plugin "${id}" is missing mountPane()`);
    return Object.freeze({
      order: Number.isFinite(definition.order) ? definition.order : 50,
      tabVisible: definition.tabVisible !== false,
      capabilities: Object.freeze([...new Set(Array.isArray(definition.capabilities) ? definition.capabilities.filter(Boolean) : [])]),
      ...definition,
      id
    });
  }

  function disposePlugin(definition) {
    if (!definition || !definition.plugin) return;
    const fn = definition.plugin.dispose || definition.plugin.destroy || definition.dispose || definition.destroy;
    if (typeof fn === 'function') { try { fn.call(definition.plugin); } catch (e) { /* best-effort plugin cleanup */ } }
  }

  function registerPlugin(definition) {
    const normalized = normalizeDefinition(definition);
    const previous = plugins.get(normalized.id);
    if (previous && previous !== normalized) disposePlugin(previous);
    plugins.set(normalized.id, normalized);
    return () => {
      if (plugins.get(normalized.id) !== normalized) return false;
      disposePlugin(normalized);
      return plugins.delete(normalized.id);
    };
  }

  function unregisterPlugin(id) {
    const key = String(id || '');
    const definition = plugins.get(key);
    if (!definition) return false;
    disposePlugin(definition);
    return plugins.delete(key);
  }

  function getPlugin(id) {
    return plugins.get(String(id || '')) || null;
  }

  function list(options = {}) {
    const rows = Array.from(plugins.values());
    return rows
      .filter(row => options.tabVisible == null || row.tabVisible === Boolean(options.tabVisible))
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }

  function resolve(domainId, context = {}) {
    const id = String(domainId || '');
    const exact = getPlugin(id);
    if (exact) return exact;
    return list().find(definition => {
      if (typeof definition.matchesDomain !== 'function') return false;
      try { return Boolean(definition.matchesDomain(id, context)); } catch (e) { return false; }
    }) || null;
  }

  function clear() {
    for (const definition of plugins.values()) disposePlugin(definition);
    plugins.clear();
  }

  return Object.freeze({ registerPlugin, unregisterPlugin, getPlugin, list, resolve, clear });
}

module.exports = { createStudioPluginRegistry };
