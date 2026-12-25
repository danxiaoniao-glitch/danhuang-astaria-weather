'use strict';

const { biomeLexResolve } = require('./catalog/geoCatalog');
const { poolAdmSiteBiomeIds } = require('./poolAdmission');
const { poolAdmissionAllows, rand01, drawWithoutReplacement } = require('./poolKernel');
const { ecologyPublicFeature } = require('./creatures');
const { estimateTextTokens } = require('./bridge');

function ambientFloraRole(entry) {
  const fields = entry.fields || {};
  // Disabled dossiers can have their admission downgraded to codex_only. They
  // are still scenery, not a new codex entry or an inventory suffix.
  const mode = fields['刷新模式'] || fields['入池策略'] || fields['调度模式'] || fields['生态定位'];
  if (entry.admission?.channel === 'ambient_base' || /^(?:环境底色|基础底色)$/.test(String(mode || '').trim())) return 'pure';
  if (/^(?:是|兼任|true|1)$/i.test(String(fields['兼任底色'] || '').trim()) || fields['环境底色'] === '兼任') return 'dual';
  return null;
}

function ambientFloraSiteBiomes(site) {
  const env = site.environment || site, loc = env.location || env;
  // siteTags may include a whole region's river/forest. Prefer the player's
  // explicit natural leaf; a road alone must still use the shared fallback.
  const leaf = String(loc.safetyRaw || loc.raw || loc.siteName || '').split(/[-－·—>＞/／,，、;；]+/).at(-1);
  const direct = poolAdmSiteBiomeIds({ raw: leaf });
  if ([...direct].some(id => !['town', 'workshop', 'sanctum'].includes(id))) return direct;
  const tags = Array.isArray(loc.tags) || loc.tags instanceof Set ? [...loc.tags] : Object.keys(loc.tags || {}).filter(tag => loc.tags[tag]);
  return poolAdmSiteBiomeIds({ ...loc, raw: leaf, safetyRaw: '', ecology: env.ecology,
    tags: [...tags, ...Object.keys(loc.microTags || {}).filter(tag => loc.microTags[tag])] });
}

function ambientFloraTerrainGate(entry, site, biomes = ambientFloraSiteBiomes(site)) {
  const fields = entry.fields || {};
  const terrain = entry.terrainTags ?? entry.rule?.terrainTags ?? entry.rule?.terrainText ?? fields['出现地貌'] ?? fields['栖息地貌'];
  const requested = String(terrain ?? '').normalize('NFKC').split(/[、,;\n/+和及]/).map(s => s.trim())
    .filter(s => s && !/^(无|不限|全地貌|无限制)$/.test(s));
  const ids = entry.rule?.biomeIds || entry.biomeIds;
  const tokens = entry.terrainTags == null && ids?.length ? ids : requested;
  const required = [...new Set(tokens.map(biomeLexResolve).filter(Boolean))];
  const unresolved = tokens.filter(token => !biomeLexResolve(token));
  const ok = biomes.has('cave') ? required.includes('cave') : !tokens.length || required.some(id => biomes.has(id));
  return { ok, requested, required, unresolved };
}

function ambientFloraHabitatKey(site, biomes) {
  const env = site.environment || site, loc = env.location || env;
  const outdoor = site.isOutdoor ?? site.outdoor ?? loc.isOutdoor ?? loc.outdoor;
  if ((env.ecology?.gateMode ?? site.gateMode) !== 'wild' || outdoor !== true || loc.sanctuary || loc.landmark?.sanctuary) return '';
  return [loc.regionId, loc.explicitSubRegionId || loc.subRegionId, [...biomes].sort().join(',')].join('/');
}

function ambientFloraIsResident(history, msgId, key) {
  let last;
  for (const row of history) {
    if (!row?.snapshot || row.generated === false || row.msgId == null || (msgId != null && Number(row.msgId) >= msgId)) continue;
    if (!last || Number(row.msgId) > Number(last.msgId)) last = row;
  }
  const prev = last?.snapshot?.environment || last?.snapshot;
  return Boolean(prev && ambientFloraHabitatKey(prev, ambientFloraSiteBiomes(prev)) === key);
}

// Inspect the actual current disaster, not a forecast, a global candidate, or
// the severity of unrelated weather. A positive named sky gate can opt in.
function ambientFloraDisaster(env, special) {
  const effect = env.weatherEffects?.find(item => item.kind === 'disaster');
  const weather = env.weather || {};
  const hit = special || env.special || effect || weather;
  if ((hit.stage ?? env.disasterStage) === '平息') return null;
  if (!env.hasDisaster && ![env.specialKind, hit.kind, hit.tier, weather.kind, weather.tier].includes('disaster')) return null;
  const names = [hit.name, effect?.name, weather.specialName, weather.overrideBy, hit === weather && weather.label].filter(Boolean);
  const traits = [...names, hit.summary, hit.entry?.summary, hit.entry?.fields?.['景象'], weather.summary, weather.label, weather.icon].join(' ');
  return /焚|烈焰|火[灾墙海风]|野火|林火|燎原|焦土|焦黑|枯[死萎竭黑]|凋亡|毁灭|萎缩|冰封|冻[死裂灾]|霜|沙墙|沙暴|[毒死]霾|fire|burn|wither|blight|frost/i.test(traits)
    ? names : null;
}

