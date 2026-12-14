const { expandWorldbookPackRows } = require('./lorePack');
const { readWorldbookRowTitle } = require('./catalog/worldbookTitleCatalog');
const { classifyWorldbookEntry, w3ReadDossier, rememberLoreAuthorSource, extractImageUrls } = require('./loreScanner');
const { poolAdmParseGeo, poolAdmResolve, poolAdmResourceWeight } = require('./poolAdmission');
const { getEffectiveGeo } = require('./effectiveGeo');
const { parseWorldTime } = require('./calendar');
const { CALENDAR_OPENING_HOURS, WEEKDAYS } = require('./catalog/calendarCatalog');

const bookCatalogSubCategories = {
  历史地理: ['历史编年', '地方风物', '人物传记'],
  宗教哲学: ['宗教经典', '神学考据', '礼法戒律'],
  文学民俗: ['童话绘本', '歌谣诗集', '小说戏剧', '寓言谚语', '期刊杂志'],
  自然百工: ['生态图鉴', '工艺制造', '医理药学', '商业实务'],
  超凡武学: ['魔法理论', '炼金秘仪', '占星历法', '战技武学'],
  秘闻禁书: ['隐秘档案', '禁忌残卷']
};
const bookCatalogInfoTiers = ['公开', '流通', '典藏', '孤本', '失传'];
const bookCatalogQualities = ['普通', '优良', '稀有', '史诗', '传说', '神话', '唯一'];
const bookCatalogCommonVenue = /街头|街巷|市集|集市|街市|书摊|书报亭|酒馆|旅店|客栈|行商|报摊/u;
const bookCatalogEliteVenue = /贵族|王宫|皇宫|宫廷|王室|皇家|圣殿|圣堂|圣地|修道院|学院|学府|史馆|档案馆|典藏馆/u;
const bookCatalogVenuePath = /[\-－—·>＞/／,，、;；\s]+/u;

function bookCatalogTerms(value) {
  return [...new Set(String(value ?? '').split(/[、,，]/u).map(s => s.trim())
    .filter(s => s && !/^(?:无|暂无|无外号)$/u.test(s)))];
}

function bookCatalogBindings(text) {
  return text.split(/[｜|]/u).flatMap(part => {
    const match = /^(.+?)(?:（([^（）]+)）|\(([^()]+)\))$/u.exec(part.trim());
    if (!match) return [];
    const name = match[1].trim(), quality = (match[2] ?? match[3]).trim();
    return name && bookCatalogQualities.includes(quality) ? [{ name, quality }] : [];
  });
}

function bookCatalogBindingAppearances(bindings, appearance) {
  if (bindings.length === 1) return { [bindings[0].name]: appearance };
  const names = new Set(bindings.map(({ name }) => name));
  return Object.fromEntries(appearance.split('；').flatMap(part => {
    const colon = part.search(/[:：]/u);
    if (colon < 0) return [];
    const name = part.slice(0, colon).trim();
    return names.has(name) ? [[name, part.slice(colon + 1).trim()]] : [];
  }));
}

