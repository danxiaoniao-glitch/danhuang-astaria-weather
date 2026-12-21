const { stripWorkshopMeta } = require('./dossierParser');
const { readWorldbookRowTitle } = require('./catalog/worldbookTitleCatalog');
const { CLIMATE_PROJECTION_MATRIX, SANCTUARY_TEXT_DEFAULTS } = require('./catalog/environmentTextCatalog');

const environmentTextSanctuaryFields = Object.freeze({ weatherPrompt: 'weatherPrompt', 天气提示: 'weatherPrompt', 庇护规则: 'weatherPrompt',
  phenologyCalmPrompt: 'phenologyCalmPrompt', 平稳现象提示: 'phenologyCalmPrompt', 平稳物候提示: 'phenologyCalmPrompt',
  phenologyActivePrompt: 'phenologyActivePrompt', 活跃现象提示: 'phenologyActivePrompt', 活跃物候提示: 'phenologyActivePrompt', securityCue: 'securityCue', 安全提示: 'securityCue' });
const environmentTextBlockedKey = /^(?:__proto__|prototype|constructor)$/;
const environmentTextConfigTitle = /\[配置\]\[(结界与庇护|现象景象词典|物候景象词典)\]\s*(?:v\d+(?:\.\d+)*)?$/iu;

function environmentTextObject(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function environmentTextString(value) { return typeof value === 'string' ? value.trim() : ''; }
function environmentTextOwn(value, key) { return Object.hasOwn(environmentTextObject(value), key) ? value[key] : undefined; }
function environmentTextPick(value, ...keys) {
  for (const key of keys) {
    const field = environmentTextOwn(value, key);
    if (field !== undefined) return field;
  }
}

function normalizeSanctuaryTextPatch(input) {
  const readPrompts = value => Object.fromEntries(Object.keys(SANCTUARY_TEXT_DEFAULTS)
    .map(key => [key, environmentTextString(environmentTextOwn(value, key))]).filter(([, text]) => text));
  const prompts = readPrompts(environmentTextOwn(input, 'prompts'));
  const sanctuaries = {};
  for (const [name, fields] of Object.entries(environmentTextObject(environmentTextOwn(input, 'sanctuaries')))) {
    if (!name.trim() || environmentTextBlockedKey.test(name)) continue;
    const desc = environmentTextString(environmentTextOwn(fields, 'desc'));
    const local = readPrompts(fields);
    if (desc || Object.keys(local).length) sanctuaries[name] = { ...local, ...(desc ? { desc } : {}) };
  }
  return { prompts, sanctuaries };
}

function normalizePhenologyTextPatch(input) {
  const climate = {}, compound = {};
  for (const [family, slots] of Object.entries(CLIMATE_PROJECTION_MATRIX)) {
    const familyPatch = environmentTextOwn(environmentTextOwn(input, 'climate'), family);
    for (const slot of Object.keys(slots)) {
      const patch = environmentTextOwn(familyPatch, slot);
      for (const tier of ['elevated', 'critical']) {
        const text = environmentTextString(environmentTextOwn(patch, tier));
        if (text) ((climate[family] ||= {})[slot] ||= {})[tier] = text;
      }
    }
  }
  for (const [pair, value] of Object.entries(environmentTextObject(environmentTextOwn(input, 'compound')))) {
    const slots = pair.split('+').map(slot => slot.trim());
    const text = environmentTextString(value);
    if (text && slots.length === 2 && slots[0] !== slots[1] && slots.every(slot => Object.hasOwn(CLIMATE_PROJECTION_MATRIX.temperate_open, slot))) {
      compound[slots.sort().join('+')] = text;
    }
  }
  const calm = environmentTextString(environmentTextOwn(input, 'calm'));
  const sanctuary = environmentTextString(environmentTextOwn(input, 'sanctuary'));
  return { climate, compound, ...(calm ? { calm } : {}), ...(sanctuary ? { sanctuary } : {}) };
}

function mergeEnvironmentTextPatches(base, overlay) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    if (environmentTextBlockedKey.test(key)) continue;
    merged[key] = typeof value === 'string' ? value : mergeEnvironmentTextPatches(environmentTextOwn(base, key) || {}, value);
  }
  return merged;
}

