const { weatherLegacyPresets, META_SKIP_NAMES, MICRO_NAMES, SOVEREIGN_NAMES, GRACE_NAMES, CELESTIAL_NAMES, MANA_NAMES, EXAMPLE_PAREN_RE, RHETORICAL_EXAMPLE_RE, MACRO_BROAD_ALIASES, DEFAULT_WEATHER_BRACKET, resolveWeatherBracket } = require('./catalog/weatherLoreCatalog');
const { readAstariaRuleBlock, normalizeWeatherRule, mergeAstariaRules, weatherPrunePresetConstraints, weatherMergeDossierRule, parseWeatherEffectFields } = require('./weatherRuleEngine');
const { compileXsmNaturalYaml, mergeThreeLayerRules, splitEntrySections, validateXsmIR, w3CompileRules, xsmFailClosedAdmission } = require('./xsmYamlCompiler');
const { xsmYamlLexicon } = require('./catalog/xsmLexiconCatalog');
const { readWorldbookEnvironmentText } = require('./environmentTextConfig');
// Dynamic Worldbook Scanner for Astaria Weather & Celestial DLC
// Scans enabled [DLC][天气][...] & [DLC][灾厄][...] entries from active SillyTavern worldbooks.
// Supports both existing 106-entry lorebook formats AND optional future metadata tags:
//   预报简介 / 天象层级 / 气象图标 / 适用大区 / 触发时段 / 适用月份

const { entryIdentity } = require('./entryIdentity');
const { hashStr } = require('./poolKernel');
const { REGIONS, SUBREGION_BY_ID } = require('./regions');
const loreScannerEphemerisCache = new Map();
const loreScannerEphemerisTitle = /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[(俗名|通用名)\]\[阿斯塔利亚实时星历\]$/u;

function loreScannerCompileEphemeris(content) {
  if (loreScannerEphemerisCache.has(content)) return loreScannerEphemerisCache.get(content);
  const matcher = /<%([_=-]?)([\s\S]*?)%>/g;
  let cursor = 0, trimNext = false, source = "let __out=''; const __esc=v=>String(v??'').replace(/[&<>\\\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\\\"':'&quot;',\"'\":'&#39;'}[c]));";
  for (const match of content.matchAll(matcher)) {
    let before = content.slice(cursor, match.index);
    if (trimNext) before = before.replace(/^\s+/, '');
    if (match[1] === '_') before = before.replace(/\s+$/, '');
    if (before) source += `__out+=${JSON.stringify(before)};`;
    const marker = match[1], code = match[2];
    if (marker === '=' || marker === '-') source += `__out+=${marker === '=' ? '__esc' : 'String'}((${code.trim()}));`;
    else if (code.trim()) source += `${code.replace(/^\s*_/, '').replace(/_\s*$/, '').trim()}\n`;
    trimNext = /_%>$/.test(match[0]);
    cursor = match.index + match[0].length;
  }
  let tail = content.slice(cursor);
  if (trimNext) tail = tail.replace(/^\s+/, '');
  source += `__out+=${JSON.stringify(tail)}; return __out;`;
  let fn = null;
  try {
    fn = new Function('stat_data', 'getMessageVar', 'getvar', 'window', 'localStorage', source);
  } catch {
    fn = null;
  }
  loreScannerEphemerisCache.set(content, fn);
  return fn;
}

function loreScannerFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) loreScannerFreeze(child);
  return Object.freeze(value);
}

function loreScannerEvaluateEphemeris(rows, statData, meteorDays) {
  try {
    if (!statData?.世界?.时间) return null;
    const row = (rows || []).find(item => {
      if (!item || item.disable === true || item.disabled === true || item.enabled === false) return false;
      const title = readWorldbookRowTitle(item);
      if (!loreScannerEphemerisTitle.test(title)) return false;
      const content = String(item.content || '');
      return content.includes('阿斯塔利亚全天体实时星历') &&
        content.includes('<阿斯塔利亚实时星历>') && content.includes('</阿斯塔利亚实时星历>') && content.includes('<%');
    });
    if (!row) return null;
    const title = readWorldbookRowTitle(row);
    const variant = loreScannerEphemerisTitle.exec(title)[1] === '通用名' ? 'canonical' : 'vernacular';
    const cloned = loreScannerFreeze(JSON.parse(JSON.stringify(statData)));
    const localStorage = Object.freeze({ getItem: key => key === 'asteria-sky:meteorDays' ? meteorDays ?? null : null });
    const readonlyWindow = Object.freeze({ localStorage, parent: Object.freeze({ localStorage }) });
    const readonlyGet = key => key === 'stat_data' ? cloned : null;
    const compile = loreScannerCompileEphemeris(String(row.content));
    if (typeof compile !== 'function') return null;
    const rendered = compile(cloned, readonlyGet, readonlyGet, readonlyWindow, localStorage);
    const matches = [...String(rendered || '').matchAll(/<阿斯塔利亚实时星历>([\s\S]*?)<\/阿斯塔利亚实时星历>/g)];
    if (matches.length !== 1) return null;
    const rawBlock = matches[0][1].trim();
    const rawLines = rawBlock.split(/\r?\n/);
    const lines = rawLines.map(line => line.trim()).filter(Boolean);
    const header = /^【基准时刻】(.+?)\s*\|\s*观测地：(.+?)\s*\|\s*天幕：(.+)$/u.exec(lines[0] || '');
    if (!header) return null;
    const items = [];
    let note = '', nightGlow = '', meteorForecast = '';
    for (const rawLine of rawLines.slice(1)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (!items.length && (line.startsWith('>') || line.startsWith('（注：'))) { note = line.replace(/^>\s*/, ''); continue; }
      const item = /^·\s+(.+?)(?:\[([^\]]+)\])?[：:]\s*(.+)$/.exec(line);
      if (item) {
        const cleanName = item[1].trim().replace(/^【+|】+$/g, '').trim();
        items.push({ raw: line, name: cleanName, color: (item[2] || '').trim(), detail: item[3].trim(), subLines: [] });
        continue;
      }
      const sub = /^└\s*(.+)$/.exec(line);
      if (sub && items.length) {
        const subText = sub[1].trim();
        items.at(-1).subLines.push(subText);
        if (subText.includes('月色')) nightGlow = subText;
        if (subText.includes('流星雨')) meteorForecast = subText;
      }
    }
    if (items.length < 2) return null;
    const dto = { active: true, variant, title,
      benchmark: { timeText: header[1].trim(), siteText: header[2].trim(), skyText: header[3].trim() }, note, nightGlow, meteorForecast, items, rawBlock };
    return loreScannerFreeze(dto);
  } catch { return null; }
}

const { poolAdmResolve, poolAdmParseGeo, poolAdmMonths, poolAdmPeriods } = require('./poolAdmission');
const { inspectWorldbookCompatibility } = require('./versioning');
const { CREATURE_IMAGE_FIELDS, LORE_IMAGE_BLOCK_RE, loreImageBlockPattern } = require('./catalog/creatureEcologyCatalog');
const { stripWorkshopMeta, parseIndentedFields } = require('./dossierParser');
const { expandWorldbookPackRows, loreScannerAliases, loreScannerAliasFields } = require('./lorePack');
const { parseWorldExpansionTitle, worldbookDlcTitle, readWorldbookRowTitle, worldbookHasManagedKey, isBridgeEntry } = require('./catalog/worldbookTitleCatalog');
const { rewriteOfficialPublicAssetUrl } = require('./catalog/releaseEndpointCatalog');







function extractField(content, labels) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}[ \\t]*[:：][ \\t]*([^\\r\\n]+)`, 'm');
    const m = re.exec(content);
    if (m && m[1]) return m[1].trim();
  }
  return '';
}

function loreScannerStripPrivateDossierFields(body) {
  let fieldIndent = null;
  return String(body || '').replace(/[^\r\n]+(?:\r\n|\n|\r|$)|\r\n|\n|\r/gu, line => {
    const value = line.replace(/(?:\r\n|\n|\r)$/u, '');
    const indent = /^[ \t]*/u.exec(value)[0].length;
    const field = loreW3Header.exec(value);
    if (field && loreScannerPrivateDossierFields.has(field[2])) { fieldIndent = indent; return ''; }
    if (fieldIndent !== null && (!value.trim() || indent > fieldIndent)) return '';
    fieldIndent = null;
    return line;
  });
}

function collectFields(content, labels) {
  const parts = [];
  for (const label of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*${label}[ \\t]*[:：][ \\t]*([^\\r\\n]+)`, 'm');
    const m = re.exec(content);
    if (m && m[1]) parts.push(m[1].trim());
  }
  return parts.join(' ');
}