function parseBookEntries(rows) {
  const entries = [];
  for (const raw of expandWorldbookPackRows(rows)) {
    const classification = classifyWorldbookEntry(raw);
    if (classification?.domain !== 'book' || classification.role !== 'entry') continue;
    const dossier = w3ReadDossier(raw);
    if (!dossier.w3) continue;
    const { fields, records, bookHeader, note, warnings } = dossier;
    const { name, sourceKey } = classification;
    const meta = key => bookHeader?.[key] ?? raw._packMetadata?.find(item => item.key === key)?.value ?? fields[key] ?? '';
    const id = meta('编号');
    const sourceWorld = String(raw._world ?? raw.world ?? raw.book ?? '');
    const disabled = raw.disable === true || raw.disabled === true || raw.enabled === false
      || /^(?:停用|禁用|关闭|false|disabled)$/iu.test(meta('状态'));
    const category = fields['书籍分类'] ?? '';
    const [, macroCategory = category, subCategory = ''] = /^(.*?)\s*[-－—]\s*(.+)$/u.exec(category) ?? [];
    const infoTier = fields['信息分级'] ?? '';
    const diagnostics = warnings.slice();
    const warnUnknown = (key, value, code) => diagnostics.push({
      code, severity: 'warning', key, value, name, uid: raw.uid ?? null, source: sourceWorld,
      line: records[key]?.line ?? null, message: `「${name}」的「${key}」值不在书籍规范内：${value || '（空）'}。`
    });
    if (!Object.hasOwn(bookCatalogSubCategories, macroCategory) || !bookCatalogSubCategories[macroCategory].includes(subCategory)) {
      warnUnknown('书籍分类', category, 'BOOK_UNKNOWN_CATEGORY');
    }
    if (!bookCatalogInfoTiers.includes(infoTier)) warnUnknown('信息分级', infoTier, 'BOOK_UNKNOWN_INFO_TIER');
    const publishSchedule = fields['更新日'] ?? '';
    const bindings = bookCatalogBindings(fields['装帧与版本'] ?? '');
    const appearance = fields['外观特征'] ?? '';
    const coreDefinition = fields['核心定义'] ?? '';
    const separator = coreDefinition.indexOf('；');
    const refreshMode = fields['刷新模式'] ?? '';
    const weight = poolAdmResourceWeight(fields['稀有权重']);
    const admission = poolAdmResolve({ name, fields, disabled, domain: 'book' }, { hasPoolPrerequisites: () => false });
    const headerImageLines = ['图鉴配图', '配图', '插图', '图片']
      .map(key => {
        const val = bookHeader?.[key] ?? raw._packMetadata?.find(item => item.key === key)?.value;
        return val ? `${key}: ${val}` : '';
      })
      .filter(Boolean);
    const imageUrls = extractImageUrls([...headerImageLines, raw.content || ''].join('\n'));
    entries.push(rememberLoreAuthorSource({
      id, codexId: `book:${JSON.stringify([sourceWorld, id, name])}`,
      domain: 'book', subkind: 'book', name, title: readWorldbookRowTitle(raw),
      aliases: bookCatalogTerms(meta('外号')).filter(alias => alias !== name),
      relatedTerms: bookCatalogTerms(fields['关联词']), enabled: !disabled, disabled,
      backstory: meta('背后的故事') || note?.text || '',
      category, macroCategory, subCategory, infoTier,
      publishSchedule, isPeriodical: (subCategory === '期刊杂志' && macroCategory === '文学民俗') || Boolean(publishSchedule),
      bindings, appearance, bindingAppearances: bookCatalogBindingAppearances(bindings, appearance),
      occultNote: fields['性质与神秘学定性'] ?? '', refreshMode,
      rarityWeight: weight !== undefined && weight <= 1 ? weight : 0,
      coreDefinition, publicSummary: separator < 0 ? coreDefinition : coreDefinition.slice(0, separator).trim(),
      hiddenSummary: separator < 0 ? '' : coreDefinition.slice(separator + 1).trim(),
      regions: bookCatalogTerms(fields['出现大区']), subRegions: bookCatalogTerms(fields['出现子区']),
      places: bookCatalogTerms(fields['出现城市/区域']), biomes: bookCatalogTerms(fields['出现地貌']),
      geoScope: poolAdmParseGeo(fields, getEffectiveGeo()),
      chapters: (records['正文章节']?.children ?? []).map(row => ({ title: row.key, text: row.value })),
      readingGain: fields['阅读收获'] ?? '',
      imageUrls, imageUrl: imageUrls[0] || '',
      admission: Object.freeze({ ...admission, ...(admission.channel === 'impact_only' ? { badgeText: '按需唤醒' } : {}),
        onDemandEligible: admission.channel === 'impact_only' && refreshMode === '按需唤醒' && infoTier !== '失传' }),
      sourceWorld, sourceType: raw._isPackedBlock ? 'packed' : 'standalone', sourceUid: raw.uid, sourceKey,
      diagnostics
    }, raw));
  }
  return entries;
}

