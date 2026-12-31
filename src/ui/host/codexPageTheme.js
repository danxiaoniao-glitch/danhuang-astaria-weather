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

// Worldbooks are data, not SDK definitions. Never spread a manifest into a page.
const codexManifestPalettes = {
  'obsidian-shadow': ['dark', '#181922', '#222432', '#f2edf9', '#c2bcd3', '#e1bb84', '#655974'],
  'arcane-slate': ['dark', '#152434', '#1d3044', '#eff6ff', '#b4c9df', '#8ed5e6', '#526e82'],
  'warm-folio': ['light', '#fff8e7', '#f5ead2', '#31271b', '#65533e', '#79521f', '#c9b287']
};

function codexManifestHex(value) {
  if (typeof value !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) return '';
  const hex = value.length < 6 ? value.slice(1).replace(/./g, ch => ch + ch) : value.slice(1);
  // Compare RGB bytes, including alpha-suffixed and mixed-case variants.
  return parseInt(hex.slice(0, 6), 16) === 0x8b3a2b ? '' : value;
}

function codexManifestLuminance(color) {
  const hex = color.length < 6 ? color.slice(1).replace(/./g, ch => ch + ch) : color.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function codexManifestPresentation(presentation) {
  const p = presentation || {};
  const vars = p.cssVars || {};
  const get = (...keys) => keys.map(k => Object.hasOwn(vars, k) && codexManifestHex(vars[k])).find(Boolean);
  const scheme = ['light', 'dark'].includes(p.colorScheme) ? p.colorScheme : undefined;
  const preset = typeof p.themePreset === 'string' && Object.hasOwn(codexManifestPalettes, p.themePreset)
    ? codexManifestPalettes[p.themePreset] : null;
  const bg = get('--aw-book-page-bg', '--theme-card-bg');
  const ink = get('--aw-book-ink', '--theme-text-primary');
  const deep = get('--aw-book-page-deep', '--theme-surface-muted');
  const muted = get('--aw-book-muted', '--theme-text-secondary');
  const brass = get('--aw-book-brass');
  const light = get('--aw-book-brass-light');
  const line = get('--aw-book-line', '--theme-card-border');
  if (!preset && !scheme && ![bg, ink, deep, muted, brass, light, line].some(Boolean)) return {};

  // Alpha is fine for decorative rules, not for a contrast pair over an unknown host.
  const opaque = c => !!c && (c.length === 4 || c.length === 7 || (c.length === 5 ? /f$/i : /ff$/i).test(c));
  const contrast = (x, y) => {
    const a = codexManifestLuminance(x), b = codexManifestLuminance(y);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  const dark = opaque(bg) ? codexManifestLuminance(bg) < 0.18 : opaque(ink) && codexManifestLuminance(ink) > 0.18;
  const mode = scheme || preset?.[0] || (dark ? 'dark' : 'light');
  const base = preset?.[0] === mode ? preset : codexManifestPalettes[mode === 'dark' ? 'obsidian-shadow' : 'warm-folio'];
  let paper = opaque(bg) ? bg : base[1];
  let text = opaque(ink) ? ink : base[3];
  if (contrast(paper, text) < 4.5 || (codexManifestLuminance(paper) < codexManifestLuminance(text)) !== (mode === 'dark')) {
    paper = base[1];
    text = base[3];
  }
  const inset = [deep, base[2], paper].find(c => opaque(c) && contrast(c, text) >= 4.5);
  const readable = (custom, fallback) => [custom, fallback, text].find(c =>
    opaque(c) && contrast(c, paper) >= 3 && contrast(c, inset) >= 3);
  const secondary = readable(muted, base[4]);
  const accent = readable(brass, base[5]);
  const border = line || base[6];
  const tokens = {
    '--aw-book-page-bg': paper, '--theme-card-bg': paper,
    '--aw-book-page-deep': inset, '--theme-surface-muted': inset,
    '--aw-book-ink': text, '--theme-text-primary': text,
    '--aw-book-muted': secondary, '--theme-text-secondary': secondary, '--theme-text-muted': secondary,
    '--aw-book-line': border, '--theme-card-border': border,
    '--aw-book-brass': accent, '--aw-book-brass-light': light || accent,
    '--theme-primary-bg': accent, '--theme-primary-text': contrast(accent, '#fff') >= 4.5 ? '#fff' : '#000'
  };
  return { colorScheme: mode, themeTokens: Object.freeze(tokens) };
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

module.exports = { codexManifestPresentation, codexPagePresentation, createCodexPageStyles, syncCodexPageTheme };
