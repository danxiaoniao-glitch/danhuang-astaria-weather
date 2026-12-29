// Extension styles live in the same document as the codex, not the script iframe.
function codexPagePresentation(def) {
  const tokens = {};
  for (const [key, raw] of Object.entries(def.themeTokens || {})) {
    if (!/^--(?:aw|theme)-[a-zA-Z0-9_-]+$/.test(key)) continue;
    const value = typeof raw === 'string' ? raw.trim() : Number.isFinite(raw) ? String(raw) : '';
    if (!value || /[;{}<>\\\x00-\x1f]|\/\*|(?:url|expression|image-set)\s*\(|!important/i.test(value)) continue;
    tokens[key] = value;
  }
  return {
    colorScheme: ['light', 'dark'].includes(def.colorScheme) ? def.colorScheme : undefined,
    themeTokens: Object.freeze(tokens),
    styleCss: typeof def.styleCss === 'string' ? def.styleCss.trim() : ''
  };
}

function createCodexPageStyles() {
  const mounted = new Map();
  function remove(id) {
    const node = mounted.get(id);
    if (!node) return;
    node.remove();
    mounted.delete(id);
  }
  function mount(page, doc) {
    if (!page.styleCss || !doc?.head || !doc.createElement) return;
    const previous = mounted.get(page.id);
    if (previous?.ownerDocument === doc && previous.parentNode === doc.head) return;
    remove(page.id);
    // Encode the escape delimiter too, so distinct ids never share a style node.
    const safeId = page.id.replace(/[^a-zA-Z0-9-]/gu, ch => `_${ch.codePointAt(0).toString(16)}_`);
    const node = doc.createElement('style');
    node.id = `__aw_codex_page_style_${safeId}__`;
    node.setAttribute('data-aw-codex-page-style', page.id);
    node.textContent = page.styleCss;
    doc.head.appendChild(node);
    mounted.set(page.id, node);
  }
  return { mount, remove };
}

// Restore just the overridden properties before host re-sampling. This also handles
// direct portal refreshes between renders and changes of the underlying host theme.
const codexPageOverrides = new WeakMap();
function syncCodexPageTheme(el, page, syncHost) {
  const prev = codexPageOverrides.get(el);
  const active = page === undefined ? prev?.page : page;
  const style = el.style;
  if (prev) {
    for (const [key, value, priority] of prev.saved) {
      if (value) style.setProperty(key, value, priority);
      else style.removeProperty?.(key);
    }
    codexPageOverrides.delete(el);
  }
  syncHost();
  if (!active) return;
  const entries = Object.entries(active.themeTokens || {});
  if (active.colorScheme) entries.push(['color-scheme', active.colorScheme]);
  if (!entries.length) return;
  const saved = entries.map(([key]) => [key, style.getPropertyValue?.(key), style.getPropertyPriority?.(key)]);
  codexPageOverrides.set(el, { page: active, saved });
  for (const [key, value] of entries) style.setProperty(key, value);
}

module.exports = { codexPagePresentation, createCodexPageStyles, syncCodexPageTheme };