// Image names & optional descriptions are frontend-only display metadata, never dossier keys or prompt prose.
function loreParseValidHttpImageUrl(rawValue) {
  const url = String(rawValue ?? '').trim().replace(/^["'“‘<]+|["'”’>]+$/g, '');
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) return '';
  try {
    const parsed = new URL(url);
    if (!parsed.hostname || parsed.username || parsed.password || /[\x00-\x1f\x7f]/.test(url)) return '';
    return rewriteOfficialPublicAssetUrl(url);
  } catch {
    return '';
  }
}

function extractImageItems(rawContent, labels = CREATURE_IMAGE_FIELDS) {
  const items = [], seen = new Set();
  const pattern = labels === CREATURE_IMAGE_FIELDS ? LORE_IMAGE_BLOCK_RE : loreImageBlockPattern(labels);
  const source = String(rawContent ?? '').replace(/<%[\s\S]*?%>/g, '');
  const unquote = text => String(text ?? '').trim().replace(/^["'“‘]|["'”’]$/g, '').trim();
  const sanitizeDesc = text => {
    const clean = unquote(text);
    return !clean || /^(?:javascript|data|vbscript|file|blob|about)\s*:/i.test(clean) ? '' : clean;
  };
  const itemSplitRe = /\s*[，,、；]\s*(?=(?:[^，,、；|｜:：\r\n]{1,48}\s*[|｜:：]\s*)?["'“‘<]*https?:\/\/)|(?<=\S)\s+(?=["'“‘<]*https?:\/\/)/i;
  for (const block of source.matchAll(pattern)) {
    let pendingTitle = '', pendingDesc = '';
    for (const rawLine of block[2].split(/\r\n?|\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      const isBullet = /^-\s+/.test(trimmed);
      if (isBullet) { pendingTitle = ''; pendingDesc = ''; }
      const bare = trimmed.replace(/^-\s+/, '').trim();
      if (!/https?:\/\/|!\[|<img\b/i.test(bare)) {
        const descLine = /^(?:简介|图注|说明|描述)\s*[:：]\s*(.+)$/u.exec(bare);
        if (descLine) {
          const d = sanitizeDesc(descLine[1]);
          if (d) {
            if (!isBullet && !pendingTitle && items.length && !items[items.length - 1].description) {
              items[items.length - 1].description = d;
            } else {
              pendingDesc = d;
            }
          }
          continue;
        }
        const titleLine = /^(?:标题|图名|名称)\s*[:：]\s*(.+)$/u.exec(bare);
        if (titleLine) {
          pendingTitle = unquote(titleLine[1]);
          continue;
        }
      }
      const normalized = bare
        .replace(/!\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g, ' $1 ')
        .replace(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))[^>]*>/gi,
          (_, q1, q2, q3) => ` ${q1 || q2 || q3 || ''} `)
        .replace(/([|｜:：])\s+(?=["'“‘<]*https?:\/\/)/gi, '$1');
      for (const part of normalized.split(itemSplitRe)) {
        const chunk = part.trim();
        if (!chunk) continue;
        // A pipe following a URL separates either multiple legacy URLs or an optional trailing description.
        const named = /^(?!["'“‘<]*https?:\/\/)([^|｜:：]+?)\s*[|｜:：]\s*(.+)$/i.exec(chunk);
        const rawKey = named ? unquote(named[1]) : '';
        const isGenericUrlKey = /^(?:链接|地址|图链|url)$/iu.test(rawKey);
        const title = isGenericUrlKey ? pendingTitle : (rawKey || pendingTitle);
        const rest = (named ? named[2] : chunk).trim();
        const segs = rest.split(/[|｜]/);
        const multiUrls = segs.length > 1 && /^["'“‘<\s]*https?:\/\//i.test(segs[1]);
        if (multiUrls) {
          for (const value of segs) {
            const url = loreParseValidHttpImageUrl(value);
            if (!url || seen.has(url)) continue;
            seen.add(url);
            items.push(pendingDesc ? { title, url, description: pendingDesc } : { title, url });
            pendingTitle = '';
            pendingDesc = '';
          }
        } else {
          const url = loreParseValidHttpImageUrl(segs[0]);
          if (!url || seen.has(url)) continue;
          const desc = segs.length > 1 ? (sanitizeDesc(segs.slice(1).join(' | ')) || pendingDesc) : pendingDesc;
          seen.add(url);
          items.push(desc ? { title, url, description: desc } : { title, url });
          pendingTitle = '';
          pendingDesc = '';
        }
      }
    }
  }
  return items;
}

function extractImageUrls(rawContent, labels) {
  return extractImageItems(rawContent, labels).map(item => item.url);
}

function readLoreImages(content) {
  const images = extractImageItems(content);
  const imageUrls = images.map(item => item.url);
  return { images, imageUrls, imageUrl: imageUrls[0] || '' };
}

const { normalizeGeoPatchPayload, getEffectiveGeo, effGeoHasOverlay, effGeoLegacyIds, effGeoLegacySubIds, effGeoResolveScope, effGeoScopeParents } = require('./effectiveGeo');
function extractGeoPatchesFromLorebooks(rawRows) {
  const patches=[],warnings=[];
  for (const [rowIndex,row] of Object.entries(rawRows||[])) {
    if (!row) continue;
    const rawContent=String(row.content||'');
    if (!rawContent.includes('astaria-geo-patch')) continue;
    const book=String(row._world??row.world??''), ordinalBase=Number(rowIndex)||0;
    const uid=Number.isFinite(row.uid)?row.uid:ordinalBase;
    let block=0;
    for(const match of rawContent.matchAll(/<%#\s*astaria-geo-patch:v1\s+([\s\S]*?)%>/g)) {
      const ordinal=ordinalBase*65536+block++;
      try {const patch=normalizeGeoPatchPayload(match[1]);patch.patchId||=`${book}:${uid}:${ordinal}`;patches.push({book,uid,ordinal,patch});}
      catch(error){warnings.push({code:error.code||'INVALID_PATCH',source:book,path:`${uid}:${error.path||ordinal}`});}
    }
  }
  return {patches,warnings};
}
function loreGeoMetadataOnly(row) { return /<%#\s*astaria-geo-patch:v1\b/.test(String(row?.content||'')) && !stripWorkshopMeta(row.content).trim(); }


// Dossier notes are editorial fields, not scene/trigger text. Keep the source on the record for
// codex rendering; this projection is shared by scanners and consumers that need public prose.
const DOSSIER_SYSTEM_FIELDS = new Set(('出现时段 出现日期 星期 时刻 出现时间 现象组 出现城市-区域 现象分类 现象性质 显现时机 现象烈度 关联趋势 适用大区 适用子区 常见地带 显现地带 时令倾向 时令 季节 景象 叙事钩子 旅途钩子 出现条件 安全度 安全 跨槽改写 稀有权重 现象归卷 材料引路 天象分类 天象层级 气象层级 灾厄等级 环境推力 预报简介 地图简介 影响大区 专属子区 精细子区 适用月份 触发倾向 触发时段 气象图标 图标 图鉴配图 配图 插图 图片 源头 交融源头 源头与门槛 环境条件 触发条件 出现门限 生态偏好 抽选调度 环境修正 伴生修正 跨槽余波 体型档位 食性角色 社会习性 生态位阶 全局显现').split(' '));
for (const key of '出现大区 出现子区 出现城市-区域 出现城市/区域 出现地貌 栖息地貌 栖息地 天色前提 影响 三维约束 三维偏好 性质与神秘学定性 远景钩子 核心定义 生物分类 植物分类 材料分类 品质与层级 生命层级 生态频率 作息偏好 外形 体型 能力 材料价值 来源生物 外观特征 特性与用途'.split(' ')) DOSSIER_SYSTEM_FIELDS.add(key);
const loreScannerAdmissionFields = ['刷新模式', '入池策略', '调度模式'];
const loreScannerPrivateDossierFields = new Set([...CREATURE_IMAGE_FIELDS, ...loreScannerAdmissionFields, ...loreScannerAliasFields, '编号', '状态', '转区必现', '兼任底色', '环境底色', '底色槽位', '科属']);
for (const key of [...loreScannerPrivateDossierFields, '持续时间', '影响广度', '显著度', '现象名称', '场景表现', '天象表现', '现象表现']) DOSSIER_SYSTEM_FIELDS.add(key);
const loreW3Domains={天气:['weather','weather'],气象:['weather','weather'],灾厄:['weather','disaster'],现象:['phenology'],物候:['phenology'],魔物:['creature','monster'],植物:['creature','plant'],材料:['material'],神秘学:['material'],书籍:['book','book']};
const loreW3BookHeaderKeys = new Set(['编号', '外号', '状态', '背后的故事']);
const loreW3BookIndentKeys = new Set(['稀有权重', '关联词']);
const loreW3Header=/^([ \t]*)([^\s:：][^:：]*?)\s*[:：][ \t]*(.*)$/;
const loreW3ExtraIndentKeys = new Set(['刷新模式', '入池策略', '调度模式', '转区必现', '生态定位', '生态频率', '生态频度', '生态族']);

function loreScannerParseTransitionGuarantee(rawValue) {
  const clean = String(rawValue ?? '').normalize('NFKC').trim();
  if (!clean || /^(?:无|没有|不启用|关闭|none|false|-|—)$/iu.test(clean)) return null;
  const tokens = clean.split(/[、,，/／|｜+\s]+/u).map(s => s.trim()).filter(Boolean);
  let enter = false;
  let leave = false;
  let unknown = false;
  for (const tok of tokens) {
    if (tok === '进入') enter = true;
    else if (tok === '离开') leave = true;
    else if (tok === '进出' || tok === '进入与离开') { enter = true; leave = true; }
    else unknown = true;
  }
  if (unknown || (!enter && !leave)) {
    return { valid: false, error: `无法识别转区必现配置「${clean}」（仅支持 进入、离开）`, value: null };
  }
  return { valid: true, value: Object.freeze({ enter, leave }) };
}
const loreW3AcquisitionSections = new Set(['获取与生长环境', '获取与保存方式']);
const loreW3UsageSections = new Set(['特性与用途', '特性', '用途']);
const loreW3IsIndentKey = key => DOSSIER_SYSTEM_FIELDS.has(key) || loreW3ExtraIndentKeys.has(key);
const loreW3SourceKey=raw=>JSON.stringify([String(raw._world??raw.world??raw.book??''),(raw._isPackedBlock ? raw._packSourceUid : raw.uid) ?? readWorldbookRowTitle(raw)]);

// A DLC category is authoritative. Only non-DLC titles may use the older prefixed [魔物] form.
function loreCreatureTitle(title) {
  return title.startsWith('[DLC]')
    ? /^\[DLC\](?:\[(魔物)\]|\[(?:扩展|拓展)\]\[(魔兽拓展(?:II|III)?|神兽拓展IV|亚龙拓展(?:III|V)|元素拓展VI|死灵拓展VII|异种拓展VIII)\])/.exec(title)
    : /^(?:\[[^\[\]\r\n]+\][^\S\r\n]*)*?\[(魔物)\]/u.exec(title);
}
const loreW3Management=name=>META_SKIP_NAMES.has(name.replace(/\s+v?\d+\.\d+\.\d+$/i,'').trim());
const LORE_W3_DOSSIER_CACHE_LIMIT = 2048;
const loreW3DossierCache = new Map();
const loreW3DossierStats = { hits: 0, misses: 0 };
function loreW3DossierCacheKey(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content ?? '');
  const title = worldbookDlcTitle(readWorldbookRowTitle(raw));
  const managed = worldbookHasManagedKey(raw) ? 1 : 0;
  const uid = raw.uid ?? '';
  const world = String(raw._world ?? raw.world ?? raw.book ?? '');
  return `${title}\u0000${managed}\u0000${uid}\u0000${world}\u0000${content.length}\u0000${hashStr(content)}`;
}
function loreHasCachedW3Dossier(raw) {
  const key = loreW3DossierCacheKey(raw);
  if (!key) return false;
  const hit = loreW3DossierCache.get(key);
  return Boolean(hit && hit.original === String(raw.content ?? ''));
}
function getW3DossierCacheStats() {
  return { hits: loreW3DossierStats.hits, misses: loreW3DossierStats.misses, size: loreW3DossierCache.size };
}
function resetW3DossierCacheStats({ clearEntries = false } = {}) {
  loreW3DossierStats.hits = 0;
  loreW3DossierStats.misses = 0;
  if (clearEntries) loreW3DossierCache.clear();
}
const loreW3DossierHintRe = /(?:书籍分类|出现大区|出现子区|出现城市[-/]区域|出现地貌|栖息地貌|栖息地|性质与神秘学定性|三维约束|三维偏好|天色前提)[ \t]*[:：]/u;
const loreWorkshopWrapperRe = /^\[DLC\]\[(?:玩法机制|扩展|拓展)\]/u;
const loreAstariaSubpackRe = /^\[DLC\]\[(?:扩展|拓展)\]\[([^\[\]\r\n]+)\]\[([^\[\]\r\n]+)\](?:\s+v?\d+\.\d+\.\d+)?$/u;
const loreAstariaExclusiveFieldKeys = ['三维约束', '三维偏好', '栖息地貌', '出现地貌', '天色前提', '性质与神秘学定性', '天象层级', '气象层级', '现象归卷', '现象烈度', '植物分类', '材料分类', '书籍分类'];
function isAstariaExtensionSubpackTitle(title) {
  return loreAstariaSubpackRe.test(worldbookDlcTitle(title));
}

// Chapter bodies are prose leaves, not nested W3 mappings. Only fold ordinary prose in > blocks.
function loreW3ChapterText(row, lines) {
  const block = row.value === '|' || row.value === '>';
  const body = lines.map(line => line.replace(/^[ \t]+/u, s => s.replace(/\t/g, '  ')).trimEnd());
  let common = Infinity;
  for (const line of body) {
    if (line) common = Math.min(common, line.search(/\S/u));
  }
  const parts = block || !row.value ? [] : [row.value];
  const structured = /^(?:\s|>|[-*+]\s|\d+[.)]\s|#|```)/u;
  let previous = '';
  for (const raw of body) {
    const line = raw.slice(common);
    if (!parts.length && !line) continue;
    if (row.value === '>' && previous && line && !structured.test(previous) && !structured.test(line)) {
      parts[parts.length - 1] += ` ${line}`;
    } else {
      parts.push(line);
    }
    previous = line;
  }
  return parts.join('\n').trimEnd();
}

function w3ReadDossier(raw) {
  const original=String(raw?.content??raw??'');
  const cacheKey = loreW3DossierCacheKey(raw);
  if (cacheKey) {
    const cached = loreW3DossierCache.get(cacheKey);
    if (cached && cached.original === original) {
      loreW3DossierStats.hits++;
      loreW3DossierCache.delete(cacheKey);
      loreW3DossierCache.set(cacheKey, cached);
      return cached;
    }
  }
  loreW3DossierStats.misses++;
  // Preserve physical line numbers while excluding workshop metadata from the parse copy.
  const body = original.replace(/<%[\s\S]*?%>/g, m => m.replace(/[^\r\n]/g, ' '))
    .replace(LORE_IMAGE_BLOCK_RE, m => m.replace(/[^\r\n]/g, ''));
  const lines=body.split(/\r\n|\n|\r/u), rows=lines.flatMap((text,i)=>{
    const m=loreW3Header.exec(text);return m?[{key:m[2],value:m[3].trim(),line:i+1,indent:m[1].length}]:[];
  });
  const title = worldbookDlcTitle(readWorldbookRowTitle(raw));
  const bookFallback = !title.startsWith('[DLC]') || loreAstariaSubpackRe.test(title)
    || (loreWorkshopWrapperRe.test(title) && worldbookHasManagedKey(raw));
  const isBook = parseWorldExpansionTitle(title)?.kind === '书籍' || title.startsWith('[DLC][书籍]')
    || (bookFallback && rows.some(r => r.indent <= 2 && r.key === '书籍分类'));
  if (isBook && body.includes('\t')) {
    for (const row of rows) row.indent = lines[row.line - 1].slice(0, row.indent).replace(/\t/g, '  ').length;
  }
  let headerEnd = 0;
  while (rows[headerEnd]?.indent === 0 && (isBook ? loreW3BookHeaderKeys.has(rows[headerEnd].key)
    : ['编号', '状态', ...loreScannerAliasFields].includes(rows[headerEnd].key))) headerEnd++;
  const [first, second, third] = rows.slice(headerEnd, headerEnd + 3);
  const noteRow=!isBook&&first?.value&&!DOSSIER_SYSTEM_FIELDS.has(first.key)&&second&&(!second.value&&third?.indent>second.indent||DOSSIER_SYSTEM_FIELDS.has(second.key))?first:null;
  const headIndex = headerEnd + (noteRow ? 1 : 0);
  const head=rows[headIndex];
  const child=rows[headIndex + 1];
  const parent=head&&!head.value&&!DOSSIER_SYSTEM_FIELDS.has(head.key)&&child?.indent>head.indent?head:null;
  let indent = parent ? child.indent : head?.indent ?? 0;
  const warnings = [];
  if (parent) {
    let minIndent = child.indent;
    let minKeyIndent = child.indent;
    // Inspect only the current dossier and require a known field at its shallowest child level.
    for (let i = headIndex + 2; i < rows.length; i++) {
      const row = rows[i];
      if (row.indent <= parent.indent) break;
      minIndent = Math.min(minIndent, row.indent);
      if (loreW3IsIndentKey(row.key)) minKeyIndent = Math.min(minKeyIndent, row.indent);
    }
    if (minKeyIndent === minIndent && minKeyIndent < indent) {
      const { uid = null } = raw ?? {};
      const name = parent.key;
      warnings.push({
        code: 'W3_DOSSIER_INDENT_RECOVERED', name, uid, source: String(raw?._world ?? raw?.world ?? raw?.book ?? ''),
        line: child.line, firstIndent: indent, adoptedIndent: minKeyIndent,
        message: `「${name}」${uid == null ? '' : `（UID ${uid}）`}第 ${child.line} 行首字段缩进为 ${indent} 格，已按 ${minKeyIndent} 格解析。`
      });
      indent = minKeyIndent;
    }
  }
  const recoveredFirstField = parent && child.indent > indent;
  const direct = [];
  for (const [i, row] of rows.entries()) {
    if (i < headerEnd || row === noteRow || row === parent || (parent && row.line <= parent.line)) continue;
    if (row.indent === indent || (row === child && recoveredFirstField)) {
      direct.push(row === child && recoveredFirstField ? { ...row, indent } : row);
      continue;
    }
    // This is a resource prose boundary, not a general unindent rule for system keys inside mappings.
    const previous = direct.at(-1);
    if (isBook && parent && row.indent === indent + 2 && loreW3BookIndentKeys.has(row.key) && previous?.key !== '正文章节') {
      const uid = raw?.uid ?? null;
      warnings.push({ code: 'W3_BOOK_FIELD_INDENT_RECOVERED', severity: 'warning', name: parent.key, uid,
        source: String(raw?._world ?? raw?.world ?? raw?.book ?? ''), key: row.key, line: row.line,
        actualIndent: row.indent, expectedIndent: indent,
        message: `「${parent.key}」第 ${row.line} 行「${row.key}」缩进为 ${row.indent} 格，已按 ${indent} 格解析。` });
      direct.push({ ...row, indent });
      continue;
    }
    const next = rows[i + 1];
    if (row.indent === indent + 2 && loreW3AcquisitionSections.has(previous?.key)
        && (previous.value || rows[i - 1]?.line === previous.line)
        && loreW3UsageSections.has(row.key) && (!row.value || (next?.line === row.line + 1 && next.indent >= row.indent))) {
      direct.push({ ...row, indent });
    }
  }
  function readRecord(row,endLine,chapter = false){
    if (chapter) {
      const text = loreW3ChapterText(row, lines.slice(row.line, endLine - 1));
      return { ...row, endLine: endLine - 1, text, children: [] };
    }
    const continuation=lines.slice(row.line,endLine-1).join('\n').trimEnd();
    const children=rows.filter(r=>r.line>row.line&&r.line<endLine&&r.indent>row.indent);
    const childIndent=Math.min(...children.map(c=>c.indent));
    const directChildren=children.filter(c=>c.indent===childIndent);
    const chapters = isBook && row.key === '正文章节';
    return {...row,endLine:endLine-1,text:[row.value,continuation].filter(Boolean).join('\n').trim(),children:directChildren.map((c,i)=>readRecord(c,directChildren[i+1]?.line??endLine,chapters))};
  }
  const records=Object.create(null),fields=Object.create(null),recordList=[];
  for(const [i,r] of direct.entries()){
    const record = readRecord(r, direct[i + 1]?.line ?? lines.length + 1);
    records[r.key]=record;fields[r.key]=record.text;
    recordList.push({...record,rawText:lines.slice(record.line-1,record.endLine).join('\n').trimEnd()});
  }
  const bookHeader = isBook ? Object.fromEntries(rows.slice(0, headerEnd).map((row, i) => [row.key, readRecord(row, rows[i + 1]?.line ?? lines.length + 1).text])) : null;
  const bookNote = bookHeader && rows.slice(0, headerEnd).find(row => row.key === '背后的故事');
  const note=bookNote ? {label:bookNote.key,line:bookNote.line,text:bookHeader[bookNote.key]}
    : noteRow ? {label:noteRow.key,line:noteRow.line,text:readRecord(noteRow,second.line).text} : null;
  const w3=(isBook && Object.hasOwn(fields, '书籍分类')) || ['出现大区','出现子区','出现城市-区域','出现城市/区域','出现地貌','栖息地貌','栖息地','性质与神秘学定性','三维约束','三维偏好','天色前提'].some(k=>Object.hasOwn(fields,k));
  const result={w3,fields,records,recordList,note,parent:parent?.key??null,body:body.trim(),original,warnings,...(isBook ? { bookHeader } : {})};
  if (cacheKey) {
    if (loreW3DossierCache.size >= LORE_W3_DOSSIER_CACHE_LIMIT) {
      const oldestKey = loreW3DossierCache.keys().next().value;
      if (oldestKey !== undefined) loreW3DossierCache.delete(oldestKey);
    }
    loreW3DossierCache.set(cacheKey, result);
  }
  return result;
}

function classifyWorldbookEntry(raw, options) {
  if(!raw||typeof raw!=='object'||loreGeoMetadataOnly(raw)||isBridgeEntry(raw))return null;
  const content=String(raw.content||'');
  if(/^\s*<%#\s*astaria-(?:domain-manifest|plugin|geo-patch|injection)\b/.test(content))return null;
  const originalTitle=readWorldbookRowTitle(raw);
  const title=worldbookDlcTitle(originalTitle);
  // A quoted or broken DLC root is not a bare dossier title.
  if (!title.startsWith('[DLC]') && title.includes('[DLC]')) return null;
  const explicit=/^\[DLC\]\[(天气|气象|灾厄|现象|物候|魔物|植物|材料|神秘学|书籍)\](?:\[([^\]]+)\])?(.*)$/.exec(title);
  const expansion = !explicit && parseWorldExpansionTitle(originalTitle);
  if (expansion) {
    if (!expansion.kind || loreW3Management(expansion.name)) return null;
    const dossier = w3ReadDossier(raw);
    const name = (dossier.parent || dossier.fields['真名'] || dossier.fields['名称'] || expansion.name).trim();
    const [domain, subkind] = loreW3Domains[expansion.kind];
    const role = expansion.kind === '神秘学' ? 'occultMeta' : domain === 'phenology' && (raw.constant || raw.strategy?.type === 'constant' || /总览|参数说明/.test(name)) ? 'meta' : 'entry';
    return name && !loreW3Management(name) ? {domain,subkind,role,name,sourceKey:loreW3SourceKey(raw)} : null;
  }
  const legacyPhenomenon=!explicit ? /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[现象\]\[([^\]]+)\]/u.exec(title) : null;
  const legacyCreature=!explicit&&!legacyPhenomenon ? loreCreatureTitle(title) : null;
  const managedKey=!explicit ? worldbookHasManagedKey(raw) : false;
  const subpackMatch=!explicit&&!legacyPhenomenon ? loreAstariaSubpackRe.exec(title) : null;
  if(!explicit && !legacyPhenomenon && !legacyCreature && title.startsWith('[DLC]') && !managedKey && !subpackMatch) return null;
  const workshopForeign=loreWorkshopWrapperRe.test(title) && !managedKey && !subpackMatch;
  const needDossier=(explicit && !(explicit[2]||explicit[3].trim())) || Boolean(legacyPhenomenon || legacyCreature)
    || (!explicit && !workshopForeign && (options?.allowDossierFallback !== false || managedKey || Boolean(subpackMatch)) && loreW3DossierHintRe.test(content));
  const dossier=needDossier?w3ReadDossier(raw):null;
  let route=explicit&&loreW3Domains[explicit[1]], name=explicit&&(explicit[2]||explicit[3].trim()||dossier?.parent||originalTitle), role='entry';
  if(explicit?.[1]==='神秘学')role='occultMeta';
  if(!route && !workshopForeign && dossier?.w3 && (options?.allowDossierFallback !== false || managedKey || Boolean(subpackMatch))){
    const markers=[['天象层级','天气'],['气象层级','天气'],['现象归卷','现象'],['现象分类','现象'],['生物分类','魔物'],['植物分类','植物'],['材料分类','材料'],['书籍分类','书籍']];
    const found=[...new Set(markers.filter(([k])=>Object.hasOwn(dossier.fields,k)).map(([,d])=>d))];
    const subpackVerified=!subpackMatch || managedKey || loreAstariaExclusiveFieldKeys.some(k=>Object.hasOwn(dossier.fields,k));
    if(found.length===1 && subpackVerified){
      route=loreW3Domains[found[0]];
      const cleanRawName=subpackMatch ? subpackMatch[2].trim() : title.replace(loreWorkshopWrapperRe,'').replace(/^\[([^\[\]]+)\]$/u,'$1').trim();
      name=(dossier.parent||cleanRawName||originalTitle).replace(/^.+天象[-－]/,'');
    }
  }
  if(!route){
    if(!legacyPhenomenon&&!legacyCreature)return null;
    route=loreW3Domains[legacyPhenomenon?'现象':'魔物'];
    // Flat legacy cards may have their leading 真名 parsed as the introductory note.
    const leadingName = ['真名', '名称'].includes(dossier?.note?.label) ? dossier.note.text : '';
    name = legacyPhenomenon?.[1] || dossier?.fields['真名'] || dossier?.fields['名称'] || dossier?.parent
      || leadingName || title.replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
  }
  const [domain,subkind]=route;
  if(domain==='weather'&&loreW3Management(name||'')||domain==='phenology'&&(raw.constant===true||raw.strategy?.type==='constant'||/总览|参数说明/.test(name)))role='meta';
  return name?{domain,subkind,role,name:name.trim(),sourceKey:loreW3SourceKey(raw)}:null;
}

function normalizeMacroCategory(rawCategory, entryName = '', fallbackLabel = '未分类') {
  const prefix = String(rawCategory || '').replace(/[（(][^）)]*[）)]/g, '').trim()
    .split(/\s*[-－—~～·/／|｜]\s*/)[0].trim();
  const name = String(entryName || '').trim();
  if (name && (prefix.includes(name) || (name.length >= 2 && prefix.length > 3 && prefix.includes(name.slice(-2))))) {
    return fallbackLabel;
  }
  return prefix || fallbackLabel;
}

function loreCreatureMacroCategory(classification) {
  const [kind, subtype = ''] = String(classification || '').trim().split(/\s*[-－—·]\s*/);
  if (/^自然/.test(kind)) return /^(亚龙|传说级)/.exec(subtype)?.[1] || '自然';
  if (/^人造造物/.test(kind)) return '魔造';
  return /^(亚龙|元素|不死|异种|魔造|传说级)/.exec(kind)?.[1] || null;
}

function w3ReadEntity(raw,classification=classifyWorldbookEntry(raw),dossier=w3ReadDossier(raw)) {
  if(!classification||!dossier.w3&&classification.role==='entry')return null;
  const {domain,subkind,role,name,sourceKey}=classification, fields=dossier.fields;
  const w3Id=`${domain}:${subkind?subkind+':':''}${sourceKey}`;
  const narrative = splitEntrySections(raw.content, subkind === 'plant' ? 'plant' : domain).narrativeBody.replace(/<%[\s\S]*?%>/g, '');
  const body = narrative.replace(LORE_IMAGE_BLOCK_RE, '').trim();
  const compiled=role==='entry'?w3CompileRules(dossier,subkind==='plant'?'plant':domain,getEffectiveGeo()):null;
  const resourceFallback = role !== 'entry' ? '' : subkind === 'plant' ? '奇异植物' : domain === 'material' ? '超凡材料' : '';
  const rawCategory = resourceFallback
    ? fields[subkind === 'plant' ? '植物分类' : '材料分类'] || ''
    : fields['植物分类'] || fields['材料分类'] || fields['生物分类'] || '';
  let admission = role==='entry' ? poolAdmResolve({name,body,fields,domain,subkind,disabled:raw.disable===true||raw.enabled===false,classification:fields['生物分类'],rule:compiled?.patch,summary:fields['景象']||fields['核心定义']||fields['外观特征']||''},{id:domain,hasPoolPrerequisites:()=>{
    if(subkind==='plant') return true; // The regional resource gates decide local eligibility.
    if(domain==='creature') return Number.isFinite(Number(fields['生命层级']))||Boolean(fields['三维偏好']||fields['三维约束']);
    if(domain==='phenology') return Boolean(compiled?.patch?.slotGates?.length||fields['安全度']||fields['安全']);
    return Boolean(fields['天象层级']||fields['气象层级']||fields['现象分类']||fields['现象归卷']);
  }}):null;
  if(compiled?.hasErrors)admission=xsmFailClosedAdmission(admission);
  const geoScope = role==='entry' ? compiled.geoScope ?? poolAdmParseGeo(fields,getEffectiveGeo()) : null;
  const rowTitle = readWorldbookRowTitle(raw);
  const expPackLabel = parseWorldExpansionTitle(rowTitle)?.packLabel || null;
  return rememberLoreAuthorSource({w3:true,id:w3Id,w3Id,sourceKey,domain,subkind,role,name,
    ...entryIdentity(subkind === 'plant' ? 'plant' : domain, raw, name, w3Id),title:rowTitle||name,admission,geoScope,aliases:loreScannerAliases(raw,name,fields),
    ecologyFamily: (() => { const value = String(fields['生态族'] || '').trim(); return value && !['无', '暂无'].includes(value) ? value : null; })(),
    disabled:raw.disable===true||raw.enabled===false,sourceWorld:raw._world??raw.world??raw.book??'',sourceUid:raw.uid,
    ...(expPackLabel ? { packLabel: expPackLabel } : {}),
    ...(compiled?{xsm:compiled,geoDenied:compiled.geoDenied,diagnostics:compiled.diagnostics}:{}),
    body,fields,fieldRecords:dossier.records,travelerNote:dossier.note?.text||'',travelerNoteLabel:dossier.note?.label||'',
    impactText:fields['影响']||'',impactLine:dossier.records['影响']?.line??null,
    ...(resourceFallback ? { classification: rawCategory, category: normalizeMacroCategory(rawCategory, name, resourceFallback) }
      : domain === 'creature' && role === 'entry' ? { classification: rawCategory, category: loreCreatureMacroCategory(rawCategory) || rawCategory }
        : { category: rawCategory }),
    allowedMonths:compiled?.patch.monthSpec?.allowedMonths||[],excludedMonths:compiled?.patch.monthSpec?.excludedMonths||[],
    allowedPeriods:compiled?.patch.periodSpec?.allowedPeriods||[],biomeIds:compiled?.patch.biomeIds||[],
    occultProperty:fields['性质与神秘学定性']||null,
    grade:fields['品质与层级']||null,appearance:fields['外观特征']||fields['外形']||'',usage:fields['特性与用途']||'',
    sourceCreature:fields['来源生物']||'',summary:fields['景象']||fields['核心定义']||fields['外观特征']||'',...readLoreImages(narrative),
    ...(compiled?{rule:compiled.patch,diagnostics:compiled.diagnostics}:{}),
  },raw);
}

const loreAuthorSources=new WeakMap();

// Keep only compiler evidence, not a second copy of the author's rule or source text.
// Expanded rows may be consumed by more than one parser. Frozen entries retain raw identity.
const loreCompilationFacts = new WeakMap();
function rememberLoreCompilation(raw, domain, dossier, legacy, natural, diagnostics) {
  const facts = loreCompilationFacts.get(raw) || new Map();
  facts.set(domain, Object.freeze({
    dossier: Object.keys(dossier?.sourceMap || {}).length > 0 || Boolean(natural?.ir?.items.some(item => item.dossier)),
    legacy: Object.keys(legacy || {}).length > 0,
    natural: Boolean(natural?.split?.hasNatural && natural.ir.items.some(item => !item.dossier)),
    error: Boolean(dossier?.hasErrors || natural?.hasErrors),
    overrides: (diagnostics || []).filter(row => row.code === 'LEGACY_BLOCK_OVERRIDDEN').length
  }));
  loreCompilationFacts.set(raw, facts);
}
function getLoreCompilation(entry, domain) {
  return loreCompilationFacts.get(getLoreAuthorSource(entry))?.get(domain);
}
function rememberLoreAuthorSource(entry,raw){loreAuthorSources.set(entry,raw);return entry;}
function getLoreAuthorSource(entry){return loreAuthorSources.get(entry);}
function readLoreDossier(body, domain, name, naturalSplit) {
  const split=naturalSplit||splitEntrySections(body,domain);
  const normalizedBody = stripWorkshopMeta(split.narrativeBody.replace(LORE_IMAGE_BLOCK_RE, ''));
  const parsed = parseIndentedFields(normalizedBody, { indent: split.sections[0]?.indent ?? 0 });
  const headers = parsed.lineEntries.filter(entry => entry.key);
  const [intro, shell, child] = headers;
  const isNamedShell = key => key === name || (domain === 'weather' && /^.+天象[-－]/.test(key));
  // Pack expansion preserves the authored card verbatim. Reuse the W3 reader's
  // structure and note extraction, only for a positively identified dossier shell.
  if (intro?.value && shell && !shell.value && shell.indent === intro.indent && child?.indent > shell.indent
      && !loreW3IsIndentKey(intro.key) && !loreW3IsIndentKey(shell.key) && isNamedShell(shell.key)) {
    const dossier = w3ReadDossier(normalizedBody);
    if (dossier.parent === shell.key && dossier.note && dossier.recordList.length) {
      const recordList = dossier.recordList;
      const cardIndent = Math.min(...recordList.map(record => record.indent));
      const cardMargin = new RegExp(`^[ \\t]{0,${cardIndent}}`, 'gm');
      const publicBody = recordList.filter(record => !loreScannerPrivateDossierFields.has(record.key))
        .map(record => record.rawText.replace(cardMargin, '')).join('\n');
      const sceneText = ['景象', '场景表现', '天象表现', '现象表现', '外观特征', '核心定义'].map(key => dossier.fields[key]).find(Boolean);
      return { fields: dossier.fields, recordList, summary: firstSentence(sceneText), travelerNoteLabel: dossier.note.label,
        travelerNote: dossier.note.text, publicBody, parseWarnings: dossier.warnings, unwrapped: true };
    }
  }
  const fields = Object.create(null);
  let first = true, afterCategory = false, key, indent, noteLabel = '', note = false;
  const noteLines = [], publicLines = [];
  for (const entry of parsed.lineEntries) {
    if (entry.blank) continue;
    const line = entry.raw;
    const m = entry.key ? { 1: ' '.repeat(entry.indent || 0), 2: entry.key, 3: entry.value || '' } : null;
    if (m && (key == null || afterCategory || m[1].length <= indent)) {
      key = m[2]; indent = m[1].length;
      // Actual weather books start with 自然天象-流星雨: etc. (optionally preceded by top-level 编号/手记); generated phenomenon drafts with 名称:.
      if ((first || m[1].length === 0) && !m[3].trim() && isNamedShell(key)) {
        key = undefined; afterCategory = domain === 'weather'; publicLines.push(line); continue;
      }
      const fieldIndent=split.sections[0]?.indent??0;
      note = !DOSSIER_SYSTEM_FIELDS.has(key) && (split.hasNatural
        ? !noteLabel&&m[1].length===fieldIndent
        : domain === 'phenology' ? first : afterCategory);
      first = false; afterCategory = domain === 'weather' && key === '天象分类';
      if (note) { noteLabel = key; noteLines.push(m[3]); }
      else fields[key] = m[3].trim();
    } else if (key != null && line.trim()) {
      if (note) noteLines.push(line.trim());
      else fields[key] = (fields[key] + '\n' + line.trim()).trim();
    }
    if (!note && !loreScannerPrivateDossierFields.has(key)) publicLines.push(line);
  }
  const sceneText = ['景象', '场景表现', '天象表现', '现象表现', '外观特征', '核心定义'].map(key => fields[key]).find(Boolean);
  return { fields, summary: firstSentence(sceneText), travelerNoteLabel: noteLabel, travelerNote: noteLines.join('\n').trim(), publicBody: publicLines.join('\n'), parseWarnings: parsed.warnings };
}

function firstSentence(text, maxLen = Infinity) {
  const clean = String(text || '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const cut = clean.split(/[。！？；\n]/)[0].trim();
  const res = cut || clean;
  if (res.length <= maxLen) return res;
  return res.slice(0, maxLen - 1) + '…';
}

function parseMonths(text) {
  const s = String(text || '');
  if (!s) return null;
  const set = new Set();

  // A leading short-hyphen is the W3 positive-month marker, not exclusion.
  for (const marked of s.matchAll(/(?:^|[、,，\s])-(\d{1,2})月/g)) {
    const month = Number(marked[1]);
    if (month >= 1 && month <= 12) set.add(month);
  }
  // Explicit numeric range like "4至8月" or "10至3月"; do not consume marked months.
  const rangeRe = /(?<!-)\b(\d{1,2})\s*[至到~—–]\s*(\d{1,2})\s*月/g;
  let m;
  while ((m = rangeRe.exec(s)) !== null) {
    const a = Number(m[1]), b = Number(m[2]);
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      let cur = a;
      for (let i = 0; i < 12; i++) {
        set.add(cur);
        if (cur === b) break;
        cur = cur === 12 ? 1 : cur + 1;
      }
    }
  }

  // Entries explicitly marked "全年 / 不依四季 / 无固定季节" without a numeric month window run all year
  if (set.size === 0 && /全年|四季皆|不依四季|无固定季节/.test(s)) {
    return null;
  }

  // A single 月 can qualify a list (10/11/12月) as well as a single month (4月与10月).
  const listRe = /(?:^|[^\d-])(\d{1,2}(?:(?:[ \t]*[/／、,，][ \t]*|[ \t]+)\d{1,2})*)\s*月/g;
  while ((m = listRe.exec(s)) !== null) {
    for (const digits of m[1].match(/\d+/g)) {
      const num = Number(digits);
      if (num >= 1 && num <= 12) set.add(num);
    }
  }

  // Seasonal words if no explicit numeric month found
  if (set.size === 0) {
    if (/初春|早春|暮春|春季|春末|春夏/.test(s)) [1, 2, 3].forEach(x => set.add(x));
    if (/盛夏|夏初|夏季|仲夏|春夏|夏秋/.test(s)) [4, 5, 6].forEach(x => set.add(x));
    if (/金秋|初秋|深秋|秋季|秋初|夏秋/.test(s)) [7, 8, 9].forEach(x => set.add(x));
    if (/寒冬|严冬|初冬|冬季|冬晨|冬夜|秋冬/.test(s)) [10, 11, 12].forEach(x => set.add(x));
  }

  return set.size ? Array.from(set).sort((a, b) => a - b) : null;
}

function parsePeriods(text) {
  const s = String(text || '')
    .replace(/直到入夜[^，。；\n]*/g, '')
    .replace(/入夜[^，。；\n]*(?:散去|消融|歇火|停歇)[^，。；\n]*/g, '')
    .replace(/随夜色[^，。；\n]*(?:散去|消融)[^，。；\n]*/g, '');
  if (!s) return null;
  if (/无关何时|昼夜皆|白天黑夜|白昼亦|昼夜不息|全天|全日|不限/.test(s)) return null;
  const set = new Set();
  if (/清晨|破晓|黎明|日出|上午|晨/.test(s)) set.add('morning');
  if (/白昼/.test(s)) ['morning', 'noon', 'dusk'].forEach(period => set.add(period));
  else if (/午后|正午|白天|烈日/.test(s)) set.add('noon');
  if (/黄昏|傍晚|日落|斜阳|日没|暮/.test(s)) set.add('dusk');
  if (/夜晚|深夜|入夜|夜空|夜幕|极夜|寒夜|暖夜|夏夜|冬夜|晴夜|夜/.test(s) && !/白夜|昼夜/.test(s)) set.add('night');
  return set.size ? Array.from(set) : null;
}

const EXCL_CLAUSE_RE = /(?:亦不可见|不可见|不会出现|绝不会|不发(?:生)?|罕有|极少波及)/;
/* Static lore parsing vocabulary is centralized in catalog/weatherLoreCatalog. */

function splitAreaClauses(rawText) {
  const parts = String(rawText || '').split(/[，。；;\n（）()]+/);
  const incl = [];
  const excl = [];
  for (const part of parts) {
    const cl = String(part || '').trim();
    if (!cl) continue;
    {
      const positive=cl.replace(/(?:^|\s)除([^，,；;]+?)(?:以外|之外|外)(?=$|\s)/g,(_,excluded)=>{excl.push(excluded);return '';}).trim();
      if(/(?:除外|不含)$/.test(positive)){excl.push(positive.replace(/(?:除外|不含)$/,''));continue;}
      if(!positive)continue;
      if(EXCL_CLAUSE_RE.test(positive))excl.push(positive);else incl.push(positive);
    }
  }
  return { incl, excl };
}

function resolveExcludedSets(exclClauses) {
  const excludedMacro = new Set();
  const excludedSub = new Set();
  for (const cl of exclClauses || []) {
    const geo=getEffectiveGeo(),legacyMacros=effGeoLegacyIds(cl),legacySubs=effGeoLegacySubIds(cl);
    legacyMacros.forEach(id=>excludedMacro.add(id));legacySubs.forEach(id=>excludedSub.add(id));
    let probe=cl;
    for(const token of [...legacyMacros.flatMap(id=>[id,...(geo.macroTerms[id]||[])]),...legacySubs.flatMap(id=>[id,...(geo.subTerms[id]||[])])].sort((a,b)=>b.length-a.length))if(token)probe=probe.replaceAll(token,'');
    for (const r of REGIONS) {
      const hasBroadMacro = probe.includes(r.name)
        || probe.includes(r.shortName)
        || (r.adminRegions || []).some(a => probe.includes(a))
        || (MACRO_BROAD_ALIASES[r.id] || []).some(a => probe.includes(a));
      const macroOnlySet = new Set([
        r.name,
        r.shortName,
        ...(r.adminRegions || []),
        ...(MACRO_BROAD_ALIASES[r.id] || [])
      ]);
      const subs = Array.isArray(r.subRegions) ? r.subRegions : [];
      const strictSubHits=loreMostSpecificSubs(probe,subs,macroOnlySet);
      if (hasBroadMacro && strictSubHits.length === 0) {
        excludedMacro.add(r.id);
      } else if (strictSubHits.length > 0 && strictSubHits.length < subs.length) {
        strictSubHits.forEach(sr => excludedSub.add(sr.id));
      } else if (r.keywords.some(kw => probe.includes(kw))) {
        excludedMacro.add(r.id);
      }
    }
  }
  return { excludedMacro, excludedSub };
}

function loreMostSpecificSubs(text,subs,ignored=new Set()){
  const hits=[];
  for(const sr of subs)for(const term of [sr.id,sr.name,...sr.keywords]){
    if(!term||ignored.has(term))continue;
    for(let start=text.indexOf(term);start>=0;start=text.indexOf(term,start+term.length))hits.push({sr,start,end:start+term.length,length:term.length});
  }
  return [...new Set(hits.filter(a=>!hits.some(b=>b.length>a.length&&b.start<=a.start&&b.end>=a.end)).map(x=>x.sr))];
}

function parseRegionIds(text, allowAllContinent) {
  const raw = String(text || '');
  // Split by delimiters (including ; and parens) so trailing exclusion clauses like "；白港亦不可见" are cleanly isolated
  const { incl, excl } = splitAreaClauses(raw);
  const { excludedMacro } = resolveExcludedSets(excl);
  const s = incl.join(' ');
  const filterExcl = ids => ids.filter(id => !excludedMacro.has(id));

  if (!s) {
    if (allowAllContinent) {
      return filterExcl(REGIONS.map(r => r.id));
    }
    return [];
  }
  if ((/全大陆|大陆任意|各陆地|各地皆|各地常见/.test(s) || allowAllContinent) && !/仅限/.test(s)) {
    return filterExcl(REGIONS.map(r => r.id));
  }
  const geo=getEffectiveGeo(), legacyIds=effGeoLegacyIds(s);
  const matched = new Set(legacyIds);
  const matchedTokens = legacyIds.flatMap(id=>geo.macroTerms[id]||[]);
  for(const sr of Object.values(SUBREGION_BY_ID))for(const term of [sr.id,sr.name,...sr.keywords]){
    if(term&&s.includes(term)){matched.add(sr.regionId);matchedTokens.push(term);}
  }
  for (const r of REGIONS) {
    if (s.includes(r.name)) { matched.add(r.id); matchedTokens.push(r.name); }
    if (s.includes(r.shortName)) { matched.add(r.id); matchedTokens.push(r.shortName); }
    for (const kw of r.keywords) {
      if (s.includes(kw)) {
        matched.add(r.id);
        matchedTokens.push(kw);
      }
    }
  }
  // Remove explicitly matched sub-place names before running generic terrain fallbacks
  // so named spots like "风泣雪原" or "暴风沙漠" don't bleed into unrelated regions via "雪原"/"沙漠".
  let genericProbe = s;
  matchedTokens.sort((a, b) => b.length - a.length);
  for (const tok of matchedTokens) {
    if (tok && genericProbe.includes(tok)) {
      genericProbe = genericProbe.split(tok).join(' ');
    }
  }
  if (/人类诸国|人类城镇|各大城邦|密集城邦|城邦|城市|主城|城镇|聚落|主要官道|村镇|街区|教堂|修道院/.test(genericProbe)) {
    matched.add('augustium');
    matched.add('solentis');
    matched.add('nosgard');
    matched.add('bernes_fog');
  }
  if (/极北|冰原|雪原/.test(genericProbe)) {
    matched.add('exile_frozen');
    matched.add('nosgard');
  }
  if (/草原/.test(genericProbe)) matched.add('beast_steppe');
  if (/沙漠|沙海/.test(genericProbe)) { matched.add('sahra'); matched.add('storm_desert'); }
  if (/无尽海|远洋|海港|港口|沿海|海岸/.test(genericProbe)) {
    matched.add('solentis');
    matched.add('elven_court');
    matched.add('bernes_fog');
    matched.add('nosgard');
  }
  if (/高山|群山|山巅|断崖/.test(genericProbe)) {
    matched.add('vania_peaks');
    matched.add('dragon_spine');
  }
  if (/湿地|沼泽/.test(genericProbe)) {
    matched.add('wailing_swamp');
    matched.add('dragon_spine');
  }
  if (/森林|林地|雨林/.test(genericProbe)) {
    matched.add('elven_court');
    matched.add('endless_trees');
  }
  if (matched.size === 0 && /荒野|废墟|古战场|地脉|各处|各地/.test(s)) {
    return filterExcl(REGIONS.map(r => r.id));
  }
  return filterExcl(Array.from(matched));
}

function parseSubRegionIds(explicitSubText, areaText, regionIds) {
  const allowedReg = new Set(Array.isArray(regionIds) ? regionIds : []);
  const srcExplicit = String(explicitSubText || '').trim();
  if (srcExplicit) {
    const out = new Set();
    effGeoLegacySubIds(srcExplicit).forEach(id=>out.add(id));
    loreMostSpecificSubs(srcExplicit,Object.values(SUBREGION_BY_ID)).forEach(sr=>out.add(sr.id));
    return out.size ? Array.from(out) : null;
  }

  const rawArea = String(areaText || '');
  const { excl } = splitAreaClauses(rawArea);
  const { excludedSub } = resolveExcludedSets(excl);
  const cleanedForExamples = rawArea
    .replace(EXAMPLE_PAREN_RE, '')
    .replace(RHETORICAL_EXAMPLE_RE, '');
  const { incl } = splitAreaClauses(cleanedForExamples);
  const area = incl.join(' ').trim();
  if ((!area || /全大陆|大陆任意|各陆地|各地皆|各地常见/.test(area)) && excludedSub.size === 0) return null;

  const narrowed = [];
  for (const r of REGIONS) {
    if (!allowedReg.has(r.id) || !Array.isArray(r.subRegions) || !r.subRegions.length) continue;
    const macroOnlySet = new Set([
      r.name,
      r.shortName,
      ...(r.adminRegions || []),
      ...(MACRO_BROAD_ALIASES[r.id] || [])
    ]);
    const strictSubHits = r.subRegions.filter(sr =>
      !excludedSub.has(sr.id) &&
      (area.includes(sr.name) || (sr.keywords || []).some(kw => !macroOnlySet.has(kw) && area.includes(kw)))
    );
    const mentionsExplicitMacro = area.includes(r.name)
      || area.includes(r.shortName)
      || (r.adminRegions || []).some(a => area.includes(a));
    const mentionsMacroAlias = (MACRO_BROAD_ALIASES[r.id] || []).some(a => area.includes(a));
    const excludedInReg = r.subRegions.filter(sr => excludedSub.has(sr.id));

    if (!mentionsExplicitMacro && strictSubHits.length > 0 && strictSubHits.length < r.subRegions.length) {
      strictSubHits.forEach(sr => narrowed.push(sr.id));
    } else if (excludedInReg.length > 0 && excludedInReg.length < r.subRegions.length) {
      r.subRegions.filter(sr => !excludedSub.has(sr.id)).forEach(sr => narrowed.push(sr.id));
    } else if (mentionsMacroAlias && strictSubHits.length === 0) {
      continue;
    }
  }
  return narrowed.length ? Array.from(new Set(narrowed)) : null;
}

function inferTier(name, categoryTag, content, explicitTier) {
  const t = String(explicitTier || '').trim();
  if (/忽略|meta/i.test(t)) return 'skip';
  const tiers = xsmYamlLexicon.enums.tier;
  if (Object.hasOwn(tiers.read,t)) return tiers.read[t];
  if (Object.hasOwn(tiers.write,t)) return t;
  if (/灾厄/.test(t) || categoryTag === '灾厄' || /^灾厄天象-/.test(content)) return 'disaster';
  if (/神恩/.test(t) || GRACE_NAMES.has(name) || /^神恩天象-/.test(content)) return 'grace';
  if (/尊位/.test(t) || SOVEREIGN_NAMES.has(name)) return 'sovereign';
  if (/星穹/.test(t) || CELESTIAL_NAMES.has(name) || /^星穹天象-/.test(content)) return 'celestial';
  if (/魔力/.test(t) || MANA_NAMES.has(name) || /^魔力天象-/.test(content)) return 'mana';
  if (/微观/.test(t) || MICRO_NAMES.has(name)) return 'micro';
  if (/大区/.test(t)) return 'region';

  // Future unknown entries: classify via source/body heuristics
  if (/^奇幻天象-/.test(content) && /法则余波|龙眠梦潮|巡天巨兽|吐息/.test(content)) return 'sovereign';
  if (/极短暂片刻|短短片刻|短短几息|一刻钟内|工坊街区/.test(content)) return 'micro';
  return 'region';
}

function inferWeatherCondition(name, content) {
  const rawCue = collectFields(content, ['出现条件', '时令倾向', '触发倾向']);
  const text = (name + ' ' + rawCue)
    .replace(/无风无雨|没有半滴水|并未聚集雨云|干燥的雪/g, '');

  if (/暴雨|黑雨|洪涝|雷暴|雷雨|翠雷|冰雹/.test(text)) return 'storm';
  if (/细雨|阵雨|降雨|生之雨|怜生之慈雨|史莱姆雨|地雨|大地骤醒/.test(text)) return 'rain';
  if (/暴风雪|落雪|大雪|暖雪|雪卷|瞬霜|冻雨/.test(text)) return 'snow_or_cold';
  if (/雾天|冷火雾|浓雾|白雾|迷岚|菌群|毒瘴|死霾|黑霾|浊雾|海雾|薄雾/.test(text)) return 'mist';
  if (/台风|龙卷风|沙尘暴|黑沙|蒲公英天|彩鳞风|干热风|兽祖的风息/.test(text)) return 'wind';
  if (/晴朗|晴空|无云|晴夜|清朗|烈日|日光|斜阳/.test(text) && !/暴雨|乌云|黑云|雷暴/.test(name)) {
    if (/幻日|钻石尘|极光|寒夜/.test(text)) return 'clear_cold';
    return 'clear';
  }
  return 'any';
}

function inferIconKey(name, tier, explicitIcon) {
  if (explicitIcon) return explicitIcon;
  if (tier === 'disaster') return 'disaster';
  if (tier === 'grace') return 'grace';
  if (tier === 'sovereign') return 'sovereign';
  if (/雪|霜|冰|冬|白霜/.test(name)) return 'snow';
  if (/雷|电/.test(name)) return 'thunder';
  if (/雨|露|潮|水母|海天/.test(name)) return 'rain';
  if (/雾|瘴|霾|岚|菌|云/.test(name)) return 'fog';
  if (/沙|旱|焦|灰|火/.test(name)) return 'sand_heat';
  if (/风|台|飓|龙卷/.test(name)) return 'wind';
  if (/星|月|彗|极光|幻日|虹|霞|光|日|夜|白夜/.test(name)) return 'celestial';
  return 'magic';
}

/**
 * Parse an array of World Info entries into structured weather definitions.
 */
function parseLoreEntries(rawEntries, opts) {
  const list = expandWorldbookPackRows(rawEntries);
  const items = [];
  const byName = {};
  const scanWarnings = [];
  const weatherSources = [];

  for (const raw of list) {
    if (!raw || loreGeoMetadataOnly(raw) || isBridgeEntry(raw)) continue;
    const w3Classification = classifyWorldbookEntry(raw);
    const title = readWorldbookRowTitle(raw);
    const normalized = worldbookDlcTitle(title);
    // The source inventory also retains native overview and automation rows.
    if (w3Classification?.domain === 'weather' || /^\[DLC\]\[(天气|灾厄|气象)\]/.test(normalized)
        || parseWorldExpansionTitle(title)?.domain === 'weather') weatherSources.push(raw);
    if (w3Classification?.domain !== 'weather' || w3Classification.role !== 'entry') continue;
    // Executable host event emitters are automation, not drawable dossiers.
    const source = String(raw.content || '');
    if (/^\s*<%[_=-]?/.test(source) && !/^\s*<%#\s*astaria-rules\b/.test(source) && /^\s*(?:<event>|$)/.test(source.replace(/<%[\s\S]*?%>/g,''))) continue;
    const disabled = raw.disable === true || raw.enabled === false;
    const categoryTag = w3Classification.subkind === 'disaster' ? '灾厄'
      : normalized.startsWith('[DLC][气象]') ? '气象' : '天气';
    const name = w3Classification.name;
    const w3Dossier = w3ReadDossier(raw);
    if (w3Dossier.warnings?.length) scanWarnings.push(...w3Dossier.warnings);
    const w3Entity = w3ReadEntity(raw, w3Classification, w3Dossier);
    const natural=compileXsmNaturalYaml(raw.content,'weather',getEffectiveGeo());
    const hasNatural=natural.split.hasNatural, body=stripWorkshopMeta(natural.split.narrativeBody.replace(LORE_IMAGE_BLOCK_RE, ''));
    const { publicBody:content, travelerNote, travelerNoteLabel, fields }=readLoreDossier(body,'weather',name,natural.split);
    const explicitTier=w3Dossier.fields['天象层级'] || w3Dossier.fields['气象层级'] || extractField(content,['天象层级','气象层级']);
    const cardEffects=parseWeatherEffectFields(fields);
    const legacy=normalizeWeatherRule(readAstariaRuleBlock(raw.content,'rules'));
    const preset=weatherLegacyPresets[name];
    const declaredTier=explicitTier && inferTier(name,categoryTag,'',explicitTier);
    const tier=natural.patch.tier || legacy.tier || declaredTier || preset?.tier || inferTier(name,categoryTag,content);
    if (tier === 'skip') continue;

    const explicitSummary = extractField(content, ['预报简介', '地图简介']);
    const sceneFields = { ...fields, ...w3Entity?.fields };
    const sceneText = ['景象', '场景表现', '天象表现', '现象表现', '外观特征', '核心定义'].map(key => sceneFields[key]).find(Boolean);
    const summary = explicitSummary || firstSentence(sceneText) || `${name}已降临`;

    const explicitRegions = extractField(content, ['适用大区', '适用区域', '影响大区']);
    const areaText = explicitRegions || extractField(content, ['常见地带', '显现地带', '出现条件', '触发倾向']);
    const regionIds = parseRegionIds(areaText, /全大陆|大陆任意/.test(areaText));
    const explicitSubRegions = extractField(content, ['适用子区', '专属子区', '精细子区']);
    const subRegionIds = parseSubRegionIds(explicitSubRegions, areaText, regionIds);

    const explicitMonths = extractField(content, ['适用月份']);
    const seasonText = explicitMonths || collectFields(content, ['时令倾向', '出现条件', '触发倾向']);
    const months = parseMonths(seasonText);

    const explicitPeriods = extractField(content, ['出现时段', '触发时段', '活动时段']);
    const periodText = explicitPeriods || collectFields(content, ['时令倾向', '出现条件', '触发倾向']);
    const periods = /(?:全天|全日|不限)/.test(String(periodText || '')) ? null : parsePeriods(periodText);

    const explicitIcon = w3Dossier.fields['气象图标'] || w3Dossier.fields['图标'] || extractField(content, ['气象图标', '图标']);
    const iconKey = inferIconKey(name, tier, explicitIcon);
    const weatherCondition = inferWeatherCondition(name, content);

    const defaults=tier==='disaster'?{effects:{disasterTier:'L2'}}:{};
    const inferred={schemaVersion:1,tier,icon:iconKey,geo:{regionIds,subRegionIds},time:{months,periods},sky:{weatherCondition}};
    // Wrapper fields are the W3 dossier layer, not explicit structured overrides.
    // In particular its three geography levels form a union, not legacy geo gates.
    const grounded=hasNatural?validateXsmIR({...natural.ir,tier,items:natural.ir.items.filter(item=>!item.dossier)}):natural;
    const compiledDossier=natural.ir.items.some(item=>item.dossier)
      ? validateXsmIR({...natural.ir,items:natural.ir.items.filter(item=>item.dossier)}).patch : null;
    const paths=hasNatural?Object.entries(grounded.patch).flatMap(([group,values])=>['geo','time'].includes(group)?Object.keys(values||{}).map(k=>`${group}.${k}`):[]):[];
    const legacyPaths=[['geo','allowedRegions','regionIds'],['time','allowedPeriods','periods']].filter(([g,a,c])=>Object.hasOwn(legacy[g]||{},a)&&!Object.hasOwn(legacy[g]||{},c)).map(([g,a])=>`${g}.${a}`);
    const authored=hasNatural?mergeThreeLayerRules({},normalizeWeatherRule(legacy,{naturalPaths:legacyPaths}),grounded):null;
    const declaration=authored?.rule||legacy;
    const dossier=w3Entity && { ...w3Entity.rule, ...(compiledDossier?.axes ? {axes:compiledDossier.axes} : {}),
      ...(compiledDossier?.sky?.groups ? {skyGroups:compiledDossier.sky.groups} : {}) };
    const flatMonths=explicitMonths && poolAdmMonths(explicitMonths);
    const flatPeriods=explicitPeriods && poolAdmPeriods(explicitPeriods);
    const dossierConstraints=flatMonths||flatPeriods?{...dossier,
      ...(flatMonths?{monthSpec:flatMonths}:{}),...(flatPeriods?{periodSpec:flatPeriods}:{})}:dossier;
    const hasKeys=(value, keys)=>keys.some(key=>Object.hasOwn(value||{},key));
    const authoredMonths=hasKeys(declaration.time,['months','allowedMonths']);
    const authoredPeriods=hasKeys(declaration.time,['periods','allowedPeriods']);
    const fallback=weatherPrunePresetConstraints(preset, {
      geo: explicitRegions || explicitSubRegions || w3Entity?.geoScope?.declared ||
        hasKeys(declaration.geo,['regionIds','allowedRegions','wholeRegionIds','subRegionIds','excludedRegionIds','excludedSubRegionIds']),
      months: explicitMonths || dossier?.monthSpec?.declared || authoredMonths || hasKeys(declaration.time,['regionMonthOverrides']),
      periods: explicitPeriods || dossier?.periodSpec?.declared || authoredPeriods,
      tier: declaredTier || declaration.tier
    });
    const baseRule=mergeAstariaRules(inferred,defaults,fallback,Object.keys(cardEffects).length?{effects:cardEffects}:null);
    const dossierRule=weatherMergeDossierRule(baseRule,dossierConstraints);
    if(authoredMonths) for(const key of ['excludedMonths','monthsValid']) delete dossierRule.time[key];
    if(authoredPeriods) delete dossierRule.time.periodsValid;
    const rule=normalizeWeatherRule(mergeAstariaRules(dossierRule,declaration),{
      naturalPaths:hasNatural?paths:legacyPaths
    });
    const authoredGeo=hasNatural?authored.rule.geo:legacy.geo;
    const {incl,excl}=splitAreaClauses(areaText), {excludedMacro,excludedSub}=resolveExcludedSets(excl);
    const hasScope=Boolean(rule.geo.regionIds?.some(id=>getEffectiveGeo().legacyGeoRedirects[id])||effGeoHasOverlay()||authoredGeo||rule.geo.subRegionIds?.length||explicitSubRegions||explicitRegions||excl.length);
    const scopedSubs=rule.geo.subRegionIds??effGeoLegacySubIds(incl.join(' '));
    const scopeRegions=hasNatural?[...new Set([...(rule.geo.regionIds??[]),...(rule.geo.wholeRegionIds??[])])]:rule.geo.regionIds??[];
    const legacyParents=effGeoScopeParents(effGeoResolveScope({regionIds:scopeRegions.filter(id=>getEffectiveGeo().legacyGeoRedirects[id])}));
    const explicitlyBroad=scopeRegions.filter(id=>{
      const r=REGIONS.find(row=>row.id===id);
      return !explicitSubRegions&&!authoredGeo?.subRegionIds?.length&&r&&incl.some(clause=>[id,r.name,r.shortName].some(term=>clause.trim()===term));
    });
    const wholeRegionIds=authoredGeo?.wholeRegionIds??explicitlyBroad;
    const geoScope=hasScope?effGeoResolveScope({regionIds:scopeRegions.filter(id=>authoredGeo?.regionIds||!legacyParents.includes(id)||wholeRegionIds.includes(id)),
      wholeRegionIds,subRegionIds:scopedSubs,
      excludedRegionIds:authoredGeo?.excludedRegionIds??[...excludedMacro],excludedSubRegionIds:authoredGeo?.excludedSubRegionIds??[...excludedSub]}):null;
    if(geoScope&&((explicitSubRegions&&!scopedSubs.length&&!Array.isArray(authoredGeo?.subRegionIds))||
      (explicitRegions&&!rule.geo.regionIds?.length&&!scopedSubs.length&&!excl.length&&!effGeoLegacyIds(explicitRegions).length))){
      geoScope.restricted=true;geoScope.wholeRegionIds=[];geoScope.unresolved.push(explicitSubRegions);
    }
    if(hasNatural&&geoScope){
      if(grounded.geoDenied)Object.assign(geoScope,{restricted:true,wholeRegionIds:[],subRegionIds:[]});
      if(paths.some(p=>['geo.regionIds','geo.subRegionIds','geo.wholeRegionIds'].includes(p)))rule.geo.allowedRegions=geoScope.restricted?effGeoScopeParents(geoScope):null;
    }
    // Explicit legacy scope fields and W3 scope must not be intersected with a
    // previously derived 出现大区/常见地带 fallback.
    const dossierScope=compiledDossier?.geo?.dossierScope || w3Entity?.geoScope;
    const v2GeoScope=!authoredGeo&&!explicitRegions&&!explicitSubRegions&&dossierScope?.declared?dossierScope:null;
    const cadence = Object.fromEntries(loreScannerAdmissionFields.map(key => [key, w3Entity?.fields?.[key] || fields[key] || extractField(body, [key])]));
    const rawTransitionText = w3Entity?.fields?.['转区必现'] || w3Dossier.fields['转区必现'] || fields['转区必现'] || extractField(body, ['转区必现']);
    const parsedTransition = loreScannerParseTransitionGuarantee(rawTransitionText);
    const scheduleErrors = [];
    if (parsedTransition && !parsedTransition.valid) {
      const line = w3Dossier.records?.['转区必现']?.line || 1;
      scheduleErrors.push({ code: 'INVALID_TRANSITION_GUARANTEE', severity: 'error', line, fieldPath: '转区必现', message: `第 ${line} 行：${parsedTransition.error}` });
    }
    if (rule.time?.appearTime && !rule.time.appearTime.valid) {
      for (const err of (rule.time.appearTime.errors || [{ fieldPath: rule.time.appearTime.fieldPath || '出现日期', error: rule.time.appearTime.error }])) {
        const line = w3Dossier.records?.[err.fieldPath]?.line || 1;
        scheduleErrors.push({ code: 'INVALID_APPEAR_SCHEDULE', severity: 'error', line, fieldPath: err.fieldPath, message: `第 ${line} 行：${err.error}` });
      }
    }
    let admission=poolAdmResolve({name,body,summary,disabled,fields:{...fields,...cadence},rule,geoScope:v2GeoScope},{id:'weather',hasPoolPrerequisites:()=>Boolean(tier)});
    if((hasNatural&&natural.hasErrors)||w3Entity?.xsm?.hasErrors||w3Entity?.geoDenied||scheduleErrors.length)admission=xsmFailClosedAdmission(admission);
    if (admission.poolEligible === false) {
      rule.pool = { ...rule.pool, randomEligible: false };
      delete rule.pool.priorityStep;
      delete rule.pool.transitionGuarantee;
    } else {
      if (admission.scheduleKind === 'guaranteed_scene') {
        rule.pool = {
          ...rule.pool,
          guaranteedScene: true,
          ...(admission.uniqueWindowFloors > 0 ? { uniqueWindowFloors: admission.uniqueWindowFloors } : {}),
          priorityStep: { order: 0, baseOdds: 1, chasedOdds: 1, blockedOdds: 1 }
        };
      }
      if (parsedTransition?.valid && parsedTransition.value) {
        rule.pool = { ...rule.pool, transitionGuarantee: parsedTransition.value };
      }
    }
    const mergedDiagnostics = [...(hasNatural ? authored.diagnostics : []), ...scheduleErrors];
    const aliases = loreScannerAliases(raw, name, sceneFields);
    const rec = {
      ...(geoScope?{geoScope}:{}),
      ...(w3Entity?{admission,scheduleKind:admission.scheduleKind,...(admission.uniqueWindowFloors>0?{uniqueWindowFloors:admission.uniqueWindowFloors}:{}),allowedMonths:rule.time.months||[],excludedMonths:rule.time.excludedMonths||[],allowedPeriods:rule.time.periods||[],biomeIds:w3Entity.rule?.biomeIds||[],occultProperty:fields['性质与神秘学定性']||null}:{}),
      ...(!w3Entity&&admission.scheduleKind==='guaranteed_scene'?{scheduleKind:'guaranteed_scene',...(admission.uniqueWindowFloors>0?{uniqueWindowFloors:admission.uniqueWindowFloors}:{})}:{}),
      ...(v2GeoScope?{v2GeoScope}:{}),
      ...(hasNatural||mergedDiagnostics.length?{diagnostics:mergedDiagnostics}:{}),
      ...entryIdentity('weather', raw, name, w3Entity?.w3Id),
      entryId: w3Entity?.w3Id || name,
      name,
      title,
      categoryTag,
      tier,
      disabled,
      summary,
      explicitIcon,
      ...readLoreImages(natural.split.narrativeBody),
      rule, iconKey:rule.icon, regionIds:geoScope?.restricted ? effGeoScopeParents(geoScope) : rule.geo.regionIds, subRegionIds:geoScope?.restricted ? geoScope.subRegionIds : rule.geo.subRegionIds,
      months:rule.time.months, periods:rule.time.periods, weatherCondition:rule.sky.weatherCondition,
      content: loreScannerStripPrivateDossierFields(body), fields: sceneFields, aliases, travelerNote, travelerNoteLabel,
      sourceWorld: raw.world || raw._world || '',
      ...((w3Entity?.packLabel || parseWorldExpansionTitle(title)?.packLabel) ? { packLabel: w3Entity?.packLabel || parseWorldExpansionTitle(title)?.packLabel } : {}),
      ...(!w3Entity && fields['影响'] ? { impactText: fields['影响'] } : {}),
      ...(w3Entity?{w3:true,w3Id:w3Entity.w3Id,sourceKey:w3Entity.sourceKey,sourceUid:w3Entity.sourceUid,sourceWorld:w3Entity.sourceWorld||raw.world||raw._world||'',travelerNote:w3Entity.travelerNote||travelerNote,travelerNoteLabel:w3Entity.travelerNoteLabel||travelerNoteLabel,impactText:w3Entity.impactText||''}: {})
    };

    if(!w3Entity)Object.defineProperty(rec,'admission',{value:admission});
    // Prefer enabled entry if duplicate names exist across worldbooks
    if (!byName[name] || (byName[name].disabled && !rec.disabled)) {
      byName[name] = rec;
    }
    rememberLoreCompilation(raw, 'weather', w3Entity?.xsm, legacy, natural, mergedDiagnostics);
    items.push(rememberLoreAuthorSource(rec,raw));
  }

  const enabled = Object.values(byName).filter(x => !x.disabled);
  const result = {
    all: items,
    byName,
    enabled,
    worldbookMeta: inspectWorldbookCompatibility(list, opts),
    enabledByTier: {
      region: enabled.filter(x => x.tier === 'region'),
      micro: enabled.filter(x => x.tier === 'micro'),
      celestial: enabled.filter(x => x.tier === 'celestial'),
      mana: enabled.filter(x => x.tier === 'mana'),
      grace: enabled.filter(x => x.tier === 'grace'),
      sovereign: enabled.filter(x => x.tier === 'sovereign'),
      disaster: enabled.filter(x => x.tier === 'disaster')
    }
  };
  // Keep the archival source inventory available without changing legacy JSON fingerprints.
  Object.defineProperty(result, 'environmentText', { value:opts?.environmentText ?? readWorldbookEnvironmentText(list) });
  Object.defineProperty(result, 'sourceList', { value: weatherSources, enumerable: false });
  Object.defineProperty(result, 'scanWarnings', { value: scanWarnings, enumerable: false });
  return result;
}

/**
 * Browser/TavernHelper runtime loader: collects all entries across character primary/additional,
 * chat, and global worldbooks using TavernHelper APIs.
 */
async function scanActiveWorldbooks(host, onScanReportOrOpts, onRawEntries) {
  const scanOpts = typeof onScanReportOrOpts === 'function' ? { onScanReport: onScanReportOrOpts } : (onScanReportOrOpts || {});
  if (scanOpts.force && scanOpts.cache && typeof scanOpts.cache === 'object') {
    scanOpts.cache.catalog = null;
    scanOpts.cache.bookNames = new Set();
    scanOpts.cache.books = new Map();
  }
  const { onScanReport } = scanOpts;
  const h = host || (typeof globalThis !== 'undefined' ? globalThis : {});
  const resolve = name => {
    let helper;
    try {
      const fn = h[name];
      if (typeof fn === 'function') return fn.bind(h);
    } catch (e) { /* Try the namespace next. */ }
    try {
      helper = h.TavernHelper;
      const fn = helper?.[name];
      return typeof fn === 'function' ? fn.bind(helper) : null;
    } catch (e) { return null; }
  };
  function report(details) {
    if (typeof onScanReport !== 'function') return;
    try { onScanReport(details); } catch (e) { /* Diagnostics only. */ }
  }
  const getWorldbook = resolve('getWorldbook');
  if (!getWorldbook) {
    report({ status: 'missing_getWorldbook', books: [], totalCount: 0, enabledCount: 0, firstEnabledNames: [], warnings: [] });
    console.warn('[AstariaWeather] 未检测到 getWorldbook API，无法扫描天象世界书。');
    return parseLoreEntries([]);
  }
  const bookNames = new Set();
  try {
    const getCharWorldbookNames = resolve('getCharWorldbookNames');
    if (getCharWorldbookNames) {
      const charBooks = await getCharWorldbookNames('current');
      if (charBooks) {
        if (charBooks.primary) bookNames.add(charBooks.primary);
        if (Array.isArray(charBooks.additional)) charBooks.additional.forEach(n => n && bookNames.add(n));
      }
    }
  } catch (e) { /* ignore */ }
  try {
    const getChatWorldbookName = resolve('getChatWorldbookName');
    if (getChatWorldbookName) {
      const chatBook = await getChatWorldbookName('current');
      if (chatBook) bookNames.add(chatBook);
    }
  } catch (e) { /* ignore */ }
  try {
    const getGlobalWorldbookNames = resolve('getGlobalWorldbookNames');
    if (getGlobalWorldbookNames) {
      const globals = await getGlobalWorldbookNames();
      if (Array.isArray(globals)) globals.forEach(n => n && bookNames.add(n));
    }
  } catch (e) { /* ignore */ }

  const allEntries = [];
  const books = [];
  const cache = scanOpts.cache && typeof scanOpts.cache === 'object' ? scanOpts.cache : null;
  const cachedNames = cache?.bookNames;
  let allUnchanged = Boolean(cache?.catalog && cachedNames?.size === bookNames.size
    && [...bookNames].every(name => cachedNames.has(name)));
  let cacheValid = true;
  const stableEntryKey = entry => {
    if (!entry || typeof entry !== 'object') return String(entry);
    const text = String(entry.content ?? '');
    const roundtripText = entry._wbPackRoundtrip ? JSON.stringify(entry._wbPackRoundtrip) : '';
    return JSON.stringify([
      entry.uid, entry.comment, entry.name, hashStr(text), text.length, text.slice(0, 24), text.slice(-24),
      entry.enabled, entry.disabled, entry.disable,
      entry.constant, entry.key, entry.keys, entry.keysecondary, entry.strategy?.type, entry.strategy?.keys, entry.strategy?.keys_secondary,
      entry.position, entry.order, entry.world, entry._world, entry._packBlockIndex,
      roundtripText ? [roundtripText.length, hashStr(roundtripText), roundtripText.slice(0, 32), roundtripText.slice(-32)] : null
    ]);
  };
  for (const wbName of bookNames) {
    try {
      const entries = await getWorldbook(wbName);
      if (!Array.isArray(entries)) { allUnchanged = false; cacheValid = false; cache?.books?.delete(wbName); books.push({ name: wbName, status: 'unexpected_response', entryCount: 0, unchanged: false }); continue; }
      const fingerprint = JSON.stringify(entries.map(stableEntryKey));
      const prior = cache?.books?.get(wbName);
      const unchanged = prior && prior.fingerprint === fingerprint;
      const rows = unchanged ? prior.rows : expandWorldbookPackRows(entries.filter(Boolean).map(e => ({ ...e, _world: wbName })));
      if (!unchanged) allUnchanged = false;
      if (cache) { cache.books ||= new Map(); cache.books.set(wbName, { fingerprint, rows }); }
      books.push({ name: wbName, status: Array.isArray(entries) ? 'read' : 'unexpected_response', entryCount: rows.length, unchanged: Boolean(unchanged) });
      allEntries.push(...rows);
    } catch (e) {
      allUnchanged = false;
      cacheValid = false;
      cache?.books?.delete(wbName);
      books.push({ name: wbName, status: 'read_failed', error: e?.message });
    }
  }
  if (cache && allUnchanged && (scanOpts.reuseRawProjection || typeof onRawEntries !== 'function')) {
    const catalog = cache.catalog;
    report({ status: 'completed', books, rawEntryCount: allEntries.length, totalCount: catalog.all.length,
      enabledCount: catalog.enabled.length, firstEnabledNames: catalog.enabled.slice(0, 5).map(entry => entry.name),
      warnings: cache.warnings || catalog.scanWarnings || [], cached: true });
    return catalog;
  }
  const environmentText = readWorldbookEnvironmentText(allEntries);
  const suppliedCatalog = typeof onRawEntries === 'function' ? onRawEntries(allEntries, { ...scanOpts, books, environmentText }) : null;
  const catalog = suppliedCatalog || parseLoreEntries(allEntries, { ...scanOpts, environmentText });
  if (cache) {
    cache.catalog = cacheValid ? catalog : null;
    cache.bookNames = cacheValid ? new Set(bookNames) : new Set();
  }
  // The domain callback may return a prebuilt multi-domain catalog, so collect
  // warnings from cached or classified Astaria dossiers without reparsing foreign lore.
  const warnings = allEntries.flatMap(raw => {
    if (!raw || typeof raw !== 'object') return [];
    // A cached parse is not proof of admission: rejected rows may have been parsed for diagnostics.
    if (classifyWorldbookEntry(raw)) return w3ReadDossier(raw).warnings || [];
    const normTitle = worldbookDlcTitle(readWorldbookRowTitle(raw));
    const rawBody = String(raw.content || '');
    if (loreWorkshopWrapperRe.test(normTitle) && !worldbookHasManagedKey(raw) && loreW3DossierHintRe.test(rawBody)) {
      const d = w3ReadDossier(raw);
      if (d.w3 && loreAstariaExclusiveFieldKeys.some(k => Object.hasOwn(d.fields, k))) {
        const rowTitle = readWorldbookRowTitle(raw);
        const uid = raw.uid ?? null;
        return [{
          code: 'W3_EXTENSION_MISSING_MANAGED_KEY',
          severity: 'warning',
          name: rowTitle,
          uid,
          source: String(raw._world ?? raw.world ?? raw.book ?? ''),
          message: `扩展条目「${rowTitle}」${uid == null ? '' : `（UID ${uid}）`}包含阿斯塔利亚专有档案字段但缺少四段式 [DLC][扩展][子包名][条目名] 标题或托管 Key，已跳过入池。`
        }];
      }
    }
    return loreHasCachedW3Dossier(raw) ? w3ReadDossier(raw).warnings || [] : [];
  });
  if (cache) cache.warnings = warnings;
  report({
    status: 'completed', books, rawEntryCount: allEntries.length, totalCount: catalog.all.length,
    enabledCount: catalog.enabled.length, firstEnabledNames: catalog.enabled.slice(0, 5).map(entry => entry.name),
    warnings
  });
  if (!catalog.enabled.length) console.warn('[AstariaWeather] 当前世界书未开启天象条目。');
  return catalog;
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const parseBracketPair = resolveWeatherBracket;

/**
 * Zero-heuristic deterministic matcher: extracts ONLY phenomena explicitly enclosed
 * in user-selected brackets (default `『精确全名』`, or `「」` / `【】` / `[]` / custom pair)
 * inside AI narrative text. Avoids collisions with preset dialogue protocols like `Prime 1.18`.
 */
function findBracketedLoreTerms(text, namesOrCatalog, bracketSpec) {
  const s = String(text || '');
  const pair = resolveWeatherBracket(bracketSpec);
  if (!s || !s.includes(pair.open) || !s.includes(pair.close)) return [];
  let nameSet;
  if (Array.isArray(namesOrCatalog)) {
    nameSet = new Set(namesOrCatalog.filter(n => typeof n === 'string' && n.length >= 2));
  } else {
    const enabled = (namesOrCatalog && Array.isArray(namesOrCatalog.enabled)) ? namesOrCatalog.enabled : [];
    nameSet = new Set(enabled.map(e => e && e.name).filter(n => typeof n === 'string' && n.length >= 2));
  }
  if (!nameSet.size) return [];

  const winners = [];
  const openEsc = escapeRegExp(pair.open);
  const closeEsc = escapeRegExp(pair.close);
  const singleDifferent = Array.from(pair.open).length === 1 && Array.from(pair.close).length === 1 && pair.open !== pair.close;
  const re = singleDifferent
    ? new RegExp(`${openEsc}([^${openEsc}${closeEsc}\\r\\n]{2,28})${closeEsc}`, 'g')
    : new RegExp(`${openEsc}([^\\r\\n]{2,28}?)${closeEsc}`, 'g');
  let m;
  while ((m = re.exec(s)) !== null) {
    const inner = String(m[1] || '').trim();
    if (!inner || !nameSet.has(inner)) continue;
    const termStart = m.index + pair.open.length + m[1].indexOf(inner);
    winners.push({
      term: inner,
      start: termStart,
      end: termStart + inner.length
    });
  }
  return winners;
}

module.exports = {
  extractGeoPatchesFromLorebooks, loreGeoMetadataOnly, loreScannerEvaluateEphemeris, loreCreatureTitle,
  META_SKIP_NAMES,
  MICRO_NAMES,
  SOVEREIGN_NAMES,
  GRACE_NAMES,
  CELESTIAL_NAMES,
  MANA_NAMES,
  DEFAULT_WEATHER_BRACKET,
  parseMonths, parseRegionIds, parseSubRegionIds, loreMostSpecificSubs, parseBracketPair,
  rememberLoreCompilation,getLoreCompilation,
  rememberLoreAuthorSource,getLoreAuthorSource,
  stripWorkshopMeta, readLoreDossier, classifyWorldbookEntry, isAstariaExtensionSubpackTitle, w3ReadDossier, getW3DossierCacheStats, resetW3DossierCacheStats, w3ReadEntity, normalizeMacroCategory, loreCreatureMacroCategory,
  parseLoreEntries, expandWorldbookPackRows, loreScannerAliases,
  scanActiveWorldbooks,
  findBracketedLoreTerms,
  extractImageItems, extractImageUrls, readLoreImages
};
