// Custom parchment/engrave-style monochrome & tinted SVG weather icons + Moon phase SVG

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
  book_tome: '<path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v16H4.5A2.5 2.5 0 0 0 2 21V5.5ZM22 5.5A2.5 2.5 0 0 0 19.5 3H13v16h6.5a2.5 2.5 0 0 1 2.5 2v-15.5ZM11 19a2 2 0 0 1 2 0"/><path d="M5.5 7.5h3.5M5.5 11h3.5M15 7.5h3.5M15 11h3.5"/>',
  book_bookmark: '<path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1Z"/><path d="M9.5 9h5"/>',
  book_bag: '<path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  periodical_issue: '<path d="M4 5h13v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5ZM17 9h3v10a2 2 0 0 1-2 2h-1M8 9h5M8 13h5M8 17h3"/>',
  grip_dots: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  occult_sigil: '<circle cx="12" cy="12" r="4"/><path d="m12 1 2 5 5-2-2 5 5 3-5 1 2 6-5-3-3 5-1-6-6 2 3-5-4-3 5-1-1-6 5 2Z"/>',
  freq_sliders: '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="19" r="2"/>',
  tell_story: '<path d="m3 11 18-8-7 18-2-8-9-2ZM11 13 21 3"/>',
  peek_eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  peek_eye_off: '<path d="m3 3 18 18M10 5c7-1 12 7 12 7a20 20 0 0 1-4 5M6 6a20 20 0 0 0-4 6s4 7 10 7a12 12 0 0 0 4-1M10 10a3 3 0 0 0 4 4"/>',
  codex_expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  codex_restore: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  pin: '<path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  castle: '<path d="M4 21V7h3V3h3v4h4V3h3v4h3v14H4ZM4 12h16M9 21v-5h6v5"/>',
  anchor: '<circle cx="12" cy="4" r="2"/><path d="M12 6v15M8 10h8M3 14v3c0 3 5 5 9 5s9-2 9-5v-3M3 14l3 2M21 14l-3 2"/>',
  forest: '<path d="m8 2-5 8h3l-4 6h12l-4-6h3L8 2ZM8 16v6M16 8l-4 7h3l-3 5h10l-4-5h3l-5-7ZM17 20v4"/>',
  peak: '<path d="m2 21 8-17 5 10 3-5 5 12H2ZM7 11l3 2 3-2"/>',
  arcane_orb: '<circle cx="12" cy="12" r="8"/><path d="m12 4 3 8-3 8-3-8 3-8ZM4 12h16"/>',
  crossed_swords: '<path d="m4 3 14 14M4 3l1 6 8 8M20 3 6 17M20 3l-1 6-8 8M3 17l4 4M21 17l-4 4"/>',
  camp: '<path d="m12 3 10 18H2L12 3ZM12 11l-5 10M12 11l5 10M8 3 6 8M16 3l2 5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><polygon points="16.2 7.8 14 14 7.8 16.2 10 10 16.2 7.8"/>',
  // 36 distinct vector SVG paths for MemoBook stickers (12 Wiki + 12 Mood + 12 Travel)
  stk_comet: '<circle cx="17.2" cy="6.8" r="2.8"/><path d="M15 9 4 20M13.5 5.5 3 14.5M18.5 10.5 9.5 21M17.2 2.4v1.6M21.6 6.8H20"/>',
  stk_meteor: '<path d="m18 4 1.1 2.4L21.5 7.5l-2.4 1.1L18 11l-1.1-2.4-2.4-1.1 2.4-1.1Z"/><path d="M14 10 4 20M11 7 3 15M17 13l-8 8"/>',
  stk_bluemoon: '<path d="M15.8 4.2a7.8 7.8 0 1 0 4 13.8 6.4 6.4 0 1 1-4-13.8Z"/><path d="m17.5 8 0.7 1.6 1.6 0.7-1.6 0.7-0.7 1.6-0.7-1.6-1.6-0.7 1.6-0.7Z"/>',
  stk_whitenight: '<path d="M3 16h18M6 19h12"/><path d="M7.5 16a4.5 4.5 0 0 1 9 0"/><path d="M12 7.5V5M6.8 9.8 5 8M17.2 9.8 19 8"/>',
  stk_firmament: '<path d="M4 18a8 8 0 0 1 16 0"/><circle cx="8" cy="12" r="1.1"/><circle cx="12" cy="8.5" r="1.2"/><circle cx="16.2" cy="12.5" r="1.1"/><path d="m8 12 4-3.5 4.2 4"/>',
  stk_thunder: '<path d="M17.5 16.5a3.5 3.5 0 0 0 0-7h-1.1A5.2 5.2 0 0 0 6.2 11a3 3 0 0 0 .3 5.5"/><path d="M13 11 9.5 16h3.2L11 21"/>',
  stk_frost: '<path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9"/><path d="m10 4.5 2 1.5 2-1.5M10 19.5l2-1.5 2 1.5"/>',
  stk_grace: '<path d="M12 2.5 14.3 9.7 21.5 12l-7.2 2.3L12 21.5 9.7 14.3 2.5 12l7.2-2.3Z"/><circle cx="12" cy="12" r="5.2" stroke-dasharray="2 2"/>',
  stk_crown: '<path d="m3.5 17.5 1.5-9.5 4.5 4 2.5-5.5 2.5 5.5 4.5-4 1.5 9.5Z"/><path d="M4 20h16"/><circle cx="12" cy="6" r="1"/>',
  stk_scroll: '<path d="M7 4h10a2 2 0 0 1 2 2v11a3 3 0 0 1-3 3H6a2 2 0 0 1-2-2V7a3 3 0 0 1 3-3Z"/><path d="M9 9h6M9 12.5h6M9 16h4"/>',
  stk_astrolabe: '<circle cx="12" cy="12" r="8"/><ellipse cx="12" cy="12" rx="8" ry="3.2" transform="rotate(-28 12 12)"/><path d="M12 4v16M7 17 17 7"/><circle cx="12" cy="12" r="1.6"/>',
  stk_manatide: '<path d="M3 15c2.2-2.4 4.6-2.4 6.8 0s4.6 2.4 6.8 0 3.2-1.8 4.4-.6"/><path d="M3 19c2.2-2.4 4.6-2.4 6.8 0s4.6 2.4 6.8 0 3.2-1.8 4.4-.6"/><path d="m12 4 1.4 2.8L16.2 8l-2.8 1.2L12 12l-1.4-2.8L7.8 8l2.8-1.2Z"/>',
  stk_happy: '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 10.2c.6-1 1.8-1 2.4 0M13.4 10.2c.6-1 1.8-1 2.4 0"/><path d="M8.4 14.2a4.4 4.4 0 0 0 7.2 0"/>',
  stk_joy: '<circle cx="12" cy="12.5" r="8"/><path d="m8.8 9.2.6 1.2 1.2.6-1.2.6-.6 1.2-.6-1.2-1.2-.6 1.2-.6ZM15.2 9.2l.6 1.2 1.2.6-1.2.6-.6 1.2-.6-1.2-1.2-.6 1.2-.6Z"/><path d="M8.2 14.5c1.1 2.1 6.5 2.1 7.6 0Z"/><path d="M12 2v1.8M18.5 3.5l-1 1.4M5.5 3.5l1 1.4"/>',
  stk_sad: '<circle cx="12" cy="12" r="8.5"/><path d="m7.8 9.5 2.4-.8M16.2 9.5l-2.4-.8"/><circle cx="9.2" cy="11.4" r=".8"/><circle cx="14.8" cy="11.4" r=".8"/><path d="M8.8 16.2a4.2 4.2 0 0 1 6.4 0"/>',
  stk_sorrow: '<circle cx="12" cy="12" r="8.5"/><path d="M8 10.6c.7.7 1.8.7 2.5 0M13.5 10.6c.7.7 1.8.7 2.5 0"/><path d="M9.2 16a3.8 3.8 0 0 1 5.6 0"/><path d="M16.4 12.8c.9 1.3.9 2.6 0 3.1-.9-.5-.9-1.8 0-3.1Z"/>',
  stk_peace: '<circle cx="12" cy="12.5" r="8"/><path d="M8.2 11c.7.6 1.7.6 2.4 0M13.4 11c.7.6 1.7.6 2.4 0"/><path d="M9.2 14.6a3.6 3.6 0 0 0 5.6 0"/><path d="M9.5 4.2c1.6-1.2 3.4-1.2 5 0"/>',
  stk_touched: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10.5" r="1.4"/><circle cx="15" cy="10.5" r="1.4"/><path d="M6.8 13.4h1.4M15.8 13.4h1.4"/><path d="M9.6 15.2c1.2.9 3.6.9 4.8 0"/>',
  stk_angry: '<circle cx="12" cy="12.5" r="8"/><path d="m8 9 2.6 1.4M16 9l-2.6 1.4"/><circle cx="9.3" cy="11.8" r=".8"/><circle cx="14.7" cy="11.8" r=".8"/><path d="M9 16c1.4-1.2 4.6-1.2 6 0"/><path d="M17.2 4.2 16 6l1.8-.3M19.5 6.5 17.7 7l.4 1.7"/>',
  stk_sleepy: '<circle cx="11" cy="13" r="7.5"/><path d="M7.6 12.2c.6.6 1.6.6 2.2 0M12.2 12.2c.6.6 1.6.6 2.2 0"/><circle cx="11" cy="15.8" r="1.1"/><path d="M15.5 6.5h2.8l-2.8 3h2.8M18.8 3h2.2l-2.2 2.4h2.2"/>',
  stk_ponder: '<circle cx="11.5" cy="11.5" r="7.5"/><path d="M8.2 9.5h2.2M13 9l2.2.6"/><circle cx="9.3" cy="11.2" r=".7"/><circle cx="14" cy="11.2" r=".7"/><path d="M9.5 14.6h3.8"/><circle cx="18.2" cy="5.8" r="1.2"/><circle cx="20.4" cy="3.6" r="1.7"/>',
  stk_amazed: '<circle cx="12" cy="12" r="8.5"/><path d="m8.8 8.2.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7ZM15.2 8.2l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7Z"/><ellipse cx="12" cy="15.5" rx="1.8" ry="2.2"/>',
  stk_heart: '<path d="M12 20.2 5.4 13.8a4.3 4.3 0 0 1 6.1-6.1l.5.5.5-.5a4.3 4.3 0 0 1 6.1 6.1Z"/><path d="M7.8 12.5h2.1l1.1-2.2 1.5 3.8 1.1-1.6h2.6"/>',
  stk_company: '<circle cx="8.8" cy="9" r="2.4"/><circle cx="15.2" cy="9.6" r="2.1"/><path d="M4.5 18.5a4.5 4.5 0 0 1 8.6 0M12.2 18.5a3.8 3.8 0 0 1 7.3 0"/><path d="M5 5.8a9.5 9.5 0 0 1 14 0"/>',
  stk_petal: '<circle cx="12" cy="12" r="2.1"/><circle cx="12" cy="6.8" r="2.5"/><circle cx="16.9" cy="10.4" r="2.5"/><circle cx="15" cy="16.2" r="2.5"/><circle cx="9" cy="16.2" r="2.5"/><circle cx="7.1" cy="10.4" r="2.5"/>',
  stk_clover: '<circle cx="9.2" cy="9.2" r="2.7"/><circle cx="14.8" cy="9.2" r="2.7"/><circle cx="9.2" cy="14.4" r="2.7"/><circle cx="14.8" cy="14.4" r="2.7"/><path d="M12 14.5c0 3 1.2 5 3.2 6.2"/>',
  stk_teacup: '<path d="M5 10h11v4.5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5Z"/><path d="M16 11h1.8a2.2 2.2 0 0 1 0 4.4H16"/><path d="M4 20.5h13M8.5 7.5c0-1.2 1-1.8 1-3M12.5 7.5c0-1.2 1-1.8 1-3"/>',
  stk_campfire: '<path d="m5 19.5 14-4.5M5 15l14 4.5"/><path d="M12 4.5c2.6 2.8 4 5.2 4 7.6a4 4 0 0 1-8 0c0-2.4 1.4-4.8 4-7.6Z"/><path d="M12 9.2c1.2 1.4 1.8 2.5 1.8 3.6a1.8 1.8 0 0 1-3.6 0c0-1.1.6-2.2 1.8-3.6Z"/>',
  stk_quill: '<path d="M20 4c-5.5 0-10.5 3.8-12.5 9.8L5 20l6.2-2.5C17.2 15.5 21 10.5 20 4Z"/><path d="M15.5 8.5 5 19M11.5 12.5l3.2.4"/>',
  stk_lyre: '<path d="M7 5c-1.8 3.2-1.5 8.5 1.2 11.2h7.6C18.5 13.5 18.8 8.2 17 5"/><path d="M6.5 5h11M7.5 19h9M9 16.2V19M15 16.2V19"/><path d="M10.2 5v11.2M12 5v11.2M13.8 5v11.2"/>',
  stk_sword: '<path d="m18.5 3.5-9.8 9.8-2.2-.4-.4-2.2 9.8-9.8 2.6-.1Z"/><path d="m5.5 12.5 6 6M7 15.5 4 18.5M3.2 17.8l3 3"/>',
  stk_letter: '<rect x="3.5" y="6" width="17" height="12" rx="1.8"/><path d="m4 6.8 8 5.7 8-5.7"/><circle cx="12" cy="12.5" r="1.6"/>',
  stk_butterfly: '<path d="M12 6v12M10.2 4.2 12 6l1.8-1.8"/><path d="M12 8.5C8.5 5 4 6.2 4.5 10c.4 2.5 3.5 3.2 7.5 2.2-3.5 1.2-5.5 3.5-4.2 5.6 1.2 1.9 4.2.8 6.2-2.8"/><path d="M12 8.5c3.5-3.5 8-2.3 7.5 1.5-.4 2.5-3.5 3.2-7.5 2.2 3.5 1.2 5.5 3.5 4.2 5.6-1.2 1.9-4.2.8-6.2-2.8"/>',
  stk_footprints: '<ellipse cx="8.5" cy="14.5" rx="2.1" ry="3.2" transform="rotate(-12 8.5 14.5)"/><circle cx="7" cy="9.6" r=".8"/><circle cx="8.6" cy="9.2" r=".8"/><circle cx="10.2" cy="9.8" r=".8"/><ellipse cx="15.5" cy="10.5" rx="2.1" ry="3.2" transform="rotate(12 15.5 10.5)"/><circle cx="14" cy="5.8" r=".8"/><circle cx="15.6" cy="5.2" r=".8"/><circle cx="17.2" cy="5.8" r=".8"/>',
  stk_ribbon: '<path d="M12 11c-2.8-3.2-6.8-3.8-7.5-1.2-.7 2.6 3.2 3.8 7.5 1.2Z"/><path d="M12 11c2.8-3.2 6.8-3.8 7.5-1.2.7 2.6-3.2 3.8-7.5 1.2Z"/><circle cx="12" cy="11" r="1.4"/><path d="M10.8 12.2 7.5 20l2.4-1.2 1.3 2 1.2-6.5M13.2 12.2 16.5 20l-2.4-1.2-1.3 2-1.2-6.5"/>',
  stk_starbadge: '<path d="m12 2.5 2.2 5.8 5.8-2.3-2.3 5.8 5.8 2.2-5.8 2.2 2.3 5.8-5.8-2.3L12 21.5 9.8 15.7 4 18l2.3-5.8L2.5 10l5.8-2.2L6 2l5.8 2.3Z"/><circle cx="12" cy="12" r="2.2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  hammer_pick: '<path d="m14 6 4 4M4 20l9-9M11 4l3-1 6 6-1 3-3-1-4-4-1-3Z"/>',
  resize_se: '<path d="M7 7l10 10M17 11v6h-6"/>',
  resize_sw: '<path d="M17 7L7 17M7 11v6h6"/>',
  resize_ne: '<path d="M7 17L17 7M11 7h6v6"/>',
  move_cross: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'
};

