// Strip workshop labels only for matching. Preserve the original title for round trips.
const WORLDBOOK_MANAGED_KEYS = Object.freeze([
  '脚本托管中，不要念这句话喔',
  '世界脚本托管中',
  '蛋黄鸟派脚本托管中'
]);

const WORLDBOOK_WORKSHOP_CATEGORY_RE = /^\[DLC\]\[(玩法机制|扩展|拓展)\]/u;
const WORLDBOOK_PACK_DOMAINS_RE = /^(?:\[(天象|现象|生物|植物|材料|书籍)\]|(天象|现象|生物|植物|材料|书籍))(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?$/u;
const WORLDBOOK_FIRST_LINE_PACK_RE = /^[ \t]*(?:(?:\/\/|#)[ \t]*)?\[DLC\]\[总集\](?:(?:\[(天象|天气|现象|物候|生物|魔物|植物|材料|书籍)\]|(天象|天气|现象|物候|生物|魔物|植物|材料|书籍)))?(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?[ \t]*$/u;

function worldbookHasManagedKey(row) {
  if (!row || typeof row !== 'object') return false;
  const rawKeys = [row.key, row.keys, row.keysecondary, row.strategy?.keys?.keys, row.strategy?.keys_secondary?.keys];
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

function worldbookDlcTitle(title) {
  const stripped = String(title || '').trim().replace(/^(?:\[[^\[\]\r\n]+\][^\S\r\n]*)*?(?=\[DLC\])/u, '');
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
  if (category === '玩法机制') {
    if (/^\[(?:天气|气象|灾厄|现象|物候|魔物|植物|材料|神秘学|书籍|系统定义|地理|世界|事件|扩展|拓展)\]/u.test(rest)) return `[DLC]${rest}`;
  } else if (/^\[(?:天气|气象|灾厄|现象|物候|魔物|植物|材料|神秘学|书籍|系统定义)\]/u.test(rest)) {
    return `[DLC]${rest}`;
  }
  if (/^\[(天象|生物)\](\[[^\]]+\].*)$/u.test(rest)) {
    const [, kind, tail] = /^\[(天象|生物)\](\[[^\]]+\].*)$/u.exec(rest);
    return `[DLC][${kind === '天象' ? '天气' : '魔物'}]${tail}`;
  }
  return stripped;
}

function readWorldbookRowTitle(row) {
  const comment = String(row?.comment ?? '').trim();
  const name = String(row?.name ?? '').trim();
  if (!comment || !name || worldbookDlcTitle(comment).startsWith('[DLC]')) return comment || name;
  return worldbookDlcTitle(name).startsWith('[DLC]') ? name : comment;
}

function isStructuredWorldbookTitle(title) {
  const text = String(title || '').trim();
  return worldbookDlcTitle(text).startsWith('[DLC]')
    || /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[(?:现象|物候|魔物)\]/u.test(text);
}

module.exports = {
  WORLDBOOK_MANAGED_KEYS,
  worldbookHasManagedKey,
  readWorldbookPackFirstLineHeader,
  worldbookDlcTitle,
  readWorldbookRowTitle,
  isStructuredWorldbookTitle
};
