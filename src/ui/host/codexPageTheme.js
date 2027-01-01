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
// Tuple: [mode, paper, inset, ink, muted, accent, border, activeBg, activeInk, jacketHi, jacketLo]
const codexManifestPalettes = {
  'warm-folio': ['light', '#fff8e7', '#f5ead2', '#31271b', '#65533e', '#79521f', '#c9b287', '#79521f', '#fffaf0', '#2d241d', '#1f1914'],
  'abyss-crimson': ['dark', '#130a0d', '#1d1015', '#f7edf0', '#c9aeb6', '#e85d75', '#e11d4838', '#9f1239', '#fff5f7', '#16090d', '#0b0406'],
  'obsidian-shadow': ['dark', '#181922', '#222432', '#f2edf9', '#c2bcd3', '#e1bb84', '#655974', '#e1bb84', '#000', '#1c1d28', '#11121a'],
  'arcane-slate': ['dark', '#152434', '#1d3044', '#eff6ff', '#b4c9df', '#8ed5e6', '#526e82', '#1e4e68', '#f0f9ff', '#162636', '#0e1924'],
  'cathedral-ivory': ['light', '#fbfaf6', '#f1ede2', '#23201a', '#5f5748', '#8a6822', '#d4c9af', '#785819', '#fffdf7', '#2b261e', '#1d1913'],
  'verdant-grimoire': ['dark', '#111c17', '#182720', '#ebf5ef', '#adc7b8', '#7cc49e', '#3c5e4d', '#1f5c42', '#f2fbf6', '#13201a', '#0b130f'],
  'ash-chronicle': ['dark', '#1d1f21', '#26292c', '#f1f3f5', '#b8bec4', '#d49566', '#545a60', '#7c3f1d', '#fff8f3', '#1f2124', '#131517']
};

const codexPresetAliasMap = Object.freeze({
  默认羊皮: 'warm-folio', 羊皮书卷: 'warm-folio', 'warm-folio': 'warm-folio',
  暗红深渊: 'abyss-crimson', 绯红深渊: 'abyss-crimson', 'abyss-crimson': 'abyss-crimson',
  黑曜暗影: 'obsidian-shadow', 'obsidian-shadow': 'obsidian-shadow',
  奥术青灰: 'arcane-slate', 'arcane-slate': 'arcane-slate',
  圣堂白金: 'cathedral-ivory', 'cathedral-ivory': 'cathedral-ivory',
  森罗秘林: 'verdant-grimoire', 'verdant-grimoire': 'verdant-grimoire',
  旧日灰雾: 'ash-chronicle', 'ash-chronicle': 'ash-chronicle'
});

const CODEX_SKIN_PRESET_LIST = Object.freeze([
  Object.freeze({ id: 'abyss-crimson', label: '暗红深渊', paper: '#130a0d', accent: '#9f1239' }),
  Object.freeze({ id: 'obsidian-shadow', label: '黑曜暗影', paper: '#181922', accent: '#e1bb84' }),
  Object.freeze({ id: 'arcane-slate', label: '奥术青灰', paper: '#152434', accent: '#8ed5e6' }),
  Object.freeze({ id: 'cathedral-ivory', label: '圣堂白金', paper: '#fbfaf6', accent: '#8a6822' }),
  Object.freeze({ id: 'verdant-grimoire', label: '森罗秘林', paper: '#111c17', accent: '#7cc49e' }),
  Object.freeze({ id: 'ash-chronicle', label: '旧日灰雾', paper: '#1d1f21', accent: '#d49566' }),
  Object.freeze({ id: 'warm-folio', label: '默认羊皮', paper: '#fff8e7', accent: '#79521f' })
]);

function codexResolvePresetKey(raw) {
  const k = typeof raw === 'string' ? raw.trim() : '';
  if (!k) return '';
  if (Object.hasOwn(codexPresetAliasMap, k)) return codexPresetAliasMap[k];
  const lower = k.toLowerCase();
  return Object.hasOwn(codexPresetAliasMap, lower) ? codexPresetAliasMap[lower] : '';
}