const ICON_COLORS = {
  sun: '#eab308',
  clear_night: '#818cf8',
  partly: '#d97706',
  cloudy: '#64748b',
  fog: '#94a3b8',
  wind: '#0d9488',
  rain: '#3b82f6',
  thunder: '#f59e0b',
  snow: '#38bdf8',
  sand_heat: '#ea580c',
  celestial: '#a855f7',
  comet: '#fbbf24',
  magic: '#8b5cf6',
  grace: '#10b981',
  sovereign: '#d97706',
  disaster: '#dc2626'
};

function renderWeatherIcon(key, mode, size) {
  const sz = size || 16;
  const k = SVG_PATHS[key] ? key : 'magic';
  const isMono = mode === 'mono' || mode === 'ink' || mode === 'emoji';
  const color = isMono ? 'currentColor' : (ICON_COLORS[k] || 'currentColor');
  return `<svg class="aw-icon-svg" data-aw-icon-mode="${isMono ? 'mono' : 'color'}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[k]}</svg>`;
}

function renderUiIcon(key, size, opts) {
  const path = UI_ICON_PATHS[key] || SVG_PATHS[key] || UI_ICON_PATHS.material_crystal;
  const sz = size || 16;
  const o = opts || {};
  const strokeColor = o.color || (o.mode === 'color' && ICON_COLORS[key] ? ICON_COLORS[key] : 'currentColor');
  return `<svg class="aw-icon-svg" data-aw-ui-icon="${key || ''}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function getStickerSvgDataUrl(key, color) {
  const path = UI_ICON_PATHS[key] || SVG_PATHS[key] || UI_ICON_PATHS.material_crystal;
  const strokeColor = color && color !== 'currentColor' ? color : '#2d2013';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function renderMoonDot(illum, tint) {
  const pct = Math.max(0, Math.min(100, Number(illum) || 0));
  const op = (0.25 + 0.75 * (pct / 100)).toFixed(2);
  return `<span class="aw-moon-orb" style="--moon-tint:${tint};opacity:${op};box-shadow:0 0 ${Math.round(pct / 14)}px ${tint}"></span>`;
}

module.exports = {
  SVG_PATHS,
  UI_ICON_PATHS,
  renderUiIcon,
  getStickerSvgDataUrl,
  ICON_COLORS,
  renderWeatherIcon,
  renderMoonDot
};