// This metadata syntax is a bounded subset: plain nested maps of text, no YAML
// aliases, tags, object constructors, or evaluation of templates.
function parseEnvironmentTextMap(content) {
  const root = Object.create(null), stack = [{ indent: -1, children: root }];
  const source = stripWorkshopMeta(content);
  if (source.length > 65536) return root;
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*(?:#|\/\/|```)/.test(line)) continue;
    const match = /^([ \t]*)([^:：]+?)\s*[:：]\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    while (stack.at(-1).indent >= indent) stack.pop();
    const key = match[2].trim().replace(/^(["'])(.*?)\1$/, '$2');
    if (!key || environmentTextBlockedKey.test(key)) continue;
    const target = stack.at(-1).children;
    if (!target || stack.length > 8) continue;
    const value = match[3].replace(/^(["'])(.*?)\1$/, '$2');
    if (value) target[key] = value;
    else target[key] = Object.create(null);
    stack.push({ indent, children: value ? null : target[key] });
  }
  return root;
}

function environmentTextReadSanctuary(value) {
  const rawPrompts = environmentTextPick(value, '话术', 'prompts') || value;
  const readPrompts = prompts => Object.fromEntries(Object.entries(environmentTextObject(prompts))
    .filter(([key]) => Object.hasOwn(environmentTextSanctuaryFields, key))
    .map(([key, text]) => [environmentTextSanctuaryFields[key], text]));
  const rawEntries = environmentTextPick(value, '结界', 'sanctuaries') || value;
  const sanctuaries = Object.fromEntries(Object.entries(environmentTextObject(rawEntries)).filter(([, fields]) =>
    environmentTextPick(fields, '结界说明', 'desc') || Object.keys(readPrompts(fields)).length).map(([name, fields]) =>
    [name, { ...readPrompts(fields), desc: environmentTextPick(fields, '结界说明', 'desc') }]));
  return normalizeSanctuaryTextPatch({ prompts: readPrompts(rawPrompts), sanctuaries });
}

function environmentTextReadProjection(value) {
  const rawClimate = environmentTextPick(value, '气候族', 'climate') || value;
  const climate = Object.fromEntries(Object.entries(environmentTextObject(rawClimate)).map(([family, slots]) => [family,
    Object.fromEntries(Object.entries(environmentTextObject(slots)).map(([slot, tones]) => [slot, {
      elevated: environmentTextPick(tones, '蓄势', 'elevated'), critical: environmentTextPick(tones, '盈极', 'critical')
    }]))]));
  return normalizePhenologyTextPatch({ climate, compound: environmentTextPick(value, '复合', 'compound'),
    calm: environmentTextPick(value, '平稳', 'calm'), sanctuary: environmentTextPick(value, '结界景象', 'sanctuary') });
}

function isEnvironmentTextConfigRow(row) { return environmentTextConfigTitle.test(readWorldbookRowTitle(row)); }

function readWorldbookEnvironmentText(rows = []) {
  let sanctuary = normalizeSanctuaryTextPatch(), phenology = normalizePhenologyTextPatch();
  for (const row of rows) {
    if (!row || row.enabled === false || row.disable === true || row.disabled === true) continue;
    const title = readWorldbookRowTitle(row);
    const rawKind = environmentTextConfigTitle.exec(title)?.[1];
    const kind = rawKind === '物候景象词典' ? '现象景象词典' : rawKind;
    const overview = /(?:总览|概览)\]\s*(?:v\d+(?:\.\d+)*)?$/iu.test(title) || /\[总览\]/u.test(title);
    const name = /(?:^|\][^\S\r\n]*)\[([^\[\]]+)\]\s*(?:v\d+(?:\.\d+)*)?$/iu.exec(title)?.[1] || title;
    const rawText = String(row.content || '');
    if (!kind && !overview && ((!rawText.includes('结界说明') && !rawText.includes('庇护规则')) || !/(?:结界说明|庇护规则)\s*[:：]/u.test(rawText))) continue;
    const data = parseEnvironmentTextMap(row.content);
    const body = environmentTextOwn(data, name) || data;
    if (kind === '结界与庇护' || overview) {
      const block = environmentTextPick(body, '结界与庇护', 'sanctuaryConfig');
      if (block || kind === '结界与庇护') sanctuary = mergeEnvironmentTextPatches(sanctuary, environmentTextReadSanctuary(block || body));
    }
    if (kind === '现象景象词典' || overview) {
      const block = environmentTextPick(body, '现象景象词典', '物候景象词典', 'phenologyProjection');
      if (block || kind === '现象景象词典') phenology = mergeEnvironmentTextPatches(phenology, environmentTextReadProjection(block || body));
    }
    if (!kind && !overview) {
      const desc = environmentTextPick(body, '结界说明');
      const weatherPrompt = environmentTextPick(body, '庇护规则');
      if (desc || weatherPrompt) sanctuary = mergeEnvironmentTextPatches(sanctuary, normalizeSanctuaryTextPatch({
        sanctuaries: { [name]: { desc, weatherPrompt } }
      }));
    }
  }
  return { sanctuary, phenology };
}

module.exports = { readWorldbookEnvironmentText, isEnvironmentTextConfigRow, normalizeSanctuaryTextPatch,
  normalizePhenologyTextPatch, mergeEnvironmentTextPatches };