function codexManifestHex(value) {
  if (typeof value !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value.trim())) return '';
  const clean = value.trim();
  const hex = clean.length < 6 ? clean.slice(1).replace(/./g, ch => ch + ch) : clean.slice(1);
  // Compare RGB bytes, including alpha-suffixed and mixed-case variants.
  return parseInt(hex.slice(0, 6), 16) === 0x8b3a2b ? '' : clean;
}

function codexManifestLuminance(color) {
  const hex = color.length < 6 ? color.slice(1).replace(/./g, ch => ch + ch) : color.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function codexNormalizeColorScheme(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'light' || v === '浅色' || v === '亮色') return 'light';
  if (v === 'dark' || v === '深色' || v === '暗色') return 'dark';
  return undefined;
}

function codexNormalizeRadiusScale(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : Number.isFinite(raw) ? String(raw) : '';
  if (v === '锐利' || v === 'sharp' || v === '0.5') return '0.5';
  if (v === '标准' || v === 'standard' || v === '1') return '1';
  if (v === '圆润' || v === 'round' || v === '1.25') return '1.25';
  return '';
}

function codexNormalizeSpineOpacity(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  const n = Number(raw);
  if (!Number.isFinite(n)) return '';
  return String(Math.max(0, Math.min(0.9, Number(n.toFixed(2)))));
}

function codexManifestWatermarkSrc(input) {
  const raw = typeof input === 'string' ? input : (input?.watermarkUrl || input?.底纹图 || '');
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(s)
      || /[\s\p{Cc}\p{Cf}\\<>"']|%(?:0[\da-f]|1[\da-f]|20|7f)/iu.test(s)) return '';
  try {
    const u = new URL(s);
    return u.hostname && !u.username && !u.password && u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function codexMixHexTowardDark(hexColor, ratio = 0.35) {
  const hex = hexColor.length < 6 ? hexColor.slice(1).replace(/./g, ch => ch + ch) : hexColor.slice(1);
  const parts = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16);
    const mixed = Math.max(0, Math.min(255, Math.round(c * (1 - ratio) + 8 * ratio)));
    return mixed.toString(16).padStart(2, '0');
  });
  const candidate = `#${parts.join('')}`;
  return codexManifestHex(candidate) || '#1a1512';
}

