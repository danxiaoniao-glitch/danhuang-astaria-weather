'use strict';

const { resolveAstariaStorage, loadBlacklist, loadMutedPool, loadPureChassisMode, loadWeatherBracket } = require('./storageAdapter');
const { findBracketedLoreTerms } = require('./loreScanner');
const { DEFAULT_WEATHER_BRACKET, resolveWeatherBracket } = require('./catalog/weatherLoreCatalog');
const { readNarrativeStoryBody } = require('./dossierParser');
const { memoIdentityFor, memoIdentityReadUnlocks, memoIdentityWriteUnlocks, memoIdentityBook } = require('./memoIdentity');

const MEMO_STORAGE_FAV_MEMES_KEY = '__astaria_weather_fav_memes__';
const MEMO_STORAGE_MEMO_VAULT_KEY = '__astaria_weather_memo_vault__';
const MEMO_STORAGE_VAR_MEMO = 'astaria_weather_memo';
const MEMO_STORAGE_VAR_CODEX = 'astaria_weather_codex';
const MEMO_STORAGE_VAR_MEMO_SHARE = 'astaria_weather_memo_share';

function memoStorageFormatSnapshotTimestamp(t) {
  if (!t) return '';
  const eraPart = t.era ? String(t.era) + '纪元' : '';
  const yearPart = t.year ? String(t.year) + '年' : '';
  return eraPart + yearPart + String(t.month ?? '') + '月' + String(t.day ?? '') + '日 [' + String(t.periodLabel ?? '') + ']';
}
function memoStorageLoreNameIndex(entries) {
  const index = new Map();
  const eligible = entries.filter(entry => entry?.name && !entry.disabled && entry.admission?.channel !== 'ambient_base');
  for (const entry of eligible) {
    for (const key of Array.isArray(entry.aliases) ? entry.aliases : []) {
      if (typeof key !== 'string' || !key) continue;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(entry);
    }
  }
  // A literal canonical name takes precedence over another entry's alias.
  for (const entry of eligible) index.set(entry.name, [entry]);
  return index;
}

function memoStorageBracketedLoreEntries(text, entries, bracketSpec) {
  const index = memoStorageLoreNameIndex(entries);
  const brackets = new Map([resolveWeatherBracket(bracketSpec), resolveWeatherBracket(DEFAULT_WEATHER_BRACKET)].map(pair => [pair.raw,pair])).values();
  const hits = [...brackets].flatMap(pair => findBracketedLoreTerms(text, [...index.keys()], pair));
  return hits.sort((a, b) => a.start - b.start).flatMap(hit => index.get(hit.term));
}

function memoStorageExtractNarrativeBody(rawText) {
  return readNarrativeStoryBody(rawText)
    .replace(/(?:没有|未出现|并未|不是|不可能|不会出现|绝不会|禁止出现)[^。！？\n]{0,22}/g, ' ')
    .trim();
}
function memoStorageLoadCodex(host, opts) {
  const maxFloor = Number.isSafeInteger(opts?.maxFloor) ? opts.maxFloor : null;
  const index = memoIdentityFor(host, opts);
  try {
    const vars = host?.getVariables?.({ type: 'chat' }) || {};
    const value = vars[MEMO_STORAGE_VAR_CODEX];
    if (value?.unlocked && typeof value.unlocked === 'object') {
      return { ...value, unlocked: memoIdentityReadUnlocks(value.unlocked, index, maxFloor) };
    }
  } catch {}
  return { unlocked: {} };
}

function loadFavoriteMemes(host) {
  const st = resolveAstariaStorage(host);
  if (!st) return [];
  try {
    const raw = st.getItem(MEMO_STORAGE_FAV_MEMES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(x => x && x.id && x.src).map(x => ({
      id: String(x.id),
      src: String(x.src),
      label: String(x.label || '常用表情包').slice(0, 32),
      addedAt: Number(x.addedAt) || 0
    }));
  } catch (e) {
    return [];
  }
}

function addFavoriteMeme(host, dataUrl, label) {
  const st = resolveAstariaStorage(host);
  const src = String(dataUrl || '').trim();
  if (!st || !src || !/^(?:data:image\/|https?:\/\/|\/)/i.test(src)) return null;
  const cur = loadFavoriteMemes(host);
  const sig = src.slice(0, 120) + ':' + src.length;
  const dup = cur.find(x => (x.src.slice(0, 120) + ':' + x.src.length) === sig);
  if (dup) return dup;
  const item = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    src: src.slice(0, 4200000),
    label: String(label || '常用表情包').slice(0, 32),
    addedAt: Date.now()
  };
  const next = [item].concat(cur).slice(0, 36);
  try {
    st.setItem(MEMO_STORAGE_FAV_MEMES_KEY, JSON.stringify(next));
    return item;
  } catch (e) {
    // If localStorage quota is tight, drop oldest item and retry once
    try {
      st.setItem(MEMO_STORAGE_FAV_MEMES_KEY, JSON.stringify(next.slice(0, Math.max(1, next.length - 4))));
      return item;
    } catch (e2) {
      return null;
    }
  }
}