function ambientFloraKinTokens(entry) {
  const fields = entry.fields || {};
  const classification = entry.classification || fields['植物分类'] || '';
  const [group, ...subtypes] = String(classification).normalize('NFKC').split(/[-—·/|~]+/);
  const tokens = new Set();
  for (const [i, field] of [group, ...subtypes, fields['科属'], entry.ecologyFamily].entries()) {
    for (const word of String(field || '').normalize('NFKC').split(/[、,;\s/|()·-]+/)) {
      if (!word || /^(?:无|不限|未知|暂无|植物|草本|乔木|木本|林木|树木|草本植物|魔法植物|基础植物)$/.test(word)) continue;
      // A shared macro category is not kinship. E.g. different subclasses may
      // still share a family prefix, while unrelated generic herbs do not.
      if (i > 0) tokens.add(word);
      const family = word.match(/^.+?[科属]/u)?.[0];
      if (family) tokens.add(family);
    }
  }
  return tokens;
}

function ambientFloraAffinity(entry, projected) {
  if (!projected.length) return 1;
  const tokens = ambientFloraKinTokens(entry);
  return projected.some(row => row.entry.name !== entry.name && row.tokens.some(token => tokens.has(token))) ? 1.35 : 1;
}

function ambientFloraRender(draws, compact) {
  if (!draws.length) return '';
  const label = compact ? (draws.length === 1 ? '环境底色（随景勿标注）：' : draws.length === 2 ? '底色勿标注：' : '勿标：')
    : '【环境底色】仅供自然带过环境风物时取用替代泛化套话，非剧情焦点无需每轮点名，严禁加『』或任何标签。\n';
  const budget = compact ? 45 : 120;
  const rows = draws.map(({ entry }) => ({
    name: Array.from(entry.name.replace(/[<>『』\r\n]/g, '')),
    feature: Array.from(ecologyPublicFeature(entry, { compact: true }).replace(/[『』]/g, ''))
  }));
  // Price the actual output. Prefer complete short phrases; shrink all rows
  // together instead of dropping the tree when the last line would overflow.
  const render = (limit, nameLimit) => label + rows.map(({ name, feature }) => {
    const text = feature.slice(0, limit).join('').replace(/[；，,。;]$/, '');
    const phrase = text.split(/[；，,。;]/)[0];
    const brief = compact && phrase.length >= 6 ? phrase : text;
    return name.slice(0, nameLimit).join('') + (brief ? `${compact ? '·' : '：'}${brief}` : '');
  }).join(compact ? (rows.length > 2 ? ' ' : ' / ') : '；');
  let limit = compact ? 10 : 36;
  let text = render(limit);
  while (limit > 0 && estimateTextTokens(text) > budget) text = render(--limit);
  return estimateTextTokens(text) <= budget ? text : render(0, Math.floor((compact ? 22 : 44) / rows.length));
}

// A pure projection. The caller provides the same local gates and policy as for
// regular plants, but no journal, cooldown, encounter roll, impacts or quota.
function ambientFloraProjection(entries, site, { weightFor, seed, history = [], msgId, special }) {
  const empty = { text: '', projected: [] };
  if (!entries?.length) return empty;
  const env = site.environment || site, time = env.time || site;
  const biomes = ambientFloraSiteBiomes(site);
  const key = ambientFloraHabitatKey(site, biomes);
  if (!key) return empty;
  const disaster = ambientFloraDisaster(env, special);
  const herbs = [], trees = [], names = new Set();
  for (const entry of entries) {
    if (!entry?.name || names.has(entry.name) || !poolAdmissionAllows(entry) || entry.geoDenied || entry.admission?.reason === 'xsm_rule_error') continue;
    const sky = entry.rule?.skyGroups;
    if (disaster && !(Array.isArray(sky) && sky.some(group => Array.isArray(group) && group.some(atom => atom && !atom.not && disaster.includes(atom.value))))) continue;
    const weight = weightFor(entry, biomes);
    if (!Number.isFinite(weight) || weight <= 0) continue;
    names.add(entry.name);
    const tree = entry.fields?.['底色槽位'] === '树木' || /乔木|树|木本|林木/.test(entry.classification || entry.fields?.['植物分类']);
    (tree ? trees : herbs).push({ entry, weight });
  }
  const salt = `${seed || env.seed || 'astaria'}|ambient-flora|${key}|${time.totalDays ?? time.day ?? time.totalSlots}|${time.periodId}`;
  const draw = (rows, count, slot) => drawWithoutReplacement(rows, count, i => rand01(`${salt}|${slot}|${i}`)).draws;
  const draws = [...draw(herbs, rand01(`${salt}|count`) < .5 ? 1 : 2, 'herb'), ...draw(trees, 1, 'tree')];
  if (!draws.length) return empty;
  return { text: ambientFloraRender(draws, ambientFloraIsResident(history, msgId, key)),
    projected: draws.map(({ entry }) => ({ entry, tokens: [...ambientFloraKinTokens(entry)] })) };
}

module.exports = { ambientFloraRole, ambientFloraTerrainGate, ambientFloraProjection, ambientFloraAffinity };