function bookCatalogDatePart(value, max) {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

function parseBookPublishSchedule(text) {
  if (typeof text !== 'string') return null;
  const value = text.normalize('NFKC').trim();
  if (value === '每日清晨') return { kind: 'daily', hour: CALENDAR_OPENING_HOURS.清晨 };
  if (/^每周[一二三四五六日天](?:\s*[、,]\s*每周[一二三四五六日天])*$/u.test(value)) {
    const weekdays = value.split(/[、,]/u).map(term => term.trim().slice(-1).replace('天', '日'));
    return { kind: 'weekly', weekdays: [...new Set(weekdays)] };
  }
  const monthly = /^每月(\d{1,2})日$/u.exec(value);
  if (monthly) {
    const day = Number(monthly[1]);
    return bookCatalogDatePart(day, 30) ? { kind: 'monthly', day } : null;
  }
  const annual = value.startsWith('每年');
  const dates = (annual ? value.slice(2) : value).split(/[、,]/u).map(term => {
    const match = /^(\d{1,2})月(\d{1,2})日$/u.exec(term.trim());
    const month = Number(match?.[1]), day = Number(match?.[2]);
    return bookCatalogDatePart(month, 12) && bookCatalogDatePart(day, 30) ? { month, day } : null;
  });
  if (dates.some(date => !date) || (annual && dates.length !== 1)) return null;
  return annual ? { kind: 'yearly', ...dates[0] } : { kind: 'dates', dates };
}

function isBookPublishedToday(schedule, calendarState) {
  const rule = typeof schedule === 'string' ? parseBookPublishSchedule(schedule) : schedule;
  if (!rule || !calendarState || calendarState.timeProvisional === true) return false;
  const input = calendarState.time ?? calendarState;
  const time = typeof input === 'string' ? parseWorldTime(input) : input;
  if (!time || time.timeProvisional === true) return false;
  if (rule.kind === 'daily') {
    // A dawn paper remains today's fresh issue after publication, not before dawn.
    return time.hour == null ? ['morning', 'noon', 'dusk'].includes(time.periodId)
      : Number.isInteger(time.hour) && time.hour >= rule.hour && time.hour < 24;
  }
  if (rule.kind === 'weekly') {
    const weekday = time.weekdayChar ?? /^(?:星期|周)?([一二三四五六日天])$/u.exec(time.weekday)?.[1]
      ?? (Number.isInteger(time.totalDays) ? WEEKDAYS[time.totalDays % WEEKDAYS.length] : '');
    return Array.isArray(rule.weekdays) && rule.weekdays.includes(String(weekday ?? '').replace('天', '日'));
  }
  const day = time.canonicalDay ?? time.day;
  if (!bookCatalogDatePart(day, 30)) return false;
  if (rule.kind === 'monthly') return day === rule.day;
  if (!bookCatalogDatePart(time.month, 12)) return false;
  if (rule.kind === 'yearly') return time.month === rule.month && day === rule.day;
  return rule.kind === 'dates' && Array.isArray(rule.dates)
    && rule.dates.some(date => date?.month === time.month && date?.day === day);
}

function bookCatalogEliteLocation(location) {
  const labels = typeof location === 'string' ? [location] : [location?.raw, location?.siteName, location?.landmark?.name, location?.name, location?.safetyRaw];
  for (const label of labels) {
    for (const part of String(label ?? '').split(bookCatalogVenuePath).reverse()) {
      if (bookCatalogCommonVenue.test(part)) return false;
      if (bookCatalogEliteVenue.test(part)) return true;
    }
  }
  const tags = location?.siteTags ?? location?.tags;
  return Array.isArray(tags) && tags.some(tag => ['palace', 'noble', 'academy', 'church'].includes(tag));
}

function selectBookBinding(entry, location) {
  const ranked = (entry?.bindings ?? []).filter(binding => bookCatalogQualities.includes(binding.quality))
    .sort((a, b) => bookCatalogQualities.indexOf(a.quality) - bookCatalogQualities.indexOf(b.quality));
  if (!ranked.length) return null;
  const { name, quality } = bookCatalogEliteLocation(location)
    ? ranked.find(binding => bookCatalogQualities.indexOf(binding.quality) >= 2) ?? ranked.at(-1)
    : ranked[0];
  const appearances = entry.bindingAppearances ?? {};
  return { name, quality, appearance: Object.hasOwn(appearances, name) ? appearances[name] : ranked.length === 1 ? entry.appearance ?? '' : '' };
}

module.exports = { parseBookEntries, parseBookPublishSchedule, isBookPublishedToday, selectBookBinding };