function removeFavoriteMeme(host, favId) {
  const st = resolveAstariaStorage(host);
  const id = String(favId || '').trim();
  if (!st || !id) return [];
  const next = loadFavoriteMemes(host).filter(x => x.id !== id);
  try { st.setItem(MEMO_STORAGE_FAV_MEMES_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  return next;
}

function resolveSaveVaultKey(host, saveLabel) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const lbl = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  try {
    const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
    if (ctx && ctx.chatId) return `${lbl}::${String(ctx.chatId)}`;
  } catch (e) { /* ignore */ }
  return lbl;
}

function listMemoVaultSnapshots(host) {
  const st = resolveAstariaStorage(host);
  if (!st) return [];
  try {
    const raw = st.getItem(MEMO_STORAGE_MEMO_VAULT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(x => x && x.key && x.data).map(x => ({ ...x, data: memoIdentityBook(host, x.data) }))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (e) {
    return [];
  }
}

function saveMemoVaultSnapshot(host, saveLabel, memoBook) {
  const st = resolveAstariaStorage(host);
  if (!st || !memoBook || typeof memoBook !== 'object') return false;
  const entries = memoBook.entries || {};
  const order = Array.isArray(memoBook.order) ? memoBook.order : Object.keys(entries);
  const stickers = Array.isArray(memoBook.stickers) ? memoBook.stickers : [];
  const groups = memoBook.groups || {};
  const noteCount = order.filter(n => entries[n] && String(entries[n].note || '').trim()).length;
  const pinCount = order.filter(n => entries[n] && entries[n].pinned).length;
  if (noteCount === 0 && stickers.length === 0 && pinCount === 0 && Object.keys(groups).length === 0) return false;

  const key = resolveSaveVaultKey(host, saveLabel);
  const lbl = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  // Keep lightweight vault copy (strip oversized inline image blobs if favId exists; cap raw image size)
  const liteStickers = stickers.map(s => {
    const ns = normalizeSticker(s);
    if (!ns) return null;
    if (ns.favId) return Object.assign({}, ns, { src: '' });
    return ns;
  }).filter(Boolean);
  const item = {
    key,
    saveLabel: lbl,
    updatedAt: Date.now(),
    entryCount: order.length,
    noteCount,
    stickerCount: liteStickers.length,
    data: { v: 2, title: `《${lbl}的旅程》`, entries, order, groups, stickers: liteStickers }
  };
  const existing = listMemoVaultSnapshots(host).filter(x => x.key !== key);
  const next = [item].concat(existing).slice(0, 12).map(x => ({ ...x, data: memoIdentityBook(host, x.data, true) }));
  try {
    st.setItem(MEMO_STORAGE_MEMO_VAULT_KEY, JSON.stringify(next));
    return true;
  } catch (e) {
    try {
      st.setItem(MEMO_STORAGE_MEMO_VAULT_KEY, JSON.stringify(next.slice(0, 4)));
      return true;
    } catch (e2) { return false; }
  }
}

function normalizeSticker(st) {
  if (!st || typeof st !== 'object') return null;
  const kindRaw = String(st.kind || '').trim();
  const srcRaw = String(st.src || '').trim();
  const favIdRaw = String(st.favId || '').trim();
  const emoji = String(st.emoji || '').trim();
  const hasValidSrc = /^(?:data:image\/|https?:\/\/|\/)/i.test(srcRaw);
  const isImg = (kindRaw === 'image' || (!kindRaw && (hasValidSrc || favIdRaw))) && (hasValidSrc || Boolean(favIdRaw));
  if (isImg) {
    const x = Number(st.xPct);
    const y = Number(st.yPct);
    const sz = Number(st.size);
    const bh = Number(st.boxH);
    const rot = Number(st.rot);
    const zi = Number(st.zIndex);
    return {
      id: String(st.id || (`stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
      kind: 'image',
      emoji: '贴图',
      src: hasValidSrc ? srcRaw.slice(0, 4200000) : '',
      favId: favIdRaw.slice(0, 48),
      label: String(st.label || '表情包').slice(0, 32),
      color: '',
      target: String(st.target || 'desk'),
      xPct: isFinite(x) ? Math.max(2, Math.min(96, x)) : 50,
      yPct: isFinite(y) ? Math.max(2, Math.min(96, y)) : 50,
      size: isFinite(sz) ? Math.max(24, Math.min(520, sz)) : 84,
      boxH: isFinite(bh) && bh > 0 ? Math.max(24, Math.min(520, bh)) : 0,
      rot: isFinite(rot) ? Math.max(-180, Math.min(180, rot)) : 0,
      zIndex: isFinite(zi) ? Math.max(1, Math.min(999, Math.round(zi))) : 10
    };
  }
  if (!emoji) return null;
  const x = Number(st.xPct);
  const y = Number(st.yPct);
  const sz = Number(st.size);
  const bw = Number(st.boxW);
  const bh = Number(st.boxH);
  const rot = Number(st.rot);
  const zi = Number(st.zIndex);
  const inferredKind = kindRaw === 'text' ? 'text' : (Array.from(emoji).length > 3 || /[a-zA-Z0-9\u4e00-\u9fa5]/.test(emoji) ? 'text' : 'emoji');
  return {
    id: String(st.id || (`stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
    kind: inferredKind,
    emoji: emoji.slice(0, 120),
    src: '',
    favId: '',
    label: String(st.label || '').slice(0, 32),
    color: String(st.color || '').slice(0, 32),
    target: String(st.target || 'desk'),
    xPct: isFinite(x) ? Math.max(2, Math.min(96, x)) : 50,
    yPct: isFinite(y) ? Math.max(2, Math.min(96, y)) : 50,
    size: isFinite(sz) ? Math.max(8, Math.min(160, sz)) : (inferredKind === 'text' ? 18 : 26),
    boxW: isFinite(bw) && bw > 0 ? Math.max(48, Math.min(560, bw)) : 0,
    boxH: isFinite(bh) && bh > 0 ? Math.max(20, Math.min(420, bh)) : 0,
    rot: isFinite(rot) ? Math.max(-180, Math.min(180, rot)) : 0,
    zIndex: isFinite(zi) ? Math.max(1, Math.min(999, Math.round(zi))) : 10
  };
}

function exportMemoDiaryText(memoBook, saveLabel, optsExp) {
  const opts = optsExp || {};
  const includeImgData = opts.includeImages !== false;
  const mb = memoBook || { entries: {}, order: [], groups: {}, stickers: [] };
  const titleLabel = String(saveLabel || '阿斯塔利亚存档').trim() || '阿斯塔利亚存档';
  const order = Array.isArray(mb.order) ? mb.order : Object.keys(mb.entries || {});
  const entries = mb.entries || {};
  const groups = (mb.groups && typeof mb.groups === 'object') ? mb.groups : {};
  const favMap = {};
  if (opts.host) {
    loadFavoriteMemes(opts.host).forEach(f => { favMap[f.id] = f.src; });
  }
  const stickers = (Array.isArray(mb.stickers) ? mb.stickers.map(normalizeSticker).filter(Boolean) : []).map(s => {
    if (s.kind !== 'image') return s;
    const resolvedSrc = s.src || (s.favId && favMap[s.favId]) || '';
    if (!includeImgData && resolvedSrc.startsWith('data:image/')) {
      return Object.assign({}, s, { src: '' });
    }
    if (includeImgData && !s.src && resolvedSrc) {
      return Object.assign({}, s, { src: resolvedSrc });
    }
    return s;
  });
  const annotatedCount = order.filter(n => entries[n] && String(entries[n].note || '').trim()).length;
  const pinnedCount = order.filter(n => entries[n] && entries[n].pinned).length;
  const nowStr = new Date().toISOString().slice(0, 10);

  const lines = [
    '══════════════════════════════════════════════',
    `《${titleLabel}的天象日记》`,
    `阿斯塔利亚 · 旅途天象手札档案`,
    `导出日期：${nowStr} ｜ 收录条目：${order.length} 项 ｜ 已题记感触：${annotatedCount} 篇 ｜ 置顶：${pinnedCount} ｜ 贴纸：${stickers.length} 枚`,
    '提示：本文件可用任意记事本直接阅读，也可在新存档/新对话的天象手札「提取 / 同步」中完整还原（含分区、置顶与贴纸）。',
    '══════════════════════════════════════════════',
    ''
  ];

  order.forEach(name => {
    const e = entries[name];
    if (!e) return;
    const tierTag = e.tier ? ` [${e.tier}]` : '';
    const pinTag = e.pinned ? ' [置顶]' : '';
    const grpName = groups[e.groupId]?.name ? ` [分区:${groups[e.groupId].name}]` : '';
    const stamp = [e.firstAt, e.region].filter(Boolean).join(' · ');
    lines.push(`━━ ${name}${tierTag}${pinTag}${grpName} ━━`);
    if (stamp) lines.push(`记录印记：${stamp}`);
    lines.push(String(e.note || '').trim() || '（此页暂留空白，静待落笔）');
    lines.push('');
  });

  if (stickers.length) {
    lines.push(`━━ 手札贴纸印记（${stickers.length} 枚） ━━`);
    lines.push(stickers.map(s => `${s.kind === 'image' ? `[贴图:${s.label}]` : s.kind === 'text' ? s.emoji : `[贴纸:${s.label || '贴纸'}]`}@${s.target === 'desk' || s.target === 'jacket' ? '封壳' : s.target}`).join('  '));
    lines.push('');
  }

  const payload = JSON.stringify({
    v: 2,
    title: `《${titleLabel}的旅程》`,
    entries,
    order,
    groups,
    stickers
  });
  lines.push(`<!-- ASTARIA_DIARY_SYNC_V1:${payload} -->`);
  return lines.join('\n');
}

function importMemoDiaryText(host, rawInput, currentCodex, optsImp) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const opts = optsImp || {};
  const isObjInput = rawInput && typeof rawInput === 'object';
  const raw = isObjInput ? '' : String(rawInput || '').trim();
  if (!isObjInput && !raw) return { imported: 0, importedStickers: 0, memoBook: loadMemoBook(h, currentCodex) };

  let parsed = isObjInput ? rawInput : null;
  let extractedTitle = (isObjInput && rawInput.title) ? String(rawInput.title) : '';
  if (!isObjInput) {
    const titleM = /《([^》\n]{2,48}?)的天象日记》/.exec(raw);
    if (titleM && titleM[1]) {
      extractedTitle = `《${titleM[1].trim()}的旅程》`;
    } else {
      const genTitleM = /《([^》\n]{2,48})》/.exec(raw);
      if (genTitleM && genTitleM[1] && !genTitleM[1].includes('世界天象')) {
        extractedTitle = `《${genTitleM[1].trim()}》`;
      }
    }
  }

  // 1. Check embedded sync block inside readable diary .txt/.md
  const syncM = /<!--\s*ASTARIA_DIARY_SYNC_V1:([\s\S]*?)-->/.exec(raw);
  if (syncM && syncM[1]) {
    try { parsed = JSON.parse(syncM[1].trim()); } catch (e) { /* fallback */ }
  }
  // 2. Check pure JSON format
  if (!parsed && raw.startsWith('{')) {
    try { parsed = JSON.parse(raw); } catch (e) { /* fallback */ }
  }
  // 3. Parse readable sections without a sync block, including older exported headers.
  if (!parsed) {
    parsed = { entries: {}, order: [], groups: {}, stickers: [] };
    const secRe = /━━[ \t]*(?:\u{1F4D6}[ \t]*)?([^\r\n[━]+?)((?:[ \t]*(?:[\u2726\u2B50\u{1F4C2}])?\[[^\]\r\n]+\])*)[ \t]*━━[ \t]*\r?\n([\s\S]*?)(?=\r?\n━━[ \t]*|$)/gu;
    let m;
    while ((m = secRe.exec(raw)) !== null) {
      const name = m[1].trim();
      if (!name || /^(?:\u{1F3A8}|手札贴纸印记（\d+ 枚）$)/u.test(name)) continue;
      let body = m[3].trim();
      let firstAt = '';
      let region = '';
      const stampM = /^记录印记[:：]\s*([^\n]+)\r?\n?/.exec(body);
      if (stampM && stampM[1]) {
        const parts = stampM[1].split('·').map(x => x.trim());
        firstAt = parts[0] || '';
        region = parts.slice(1).join(' · ');
        body = body.slice(stampM[0].length).trim();
      }
      if (body === '（此页暂留空白，静待落笔）') body = '';
      parsed.entries[name] = { name, firstAt, region, note: body, pinned: m[2].includes('[置顶]'), updatedAt: Date.now() };
      if (!parsed.order.includes(name)) parsed.order.push(name);
    }
  }

  if (!parsed || !parsed.entries || typeof parsed.entries !== 'object') {
    return { imported: 0, importedStickers: 0, memoBook: loadMemoBook(h, currentCodex) };
  }

  parsed = memoIdentityBook(h, parsed);
  const codex = currentCodex || memoStorageLoadCodex(h);
  const curUnlocked = (codex && codex.unlocked) || {};
  const cur = loadMemoBook(h, codex);
  const srcOrder = Array.isArray(parsed.order) ? parsed.order : Object.keys(parsed.entries);
  const groupName = String(opts.groupName || (parsed && parsed.title) || extractedTitle || '跨存档旅途回忆').trim().slice(0, 48);

  let targetGroupId = '';
  const existingGroups = Object.values(cur.groups || {});
  const matchedGrp = existingGroups.find(g => g && g.name === groupName);
  if (matchedGrp) {
    targetGroupId = matchedGrp.id;
  } else {
    targetGroupId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    cur.groups[targetGroupId] = {
      id: targetGroupId,
      name: groupName,
      createdAt: Date.now()
    };
  }

  let importedCount = 0;
  srcOrder.forEach(name => {
    const src = parsed.entries[name];
    if (!src || !name) return;
    const incomingNote = String(src.note || '').trim();
    const existing = cur.entries[name];
    const isCrossSave = !curUnlocked[name];
    const srcPinned = Boolean(src.pinned);
    if (!existing) {
      cur.entries[name] = {
        name,
        ...(src.stableId ? { stableId: src.stableId } : {}),
        ...(src.baseName ? { baseName: src.baseName } : {}),
        tier: src.tier || '',
        iconKey: src.iconKey || '',
        firstAt: src.firstAt || '',
        region: src.region || '',
        note: incomingNote,
        pinned: srcPinned,
        groupId: targetGroupId,
        originTitle: src.originTitle || groupName,
        crossSave: isCrossSave,
        updatedAt: src.updatedAt || Date.now()
      };
      if (!cur.order.includes(name)) cur.order.push(name);
      importedCount += 1;
    } else {
      const curNote = String(existing.note || '').trim();
      let touched = false;
      if (!existing.groupId && targetGroupId) {
        existing.groupId = targetGroupId;
        touched = true;
      }
      if (!existing.originTitle && (src.originTitle || groupName)) {
        existing.originTitle = src.originTitle || groupName;
        touched = true;
      }
      if (srcPinned && !existing.pinned) {
        existing.pinned = true;
        touched = true;
      }
      if (incomingNote && !curNote.includes(incomingNote)) {
        existing.note = curNote ? `${curNote}\n─── 跨存档记忆 ───\n${incomingNote}` : incomingNote;
        existing.updatedAt = Date.now();
        if (isCrossSave && !existing.firstAt && src.firstAt) existing.firstAt = src.firstAt;
        touched = true;
      }
      if (touched) importedCount += 1;
    }
  });

  // Merge stickers safely without duplicating identical stickers
  let importedStickers = 0;
  if (Array.isArray(parsed.stickers) && parsed.stickers.length) {
    const existingIds = new Set((cur.stickers || []).map(s => s.id));
    const sigOf = s => `${s.target}|${s.favId || (s.kind === 'image' ? s.src.slice(0, 64) : s.emoji)}|${Math.round(s.xPct)}|${Math.round(s.yPct)}`;
    const existingSigs = new Set((cur.stickers || []).map(sigOf));
    parsed.stickers.forEach(rawSt => {
      const st = normalizeSticker(rawSt);
      if (!st) return;
      const sig = sigOf(st);
      if (existingIds.has(st.id) || existingSigs.has(sig)) return;
      existingIds.add(st.id);
      existingSigs.add(sig);
      cur.stickers.push(st);
      importedStickers += 1;
    });
  }

  if (importedCount > 0 || importedStickers > 0 || !matchedGrp) {
    persistMemoBook(h, cur);
  }

  let finalCodex = codex;
  let finalMemo = cur;
  if (typeof opts.syncCodex === 'boolean') {
    const syncRes = applyMemoCodexSync(h, opts.syncCodex);
    finalMemo = syncRes.memoBook;
    finalCodex = syncRes.codex;
  } else if (cur.syncCodex) {
    const syncRes = applyMemoCodexSync(h, true);
    finalMemo = syncRes.memoBook;
    finalCodex = syncRes.codex;
  }

  return {
    imported: importedCount,
    importedStickers,
    groupId: targetGroupId,
    groupName,
    memoBook: finalMemo,
    codex: finalCodex
  };
}

function normalizeInboxItem(it) {
  if (!it || typeof it !== 'object' || !it.name) return null;
  const name = String(it.name || '').trim();
  if (!name) return null;
  return {
    id: String(it.id || (`inb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)),
    name,
    baseName: String(it.baseName || name).trim(),
    ...(it.stableId ? { stableId: it.stableId } : {}),
    tier: String(it.tier || ''),
    iconKey: String(it.iconKey || 'celestial'),
    firstAt: String(it.firstAt || ''),
    region: String(it.region || ''),
    dedupKey: String(it.dedupKey || ''),
    createdAt: Number(it.createdAt) || Date.now(),
    ...(Number.isSafeInteger(it.originFloor) ? { originFloor: it.originFloor } : {})
  };
}

function loadMemoBook(host, codexOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const identity = memoIdentityFor(h, codexOpt);
  let entries = {};
  let order = [];
  let groups = {};
  let stickers = [];
  let inbox = [];
  let torn = {};
  let seenInboxKeys = [];
  let syncCodex = false;
  let manualMode = false;
  let ackedTurnKey = '';
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      if (cv[MEMO_STORAGE_VAR_MEMO] && typeof cv[MEMO_STORAGE_VAR_MEMO] === 'object') {
        const m = memoIdentityBook(h, cv[MEMO_STORAGE_VAR_MEMO]);
        entries = m.entries;
        if (Array.isArray(m.order)) order = m.order.map(String).filter(n => n && entries[n]);
        if (m.groups && typeof m.groups === 'object') groups = Object.assign({}, m.groups);
        if (Array.isArray(m.stickers)) stickers = m.stickers.map(normalizeSticker).filter(Boolean);
        if (Array.isArray(m.inbox)) inbox = m.inbox.map(normalizeInboxItem).filter(Boolean).slice(0, 40);
        if (m.torn && typeof m.torn === 'object') {
          Object.keys(m.torn).forEach(k => { if (m.torn[k]) torn[k] = true; });
        }
        if (Array.isArray(m.seenInboxKeys)) seenInboxKeys = m.seenInboxKeys.map(String).slice(-120);
        syncCodex = Boolean(m.syncCodex);
        manualMode = Boolean(m.manualMode);
        ackedTurnKey = m.ackedTurnKey ? String(m.ackedTurnKey) : '';
      }
    }
  } catch (e) { /* ignore */ }

  // Purge any entry already marked torn BEFORE normalizing or repairing order (prevents deep-merge resurrection!)
  Object.keys(entries).forEach(n => {
    const ent = entries[n];
    if (torn[n] || !ent || typeof ent !== 'object' || ent._torn === true) {
      delete entries[n];
      return;
    }
    ent.pinned = Boolean(ent.pinned);
    ent.groupId = ent.groupId ? String(ent.groupId) : '';
    ent.originTitle = ent.originTitle ? String(ent.originTitle) : '';
    ent.baseName = ent.baseName ? String(ent.baseName) : '';
  });
  order = order.filter(n => n && entries[n] && !torn[n]);

  // Ensure previously unlocked Codex entries appear as writable pages ONLY when auto-collect is active (not manualMode)
  if (!manualMode) {
    const codex = codexOpt?.unlocked ? codexOpt : memoStorageLoadCodex(h, codexOpt);
    const unlocked = codex.unlocked;
    Object.entries(unlocked).forEach(([key, info]) => {
      const name = identity.name(key);
      if (!info || (key !== name && Object.hasOwn(unlocked, name)) ||
        (info.name && key !== info.name && Object.hasOwn(unlocked, info.name))) return;
      if (!entries[name] && !torn[name]) {
        entries[name] = {
          name,
          firstAt: (info && info.firstAt) || '',
          region: (info && info.region) || '',
          note: '',
          pinned: false,
          groupId: '',
          updatedAt: 0
        };
      }
      if (entries[name] && !order.includes(name)) order.push(name);
    });
  }
  Object.keys(entries).forEach(name => {
    if (!order.includes(name)) order.push(name);
  });

  return { entries, order, groups, stickers, inbox, torn, seenInboxKeys, syncCodex, manualMode, ackedTurnKey };
}

function persistMemoBook(host, memoBook, saveLabelOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (!memoBook || typeof h.insertOrAssignVariables !== 'function') return memoBook;
  try {
    const previous = h.getVariables?.({ type: 'chat' })?.[MEMO_STORAGE_VAR_MEMO];
    h.insertOrAssignVariables({
      [MEMO_STORAGE_VAR_MEMO]: memoIdentityBook(h, {
        entries: memoBook.entries || {},
        order: Array.isArray(memoBook.order) ? memoBook.order : [],
        groups: (memoBook.groups && typeof memoBook.groups === 'object') ? memoBook.groups : {},
        stickers: Array.isArray(memoBook.stickers) ? memoBook.stickers : [],
        inbox: Array.isArray(memoBook.inbox) ? memoBook.inbox.slice(0, 40) : [],
        torn: (memoBook.torn && typeof memoBook.torn === 'object') ? memoBook.torn : {},
        seenInboxKeys: Array.isArray(memoBook.seenInboxKeys) ? memoBook.seenInboxKeys.slice(-120) : [],
        syncCodex: Boolean(memoBook.syncCodex),
        manualMode: Boolean(memoBook.manualMode),
        ackedTurnKey: memoBook.ackedTurnKey ? String(memoBook.ackedTurnKey) : ''
      }, true, previous)
    }, { type: 'chat' });
    let lbl = saveLabelOpt || '';
    if (!lbl) {
      try {
        const ctx = h.SillyTavern && typeof h.SillyTavern.getContext === 'function' ? h.SillyTavern.getContext() : null;
        if (ctx && ctx.name2) lbl = String(ctx.name2);
      } catch (e) { /* ignore */ }
    }
    const saveVault = () => saveMemoVaultSnapshot(h, lbl, memoBook);
    if (typeof h.afterAstariaChatCommit === 'function') h.afterAstariaChatCommit(saveVault);
    else saveVault();
  } catch (e) { /* ignore */ }
  return memoBook;
}

function saveMemoNote(host, name, noteText, meta) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = memoIdentityFor(h).name(String(name || '').trim());
  if (!cleanName) return loadMemoBook(h);
  const cur = loadMemoBook(h);
  const prev = cur.entries[cleanName] || {
    name: cleanName,
    firstAt: (meta && meta.firstAt) || '',
    region: (meta && meta.region) || '',
    pinned: false,
    groupId: '',
    note: ''
  };
  cur.entries[cleanName] = Object.assign({}, prev, {
    name: cleanName,
    firstAt: prev.firstAt || (meta && meta.firstAt) || '',
    region: prev.region || (meta && meta.region) || '',
    tier: (meta && meta.tier) || prev.tier || '',
    iconKey: (meta && meta.iconKey) || prev.iconKey || '',
    pinned: Boolean(meta && meta.pinned !== undefined ? meta.pinned : prev.pinned),
    groupId: (meta && meta.groupId !== undefined ? meta.groupId : prev.groupId) || '',
    note: String(noteText == null ? '' : noteText),
    updatedAt: Date.now()
  });
  if (!cur.order.includes(cleanName)) cur.order.push(cleanName);
  return persistMemoBook(h, cur);
}

function toggleMemoPin(host, name) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = memoIdentityFor(h).name(String(name || '').trim());
  if (!cleanName) return loadMemoBook(h);
  const cur = loadMemoBook(h);
  if (!cur.entries[cleanName]) {
    cur.entries[cleanName] = { name: cleanName, firstAt: '', region: '', note: '', pinned: true, groupId: '', updatedAt: Date.now() };
    if (!cur.order.includes(cleanName)) cur.order.push(cleanName);
  } else {
    cur.entries[cleanName].pinned = !Boolean(cur.entries[cleanName].pinned);
    cur.entries[cleanName].updatedAt = Date.now();
  }
  return persistMemoBook(h, cur);
}

function renameMemoGroup(host, groupId, nextName) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanId = String(groupId || '').trim();
  const cleanTitle = String(nextName || '').trim().slice(0, 48);
  const cur = loadMemoBook(h);
  if (!cleanId || !cleanTitle || !cur.groups[cleanId]) return cur;
  cur.groups[cleanId] = Object.assign({}, cur.groups[cleanId], { name: cleanTitle });
  return persistMemoBook(h, cur);
}

function upsertMemoSticker(host, sticker) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const st = normalizeSticker(sticker);
  const cur = loadMemoBook(h);
  if (!st) return cur;
  const idx = cur.stickers.findIndex(x => x.id === st.id);
  if (idx >= 0) {
    cur.stickers[idx] = st;
  } else {
    cur.stickers.push(st);
  }
  return persistMemoBook(h, cur);
}

function removeMemoSticker(host, stickerId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanId = String(stickerId || '').trim();
  const cur = loadMemoBook(h);
  if (!cleanId) return cur;
  cur.stickers = (cur.stickers || []).filter(x => x.id !== cleanId);
  return persistMemoBook(h, cur);
}

function buildTurnKey(snapshot, msgId) {
  if (msgId != null && String(msgId) !== '') return String(msgId);
  const when = snapshot && snapshot.time ? memoStorageFormatSnapshotTimestamp(snapshot.time) : '';
  const where = (snapshot && snapshot.currentRegion && snapshot.currentRegion.shortName) || '';
  return `${when}|${where}`;
}

function ackMemoTurn(host, turnKey) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const tk = String(turnKey || '').trim();
  if (!tk) return null;
  const cur = loadMemoBook(h);
  if (cur.ackedTurnKey === tk) return cur;
  cur.ackedTurnKey = tk;
  return persistMemoBook(h, cur);
}

function tearMemoPage(host, pageName, turnKeyOpt) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cleanName = memoIdentityFor(h).name(String(pageName || '').trim());
  const cur = loadMemoBook(h);
  if (!cleanName || !cur.entries[cleanName]) return cur;
  const baseName = String(cur.entries[cleanName].baseName || cleanName).trim();
  if (cur.syncCodex) {
    const codex = memoStorageLoadCodex(h);
    const entry = codex.unlocked?.[baseName];
    if (entry) {
      const sources = { story: Boolean(entry.sources?.story), memo: false, manual: Boolean(entry.sources?.manual) };
      const keep = sources.story || sources.manual || entry.syncedFromMemo === false;
      const next = keep ? { ...entry, sources, syncedFromMemo: false } : null;
      try { memoIdentityWriteUnlocks(h, { ...codex.unlocked, [baseName]: next }); } catch {}
    }
  }
  delete cur.entries[cleanName];
  cur.order = (cur.order || []).filter(n => n !== cleanName);
  cur.stickers = (cur.stickers || []).filter(s => s && s.target !== cleanName);
  cur.torn = Object.assign({}, cur.torn, { [cleanName]: true });
  const tk = String(turnKeyOpt || '').trim();
  if (tk) {
    cur.ackedTurnKey = tk;
    const seen = new Set(cur.seenInboxKeys || []);
    seen.add(`${tk}|${cleanName}`);
    if (baseName) seen.add(`${tk}|${baseName}`);
    cur.seenInboxKeys = Array.from(seen).slice(-120);
  }
  return persistMemoBook(h, cur);
}

function claimInboxPaper(host, inboxId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const id = String(inboxId || '').trim();
  const cur = loadMemoBook(h);
  const idx = (cur.inbox || []).findIndex(x => x && x.id === id);
  if (idx < 0) return { pageName: '', memoBook: cur };
  const item = cur.inbox[idx];
  cur.inbox.splice(idx, 1);

  const baseName = item.baseName || item.name;
  let targetName = baseName;
  if (cur.entries[targetName]) {
    let n = 2;
    while (cur.entries[`${baseName} · 拾页${n}`] && n < 99) n += 1;
    targetName = `${baseName} · 拾页${n}`;
  } else if (cur.torn && cur.torn[baseName]) {
    delete cur.torn[baseName];
  }

  cur.entries[targetName] = {
    name: targetName,
    baseName,
    ...(item.stableId ? { stableId: item.stableId } : {}),
    tier: item.tier || '',
    iconKey: item.iconKey || 'celestial',
    firstAt: item.firstAt || '',
    region: item.region || '',
    note: '',
    pinned: false,
    groupId: '',
    originTitle: '',
    updatedAt: Date.now()
  };
  if (!cur.order.includes(targetName)) cur.order.push(targetName);
  const saved = persistMemoBook(h, cur);
  return { pageName: targetName, memoBook: saved };
}

function dismissInboxPaper(host, inboxId) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const id = String(inboxId || '').trim();
  const cur = loadMemoBook(h);
  if (!id) return cur;
  cur.inbox = (cur.inbox || []).filter(x => x && x.id !== id);
  return persistMemoBook(h, cur);
}

function clearInboxPapers(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const cur = loadMemoBook(h);
  cur.inbox = [];
  return persistMemoBook(h, cur);
}

function applyMemoCodexSync(host, enableSync) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const codex = memoStorageLoadCodex(h);
  const unlocked = Object.assign({}, codex.unlocked || {});
  const curMemo = loadMemoBook(h, codex);
  const wantSync = Boolean(enableSync);
  curMemo.syncCodex = wantSync;
  let codexChanged = false;

  if (wantSync) {
    curMemo.order.forEach(page => {
      const ent = curMemo.entries[page];
      if (!ent) return;
      const name = ent.baseName || page;
      if (!unlocked[name]) {
        unlocked[name] = {
          ...(ent.stableId ? { stableId: ent.stableId } : {}),
          firstAt: ent.firstAt || '',
          region: ent.region || '',
          count: 1,
          sources: { story: false, memo: true, manual: false },
          syncedFromMemo: true
        };
        codexChanged = true;
      }
    });
  } else {
    Object.keys(unlocked).forEach(name => {
      if (unlocked[name]) {
        const entry = unlocked[name];
        const sources = { story: entry.sources ? Boolean(entry.sources.story) : !entry.syncedFromMemo,
          memo: Boolean(entry.sources?.memo || entry.syncedFromMemo), manual: Boolean(entry.sources?.manual) };
        sources.memo = false;
        const hasIndependentSource = sources.story || sources.manual;
        if (hasIndependentSource) {
          unlocked[name] = { ...entry, sources, syncedFromMemo: false };
        } else if (entry.syncedFromMemo || sources.memo) {
          // Null is a scalar overwrite under merge-only host deep-merge semantics.
          unlocked[name] = null;
          if (curMemo.entries[name]) curMemo.entries[name].crossSave = true;
        }
        codexChanged = true;
      }
    });
  }

  if (codexChanged && typeof h.insertOrAssignVariables === 'function') {
    try { memoIdentityWriteUnlocks(h, unlocked); } catch (e) { /* ignore */ }
  }
  persistMemoBook(h, curMemo);
  return { codex: { unlocked }, memoBook: curMemo, codexChanged };
}


function loadMemoShare(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  try {
    if (typeof h.getVariables === 'function') {
      const cv = h.getVariables({ type: 'chat' }) || {};
      const ms = cv[MEMO_STORAGE_VAR_MEMO_SHARE];
      if (ms && typeof ms === 'object' && ms.active && ms.name) {
        return {
          active: true,
          mode: ms.mode === 'image' ? 'image' : 'text',
          name: String(ms.name),
          firstAt: String(ms.firstAt || ''),
          region: String(ms.region || ''),
          groupName: String(ms.groupName || ''),
          crossSave: Boolean(ms.crossSave),
          noteText: String(ms.noteText || ''),
          armedAt: Number(ms.armedAt) || 0
        };
      }
    }
  } catch (e) { /* ignore */ }
  return null;
}

function setMemoShare(host, payload) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const p = payload || {};
  const cleanName = String(p.name || '').trim();
  if (!cleanName || typeof h.insertOrAssignVariables !== 'function') return null;
  const obj = {
    active: true,
    mode: p.mode === 'image' ? 'image' : 'text',
    name: cleanName,
    firstAt: String(p.firstAt || ''),
    region: String(p.region || ''),
    groupName: String(p.groupName || ''),
    crossSave: Boolean(p.crossSave),
    noteText: String(p.noteText || '').slice(0, 4000),
    armedAt: Date.now()
  };
  try {
    h.insertOrAssignVariables({ [MEMO_STORAGE_VAR_MEMO_SHARE]: obj }, { type: 'chat' });
    return obj;
  } catch (e) {
    return null;
  }
}

function clearMemoShare(host) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (typeof h.insertOrAssignVariables !== 'function') return false;
  try {
    h.insertOrAssignVariables({ [MEMO_STORAGE_VAR_MEMO_SHARE]: { active: false } }, { type: 'chat' });
    return true;
  } catch (e) {
    return false;
  }
}

function memoStorageAwardPages(h, prior, { identity, autoMint, newNames, repeats, unlocked, floor, when, turnKey, makeDedupKey }) {
  const newlyGrantedPages = [], inboxAdded = [];
  if (autoMint && !newNames.length && !repeats.length) return { newlyGrantedPages, inboxAdded };
  // Load the pre-turn codex so automatic pages always carry their true origin floor.
  const memo = loadMemoBook(h, prior);
  const manualMode = !autoMint;
  let dirty = memo.manualMode !== manualMode;
  memo.manualMode = manualMode;
  const seen = new Set(memo.seenInboxKeys);
  const pending = new Set(memo.inbox.map(row => row.dedupKey));
  const visit = (name, repeat) => {
    const dedupKey = makeDedupKey(name);
    const entry = identity.entry(name);
    const previous = memo.entries[name];
    const meta = {
      tier: entry?.tier || previous?.tier || '', iconKey: entry?.iconKey || previous?.iconKey || '',
      firstAt: repeat ? when : unlocked[name].firstAt, region: (repeat || unlocked[name]).region,
      ...(floor != null ? { originFloor: floor } : {})
    };
    if (repeat || !autoMint) {
      if (seen.has(dedupKey) || pending.has(dedupKey)) return;
      if (memo.torn[name] && (!repeat || memo.ackedTurnKey === turnKey)) return;
      const sheet = normalizeInboxItem({ ...meta, name, baseName: name, dedupKey });
      if (!sheet) return;
      memo.inbox = [sheet, ...memo.inbox].slice(0, 40);
      if (repeat) inboxAdded.push(sheet);
      dirty = true;
    } else {
      if (memo.torn[name]) { delete memo.torn[name]; dirty = true; }
      // Preserve a cross-save archive and give this journey its own writable page.
      const page = previous?.crossSave ? `${name}（新途）` : name;
      if (!memo.entries[page]) {
        memo.entries[page] = { ...meta, name: page, note: '', updatedAt: 0,
          ...(page === name ? {} : { baseName: name, crossSave: false }) };
        if (!memo.order.includes(page)) memo.order.push(page);
        newlyGrantedPages.push(page);
        dirty = true;
      }
    }
    if (!seen.has(dedupKey)) { seen.add(dedupKey); dirty = true; }
  };
  for (const name of newNames) visit(name, null);
  for (const hit of repeats) visit(hit.name, hit);
  if (dirty) {
    memo.seenInboxKeys = [...seen].slice(-120);
    persistMemoBook(h, memo);
  }
  return { newlyGrantedPages, inboxAdded };
}

function recordCodexFromSnapshot(host, snapshot, extra) {
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  if (!snapshot || typeof h.getVariables !== 'function' || typeof h.insertOrAssignVariables !== 'function') return null;
  if (extra?.pureChassisMode ?? loadPureChassisMode(h)) return null;

  const cur = memoStorageLoadCodex(h, extra);
  const identity = memoIdentityFor(h);
  const unlocked = Object.assign({}, cur.unlocked);
  const t = snapshot.time;
  const when = memoStorageFormatSnapshotTimestamp(t);
  const where = (snapshot.currentRegion && snapshot.currentRegion.shortName) || '';
  const hasMsgId = extra && extra.msgId != null && String(extra.msgId) !== '';
  const floor = hasMsgId && Number.isSafeInteger(Number(extra.msgId)) ? Number(extra.msgId) : null;
  const turnKey = buildTurnKey(snapshot, extra && extra.msgId);
  const makeDedupKey = n => (hasMsgId ? `${turnKey}|${n}` : `${turnKey}|${when}|${n}`);
  const newlyUnlocked = [];
  const hitList = [];
  const seenTurnNames = new Set();

  const recordHit = (value, regLabel) => {
    const name = identity.name(value);
    if (!name || seenTurnNames.has(name)) return;
    seenTurnNames.add(name);
    hitList.push({ name, region: regLabel || where });
  };

  if (snapshot.currentRegion?.special) recordHit(snapshot.currentRegion.special.name, where);
  if (snapshot.currentSubRegion?.special) recordHit(snapshot.currentSubRegion.special.name, where);
  recordHit((snapshot.localSpecial ?? snapshot.localSurprise)?.name, where);
  recordHit(snapshot.phenology?.picked?.name, where);
  for (const entry of extra?.deliveredEntries || []) if (!entry.disabled) recordHit(entry.name, where);

  const loreCat = extra && extra.loreCatalog;
  const blkSet = new Set(Array.isArray(extra && extra.blacklistNames) ? extra.blacklistNames.map(String) : loadBlacklist(h));
  const muteSet = new Set(Array.isArray(extra && extra.mutedNames) ? extra.mutedNames.map(String) : loadMutedPool(h));
  const suppressed = new Set([...blkSet, ...muteSet].map(key => identity.name(key, 'weather')));
  const isSuppressed = n => suppressed.has(identity.name(n, 'weather'));
  const hasEnabled = n => !loreCat?.byName?.[n]?.disabled;
  if (Array.isArray(snapshot.globalPhenomena)) {
    snapshot.globalPhenomena.forEach(gp => {
      if (gp && gp.name && hasEnabled(gp.name) && !isSuppressed(gp.name)) {
        recordHit(gp.name, '阿斯塔利亚全境');
      }
    });
  }

  // Also record any enabled lorebook phenomena explicitly enclosed in the configured brackets inside the AI story body
  const aiTexts = extra && Array.isArray(extra.aiTexts) ? extra.aiTexts : [];
  const weatherBracket = (extra && extra.weatherBracket) || loadWeatherBracket(h);
  let narrativeMatchedCount = 0;
  if (aiTexts.length) {
    const cleanBody = memoStorageExtractNarrativeBody(aiTexts[0]);
    const entries = [...(loreCat?.enabled || loreCat?.all || []), ...(extra?.phenologyEntries || [])];
    const hits = memoStorageBracketedLoreEntries(cleanBody, entries, weatherBracket);
    narrativeMatchedCount = hits.length;
    for (const entry of hits) recordHit(entry.name, where);
  }

  const repeatHits = [];
  hitList.forEach(hit => {
    const { name, region } = hit;
    const prior = unlocked[name];
    if (!prior) {
      unlocked[name] = { firstAt: when, region: region || where, count: 1,
        sources: { story: true, memo: false, manual: false }, syncedFromMemo: false };
      newlyUnlocked.push(name);
    } else {
      const priorSources = prior.sources || {};
      unlocked[name] = { ...prior, sources: { story: true, memo: Boolean(priorSources.memo), manual: Boolean(priorSources.manual) },
        syncedFromMemo: false, revoked: false };
      if (!unlocked[name].firstAt && when) unlocked[name].firstAt = when;
      if (!unlocked[name].region && (region || where)) unlocked[name].region = region || where;
      repeatHits.push(hit);
    }
    if (floor != null) {
      const row = unlocked[name];
      const storyFloors = Array.from(new Set([...(Array.isArray(row.storyFloors) ? row.storyFloors : []), floor]))
        .filter(Number.isSafeInteger).sort((a, b) => a - b);
      const storyHistory = [...(Array.isArray(row.storyHistory) ? row.storyHistory : [])];
      if (!storyHistory.some(x => x && x.floor === floor)) storyHistory.push({ floor, firstAt: when, region: region || where });
      storyHistory.sort((a, b) => a.floor - b.floor);
      unlocked[name] = { ...row, storyFloors, storyHistory, count: storyFloors.length, revoked: false };
    }
  });

  if (hitList.length) {
    try { memoIdentityWriteUnlocks(h, unlocked); } catch (e) { /* ignore */ }
  }
  const { newlyGrantedPages, inboxAdded } = memoStorageAwardPages(h, cur, {
    identity, autoMint: extra?.autoMintMemo !== false, newNames: newlyUnlocked, repeats: repeatHits, unlocked, floor, when, turnKey, makeDedupKey
  });

  return { unlocked, newlyUnlocked, newlyGrantedPages, inboxAdded, narrativeMatchedCount, hitNames: hitList.map(x => x.name) };
}

module.exports = {
  memoStorageBracketedLoreEntries, memoStorageExtractNarrativeBody,
  memoStorageFormatSnapshotTimestamp, recordCodexFromSnapshot, memoStorageLoadCodex, loadFavoriteMemes, addFavoriteMeme, removeFavoriteMeme,
  listMemoVaultSnapshots, saveMemoVaultSnapshot, exportMemoDiaryText, importMemoDiaryText,
  loadMemoBook, saveMemoNote, toggleMemoPin, renameMemoGroup, upsertMemoSticker,
  removeMemoSticker, buildTurnKey, ackMemoTurn, tearMemoPage, claimInboxPaper, dismissInboxPaper,
  clearInboxPapers, applyMemoCodexSync, loadMemoShare, setMemoShare, clearMemoShare
};