function codexManifestPresentation(presentation) {
  const p = presentation || {};
  const vars = p.cssVars || {};
  const get = (...keys) => keys.map(k => Object.hasOwn(vars, k) && codexManifestHex(vars[k])).find(Boolean);
  const scheme = codexNormalizeColorScheme(p.colorScheme ?? p.mode);
  const presetKey = codexResolvePresetKey(p.themePreset ?? p.preset);
  const preset = presetKey ? codexManifestPalettes[presetKey] : null;
  const bg = codexManifestHex(p.paper) || get('--aw-book-page-bg', '--theme-card-bg');
  const ink = codexManifestHex(p.ink) || get('--aw-book-ink', '--theme-text-primary');
  const deep = codexManifestHex(p.inset) || get('--aw-book-page-deep', '--theme-surface-muted');
  const muted = codexManifestHex(p.muted) || get('--aw-book-muted', '--theme-text-secondary');
  const brass = codexManifestHex(p.accent) || get('--aw-book-brass');
  const light = codexManifestHex(p.accentLight) || get('--aw-book-brass-light');
  const rawActiveBg = codexManifestHex(p.activeBg) || get('--aw-book-active-bg', '--theme-primary-bg');
  const rawActiveInk = codexManifestHex(p.activeInk) || get('--theme-primary-text');
  const rawJacketSolid = codexManifestHex(p.jacketSolid) || get('--aw-book-jacket-solid');
  const rawJacketLo = codexManifestHex(p.jacket) || get('--aw-book-jacket');
  const line = codexManifestHex(p.border) || get('--aw-book-line', '--theme-card-border');
  const radiusScale = codexNormalizeRadiusScale(p.radiusScale ?? vars['--aw-book-radius-scale']);
  const spineOpacity = codexNormalizeSpineOpacity(p.spineOpacity ?? vars['--aw-book-spine-opacity']);

  if (!preset && !scheme && ![bg, ink, deep, muted, brass, light, rawActiveBg, rawJacketSolid, line, radiusScale, spineOpacity].some(Boolean)) {
    return {};
  }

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

  // Decouple text accent (`--aw-book-brass`) from active capsule background (`--aw-book-active-bg`)
  const defaultActiveBg = (preset && preset[0] === mode && preset[7]) ? preset[7] : accent;
  const activeBg = (opaque(rawActiveBg) && contrast(rawActiveBg, paper) >= 1.6)
    ? rawActiveBg
    : (opaque(defaultActiveBg) && contrast(defaultActiveBg, paper) >= 1.6 ? defaultActiveBg : accent);
  const presetActiveInk = (preset && preset[0] === mode && preset[8]) ? preset[8] : '';
  const activeInk = [rawActiveInk, presetActiveInk].find(c => opaque(c) && contrast(activeBg, c) >= 4.5)
    || (contrast(activeBg, '#fff') >= 4.5 ? '#fff' : '#000');

  const jacketHi = opaque(rawJacketSolid) ? rawJacketSolid
    : (bg || deep ? codexMixHexTowardDark(inset, mode === 'dark' ? 0.32 : 0.78) : (base[9] || '#2d241d'));
  const jacketLo = opaque(rawJacketLo) ? rawJacketLo : codexMixHexTowardDark(jacketHi, 0.38);

  const tokens = {
    '--aw-book-page-bg': paper, '--theme-card-bg': paper,
    '--aw-book-page-deep': inset, '--theme-surface-muted': inset,
    '--aw-book-jacket-solid': jacketHi,
    '--aw-book-jacket': `linear-gradient(145deg, ${jacketHi}, ${jacketLo})`,
    '--aw-book-ink': text, '--theme-text-primary': text,
    '--aw-book-muted': secondary, '--theme-text-secondary': secondary, '--theme-text-muted': secondary,
    '--aw-book-line': border, '--theme-card-border': border,
    '--aw-book-brass': accent, '--aw-book-brass-light': (opaque(light) ? light : accent),
    '--aw-book-active-bg': activeBg, '--aw-book-active-border': activeBg,
    '--theme-primary-bg': activeBg, '--theme-primary-text': activeInk,
    ...(radiusScale ? { '--aw-book-radius-scale': radiusScale } : {}),
    ...(spineOpacity ? { '--aw-book-spine-opacity': spineOpacity } : {})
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
function syncCodexPageTheme(el, page, syncHost, skinSig) {
  const prev = codexPageOverrides.get(el);
  if (page !== undefined && skinSig && el._awAppliedSkinSig === skinSig) {
    const prevActive = prev?.page || null;
    const nextActive = (page && (Object.keys(page.themeTokens || {}).length || page.colorScheme)) ? page : null;
    if (prevActive === nextActive) return;
  }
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
  if (!active) {
    el._awAppliedSkinSig = skinSig || '';
    return;
  }
  const entries = Object.entries(active.themeTokens || {});
  if (active.colorScheme) entries.push(['color-scheme', active.colorScheme]);
  if (!entries.length) {
    el._awAppliedSkinSig = skinSig || '';
    return;
  }
  const saved = entries.map(([key]) => [key, style.getPropertyValue?.(key), style.getPropertyPriority?.(key)]);
  codexPageOverrides.set(el, { page: active, saved });
  for (const [key, value] of entries) style.setProperty(key, value);
  el._awAppliedSkinSig = skinSig || '';
}

module.exports = {
  CODEX_SKIN_PRESET_LIST,
  codexResolvePresetKey,
  codexManifestWatermarkSrc,
  codexManifestPresentation,
  codexPagePresentation,
  createCodexPageStyles,
  syncCodexPageTheme
};
