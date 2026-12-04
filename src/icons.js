// Custom parchment/engrave-style monochrome & tinted SVG weather icons + Emoji fallback + Moon phase SVG

const EMOJI_MAP = {
  sun: '☼', clear_night: '☾', partly: '☁', cloudy: '☁', fog: '≋', wind: '≋',
  rain: '☂', thunder: 'ϟ', snow: '✳', sand_heat: '☼', celestial: '✦', magic: '◇',
  grace: '♧', sovereign: '♛', disaster: '△', comet: '✦'
};

const SVG_PATHS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/>',
  clear_night: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"/><path d="M17 5v2M16 6h2"/>',
  partly: '<path d="M10 6.5a3.2 3.2 0 0 1 4.2 3"/><path d="M11 3v1.5M6.3 5.2l1 1M15.7 5.2l-1 1"/><path d="M7.5 18.5h9a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 7.7 10.7a3.8 3.8 0 0 0-.2 7.8Z"/>',
  cloudy: '<path d="M7 18.5h10a4 4 0 0 0 .6-7.95A5.2 5.2 0 0 0 7.5 9.6a4.2 4.2 0 0 0-.5 8.9Z"/>',
  fog: '<path d="M6.5 11.5h11a3.2 3.2 0 0 0 .4-6.35A4.4 4.4 0 0 0 9.4 4.3a3.6 3.6 0 0 0-2.9 7.2Z"/><path d="M4 15h16M6 18.5h12"/>',
  wind: '<path d="M3.5 9.5h12a2.5 2.5 0 1 0-2.5-2.5M3.5 14h15a2.5 2.5 0 1 1-2.5 2.5M3.5 17.5h7.5"/>',
  rain: '<path d="M7 14.5h10a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 8.2 6.7a3.8 3.8 0 0 0-1.2 7.8Z"/><path d="M8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>',
  thunder: '<path d="M7 14h10a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 8.2 6.2a3.8 3.8 0 0 0-1.2 7.8Z"/><path d="M13 14l-2.5 4h3l-2 4.5"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="m10 5 2 2 2-2M10 19l2-2 2 2"/>',
  sand_heat: '<path d="M3 16.5c3-2.5 6-2.5 9 0s6 2.5 9 0M4 12h13a2.2 2.2 0 1 0-2.2-2.2"/><circle cx="17.5" cy="6.5" r="2.2"/>',
  celestial: '<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9-1.9 5.6-1.9-5.6-5.6-1.9 5.6-1.9Z"/><circle cx="18.5" cy="17.5" r="1.3"/>',
  magic: '<path d="M12 3l3.2 5.8L21 12l-5.8 3.2L12 21l-3.2-5.8L3 12l5.8-3.2Z"/><circle cx="12" cy="12" r="2.2"/>',
  grace: '<path d="M12 3.5c-1.5 3-4.5 5-7 5.5 1 3.5 3.8 6 7 6s6-2.5 7-6c-2.5-.5-5.5-2.5-7-5.5Z"/><path d="M12 15v5.5M9 18.5h6"/>',
  sovereign: '<path d="M4 17l2-9 6 4 6-4 2 9H4Z"/><path d="M5 20h14"/>',
  disaster: '<path d="M12 3.5 2.8 19.5h18.4L12 3.5Z"/><path d="M12 10v4.5M12 17.2h.01"/>'
};

const UI_ICON_PATHS = {
  flora_leaf: '<path d="M5 19C3 9 9 4 20 4c0 10-5 16-15 15Z"/><path d="M4 21 16 9"/>',
  pheno_wave: '<path d="M2 8c3-4 5 4 8 0s5 4 8 0 4 0 4 0M2 13c3-4 5 4 8 0s5 4 8 0 4 0 4 0M2 18c3-4 5 4 8 0s5 4 8 0 4 0 4 0"/>',
  plant_sprout: '<path d="M12 21V10M12 14C5 14 4 9 4 5c6 0 8 3 8 9ZM12 10c0-5 3-7 8-7 0 5-3 7-8 7Z"/>',
  material_crystal: '<path d="m12 2 7 6-3 12H8L5 8l7-6ZM5 8h14M12 2v18M8 20l4-12 4 12"/>',
  occult_sigil: '<circle cx="12" cy="12" r="4"/><path d="m12 1 2 5 5-2-2 5 5 3-5 1 2 6-5-3-3 5-1-6-6 2 3-5-4-3 5-1-1-6 5 2Z"/>',
  freq_sliders: '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="19" r="2"/>',
  tell_story: '<path d="m3 11 18-8-7 18-2-8-9-2ZM11 13 21 3"/>',
  peek_eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  peek_eye_off: '<path d="m3 3 18 18M10 5c7-1 12 7 12 7a20 20 0 0 1-4 5M6 6a20 20 0 0 0-4 6s4 7 10 7a12 12 0 0 0 4-1M10 10a3 3 0 0 0 4 4"/>',
  pin: '<path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  castle: '<path d="M4 21V7h3V3h3v4h4V3h3v4h3v14H4ZM4 12h16M9 21v-5h6v5"/>',
  anchor: '<circle cx="12" cy="4" r="2"/><path d="M12 6v15M8 10h8M3 14v3c0 3 5 5 9 5s9-2 9-5v-3M3 14l3 2M21 14l-3 2"/>',
  forest: '<path d="m8 2-5 8h3l-4 6h12l-4-6h3L8 2ZM8 16v6M16 8l-4 7h3l-3 5h10l-4-5h3l-5-7ZM17 20v4"/>',
  peak: '<path d="m2 21 8-17 5 10 3-5 5 12H2ZM7 11l3 2 3-2"/>',
  arcane_orb: '<circle cx="12" cy="12" r="8"/><path d="m12 4 3 8-3 8-3-8 3-8ZM4 12h16"/>',
  crossed_swords: '<path d="m4 3 14 14M4 3l1 6 8 8M20 3 6 17M20 3l-1 6-8 8M3 17l4 4M21 17l-4 4"/>',
  camp: '<path d="m12 3 10 18H2L12 3ZM12 11l-5 10M12 11l5 10M8 3 6 8M16 3l2 5"/>'
};

const ICON_COLORS = Object.fromEntries(Object.keys(SVG_PATHS).map(k => [k, 'currentColor']));

function renderWeatherIcon(key, mode, size) {
  const sz = size || 16;
  const k = SVG_PATHS[key] ? key : 'magic';
  if (mode === 'emoji') {
    const em = EMOJI_MAP[k] || '✦';
    return `<span class="aw-icon-emoji" style="font-size:${Math.round(sz * 0.92)}px;line-height:1">${em}</span>`;
  }
  const color = ICON_COLORS[k] || 'currentColor';
  return `<svg class="aw-icon-svg" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[k]}</svg>`;
}

function renderUiIcon(key, size) {
  const path = UI_ICON_PATHS[key] || UI_ICON_PATHS.material_crystal;
  const sz = size || 16;
  return `<svg class="aw-icon-svg" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function renderMoonDot(illum, tint) {
  const pct = Math.max(0, Math.min(100, Number(illum) || 0));
  const op = (0.25 + 0.75 * (pct / 100)).toFixed(2);
  return `<span class="aw-moon-orb" style="--moon-tint:${tint};opacity:${op};box-shadow:0 0 ${Math.round(pct / 14)}px ${tint}"></span>`;
}

module.exports = {
  EMOJI_MAP,
  SVG_PATHS,
  UI_ICON_PATHS,
  renderUiIcon,
  ICON_COLORS,
  renderWeatherIcon,
  renderMoonDot
};
