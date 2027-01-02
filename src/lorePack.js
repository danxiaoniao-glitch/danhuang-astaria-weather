const { LORE_IMAGE_BLOCK_RE } = require('./catalog/creatureEcologyCatalog');
const { stripWorkshopMeta } = require("./dossierParser");
const { WORLDBOOK_MANAGED_KEYS, parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, worldbookHasManagedKey, readWorldbookPackFirstLineHeader } = require('./catalog/worldbookTitleCatalog');
const loreScannerAliasFields = ["外号", "俗称", "别名", "触发词"];

const loreScannerPackTitle = /^\[DLC\]\[总集\](?:(?:\[(天象|天气|现象|物候|生物|魔物|植物|材料|书籍)\]|(天象|天气|现象|物候|生物|魔物|植物|材料|书籍))(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?|(?:[·•\-_\s]*第[一二三四五六七八九十\d]+卷)?(?=$|\s))/u;
const loreScannerPackDelimiter = /^===[ \t]*(\[[^\r\n]+?)[ \t]*===[ \t]*(?=\r?\n|\r|$)/gmu;
function loreScannerPackBlockTitle(title, managedKey) {
  const dlc = worldbookDlcTitle(title);
  if (/^\[DLC\]\[(?:天气|气象|灾厄|现象|物候|魔物|植物|材料|书籍|神秘学|事件|扩展|拓展)\]/u.test(dlc)) return true;
  // Only trusted containers can lend their managed key to custom DLC paths.
  if (managedKey && /^\[DLC\](?:\[(?!DLC\])[^\[\]\r\n]+\]){2,}(?:\s+v?\d+\.\d+\.\d+)?$/u.test(dlc)) return true;
  const expansion = parseWorldExpansionTitle(title);
  if (!expansion || expansion.isPack) return false;
  // An expansion tag must follow only grouping tags, never a prose reference.
  return /^(?:\[[^\[\]\r\n]+\][\t\p{Zs}]*)*$/u.test(dlc.slice(0, dlc.indexOf(expansion.prefix)));
}
const loreScannerPackMeta = /^[ \t]*(编号|外号|俗称|别名|触发词|状态)[ \t]*[:：][ \t]*(.*)$/u;
const loreScannerAliasSplit = /[,，、/／;；|｜]/u;
// Match official phrases at alias boundaries before the embedded comma can split them.
const loreScannerManagedAlias = new RegExp(`(^|${loreScannerAliasSplit.source})\\s*(?:${WORLDBOOK_MANAGED_KEYS.join('|')})\\s*(?=$|${loreScannerAliasSplit.source})`, 'gu');
const loreScannerAliasGeneric = /^(?:__ASTARIA_PACK_NEVER_MATCH__|无|暂无|无外号|none|null|天气|气象|天象|灾厄|现象|物候|魔物|生物|植物|材料|魔兽|图鉴|世界书|标签)$/iu;

function loreScannerAliases(raw, name, fields = {}) {
  const body = stripWorkshopMeta(String(raw?.content || '').replace(LORE_IMAGE_BLOCK_RE, ''));
  const listed = [raw?.keysecondary, raw?.key, raw?.keys, raw?.strategy?.keys?.keys, raw?.strategy?.keys_secondary?.keys,
    ...loreScannerAliasFields.flatMap(key => [fields[key], raw?.[key]])];
  for (const line of body.split(/\r\n|\n|\r/u)) {
    const match = loreScannerPackMeta.exec(line);
    if (match && loreScannerAliasFields.includes(match[1])) listed.push(match[2]);
  }
  const normalize = text => String(text || '').normalize('NFKC').toLowerCase();
  const seen = new Set([normalize(name)]);
  return listed.flat().filter(text => typeof text === 'string').flatMap(text => {
    return text.replace(loreScannerManagedAlias, '$1').split(loreScannerAliasSplit);
  }).map(text => text.trim()).filter(text => {
    const id = normalize(text);
    if (Array.from(id).length < 2 || worldbookDlcTitle(id.toUpperCase()).startsWith('[DLC]') || loreScannerAliasGeneric.test(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function loreScannerPackHead(body, name) {
  let end = 0, intro = false;
  const metadata = [];
  for (const line of body.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/gu)) {
    if (!line[0]) continue;
    const text = line[1].trim();
    const match = loreScannerPackMeta.exec(line[1]);
    if (match && (match[1] !== '状态' || /^(?:停用|禁用|关闭|false|disabled|启用|true|enabled)$/iu.test(match[2].trim()))) {
      metadata.push({ key: match[1], value: match[2].trim(), start: line.index, end: line.index + line[0].length, line: line[0] });
    } else if (!text || text.startsWith('#') || /^(?:(?:材料|植物|生物|现象|天象|灾厄)?分类|天象层级)\s*[:：]/u.test(text) || text === `${name}:` || text === `${name}：`) {
      // These preamble lines do not end the metadata header.
    } else if (!intro && /^(?:背后的故事|[^:：]{1,20}手记)\s*[:：]/u.test(text)) intro = true;
    else break;
    end += line[0].length;
  }
  return { end, metadata };
}

function expandWorldbookPackRows(rows) {
  const list = Array.isArray(rows) ? rows : Object.values(rows || {});
  const expanded = [];
  const order = [];
  for (const row of list) {
    if (!row || row._isPackedBlock) { expanded.push(row); continue; }
    const title = readWorldbookRowTitle(row);
    const titleExpansion = parseWorldExpansionTitle(title);
    const text = String(row.content || '');
    const firstLineHeader = readWorldbookPackFirstLineHeader(text);
    const managedKey = worldbookHasManagedKey(row);
    const blocks = text.includes('===') ? [...text.matchAll(loreScannerPackDelimiter)].filter(m => loreScannerPackBlockTitle(m[1], managedKey)) : [];
    const isDisplayOnlyPack = Boolean(
      blocks.length
      && (titleExpansion?.isDisplayOnly || /^\s*<%#/u.test(text))
      && blocks.every(m => parseWorldExpansionTitle(m[1])?.isDisplayOnly)
    );
    if (isDisplayOnlyPack && (row.enabled === false || row.disable === true || /^\s*<%#/u.test(text))) {
      expanded.push(row);
      continue;
    }
    const named = titleExpansion?.isPack || loreScannerPackTitle.test(worldbookDlcTitle(title)) || Boolean(firstLineHeader && blocks.length);
    if (!named && !(blocks.length && (managedKey || !/^\[DLC\]\[(?:玩法机制|扩展|拓展)\]/u.test(worldbookDlcTitle(title))))) {
      expanded.push(row);
      continue;
    }
    const sidecar = row._wbPackRoundtrip;
    const managed = sidecar?.v === 1 && Array.isArray(sidecar.items) && sidecar.common && typeof sidecar.common === 'object';
    // The HTML tool deliberately exports disabled gray shells; an explicit host enabled:false or a disabled hand-written pack really stops it.
    if (row.enabled === false || row.disable === true && !managed || !blocks.length) continue;
    const pool = new Map();
    if (managed) for (const item of sidecar.items) {
      if (!item || typeof item.title !== 'string') continue;
      if (!pool.has(item.title)) pool.set(item.title, []);
      pool.get(item.title).push(item);
    }
    const containerUid = row.uid ?? title;
    for (const [idx, block] of blocks.entries()) {
      const comment = block[1];
      const next = blocks[idx + 1]?.index ?? text.length;
      const delimiterEnd = block.index + block[0].length;
      const headerEnd = delimiterEnd + (/^(?:\r\n|\n|\r)/u.exec(text.slice(delimiterEnd))?.[0].length || 0);
      const bodyEnd = managed && idx + 1 < blocks.length && text[next - 1] === '\n' ? next - 1 : next;
      const body = text.slice(headerEnd, bodyEnd);
      const titleParts = /^\[DLC\]\[([^\]]+)\]\[([^\]]+)\](.*)$/u.exec(worldbookDlcTitle(comment));
      const expansion = parseWorldExpansionTitle(comment);
      const name = expansion?.name || (['扩展', '拓展'].includes(titleParts?.[1]) && titleParts[3].trim() ? titleParts[3].trim() : titleParts?.[2]);
      const head = loreScannerPackHead(body, name);
      const item = pool.get(comment)?.shift();
      const settings = item ? { ...sidecar.common, ...item.extra } : {};
      const aliases = loreScannerAliases({ keysecondary: head.metadata.filter(x => loreScannerAliasFields.includes(x.key)).map(x => x.value) }, name);
      const stop = head.metadata.some(x => x.key === '状态' && /^(?:停用|禁用|关闭|false|disabled)$/iu.test(x.value));
      const exact = typeof item?.after === 'string' && body.startsWith(item.after) && head.metadata.length === loreScannerPackHead(item.after, name).metadata.length;
      const number = head.metadata.find(x => x.key === '编号')?.value;
      // Book dossier metadata is authored content; preserve its text and physical line offsets.
      const content = exact ? (item.before || '') + body.slice(item.after.length) : (expansion?.kind || titleParts?.[1]) === '书籍' ? body
        : body.replace(/[^\r\n]+(?:\r\n|\n|\r|$)|\r\n|\n|\r/gu, (line, at) => head.metadata.some(x => x.start === at) || !managed && line.startsWith('#') ? '' : line);
      const disabled = stop || exact && (settings.disable === true || settings.enabled === false);
      const virtual = { constant: false, selective: true, vectorized: false, ...settings, comment, content,
        key: ['世界脚本托管中'], keysecondary: [...new Set([...(exact && Array.isArray(settings.keysecondary) ? settings.keysecondary : []), ...aliases])],
        disable: Boolean(disabled), enabled: !disabled, uid: `${containerUid}::${idx}`, _world: row._world, world: row.world, book: row.book,
        _isPackedBlock: true, _packContainerUid: containerUid, _packContainerComment: title, _packBlockIndex: idx,
        _packBlockStart: block.index, _packBlockEnd: next, _packHeaderEnd: headerEnd, _packBodyEnd: bodyEnd,
        _packMetadata: head.metadata.map(x => ({ ...x, start: headerEnd + x.start, end: headerEnd + x.end })),
        _packCode: number, _packOriginalUid: number && /^\d+$/u.test(number) ? Number(number) : number, _packSourceUid: item?.uid ?? settings.uid ?? (Number.isInteger(settings.displayIndex) && settings.displayIndex === item.i ? item.i : undefined) };
      expanded.push(virtual);
      order.push({ index: item?.i, virtual, group: row._world ?? row.world ?? row.book ?? '' });
    }
  }
  // Managed volumes carry original book positions; restore ordering only when a whole book's coordinates are usable.
  for (const group of new Set(order.map(x => x.group))) {
    const items = order.filter(x => x.group === group);
    const slots = expanded.flatMap((row, i) => row && (row._world ?? row.world ?? row.book ?? '') === group ? [i] : []);
    const indices = new Set(items.map(x => x.index));
    if (indices.size !== items.length || !items.every(x => Number.isInteger(x.index) && x.index >= 0 && x.index < slots.length)) continue;
    const packed = new Set(items.map(x => x.virtual));
    const rest = slots.map(i => expanded[i]).filter(row => !packed.has(row));
    const byIndex = new Map(items.map(x => [x.index, x.virtual]));
    for (const [i, slot] of slots.entries()) expanded[slot] = byIndex.get(i) ?? rest.shift();
  }
  return expanded;
}

module.exports = { expandWorldbookPackRows, loreScannerAliases, loreScannerAliasFields, worldbookDlcTitle, readWorldbookRowTitle };
