function createMapPrefsBridge(c) {
  const ctx = c || {};

  function savePrefs() {
    if (typeof ctx.savePrefs === 'function') {
      ctx.savePrefs();
      return true;
    }
    return false;
  }

  function readPrefs() {
    try {
      const prefs = ctx.opts?.api?.store?.getPrefs?.();
      if (prefs && typeof prefs === 'object') return prefs;
    } catch (e) { /* ignore */ }
    return (ctx.UI && typeof ctx.UI === 'object') ? ctx.UI : {};
  }

  function writePrefKey(key, value) {
    if (!key) return false;
    if (ctx.UI && typeof ctx.UI === 'object') {
      ctx.UI[key] = value;
    }
    return savePrefs();
  }

  return {
    savePrefs,
    readPrefs,
    writePrefKey
  };
}

module.exports = {
  createMapPrefsBridge
};
