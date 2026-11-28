// Custom parchment/engrave-style monochrome & tinted SVG weather icons + Emoji fallback + Moon phase SVG

const EMOJI_MAP = {
  sun: '☀️',
  clear_night: '🌙',
  partly: '⛅',
  cloudy: '☁️',
  fog: '🌫️',
  wind: '💨',
  rain: '🌧️',
  thunder: '⛈️',
  snow: '❄️',
  sand_heat: '🏜️',
  celestial: '✨',
  magic: '🔮',
  grace: '🕊️',
  sovereign: '👑',
  disaster: '⚠️'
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

const ICON_COLORS = {
  sun: '#d97706',
  clear_night: '#6366f1',
  partly: '#ca8a04',
  cloudy: '#64748b',
  fog: '#94a3b8',
  wind: '#0891b2',
  rain: '#2563eb',
  thunder: '#7c3aed',
  snow: '#38bdf8',
  sand_heat: '#d97706',
  celestial: '#a855f7',
  magic: '#14b8a6',
  grace: '#eab308',
  sovereign: '#ec4899',
  disaster: '#dc2626'
};

function renderWeatherIcon(key, mode, size) {
  const sz = size || 16;
  const k = SVG_PATHS[key] ? key : 'magic';
  if (mode === 'emoji') {
    const em = EMOJI_MAP[k] || '✨';
    return `<span class="aw-icon-emoji" style="font-size:${Math.round(sz * 0.92)}px;line-height:1">${em}</span>`;
  }
  const color = ICON_COLORS[k] || 'currentColor';
  return `<svg class="aw-icon-svg" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[k]}</svg>`;
}

function renderMoonDot(illum, tint) {
  const pct = Math.max(0, Math.min(100, Number(illum) || 0));
  const op = (0.25 + 0.75 * (pct / 100)).toFixed(2);
  return `<span class="aw-moon-orb" style="--moon-tint:${tint};opacity:${op};box-shadow:0 0 ${Math.round(pct / 14)}px ${tint}"></span>`;
}

module.exports = {
  EMOJI_MAP,
  SVG_PATHS,
  ICON_COLORS,
  renderWeatherIcon,
  renderMoonDot
};
