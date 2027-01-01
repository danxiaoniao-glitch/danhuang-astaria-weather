// Strip workshop labels only for matching. Preserve the original title for round trips.
const WORLDBOOK_MANAGED_KEYS = Object.freeze([
  '脚本托管中，不要念这句话喔',
  '世界脚本托管中',
  '蛋黄鸟派脚本托管中'
]);

const BRIDGE_BOOK_NAME = '阿斯塔利亚同步';
const LEGACY_BRIDGE_BOOK_NAME = '阿斯塔利亚天象同步';
const BRIDGE_ENTRY_NAME = '[DLC][天气][前端同步注入]';
const LEGACY_BRIDGE_ENTRY_NAME = '[DLC][天气][前端天象同步注入]';
const BRIDGE_SLOT_INNER_TITLES = new Set([
  '前端同步注入',
  '前端天象同步注入',
  '前端生物生态注入',
  '前端自定义域汇总注入',
  '前端风物材料注入',
  '书籍按需注入',
  '书店目录与购书引导'
]);
const BRIDGE_EJS_VAR_RE = /<%[\s\S]*?\bgetLocalVar\s*\(\s*['"](astaria_(?:weather|creature|book|book_shop)_inject|astaria_inject_[a-z0-9_]+)['"]/u;

function isStandaloneBridgeBookName(name) {
  const clean = String(name ?? '').trim();
  return clean === BRIDGE_BOOK_NAME || clean === LEGACY_BRIDGE_BOOK_NAME;
}

function extractBridgeSlotVarKey(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object') return null;
  const content = String(rawEntry.content ?? '');
  if (!content.includes('getLocalVar')) return null;
  const m = BRIDGE_EJS_VAR_RE.exec(content);
  return m ? m[1] : null;
}

const WORLDBOOK_WORKSHOP_CATEGORY_RE = /^\[DLC\]\[(玩法机制|扩展|拓展)\]/u;
const WORLDBOOK_PACK_DOMAINS_RE = /^(?:\[(天象|现象|生物|植物|材料|书籍)\]|(天象|现象|生物|植物|材料|书籍))(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?$/u;
const WORLDBOOK_FIRST_LINE_PACK_RE = /^[ \t]*(?:(?:\/\/|#)[ \t]*)?\[DLC\]\[总集\](?:(?:\[(天象|天气|现象|物候|生物|魔物|植物|材料|书籍)\]|(天象|天气|现象|物候|生物|魔物|植物|材料|书籍)))?(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?[ \t]*$/u;

function worldbookHasManagedKey(row) {
  if (!row || typeof row !== 'object') return false;
  const primary = row.strategy?.keys;
  const rawKeys = [row.key, row.keys, row.keysecondary, Array.isArray(primary) ? primary : primary?.keys, row.strategy?.keys_secondary?.keys];
  for (const group of rawKeys) {
    const items = Array.isArray(group) ? group : typeof group === 'string' ? [group] : [];
    for (const item of items) {
      const clean = String(item ?? '').trim();
      if (WORLDBOOK_MANAGED_KEYS.includes(clean)) return true;
    }
  }
  return false;
}

function readWorldbookPackFirstLineHeader(content) {
  const text = String(content || '');
  const firstBreak = text.search(/\r\n|\n|\r/u);
  const firstLine = (firstBreak >= 0 ? text.slice(0, firstBreak) : text).replace(/^\uFEFF/u, '').trim();
  if (!firstLine) return null;
  const match = WORLDBOOK_FIRST_LINE_PACK_RE.exec(firstLine);
  if (!match) return null;
  return firstLine.replace(/^(?:\/\/|#)[ \t]*/u, '').trim();
}

function worldbookDlcTitle(title, { preserveCategory = false } = {}) {
  const rooted = String(title || '').trim().replace(/^(?:\[[^\[\]\r\n]+\][^\S\r\n]*)*?(?=\[DLC\])/u, '');
  const stripped = rooted.replace(/^\[DLC\][\t\p{Zs}]+(?=\[)/u, '[DLC]');
  if (preserveCategory) return stripped; // Manifest paths may explicitly include the workshop category.
  const catMatch = WORLDBOOK_WORKSHOP_CATEGORY_RE.exec(stripped);
  if (!catMatch) return stripped;
  const category = catMatch[1];
  const rest = stripped.slice(catMatch[0].length).trim();
  if (!rest) return stripped;
  const packMatch = WORLDBOOK_PACK_DOMAINS_RE.exec(rest);
  if (packMatch) return `[DLC][总集]${rest}`;
  if (/^\[(?:世界天象总览|世界总览)(?:\s*v?\d+\.\d+\.\d+)?\](?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][天气]${rest}`;
  if (/^(?:世界天象总览|世界总览)(?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][天气][${rest}]`;
  if (/^\[七曜星辰与群星司职总则(?:\s*v?\d+\.\d+\.\d+)?\](?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][神秘学]${rest}`;
  if (/^七曜星辰与群星司职总则(?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][神秘学][${rest}]`;
  if (/^\[(?:随机灾厄调度器|交融天象论)(?:\s*v?\d+\.\d+\.\d+)?\](?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][灾厄]${rest}`;
  if (/^(?:随机灾厄调度器|交融天象论)(?:\s*v?\d+\.\d+\.\d+)?$/iu.test(rest)) return `[DLC][灾厄][${rest}]`;
  if (/^\[(?:天气|气象|灾厄|现象|物候|魔物|生灵|伴生|植物|材料|神秘学|书籍|系统定义|图鉴定义)\]/u.test(rest)
      || (category === '玩法机制' && /^\[(?:地理|世界|事件|扩展|拓展)\]/u.test(rest))) return `[DLC]${rest}`;
  if (/^\[(天象|生物)\](\[[^\]]+\].*)$/u.test(rest)) {
    const [, kind, tail] = /^\[(天象|生物)\](\[[^\]]+\].*)$/u.exec(rest);
    return `[DLC][${kind === '天象' ? '天气' : '魔物'}]${tail}`;
  }
  return stripped;
}

// Recognition only: never replace the host's grouping/author suffix in the source row.
const WORLDBOOK_EXPANSION_KINDS = Object.freeze({
  天象:'天气', 天气:'天气', 气象:'气象', 灾厄:'灾厄', 现象:'现象', 物候:'物候',
  魔物:'魔物', 生物:'魔物', 生灵:'魔物', 伴生:'魔物', 植物:'植物', 材料:'材料', 神秘学:'神秘学', 书籍:'书籍'
});
const WORLDBOOK_EXPANSION_META_KINDS = Object.freeze({
  扉页: 'hero',
  主题: 'theme'
});
function parseWorldExpansionTitle(title) {
  const text = String(title || '').trim();
  if (!text.includes('[DLC') && !text.includes('[世界')) return null;
  const dlc = worldbookDlcTitle(text);
  if (/^\[DLC\]\[(?:天气|气象|灾厄|现象|物候|魔物|植物|材料|神秘学|书籍|系统定义|图鉴定义|总集)\]/u.test(dlc)) return null;
  const dlcBio = /^\[DLC\]\[(生物|生灵|伴生)\]/u.exec(dlc);
  const expTag = !dlcBio && /\[世界(?:拓展|扩展)[-:：－—]([^\[\]\r\n]+)\]/u.exec(text);
  const match = dlcBio || expTag;
  if (!match) return null;
  let packLabel = null;
  let label = match[1].trim();
  if (expTag) {
    const dashIdx = label.indexOf('-');
    if (dashIdx > 0 && dashIdx < label.length - 1) {
      const left = label.slice(0, dashIdx).trim();
      const right = label.slice(dashIdx + 1).trim();
      if (left && right) {
        packLabel = left;
        label = right;
      }
    }
  }
  const tail = match.input.slice(match.index + match[0].length).trim().replace(/^(?:\[[<>!][^\]]*\]\s*)+/u, '');
  const name = (/^\[([^\[\]]+)\]/u.exec(tail)?.[1] || tail.replace(/\[[<>!][^\]]+\]|\s*[（(][^（）()]*[)）](?=\s*(?:v?\d+(?:\.\d+)+)?$)/giu, '').replace(/\s*v?\d+(?:\.\d+)+$/iu, '')).trim();
  const kind = Object.hasOwn(WORLDBOOK_EXPANSION_KINDS, label) ? WORLDBOOK_EXPANSION_KINDS[label] : '';
  const metaKind = Object.hasOwn(WORLDBOOK_EXPANSION_META_KINDS, label) ? WORLDBOOK_EXPANSION_META_KINDS[label] : null;
  const domain = !kind ? null : /天气|气象|灾厄/.test(kind) ? 'weather' : /现象|物候/.test(kind) ? 'phenology'
    : /魔物|植物/.test(kind) ? 'creature' : kind === '书籍' ? 'book' : 'material';
  const isPack = label.endsWith('总集');
  const packBaseLabel = isPack ? label.slice(0, -2).trim() : '';
  const isBuiltinPack = isPack && (!packBaseLabel || Object.hasOwn(WORLDBOOK_EXPANSION_KINDS, packBaseLabel));
  const isDisplayOnly = Boolean(packLabel && !kind && !metaKind && !isBuiltinPack);
  return { packLabel, label, kind, metaKind, domain, name, isPack, isDisplayOnly, prefix: match[0] };
}

function readWorldbookRowTitle(row) {
  const comment = String(row?.comment ?? '').trim();
  const name = String(row?.name ?? '').trim();
  if (!comment || !name || parseWorldExpansionTitle(comment) || worldbookDlcTitle(comment).startsWith('[DLC]')) return comment || name;
  return parseWorldExpansionTitle(name) || worldbookDlcTitle(name).startsWith('[DLC]') ? name : comment;
}

function isStructuredWorldbookTitle(title) {
  const text = String(title || '').trim();
  return Boolean(parseWorldExpansionTitle(text)) || worldbookDlcTitle(text).startsWith('[DLC]')
    || /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[(?:现象|物候|魔物)\]/u.test(text);
}

function isBridgeEntry(rawEntry) {
  if (!rawEntry || typeof rawEntry !== 'object') return false;
  const wb = String(rawEntry._world || rawEntry.world || '').trim();
  if (isStandaloneBridgeBookName(wb)) return true;
  if (extractBridgeSlotVarKey(rawEntry)) return true;
  const nm = readWorldbookRowTitle(rawEntry);
  if (BRIDGE_SLOT_INNER_TITLES.has(nm) || BRIDGE_SLOT_INNER_TITLES.has(parseWorldExpansionTitle(nm)?.name)) return true;
  const dlc = worldbookDlcTitle(nm);
  const inner = /^\[DLC\]\[[^\]]+\]\[([^\]]+)\]/u.exec(dlc)?.[1]?.trim();
  return Boolean(inner && BRIDGE_SLOT_INNER_TITLES.has(inner));
}

function worldbookHeroHash(input) {
  const str = String(input || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (code < 0x80) {
      h ^= code; h = Math.imul(h, 0x01000193) >>> 0;
    } else if (code < 0x800) {
      h ^= 0xc0 | (code >> 6); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | (code & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
    } else if (code < 0x10000) {
      h ^= 0xe0 | (code >> 12); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | ((code >> 6) & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | (code & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
    } else {
      h ^= 0xf0 | (code >> 18); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | ((code >> 12) & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | ((code >> 6) & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
      h ^= 0x80 | (code & 0x3f); h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const DEFAULT_NATIVE_OPENING_STAGES = Object.freeze([
  Object.freeze({
    title: '项目创作者',
    subtitle: '',
    detail: '蛋黄鸟派 · 鼠鼠剧终',
    note: '喜欢《阿斯塔利亚 · 世界》的话，记得去帖子和创意工坊点个心哦',
    cta: '继续'
  }),
  Object.freeze({
    title: '致谢帮助者',
    subtitle: '',
    detail: '宇宙设定支持：fiona\n魔兽系统支持：hkg3\n图鉴立绘提供：大白兔泡芙',
    note: '',
    cta: '步入图鉴'
  })
]);

const DEFAULT_GLOBAL_HERO_HASH = worldbookHeroHash(
  'tier=large|stage0:项目创作者||蛋黄鸟派 · 鼠鼠剧终|喜欢《阿斯塔利亚 · 世界》的话，记得去帖子和创意工坊点个心哦|stage1:致谢帮助者||宇宙设定支持：fiona\n魔兽系统支持：hkg3\n图鉴立绘提供：大白兔泡芙|'
);

const DEFAULT_NATIVE_OPENING_HERO = Object.freeze({
  domainKey: 'opening',
  tier: 'large',
  title: '项目创作者',
  subtitle: '',
  detail: '蛋黄鸟派 · 鼠鼠剧终',
  note: '喜欢《阿斯塔利亚 · 世界》的话，记得去帖子和创意工坊点个心哦',
  stages: DEFAULT_NATIVE_OPENING_STAGES,
  hash: DEFAULT_GLOBAL_HERO_HASH,
  isDefaultNative: true
});

module.exports = {
  worldbookHeroHash,
  DEFAULT_NATIVE_OPENING_HERO,
  DEFAULT_GLOBAL_HERO_HASH,
  WORLDBOOK_MANAGED_KEYS,
  BRIDGE_BOOK_NAME,
  LEGACY_BRIDGE_BOOK_NAME,
  BRIDGE_ENTRY_NAME,
  LEGACY_BRIDGE_ENTRY_NAME,
  isStandaloneBridgeBookName,
  extractBridgeSlotVarKey,
  isBridgeEntry,
  worldbookHasManagedKey,
  readWorldbookPackFirstLineHeader,
  parseWorldExpansionTitle,
  worldbookDlcTitle,
  readWorldbookRowTitle,
  isStructuredWorldbookTitle
};
