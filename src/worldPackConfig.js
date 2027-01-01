const { effGeoHash } = require('./effectiveGeo');
const { parseWorldExpansionTitle, readWorldbookRowTitle, worldbookDlcTitle, isBridgeEntry, isStandaloneBridgeBookName, worldbookHeroHash, DEFAULT_NATIVE_OPENING_HERO, DEFAULT_GLOBAL_HERO_HASH } = require('./catalog/worldbookTitleCatalog');
const { stripWorkshopMeta, readLoreDossier, w3ReadDossier, extractImageItems } = require('./loreScanner');
const { stripXsmRuleSectionsForProse } = require('./xsmYamlCompiler');
const { domainFrozenDto } = require('./domainRegistry');

const worldPackBlockedKeyRe = /^(?:__proto__|prototype|constructor)$/;
const worldPackCommentUnwrapRe = /<%#(?!\s*astaria-(?:domain-manifest|custom-rules|rules|geo-patch|plugin|injection)\b)([\s\S]*?)%>/gu;
const worldPackPackedBlockRe = /^===[ \t]*(\[[^\r\n]+?)[ \t]*===[ \t]*(?=\r?\n|\r|$)/gmu;

const WORLD_PACK_HERO_DOMAIN_ALIASES = Object.freeze({
  开屏: 'opening', 序幕: 'opening', opening: 'opening',
  天象: 'weather', 天气: 'weather', weather: 'weather',
  生物: 'creature', 魔物: 'creature', 生灵: 'creature', creature: 'creature',
  植物: 'creature:plant', plant: 'creature:plant',
  现象: 'phenology', 物候: 'phenology', phenology: 'phenology',
  材料: 'material', material: 'material',
  书籍: 'book', book: 'book'
});

const WORLD_PACK_META_KEY_MAP = Object.freeze({
  包ID: 'packId', packId: 'packId',
  包名: 'packLabel', 世界包名: 'packLabel', packLabel: 'packLabel',
  包简介: 'packSummary', 简介: 'packSummary', packSummary: 'packSummary',
  包作者: 'packAuthor', 作者: 'packAuthor', packAuthor: 'packAuthor',
  包封面: 'packCover', 封面: 'packCover', packCover: 'packCover',
  关联世界书: 'relatedBooks', 关联书名: 'relatedBooks', relatedBooks: 'relatedBooks'
});

const WORLD_PACK_THEME_KEY_MAP = Object.freeze({
  主题名称: 'themeName', themeName: 'themeName',
  色调模式: 'mode', mode: 'mode', colorScheme: 'mode',
  主题预设: 'preset', 预设: 'preset', themePreset: 'preset', preset: 'preset',
  底色: 'paper', paper: 'paper',
  深底: 'inset', inset: 'inset',
  书壳色: 'jacketSolid', jacketSolid: 'jacketSolid',
  书壳暗部: 'jacket', jacket: 'jacket',
  主墨: 'ink', ink: 'ink',
  次墨: 'muted', muted: 'muted',
  强调色: 'accent', accent: 'accent',
  浅强调色: 'accentLight', accentLight: 'accentLight',
  选中胶囊底: 'activeBg', activeBg: 'activeBg',
  选中胶囊字: 'activeInk', activeInk: 'activeInk',
  分割线: 'border', border: 'border',
  圆角倍率: 'radiusScale', radiusScale: 'radiusScale',
  书脊暗影: 'spineOpacity', spineOpacity: 'spineOpacity',
  底纹图: 'watermarkUrl', watermarkUrl: 'watermarkUrl'
});

const WORLD_PACK_HERO_PROP_MAP = Object.freeze({
  扉页样式: 'tier', 样式: 'tier', style: 'tier', tier: 'tier',
  标题: 'title', 主标题: 'title', title: 'title',
  副标题: 'subtitle', 眉题: 'subtitle', subtitle: 'subtitle', eyebrow: 'subtitle',
  正文: 'detail', 导读: 'detail', 内容: 'detail', detail: 'detail',
  小字: 'note', 附注: 'note', note: 'note',
  亮点: 'highlights', highlights: 'highlights',
  按钮: 'cta', 按钮文案: 'cta', cta: 'cta'
});

function worldPackUnwrapText(raw) {
  const s = String(raw || '');
  return s.includes('<%#') ? s.replace(worldPackCommentUnwrapRe, '$1') : s;
}

function worldPackCleanStr(value, maxLen = 240) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

function worldPackCleanHttpsUrl(value) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s || !/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(s)
      || /[\s\p{Cc}\p{Cf}\\<>"']|%(?:0[\da-f]|1[\da-f]|20|7f)/iu.test(s)) return '';
  try {
    const u = new URL(s);
    return u.hostname && !u.username && !u.password && u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function worldPackNormalizeTier(raw, isOpening = false) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === '大' || v === 'large' || v === 'lg' || v === '全屏') return 'large';
  if (v === '中' || v === 'medium' || v === 'md' || v === '书笺') return 'medium';
  if (v === '小' || v === 'small' || v === 'sm' || v === '顶栏') return 'small';
  return isOpening ? 'large' : 'small';
}

function worldPackHeroHashPayload(hero) {
  if (!hero) return '';
  if (Array.isArray(hero.stages) && hero.stages.length) {
    const parts = hero.stages.map((st, idx) =>
      `stage${idx}:${st.title || ''}|${st.subtitle || ''}|${st.detail || ''}|${st.note || ''}`);
    return `tier=${hero.tier}|${parts.join('|')}`;
  }
  return `tier=${hero.tier}|${hero.title || ''}|${hero.subtitle || ''}|${hero.detail || ''}|${hero.note || ''}|${(hero.highlights || []).join(',')}`;
}


function worldPackParseRelatedBooks(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const inner = (s.startsWith('[') && s.endsWith(']') && !/^\[(?:DLC|世界)/iu.test(s))
    ? s.slice(1, -1)
    : s;
  return inner.split(/[,，、;\n]+/u)
    .map(part => part.trim().replace(/^(["'])(.*?)\1$/, '$2').trim())
    .filter(Boolean);
}

function worldPackIsStageKey(key) {
  return /^第[一二三四五六七八九十\d]+[幕章页]$/u.test(key) || /^stage[_\-\s]*\d+$/iu.test(key);
}

// Dual-state bounded parser: supports `Key: inline text` simultaneously with
// indented property subkeys (`扉页样式: 大`, `小字: ...`) and multi-line stage prose
// (including colon lines like `宇宙设定支持：fiona` that are prose, not control keys).
function parseWorldPackHeroMap(rawContent) {
  const meta = Object.create(null);
  const theme = Object.create(null);
  const heroes = Object.create(null);
  const source = stripWorkshopMeta(worldPackUnwrapText(rawContent));
  if (!source || source.length > 65536) return { meta, theme, heroes };

  let topIndent = -1;
  let activeHero = null;
  let activeHeroIndent = -1;
  let activeStage = null;
  let activeStageIndent = -1;
  let activeListTarget = null;
  let activeListIndent = -1;

  const unquote = val => String(val || '').trim().replace(/^(["'])(.*?)\1$/, '$2').trim();

  for (const rawLine of source.split(/\r?\n/)) {
    if (!rawLine.trim() || /^\s*(?:#|\/\/|```)/.test(rawLine)) continue;
    const indent = (/^[ \t]*/.exec(rawLine)?.[0] || '').replace(/\t/g, '  ').length;
    const trimmed = rawLine.trim();

    if (activeListTarget && indent > activeListIndent) {
      const item = trimmed.replace(/^[-•*]\s+/, '').trim();
      if (item) activeListTarget.push(unquote(item));
      continue;
    }
    activeListTarget = null;

    if (activeStage && indent <= activeStageIndent) activeStage = null;
    if (activeHero && indent <= activeHeroIndent) {
      activeHero = null;
      activeStage = null;
    }

    const kv = /^([^:：]+?)\s*[:：]\s*(.*?)\s*$/u.exec(trimmed);

    if (activeStage && indent > activeStageIndent) {
      if (kv) {
        const subKey = unquote(kv[1]);
        const mapped = Object.hasOwn(WORLD_PACK_HERO_PROP_MAP, subKey) ? WORLD_PACK_HERO_PROP_MAP[subKey] : '';
        if (mapped && mapped !== 'tier' && mapped !== 'highlights') {
          const val = unquote(kv[2]);
          if (mapped === 'detail') {
            if (val) activeStage.bodyLines.push(val);
          } else {
            activeStage[mapped] = val;
          }
          continue;
        }
      }
      activeStage.bodyLines.push(trimmed);
      continue;
    }

    if (activeHero && indent > activeHeroIndent) {
      if (kv) {
        const subKey = unquote(kv[1]);
        const val = unquote(kv[2]);
        if (!worldPackBlockedKeyRe.test(subKey)) {
          if (worldPackIsStageKey(subKey)) {
            const st = { key: subKey, title: val, subtitle: '', note: '', cta: '', bodyLines: [] };
            activeHero.rawStages.push(st);
            activeStage = st;
            activeStageIndent = indent;
            continue;
          }
          const mapped = Object.hasOwn(WORLD_PACK_HERO_PROP_MAP, subKey) ? WORLD_PACK_HERO_PROP_MAP[subKey] : '';
          if (mapped) {
            if (mapped === 'highlights') {
              if (val) {
                activeHero.highlights.push(...val.split(/[,，、|｜]/u).map(s => s.trim()).filter(Boolean));
              } else {
                activeListTarget = activeHero.highlights;
                activeListIndent = indent;
              }
            } else if (mapped === 'detail') {
              if (val) activeHero.bodyLines.push(val);
            } else {
              activeHero[mapped] = val;
            }
            continue;
          }
        }
      }
      activeHero.bodyLines.push(trimmed);
      continue;
    }

    if (!kv) continue;
    const key = unquote(kv[1]);
    const val = unquote(kv[2]);
    if (!key || worldPackBlockedKeyRe.test(key)) continue;
    if (topIndent < 0) topIndent = indent;

    if (Object.hasOwn(WORLD_PACK_META_KEY_MAP, key)) {
      const targetKey = WORLD_PACK_META_KEY_MAP[key];
      if (targetKey === 'relatedBooks') {
        meta.relatedBooks = [...(meta.relatedBooks || []), ...worldPackParseRelatedBooks(val)];
        if (!val) {
          activeListTarget = meta.relatedBooks;
          activeListIndent = indent;
        }
      } else {
        meta[targetKey] = val;
      }
      continue;
    }

    if (Object.hasOwn(WORLD_PACK_THEME_KEY_MAP, key)) {
      theme[WORLD_PACK_THEME_KEY_MAP[key]] = val;
      continue;
    }

    if (key === '状态' && /^(?:停用|禁用|关闭|false|disabled)$/iu.test(val)) {
      meta.disabled = true;
      continue;
    }

    const heroKey = Object.hasOwn(WORLD_PACK_HERO_DOMAIN_ALIASES, key)
      ? WORLD_PACK_HERO_DOMAIN_ALIASES[key]
      : key;
    const heroNode = {
      rawKey: key,
      domainKey: heroKey,
      tier: '',
      title: '',
      subtitle: '',
      note: '',
      cta: '',
      highlights: [],
      bodyLines: val ? [val] : [],
      rawStages: []
    };
    heroes[heroKey] = heroNode;
    activeHero = heroNode;
    activeHeroIndent = indent;
  }

  const normalizedHeroes = Object.create(null);
  for (const [heroKey, hNode] of Object.entries(heroes)) {
    const isOpening = heroKey === 'opening';
    const tier = worldPackNormalizeTier(hNode.tier, isOpening);
    const stages = hNode.rawStages
      .map((st, idx, arr) => {
        const detail = st.bodyLines.join('\n').trim();
        const title = worldPackCleanStr(st.title, 80);
        const subtitle = worldPackCleanStr(st.subtitle, 80);
        const note = worldPackCleanStr(st.note, 180);
        if (!title && !detail && !note) return null;
        return {
          title: title || worldPackCleanStr(hNode.title, 80) || '',
          subtitle: subtitle || worldPackCleanStr(hNode.subtitle, 80) || '',
          detail,
          note,
          cta: worldPackCleanStr(st.cta, 24) || (idx < arr.length - 1 ? '继续' : '步入图鉴')
        };
      })
      .filter(Boolean);

    const detail = hNode.bodyLines.join('\n').trim();
    const title = worldPackCleanStr(hNode.title, 80);
    const subtitle = worldPackCleanStr(hNode.subtitle, 80);
    const note = worldPackCleanStr(hNode.note, 180);
    const highlights = hNode.highlights.map(s => worldPackCleanStr(s, 80)).filter(Boolean).slice(0, 6);

    if (isOpening && !stages.length && (title || subtitle || detail || note)) {
      stages.push({
        title: title || subtitle || '',
        subtitle: title && subtitle ? subtitle : '',
        detail,
        note,
        cta: worldPackCleanStr(hNode.cta, 24) || '步入图鉴'
      });
    }

    if (!stages.length && !title && !subtitle && !detail && !note) continue;
    const built = {
      domainKey: heroKey,
      rawKey: hNode.rawKey,
      tier,
      title: stages[0]?.title || title,
      subtitle: stages[0]?.subtitle || subtitle,
      detail: stages[0]?.detail || detail,
      note: stages[0]?.note || note,
      highlights,
      ...(stages.length ? { stages } : {}),
      cta: worldPackCleanStr(hNode.cta, 24) || (tier === 'medium' ? '知悉' : '继续')
    };
    built.hash = worldbookHeroHash(worldPackHeroHashPayload(built));
    normalizedHeroes[heroKey] = built;
  }

  return { meta, theme, heroes: normalizedHeroes };
}

function worldPackValidId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-z0-9_-]{1,48}$/i.test(s) && !worldPackBlockedKeyRe.test(s) ? s : '';
}

function worldPackSynthesizeDisplayManifest({ packId, packLabel, pageLabel, rows, book }) {
  const domainId = `custom_pack_${effGeoHash(`${packId}:${pageLabel}`)}`;
  const entryPrefix = `[世界拓展-${packLabel}-${pageLabel}]`;
  const groupKeyRe = /^(?:分类|所属分类|类别|所属大区|大区|阵营|阵营归属|所属势力|阶位|层级|类型)$/u;
  const pillKeyRe = /^(?:子区|所属子区|定位标签|标签|安全等级|声望|地位|驻地|首府)$/u;
  const quoteKeyRe = /^(?:副标题|一句话定位|格言|箴言|引言|题记|摘要|简介)$/u;
  const imageKeyRe = /^(?:图鉴配图|配图|立绘|风景配图|徽记配图|地图配图|插图|封面)$/u;
  const lockedKeyRe = /^(?:暗层|暗面|秘辛|隐藏档案|机密|幕后真相|未公开设定)/u;
  const hookKeyRe = /^(?:入局钩子|剧情钩子|传闻|旅人见闻|线索|互动切口)$/u;

  const discoveredKeys = [];
  const seenKeys = new Set();
  const imageKeys = new Set();
  let sawPureProse = false;

  for (const r of rows) {
    const rawText = worldPackUnwrapText(r.content || '');
    const titleName = parseWorldExpansionTitle(readWorldbookRowTitle(r))?.name || '';
    const pre = w3ReadDossier({ ...r, content: rawText });
    const name = pre.parent || pre.fields['真名'] || pre.fields['名称'] || titleName;
    const body = stripWorkshopMeta(stripXsmRuleSectionsForProse(rawText, domainId));
    const prose = readLoreDossier(body, domainId, name);
    for (const line of rawText.split(/\r?\n/)) {
      const m = /^[ \t]*([^:：\[\]\r\n]{1,24}?)\s*[:：]/u.exec(line);
      if (m && imageKeyRe.test(m[1].trim()) && extractImageItems(rawText, [m[1].trim()]).length) {
        const ik = m[1].trim();
        imageKeys.add(ik);
        if (!seenKeys.has(ik)) { seenKeys.add(ik); discoveredKeys.push(ik); }
      }
    }
    const proseKeys = Object.keys(prose.fields).filter(k =>
      k && !worldPackBlockedKeyRe.test(k) && k !== '默认遮罩' && k !== '状态' && k !== '真名' && k !== '名称' && k !== '别名');
    if (prose.travelerNoteLabel && prose.travelerNote && !proseKeys.includes(prose.travelerNoteLabel)) {
      proseKeys.push(prose.travelerNoteLabel);
    }
    for (const k of proseKeys) {
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        discoveredKeys.push(k);
      }
    }
    if (!proseKeys.length && !imageKeys.size && prose.publicBody && prose.publicBody.trim()) {
      sawPureProse = true;
    }
  }

  if (sawPureProse && !seenKeys.has('概述')) {
    seenKeys.add('概述');
    discoveredKeys.push('概述');
  }
  if (!discoveredKeys.length) {
    discoveredKeys.push('概述');
  }

  let groupByField = '';
  let subtitleField = '';
  let pillCount = 0;
  const fields = [];

  for (const key of discoveredKeys.slice(0, 16)) {
    const isLocked = lockedKeyRe.test(key);
    let slot = 'section';
    let type = 'textarea';
    if (imageKeys.has(key) || imageKeyRe.test(key)) {
      slot = 'illustration';
      type = 'text';
    } else if (!groupByField && groupKeyRe.test(key) && !isLocked) {
      groupByField = key;
      slot = 'pill';
      type = 'text';
      pillCount++;
    } else if (pillCount < 4 && pillKeyRe.test(key) && !isLocked) {
      slot = 'pill';
      type = 'text';
      pillCount++;
    } else if (!subtitleField && quoteKeyRe.test(key) && !isLocked) {
      subtitleField = key;
      slot = 'quote';
      type = 'textarea';
    } else if (hookKeyRe.test(key)) {
      slot = 'hook';
      type = 'textarea';
    }
    fields.push({
      key,
      label: key,
      type,
      slot,
      visibility: isLocked ? 'locked' : 'public'
    });
  }

  return {
    id: domainId,
    label: pageLabel,
    book: book || '',
    entryPrefix,
    mode: 'codex_only',
    allowCrossBookEntries: true,
    isVirtualDisplayPack: true,
    packId,
    packLabel,
    fields,
    codexView: {
      layoutPreset: 'dossier',
      hideWhenLocked: false,
      ...(groupByField ? { groupByField } : {}),
      ...(subtitleField ? { subtitleField } : {})
    }
  };
}

function worldPackExpandAllRows(rawRows) {
  const list = Array.isArray(rawRows) ? rawRows : Object.values(rawRows || {});
  const out = [];
  for (const row of list) {
    if (!row || isBridgeEntry(row)) continue;
    const unwrapped = worldPackUnwrapText(row.content || '');
    const blocks = unwrapped.includes('===') ? [...unwrapped.matchAll(worldPackPackedBlockRe)] : [];
    if (!blocks.length) {
      out.push({ row, title: readWorldbookRowTitle(row), unwrapped, isPacked: false });
      continue;
    }
    out.push({ row, title: readWorldbookRowTitle(row), unwrapped, isPacked: false });
    const containerUid = row.uid ?? readWorldbookRowTitle(row);
    for (const [idx, block] of blocks.entries()) {
      const comment = block[1];
      const next = blocks[idx + 1]?.index ?? unwrapped.length;
      const delimiterEnd = block.index + block[0].length;
      const headerEnd = delimiterEnd + (/^(?:\r\n|\n|\r)/u.exec(unwrapped.slice(delimiterEnd))?.[0].length || 0);
      const blockBody = unwrapped.slice(headerEnd, next);
      const virtualRow = {
        ...row,
        comment,
        content: blockBody,
        uid: `${containerUid}::${idx}`,
        _isPackedBlock: true
      };
      out.push({ row: virtualRow, title: comment, unwrapped: blockBody, isPacked: true });
    }
  }
  return out;
}

function readWorldPackRegistry(rawRows = [], explicitManifests = new Map()) {
  const expanded = worldPackExpandAllRows(rawRows);
  const allBookNames = new Set();
  const nativeBooks = new Set();

  for (const { row, title } of expanded) {
    const book = String(row._world ?? row.world ?? row.book ?? '').trim();
    if (book && !isStandaloneBridgeBookName(book)) allBookNames.add(book);
    const dlc = worldbookDlcTitle(title);
    if (book && /^\[DLC\]\[天气\]\[(?:世界天象总览|世界总览)/iu.test(dlc)) {
      nativeBooks.add(book);
    }
  }

  const packsById = new Map();
  const packLabelToId = Object.create(null);
  const worldToPackId = Object.create(null);
  const domainToPackId = Object.create(null);
  const themes = [];

  const ensurePack = (id, label, isNative = false) => {
    const cleanId = isNative || id === 'world' ? 'world' : id;
    let p = packsById.get(cleanId);
    if (!p) {
      p = {
        id: cleanId,
        label: cleanId === 'world' ? '世界' : (worldPackCleanStr(label, 48) || cleanId),
        isNative: cleanId === 'world',
        summary: '',
        author: '',
        coverUrl: '',
        books: new Set(),
        relatedBooks: new Set(),
        builtinDomains: new Set(),
        customDomainIds: [],
        rawHeroes: Object.create(null),
        theme: null,
        hasExplicitOpening: false
      };
      packsById.set(cleanId, p);
    } else if (label && !p.isNative && p.label === p.id) {
      p.label = worldPackCleanStr(label, 48) || p.label;
    }
    if (label && !worldPackBlockedKeyRe.test(label)) {
      packLabelToId[label] = p.id;
    }
    return p;
  };

  const resolvePackIdForLabel = (packLabel, explicitPackId) => {
    const validExplicit = worldPackValidId(explicitPackId);
    if (validExplicit) return validExplicit;
    if (!packLabel || packLabel === '世界') return 'world';
    if (Object.hasOwn(packLabelToId, packLabel)) return packLabelToId[packLabel];
    return `pack_${effGeoHash(packLabel)}`;
  };

  const bindBookToPack = (bookName, packId) => {
    const b = String(bookName || '').trim();
    if (!b || isStandaloneBridgeBookName(b) || nativeBooks.has(b) || packId === 'world') return;
    if (!Object.hasOwn(worldToPackId, b)) worldToPackId[b] = packId;
    const p = packsById.get(packId);
    if (p) p.books.add(b);
  };

  ensurePack('world', '世界', true);
  packLabelToId['世界'] = 'world';
  for (const nb of nativeBooks) packsById.get('world').books.add(nb);

  // Pass 1: Scan `[世界拓展-扉页]`, `[世界拓展-<包名>-扉页]`, `[世界拓展-<包名>-主题]`
  for (const { row, title, unwrapped } of expanded) {
    const exp = parseWorldExpansionTitle(title);
    if (!exp?.metaKind) continue;
    const parsed = parseWorldPackHeroMap(unwrapped);
    if (parsed.meta.disabled) continue;
    const book = String(row._world ?? row.world ?? row.book ?? '').trim();
    const effectiveLabel = worldPackCleanStr(parsed.meta.packLabel || exp.packLabel || '', 48);
    const packId = resolvePackIdForLabel(effectiveLabel, parsed.meta.packId);
    const pack = ensurePack(packId, effectiveLabel || (packId === 'world' ? '世界' : packId));
    if (parsed.meta.packLabel && !pack.isNative) pack.label = worldPackCleanStr(parsed.meta.packLabel, 48) || pack.label;
    if (parsed.meta.packSummary) pack.summary = worldPackCleanStr(parsed.meta.packSummary, 160);
    if (parsed.meta.packAuthor) pack.author = worldPackCleanStr(parsed.meta.packAuthor, 64);
    const cover = worldPackCleanHttpsUrl(parsed.meta.packCover);
    if (cover) pack.coverUrl = cover;
    if (book) bindBookToPack(book, pack.id);

    for (const rel of parsed.meta.relatedBooks || []) {
      pack.relatedBooks.add(rel);
      bindBookToPack(rel, pack.id);
      for (const existingBook of allBookNames) {
        if (existingBook === rel || existingBook.startsWith(rel)) {
          bindBookToPack(existingBook, pack.id);
        }
      }
    }

    if (Object.keys(parsed.theme).length) {
      const themeName = worldPackCleanStr(parsed.theme.themeName, 48)
        || (pack.isNative ? '原生主题' : `${pack.label} · 主题`);
      const watermarkUrl = worldPackCleanHttpsUrl(parsed.theme.watermarkUrl);
      const rawTheme = {
        ...parsed.theme,
        ...(watermarkUrl ? { watermarkUrl } : { watermarkUrl: undefined }),
        id: `pack:${pack.id}`,
        name: themeName,
        packId: pack.id,
        packLabel: pack.label
      };
      if (!watermarkUrl) delete rawTheme.watermarkUrl;
      rawTheme.hash = effGeoHash(JSON.stringify(rawTheme));
      pack.theme = rawTheme;
      const existingIdx = themes.findIndex(t => t.id === rawTheme.id);
      if (existingIdx >= 0) themes[existingIdx] = rawTheme;
      else themes.push(rawTheme);
    }

    if (exp.metaKind === 'hero') {
      for (const [hKey, hVal] of Object.entries(parsed.heroes)) {
        pack.rawHeroes[hKey] = hVal;
        if (hKey === 'opening') pack.hasExplicitOpening = true;
      }
    }
  }

  // Pass 2: Scan 3-tier entries (`[世界拓展-<包名>-<类型>]`) to bind worldbooks & collect pure-display groups
  const explicitPrefixKeys = new Set();
  for (const spec of explicitManifests.values()) {
    const pExp = parseWorldExpansionTitle(spec.entryPrefix || '');
    if (pExp?.label) {
      explicitPrefixKeys.add(`${pExp.packLabel || ''}::${pExp.label}`);
    }
  }

  const displayGroups = new Map();
  for (const { row, title, isPacked } of expanded) {
    const exp = parseWorldExpansionTitle(title);
    if (!exp || exp.metaKind) continue;
    const book = String(row._world ?? row.world ?? row.book ?? '').trim();
    if (exp.packLabel) {
      const packId = resolvePackIdForLabel(exp.packLabel, '');
      const pack = ensurePack(packId, exp.packLabel);
      if (book) bindBookToPack(book, pack.id);
      if (exp.domain) {
        pack.builtinDomains.add(exp.domain);
        if (exp.kind === '植物') pack.builtinDomains.add('plant');
      } else if (exp.isDisplayOnly && !exp.isPack) {
        const prefixKey = `${exp.packLabel}::${exp.label}`;
        const packClaimedByExplicit = [...explicitManifests.values()].some(spec => {
          const sExp = parseWorldExpansionTitle(spec.entryPrefix || '');
          if (!sExp || sExp.label !== exp.label) return false;
          if (sExp.packLabel) return sExp.packLabel === exp.packLabel;
          return spec.packId === pack.id || worldToPackId[spec.book] === pack.id;
        });
        if (!explicitPrefixKeys.has(prefixKey) && !packClaimedByExplicit) {
          const groupKey = `${pack.id}::${exp.label}`;
          let g = displayGroups.get(groupKey);
          if (!g) {
            g = { packId: pack.id, packLabel: exp.packLabel, pageLabel: exp.label, book, rows: [] };
            displayGroups.set(groupKey, g);
          }
          g.rows.push(row);
        }
      }
    } else if (!isPacked && exp.domain && book && Object.hasOwn(worldToPackId, book)) {
      const pack = packsById.get(worldToPackId[book]);
      if (pack) {
        pack.builtinDomains.add(exp.domain);
        if (exp.kind === '植物') pack.builtinDomains.add('plant');
      }
    }
  }

  // Also detect `[DLC][魔物|书籍|现象|天气|植物|材料]` entries inside worldbooks bound to a third-party pack
  for (const { row, title } of expanded) {
    const book = String(row._world ?? row.world ?? row.book ?? '').trim();
    if (!book || !Object.hasOwn(worldToPackId, book)) continue;
    const pack = packsById.get(worldToPackId[book]);
    if (!pack || pack.isNative) continue;
    const dlc = worldbookDlcTitle(title);
    const m = /^\[DLC\]\[(天气|气象|灾厄|现象|物候|魔物|生物|生灵|伴生|植物|材料|书籍)\]/u.exec(dlc);
    if (!m) continue;
    const k = m[1];
    if (/天气|气象|灾厄/.test(k)) pack.builtinDomains.add('weather');
    else if (/现象|物候/.test(k)) pack.builtinDomains.add('phenology');
    else if (k === '植物') { pack.builtinDomains.add('creature'); pack.builtinDomains.add('plant'); }
    else if (/魔物|生物|生灵|伴生/.test(k)) pack.builtinDomains.add('creature');
    else if (k === '材料') pack.builtinDomains.add('material');
    else if (k === '书籍') pack.builtinDomains.add('book');
  }

  // Pass 3: Bind explicit `astaria-domain-manifest:v1` specs to packs
  for (const spec of explicitManifests.values()) {
    const prefixExp = parseWorldExpansionTitle(spec.entryPrefix || '');
    let packId = 'world';
    let packLabel = '世界';
    if (spec.packId) {
      packId = spec.packId;
      packLabel = spec.packLabel || packsById.get(packId)?.label || spec.label;
    } else if (spec.packLabel || prefixExp?.packLabel) {
      packLabel = spec.packLabel || prefixExp.packLabel;
      packId = resolvePackIdForLabel(packLabel, '');
    } else if (spec.book && Object.hasOwn(worldToPackId, spec.book)) {
      packId = worldToPackId[spec.book];
      packLabel = packsById.get(packId)?.label || packId;
    }
    const pack = ensurePack(packId, packLabel);
    if (spec.packSummary && !pack.summary) pack.summary = worldPackCleanStr(spec.packSummary, 160);
    if (spec.packAuthor && !pack.author) pack.author = worldPackCleanStr(spec.packAuthor, 64);
    if (spec.packCover && !pack.coverUrl) pack.coverUrl = worldPackCleanHttpsUrl(spec.packCover) || pack.coverUrl;
    if (spec.book && pack.id !== 'world') bindBookToPack(spec.book, pack.id);
    if (!pack.customDomainIds.includes(spec.id)) pack.customDomainIds.push(spec.id);
    domainToPackId[spec.id] = pack.id;
  }

  // Pass 4: Synthesize virtual `codex_only` manifests for zero-code 3-tier pure display groups
  const virtualManifests = [];
  for (const group of displayGroups.values()) {
    const vSpec = worldPackSynthesizeDisplayManifest(group);
    if (explicitManifests.has(vSpec.id)) continue;
    virtualManifests.push(vSpec);
    const pack = ensurePack(group.packId, group.packLabel);
    if (!pack.customDomainIds.includes(vSpec.id)) pack.customDomainIds.push(vSpec.id);
    domainToPackId[vSpec.id] = pack.id;
  }

  // Resolve custom domain labels inside `pack.rawHeroes` (e.g. `白砂奇物:` -> `custom_ws_devices`)
  const allManifestSpecs = new Map([...explicitManifests.entries(), ...virtualManifests.map(v => [v.id, v])]);
  const packList = [];
  for (const pack of packsById.values()) {
    const resolvedHeroes = Object.create(null);
    if (pack.isNative && !pack.rawHeroes.opening) {
      resolvedHeroes.opening = DEFAULT_NATIVE_OPENING_HERO;
    }
    for (const [hKey, hVal] of Object.entries(pack.rawHeroes)) {
      resolvedHeroes[hKey] = hVal;
      if (!Object.hasOwn(WORLD_PACK_HERO_DOMAIN_ALIASES, hKey) && hKey !== 'opening') {
        const matchedCustomId = pack.customDomainIds.find(cid => {
          const spec = allManifestSpecs.get(cid);
          return spec && (spec.id === hKey || spec.label === hKey);
        });
        if (matchedCustomId && !resolvedHeroes[matchedCustomId]) {
          resolvedHeroes[matchedCustomId] = { ...hVal, domainKey: matchedCustomId };
        }
      }
    }
    const isThemeOnly = !pack.isNative
      && pack.builtinDomains.size === 0
      && pack.customDomainIds.length === 0
      && Object.keys(pack.rawHeroes).length === 0;
    packList.push({
      id: pack.id,
      label: pack.label,
      isNative: pack.isNative,
      isThemeOnly,
      summary: pack.summary,
      author: pack.author,
      coverUrl: pack.coverUrl,
      books: [...pack.books],
      relatedBooks: [...pack.relatedBooks],
      builtinDomains: [...pack.builtinDomains],
      customDomainIds: [...pack.customDomainIds],
      heroes: resolvedHeroes,
      hasExplicitOpening: pack.hasExplicitOpening,
      theme: pack.theme
    });
  }

  const registry = domainFrozenDto({
    defaultOpeningHero: DEFAULT_NATIVE_OPENING_HERO,
    defaultGlobalHeroHash: DEFAULT_GLOBAL_HERO_HASH,
    packs: packList,
    themes,
    worldToPackId: { ...worldToPackId },
    packLabelToId: { ...packLabelToId },
    domainToPackId: { ...domainToPackId }
  });

  return { registry, virtualManifests };
}

module.exports = {
  parseWorldPackHeroMap,
  readWorldPackRegistry
};
