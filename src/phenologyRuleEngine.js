const { readAstariaRuleBlock, mergeAstariaRules } = require('./weatherRuleEngine');
const { compileXsmNaturalYaml, mergeThreeLayerRules, xsmFailClosedAdmission } = require('./xsmYamlCompiler');
const { stripWorkshopMeta, readLoreDossier, parseRegionIds, parseSubRegionIds, loreMostSpecificSubs, parseMonths, extractImageUrls, rememberLoreAuthorSource, classifyWorldbookEntry, w3ReadEntity, expandWorldbookPackRows, loreScannerAliases } = require('./loreScanner');
const { worldbookDlcTitle, readWorldbookRowTitle } = require('./catalog/worldbookTitleCatalog');
const { REGIONS, SUBREGION_BY_ID } = require('./regions');
const { resolveSafetySite } = require('./envKernel');
const { poolAdmissionAllows } = require('./poolKernel');
const { effGeoHasOverlay, effGeoLegacyIds, effGeoLegacySubIds, effGeoResolveScope, effGeoMatchesScope, getEffectiveGeo } = require('./effectiveGeo');
const { PHENO_SEVERITIES, PHENO_DRIVERS, PHENO_SLOT_IDS, PHENO_VALENCE_CODES, PHENO_VALENCE_LABELS, PHENO_SEVERITY_CODES, PHENO_AFTERMATH_SLOT_CODES, PHENO_WEATHER_PREDICATES } = require('./catalog/domainSignalCatalog');
const { GEO_SITE_LABELS } = require('./catalog/geoCatalog');
const { CALENDAR_OPENING_SEASONS } = require('./catalog/calendarCatalog');

function phenoPositiveWeight(raw) {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function phenoRuleWeight(rule) {
  return phenoPositiveWeight(rule?.weight) ?? phenoPositiveWeight(rule?.baseWeight);
}

function phenoGeography(macro, subs, legacy) {
  const exclusions = [];
  const positive = s => s.replace(/除([^，,；;）)]+?)(?:以外|之外|外)/g, (_,clause) => {exclusions.push(clause); return '';});
  const normalize=text=>String(text||'').replace(/[峽灣風島濱嶺鎮島嶼臺]/g,ch=>({'峽':'峡','灣':'湾','風':'风','島':'岛','濱':'滨','嶺':'岭','鎮':'镇','嶼':'屿','臺':'台'}[ch]||ch));
  const area = normalize(positive(macro || legacy)), local = normalize(positive(subs));
  const regionIds = text => [...new Set(text.split(/[、，,；;]/).flatMap(part => {
    const exact = REGIONS.find(r => [r.name,r.shortName,r.id].includes(part.trim()));
    return exact ? [exact.id] : parseRegionIds(part,false,false);
  }))];
  const subIds=text=>[...new Set([...effGeoLegacySubIds(normalize(text)),...loreMostSpecificSubs(normalize(text),Object.values(SUBREGION_BY_ID)).map(s=>s.id)])];
  const excludedRegions = [], excludedSubRegions = [];
  for (const clause of exclusions) {
    // Remove exact subregion names before matching macros: excluding one port does not exclude its country.
    let rest = clause;
    for(const id of effGeoLegacyIds(clause)){
      excludedRegions.push(id);
      for(const token of [id,...(getEffectiveGeo().macroTerms[id]||[])])if(token)rest=rest.replaceAll(token,'');
    }
    for (const id of subIds(rest)) {
      excludedSubRegions.push(id);
      for(const token of [id,SUBREGION_BY_ID[id]?.name,...(getEffectiveGeo().subTerms[id]||[])])if(token)rest=rest.replaceAll(token,'');
    }
    if (rest.includes('高空浮岛')) { excludedRegions.push('vania_peaks'); rest = rest.replaceAll('高空浮岛',''); }
    if (rest.includes('远洋')) { excludedSubRegions.push('solentis_roaring','solentis_shattered'); rest = rest.replaceAll('远洋',''); }
    excludedRegions.push(...regionIds(rest));
  }
  if (!macro && !subs) {
    const regions = parseRegionIds(area,false,false);
    const siteTags = Object.entries(GEO_SITE_LABELS).filter(([id,label])=>!['indoor','sanctuary'].includes(id)&&area.includes(label)).map(([id])=>id);
    return {regions,subRegions:parseSubRegionIds('',area,regions)||effGeoLegacySubIds(area),siteTags,excludedRegions,excludedSubRegions};
  }
  const regions=/^无/.test(area)?[]:regionIds(area);
  const macroLeaves=parseSubRegionIds('',area,regions)||[];
  const subRegions=[...new Set([...subIds(local),...macroLeaves,...effGeoLegacySubIds(area)])];
  const legacyParents=new Set(regions.filter(id=>getEffectiveGeo().legacyGeoRedirects[id]).flatMap(id=>getEffectiveGeo().legacyGeoRedirects[id]).map(id=>SUBREGION_BY_ID[id]?.regionId));
  for(const id of [...regions])if(legacyParents.has(id)&&![REGIONS.find(r=>r.id===id)?.name,REGIONS.find(r=>r.id===id)?.shortName].some(n=>n&&area.includes(n)))regions.splice(regions.indexOf(id),1);
  const broadRegions=regions.filter(regionId=>!Object.values(SUBREGION_BY_ID).some(sub=>sub.regionId===regionId&&subRegions.includes(sub.id)));
  return { geoMode:'union', wholeRegion:!subs || local.includes('适用大区全境'), wholeRegionIds:[...new Set([...broadRegions,...(local.includes('适用大区全境')?regions:[])])],
    regions, subRegions, excludedRegions, excludedSubRegions };
}

const PHENO_PERIOD_MINUTE_RANGES = Object.freeze({
  morning: Object.freeze([[300, 659]]),
  noon: Object.freeze([[660, 1019]]),
  dusk: Object.freeze([[1020, 1199]]),
  night: Object.freeze([[1200, 1439], [0, 299]])
});

function parsePhenologyAppearTime(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw || /^(?:不限|全年|无|none|-|—)$/i.test(raw)) return null;
  const normalized = raw
    .replace(/［/g, '[').replace(/］/g, ']')
    .replace(/，/g, ',').replace(/：/g, ':').replace(/～/g, '~');

  let datePart = normalized;
  let clockWindow = null;
  const bracketMatch = /\[([^\]]*)\]\s*$/.exec(normalized);
  if (bracketMatch) {
    datePart = normalized.slice(0, bracketMatch.index).trim();
    const clockMatch = /^\s*(\d{1,2})\s*:\s*(\d{2})\s*,\s*(\d{1,2})\s*:\s*(\d{2})\s*$/.exec(bracketMatch[1]);
    if (!clockMatch) {
      return { valid: false, error: '出现时间时刻区间格式须为 [HH:MM, HH:MM]', raw };
    }
    const sh = Number(clockMatch[1]), sm = Number(clockMatch[2]);
    const eh = Number(clockMatch[3]), em = Number(clockMatch[4]);
    if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) {
      return { valid: false, error: '出现时间时刻超出 00:00–23:59 合法范围', raw };
    }
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    clockWindow = { startMin, endMin, overnight: startMin > endMin };
  }
  if (/[\[\]]/.test(datePart)) {
    return { valid: false, error: '出现时间时刻区间仅可置于末尾且须成对闭合', raw };
  }

  const months = [];
  const monthDays = [];
  const daysOfMonth = [];
  const weekdays = [];
  if (datePart) {
    const tokens = datePart.split(/[、,;；\s]+/).map(s => s.trim()).filter(Boolean);
    for (const token of tokens) {
      let m;
      if ((m = /^(\d{1,2})\s*[-~至到]\s*(\d{1,2})\s*月$/.exec(token))) {
        const m1 = Number(m[1]), m2 = Number(m[2]);
        if (m1 < 1 || m1 > 12 || m2 < 1 || m2 > 12) {
          return { valid: false, error: '出现时间月份必须在 1–12 之间', raw };
        }
        let cur = m1;
        for (let step = 0; step < 12; step++) {
          months.push(cur);
          if (cur === m2) break;
          cur = cur === 12 ? 1 : cur + 1;
        }
      } else if ((m = /^(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]$/.exec(token))) {
        const mon = Number(m[1]), day = Number(m[2]);
        if (mon < 1 || mon > 12) {
          return { valid: false, error: '出现时间月份必须在 1–12 之间', raw };
        }
        if (day < 1 || day > 30) {
          return { valid: false, error: '出现时间日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
        }
        monthDays.push({ month: mon, day });
      } else if ((m = /^每月\s*(\d{1,2})\s*[日号]$/.exec(token))) {
        const day = Number(m[1]);
        if (day < 1 || day > 30) {
          return { valid: false, error: '出现时间日号必须在 1–30 之间（阿斯塔利亚历法每月30日）', raw };
        }
        daysOfMonth.push(day);
      } else if ((m = /^(\d{1,2})\s*月$/.exec(token))) {
        const mon = Number(m[1]);
        if (mon < 1 || mon > 12) {
          return { valid: false, error: '出现时间月份必须在 1–12 之间', raw };
        }
        months.push(mon);
      } else if ((m = /^(?:周|星期)([一二三四五六日天])$/.exec(token))) {
        weekdays.push(m[1] === '天' ? '日' : m[1]);
      } else {
        return { valid: false, error: `无法解析出现时间片段：${token}`, raw };
      }
    }
  }

  if ((monthDays.length > 0 || daysOfMonth.length > 0) && weekdays.length > 0) {
    return { valid: false, error: '出现时间第二层不可同时混写日期与周几', raw };
  }
  if (monthDays.length > 0 && daysOfMonth.length > 0) {
    return { valid: false, error: '出现时间第二层不可同时混写具体月日与每月几日', raw };
  }
  const uniqMonths = [...new Set(months)];
  const uniqDays = [...new Set(daysOfMonth)];
  const uniqWeekdays = [...new Set(weekdays)];
  const seenMd = new Set();
  const uniqMonthDays = monthDays.filter(md => {
    const key = `${md.month}-${md.day}`;
    if (seenMd.has(key)) return false;
    seenMd.add(key);
    return true;
  });
  return {
    valid: true,
    months: uniqMonths,
    monthDays: uniqMonthDays,
    daysOfMonth: uniqDays,
    weekdays: uniqWeekdays,
    clockWindow,
    raw
  };
}

function evaluatePhenologyAppearTime(appearTime, view) {
  if (!appearTime) return true;
  if (!appearTime.valid) return false;
  if (view?.timeProvisional === true) return false;
  const time = view?.time;
  if (!time) return false;
  const month = Number(time.month);
  const canonicalDay = Number.isInteger(time.canonicalDay)
    ? time.canonicalDay
    : (Number.isInteger(time.day) ? Math.min(30, time.day) : null);
  const weekdayChar = time.weekdayChar
    || (typeof time.weekday === 'string' ? time.weekday.replace(/^(?:星期|周)/, '') : '');
  if (appearTime.months?.length && !appearTime.months.includes(month)) return false;
  if (appearTime.monthDays?.length) {
    if (canonicalDay == null || !appearTime.monthDays.some(md => md.month === month && md.day === canonicalDay)) return false;
  }
  if (appearTime.daysOfMonth?.length) {
    if (canonicalDay == null || !appearTime.daysOfMonth.includes(canonicalDay)) return false;
  }
  if (appearTime.weekdays?.length) {
    if (!weekdayChar || !appearTime.weekdays.includes(weekdayChar)) return false;
  }
  if (appearTime.clockWindow) {
    const { startMin, endMin, overnight } = appearTime.clockWindow;
    if (time.hasExplicitClock === true && Number.isInteger(time.hour)) {
      const curMin = time.hour * 60 + (Number.isInteger(time.minute) ? time.minute : 0);
      return overnight ? (curMin >= startMin || curMin <= endMin) : (curMin >= startMin && curMin <= endMin);
    }
    const pRanges = PHENO_PERIOD_MINUTE_RANGES[time.periodId];
    if (!pRanges) return false;
    const wRanges = overnight ? [[startMin, 1439], [0, endMin]] : [[startMin, endMin]];
    return pRanges.some(([ps, pe]) => wRanges.some(([ws, we]) => Math.max(ps, ws) <= Math.min(pe, we)));
  }
  return true;
}

function phenoTime(text) {
  const annual = /^全年/.test(text);
  const clauses = text.split(/[，,；;（）()]/);
  const excludedMonths = clauses.filter(c=>/除外|不发|禁发/.test(c)).flatMap(c=>parseMonths(c.replace(/全年/g,''))||[]);
  const preferredMonths = annual ? clauses.filter(c=>/尤以/.test(c)).flatMap(c=>parseMonths(c)||[]) : [];
  const months = !annual && /\d/.test(text) ? parseMonths(text)||[] : [];
  const seasons = annual || months.length ? [] : CALENDAR_OPENING_SEASONS.flatMap(([s],i)=>text.includes(s)?[i]:[]);
  return {months,seasons,excludedMonths,preferredMonths,nightOnly:/之夜(?!后)|夜晚/.test(text),
    excludeWeatherKinds:/无雨雪/.test(text)?['rain_light','rain','storm','snow']:/无雪/.test(text)?['snow']:[]};
}

const PHENO_V2_STAGE_RANGES = Object.freeze({ 低谷:[0,35], 低平:[0,45], 消退:[0,55], 未盛:[0,65], 初显:[45,65], 渐盛:[65,88], 渐浓:[45,88] });
function phenoExplicitRange(note, severity) {
  const text = String(note || '');
  if (/不限/.test(text)) return { stage:'custom', min:null, max:null };
  const bracket = /^[\[［(（]\s*(\d+(?:\.\d+)?)\s*[,，]\s*(\d+(?:\.\d+)?)\s*[)）\]］]$/.exec(text.trim());
  if(bracket)return {stage:'custom',min:Number(bracket[1]),max:Number(bracket[2])};
  const exact = /(?:区间|范围)?\s*[（(]?\s*(\d+(?:\.\d+)?)\s*(?:至|到|[-~～])\s*(\d+(?:\.\d+)?)\s*[）)]?/.exec(text);
  if (exact) return { stage:'custom', min:Number(exact[1]), max:Number(exact[2]) };
  for (const [label, range] of Object.entries(PHENO_V2_STAGE_RANGES)) if (text.includes(label))
    return { stage:label === '渐浓' ? 'mid' : label === '渐盛' ? 'high' : 'custom', min:range[0], max:range[1] };
  if (/爆发/.test(text)) return { stage:'high', min:severity === 'extreme' ? 98 : 82, max:156 };
  return null;
}
function phenoSlotGates(timing = '', trend, fallback, severity = 'moderate') {
  const stage = /高|积压爆发/.test(timing)?'high':/中|趋势渐浓/.test(timing)?'mid':'low';
  if (!trend) {
    const drivers = Object.entries(PHENO_DRIVERS).filter(([label])=>timing.includes(label)).map(([,slot])=>slot);
    return [...new Set(drivers.length?drivers:[fallback])].map(slot=>({slot,stage}));
  }
  const parts = phenoTrendParts(trend);
  return parts.flatMap(({slot,note},i)=>{
    if (slot==='stable') return PHENO_SLOT_IDS.filter(k=>!parts.some(p=>p.slot===k)).map(k=>({slot:k,stage:'stable',min:0,max:k==='imbalance'?38:55}));
    if (!slot) return [{slot:'unknown',stage:'unknown'}];
    const explicitRange = phenoExplicitRange(note, severity);
    if (explicitRange) return [{slot, ...explicitRange}];
    if (i && /温和/.test(note)) return [{slot,stage:'gentle',min:25,max:65}];
    if (i) return [{slot,stage:'secondary',min:stage==='high'?55:45}];
    return [{slot,stage,...(timing.includes('低平稳定')?{min:0,max:45}:{})}];
  });
}

function phenoSplitTop(text, separators) {
  const parts=[];
  let start=0, depth=0;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if('([（［'.includes(c))depth++;
    else if(')]）］'.includes(c))depth=Math.max(0,depth-1);
    else if(depth===0&&separators.includes(c)){parts.push(text.slice(start,i).trim());start=i+1;}
  }
  return [...parts,text.slice(start).trim()].filter(Boolean);
}

function phenoTrendParts(text) {
  const parts=[];
  let pending=[];
  for(const raw of phenoSplitTop(text,'/／')) {
    const part=raw.replace(/^(?:主|副)趋势\s*[:：]\s*/,'');
    const [head,...suffix]=phenoSplitTop(part,'·');
    const prefix=/^([^（(]+?)(?:\s*[（(]([\s\S]*)[）)])?$/.exec(head || '');
    const name=prefix?.[1].trim();
    const slot=name==='平稳'?'stable':PHENO_DRIVERS[name];
    const note=suffix.length ? suffix.join('·') : prefix?.[2] || '';
    if(slot&&slot!=='stable'&&!note&&!/^(?:主|副)趋势/.test(raw)){pending.push({slot,note});continue;}
    parts.push(...pending.map(p=>suffix.length?{...p,note}:p),{slot,note});
    pending=[];
  }
  return [...parts,...pending];
}

// mergeAstariaRules keeps array references; keep the authored rule independent of runtime edits.
function phenoCopyExplicitRule(value) {
  if (Array.isArray(value)) return value.map(phenoCopyExplicitRule);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, phenoCopyExplicitRule(item)]));
}

function phenoWeatherMatches(predicate, weather, names) {
  const kind=typeof weather==='string'?weather:weather?.kind;
  const icon=weather?.icon;
  if(predicate.startsWith('name:'))return names.includes(predicate.slice(5));
  if(predicate==='wind')return kind==='wind'||kind==='storm'&&icon==='wind';
  if(predicate==='sand')return ['wind','storm'].includes(kind)&&icon==='sand_heat';
  if(predicate==='rain')return ['rain','rain_light'].includes(kind)||kind==='storm'&&['rain','thunder'].includes(icon);
  if(predicate==='storm:rain')return kind==='storm'&&['rain','thunder'].includes(icon);
  if(predicate==='snow')return kind==='snow'||kind==='storm'&&icon==='snow';
  return predicate===kind||predicate===`${kind}:${icon}`;
}
function phenoConditions(text, time) {
  const source = String(text || '').trim();
  const clauses = phenoSplitTop(source,'，,；;');
  const excludeWeatherNames=[], excludeWeather=[], weatherGroups=[];
  for(const clause of clauses) {
    if(/^(?:安全度|安全)\s*[:：]/.test(clause))continue;
    const group=[];
    const allNegative=/^(?:排除|不含|禁止|无|不在)/.test(clause);
    for(const item of phenoSplitTop(clause,'/／、')) {
      const neg=allNegative||/排除|不含|除外|禁止|无(?:风|雨|雪|雾)|不在/.test(item);
      const token=item.replace(/^(?:(?:排除|不含|禁止|无|不在|仅限|需|须|有|遇到|遇|夜间|夜晚)\s*)+/g,'')
        .replace(/除外$/,'').replace(/[（(].*[）)]\s*$/,'').trim();
      if(!token || /^(?:其他|任何|未知).*特殊天象$/.test(token))continue;
      const key=Object.keys(PHENO_WEATHER_PREDICATES).sort((a,b)=>b.length-a.length).find(key=>token===key||token===`${key}时`||token===`${key}期间`);
      let predicate=key&&PHENO_WEATHER_PREDICATES[key];
      if(!predicate&&/^(?:生之雨|寒血雨|酸蚀雨|血雨|太阳雨)$/.test(token))predicate=`name:${token}`;
      if(neg && predicate?.startsWith('name:'))excludeWeatherNames.push(predicate.slice(5));
      else if(neg&&predicate)excludeWeather.push(predicate);
      else if(predicate)group.push(predicate);
      else if(neg&&token&&/[雨雪雾风]$/.test(token))excludeWeatherNames.push(token);
      else if(!neg&&/^[\p{Script=Han}]{2,12}[雨雪雾风]$/u.test(token))group.push(`name:${token}`);
    }
    if(group.length)weatherGroups.push(group);
  }
  const excludeWeatherKinds=[...(time.excludeWeatherKinds||[])];
  if(excludeWeatherNames.includes('太阳雨')&&!excludeWeatherKinds.includes('rain_light'))excludeWeatherKinds.push('rain_light');
  const nightOnly=Boolean(time.nightOnly)||clauses.some(c=>!/排除|不含|除外/.test(c)&&/仅限夜|夜间|夜晚/.test(c));
  const minCalmRegions=Number((source.match(/(?:至少|不少于)\s*(\d+)\s*个?大区/)||[])[1])||undefined;
  const requireRainOrSunshower=weatherGroups.some(g=>g.every(p=>p==='rain'||p==='name:太阳雨'));
  const values={requireRainOrSunshower,excludeWeatherNames,excludeWeatherKinds,nightOnly,minCalmRegions,weatherGroups,excludeWeather};
  return {...values,conditions:{...values}};
}
function phenoParseCrossTickEffects(text) {
  const raw=String(text||'').trim();
  if(!raw)return [];
  const durationMatch=raw.match(/[（(]\s*持续\s*([\d.]+)\s*天\s*[）)]\s*$/);
  const days=durationMatch?Number(durationMatch[1]):null;
  if(durationMatch&&(!Number.isFinite(days)||days<0.25||days>8))return [];
  const duration=durationMatch?Math.max(1,Math.round(days*4)):8;
  const body=durationMatch?raw.slice(0,durationMatch.index).trim():raw;
  const aliases=PHENO_AFTERMATH_SLOT_CODES;
  const magnitude={微幅:8,小幅:15,温和:15,略微:15,无程度:24,大幅:38,剧烈:52};
  const effects=[];
  const groups=[];
  for(const chunk of phenoSplitTop(body,'/／')) {
    let start=0, depth=0;
    for(let i=0;i<chunk.length;i++) {
      const c=chunk[i]; if('([（［'.includes(c))depth++; else if(')]）］'.includes(c))depth=Math.max(0,depth-1);
      else if(depth===0&&(c==='+'||c==='＋')&&!/[\d.]/.test(chunk[i+1]||'')){ groups.push(chunk.slice(start,i).trim()); start=i+1; }
    }
    groups.push(chunk.slice(start).trim());
  }
  for(const part of groups){
    const clean=String(part).trim(); if(!clean)continue;
    const explicit=clean.match(/^(?:([^·:：]+)\s*[·:：]\s*)?([+-]\s*\d+(?:\.\d+)?)\s*$/);
    if(explicit){
      const axis=aliases[String(explicit[1]||'').trim()]||aliases[/安全度|生态失衡|炽暖|严寒|旱燥|干旱|魔力|失衡|热|寒/.exec(clean)?.[0]];
      const value=Number(String(explicit[2]).replace(/\s/g,''));
      if(axis&&Number.isFinite(value))effects.push({axis:axis==='safety'?'axis.safety':`slot.${axis}`,offset:value,duration});
      continue;
    }
    const tokens=clean.split(/\s*[·:：]\s*/); const head=tokens[0].trim();
    const axis=aliases[head]||aliases[/安全度|生态失衡|炽暖|严寒|旱燥|干旱|魔力|失衡|热|寒/.exec(clean)?.[0]];
    if(!axis)continue;
    const action=tokens.slice(1).join('')||clean;
    let sign=/回落|消减|下降|消退|平息|缓解|缓和/.test(action)?-1:/抬升|回升|攀升|激增|加剧|高涨|上浮/.test(action)?1:0;
    if(!sign)continue;
    const legacy = !durationMatch;
    let mag=Object.entries(magnitude).find(([label])=>action.includes(label))?.[1]??24;
    if(legacy) {
      const large=/大幅/.test(action), small=/小幅|温和|略微/.test(action);
      if(sign<0) mag=large?(axis==='safety'?22:35):(small?(axis==='safety'?8:18):(axis==='safety'?8:14));
      else mag=large?(axis==='safety'?16:28):(small?(axis==='safety'?8:14):(axis==='safety'?8:14));
    }
    effects.push({axis:axis==='safety'?'axis.safety':`slot.${axis}`,offset:sign*mag,duration});
  }
  return effects;
}
function phenoParseSafety(text, explicit) {
  const raw=String(text || '').trim();
  const number='([+-]?\\d+(?:\\.\\d+)?)';
  const comparator=new RegExp(`^(>=|<=|≥|≤)\\s*${number}$`);
  const bands={安稳:['safetyMin',65],尚可:['safetyMin',50],动荡:['safetyMax',55],高危:['safetyMax',40]};
  const bounds={};
  if(raw && raw!=='不限') {
    const band=/^(安稳|尚可|动荡|高危)(?:\s*[（(]([^）)]+)[）)])?$/.exec(raw);
    const cmp=comparator.exec(raw);
    const interval=new RegExp(`^[\\[［]\\s*${number}\\s*[,，]\\s*${number}\\s*[\\]］]$`).exec(raw);
    const key=m=>m[1]==='>='||m[1]==='≥'?'safetyMin':'safetyMax';
    if(band) {
      const [axis,value]=bands[band[1]];
      const note=band[2]&&comparator.exec(band[2].trim());
      if(band[2]&&(!note||key(note)!==axis||Number(note[2])!==value))bounds.ruleError='安全度档位与括注不一致';
      bounds[axis]=value;
    } else if(cmp)bounds[key(cmp)]=Number(cmp[2]);
    else if(interval){bounds.safetyMin=Number(interval[1]);bounds.safetyMax=Number(interval[2]);}
    else bounds.ruleError='无法识别安全度门控';
  }
  for(const key of ['safetyMin','safetyMax']) {
    if(Object.hasOwn(explicit,key))bounds[key]=explicit[key];
    const v=bounds[key];
    if(v!=null&&(!Number.isFinite(v)||v<0||v>100)) {bounds.ruleError='安全度必须在 0–100 内';delete bounds[key];}
  }
  if(bounds.safetyMin!=null&&bounds.safetyMax!=null&&bounds.safetyMin>bounds.safetyMax) {
    bounds.ruleError='安全度区间反向';delete bounds.safetyMin;delete bounds.safetyMax;
  }
  return bounds;
}

const { poolAdmMatchGeo, poolAdmMatchSky, poolAdmResolve } = require('./poolAdmission');

function parsePhenomenaEntries(source) {
  const rows = source?.entries && typeof source.entries !== 'function' ? source.entries : source;
  return expandWorldbookPackRows(Object.values(rows || {})).flatMap(raw=>{
    const title = worldbookDlcTitle(readWorldbookRowTitle(raw));
    const dlc = title.startsWith('[DLC]');
    const dlcName = /^\[DLC\]\[(?:现象|物候)\]\[([^\]]+)\]/.exec(title)?.[1];
    if (dlc && !dlcName) return [];
    const classification = classifyWorldbookEntry(raw);
    const w3Entity = classification?.domain === 'phenology' ? w3ReadEntity(raw, classification) : null;
    const name = dlcName || (classification?.domain === 'phenology' ? classification.name : null);
    if (!name || raw.constant === true || raw.strategy?.type === 'constant' || /总览|参数说明/.test(name)) return [];
    const natural=compileXsmNaturalYaml(raw.content,'phenology',getEffectiveGeo());
    const hasNatural=natural.split.hasNatural,narrativeBody=stripWorkshopMeta(natural.split.narrativeBody);
    const dossier = readLoreDossier(narrativeBody, 'phenology', name,natural.split);
    const body = dossier.unwrapped ? dossier.publicBody : narrativeBody;
    const field = (...keys) => keys.map(k => dossier.fields[k]).find(Boolean) || '';
    const nature = field('现象分类','现象性质'), severity = field('现象烈度').replace('极度剧烈','极端剧烈');
    const v2 = w3Entity?.rule;
    const natureCode = Object.hasOwn(PHENO_VALENCE_CODES, nature) ? PHENO_VALENCE_CODES[nature] : undefined;
    const severityCode = Object.hasOwn(PHENO_SEVERITY_CODES, severity) ? PHENO_SEVERITY_CODES[severity] : undefined;
    const valence = natureCode ?? v2?.valence ?? 'neutral';
    const inferredSeverity = severityCode ?? v2?.severity ?? 'moderate';
    const volume = field('现象归卷') || v2?.volume;
    const time = phenoTime(field('时令倾向','时令','季节'));
    const conditions = phenoConditions(field('出现条件'), time);
    const aftermath = field('跨槽改写') || undefined;
    const durationText = field('持续时间') || (w3Entity && /[（(]\s*持续\s*([^）)]+)[）)]/.exec(aftermath || '')?.[1]?.trim()) || '';
    const scopeText = field('影响广度') || (w3Entity ? field('出现大区','适用大区') : '');
    const salienceText = field('显著度') || (w3Entity ? severity || PHENO_SEVERITIES.find(s=>s[1]===v2?.severity)?.[0] || '' : '');
    const aliases = loreScannerAliases(raw, name, dossier.fields);
    // No invented properties on historical rows that never declared banner data or aliases.
    const bannerFields = w3Entity || durationText || scopeText || salienceText ? { durationText, scopeText, salienceText } : {};
    const legacy=readAstariaRuleBlock(raw.content,'phenology-rules')||{};
    const authored=hasNatural?mergeThreeLayerRules({},legacy,natural):null, explicitRule=authored?.rule||legacy;
    const conditionSafety=phenoSplitTop(field('出现条件'),'，,；;').find(c=>/^(?:安全度|安全)\s*[:：]/.test(c))?.replace(/^(?:安全度|安全)\s*[:：]\s*/,'');
    const safetyText=field('安全度')||field('安全')||conditionSafety;
    const bounds=phenoParseSafety(safetyText,explicitRule);
    const appearTimeText=String(field('出现时间')||(typeof explicitRule.appearTimeText==='string'?explicitRule.appearTimeText:'')||(typeof v2?.appearTimeText==='string'?v2.appearTimeText:'')).trim();
    const parsedAppearTime=appearTimeText?parsePhenologyAppearTime(appearTimeText):null;
    if(parsedAppearTime&&!parsedAppearTime.valid&&!bounds.ruleError)bounds.ruleError=parsedAppearTime.error;
    const rawPhenoGroup=String(field('现象组')||(typeof explicitRule.phenologyGroup==='string'?explicitRule.phenologyGroup:'')||(typeof v2?.phenologyGroup==='string'?v2.phenologyGroup:'')).trim();
    const phenologyGroup=rawPhenoGroup&&!/^(?:无|不限|none|-|—)$/i.test(rawPhenoGroup)?rawPhenoGroup:'';
    const timing=field('显现时机'),trend=field('关联趋势');
    const safetyOnly=Boolean(safetyText||Object.hasOwn(explicitRule,'safetyMin')||Object.hasOwn(explicitRule,'safetyMax'))&&!trend&&!timing&&!explicitRule.slotGates?.length;
    const timeOnly=Boolean(parsedAppearTime?.valid)&&!trend&&!timing&&!explicitRule.slotGates?.length&&!v2?.slotGates?.length;
    const authoredEffects=Array.isArray(explicitRule.crossTickEffects)?explicitRule.crossTickEffects:phenoParseCrossTickEffects(explicitRule.aftermath ?? aftermath);
    const crossTickEffects=authoredEffects.filter(e=>e&&(e.axis==='axis.safety'||PHENO_SLOT_IDS.some(slot=>`slot.${slot}`===e.axis))&&
      Number.isFinite(e.offset)&&Number.isSafeInteger(e.duration)&&e.duration>0).map(e=>({axis:e.axis,offset:Math.max(e.axis==='axis.safety'?-100:-155,Math.min(e.axis==='axis.safety'?100:155,e.offset)),duration:e.duration}));
    const inferred={ ...phenoGeography(field('适用大区'),field('适用子区'),field('常见地带','显现地带')), ...time, valence,
      slotGates:(safetyOnly||timeOnly)?[]:phenoSlotGates(timing,trend,valence==='bad'?'imbalance':['heat','heat','drought','cold'][time.seasons[0]]||'mana', inferredSeverity),
      ...conditions, volume, aftermath, crossTickEffects,
      allowSanctuary:explicitRule.allowSanctuary===true || explicitRule.effects?.globalScope==='always',
      severity:inferredSeverity };
    if(v2?.slotGates?.length)inferred.slotGates=v2.slotGates;
    if(v2?.monthSpec?.declared)Object.assign(inferred,{months:v2.monthSpec.allowedMonths,excludedMonths:v2.monthSpec.excludedMonths,seasons:[],monthsValid:v2.monthSpec.valid});
    if(v2?.periodSpec?.declared)Object.assign(inferred,{allowedPeriods:v2.periodSpec.allowedPeriods,periodsValid:v2.periodSpec.valid,nightOnly:false});
    if(v2?.skyGroups)inferred.v2SkyGroups=v2.skyGroups;
    const rule=hasNatural?mergeThreeLayerRules(inferred,legacy,natural).rule:mergeAstariaRules(inferred,phenoCopyExplicitRule(explicitRule));
    const authoredPlace=Array.isArray(explicitRule.regions)||Array.isArray(explicitRule.subRegions);
    if(authoredPlace||natural.geoDenied||effGeoHasOverlay()||rule.regions?.length||rule.subRegions?.length||rule.excludedRegions?.length||rule.excludedSubRegions?.length){
      const explicitWhole=Array.isArray(explicitRule.wholeRegionIds)?explicitRule.wholeRegionIds:
        explicitRule.wholeRegion===true||(!authoredPlace&&field('适用子区').includes('适用大区全境'))?rule.regions:[];
      const regions=hasNatural?[...new Set([...(rule.regions||[]),...(explicitRule.wholeRegionIds||[])])]:rule.regions;
      rule.geoScope=effGeoResolveScope({regionIds:regions,subRegionIds:rule.subRegions,wholeRegionIds:explicitWhole,
        excludedRegionIds:rule.excludedRegions,excludedSubRegionIds:rule.excludedSubRegions});
      if(natural.geoDenied)Object.assign(rule.geoScope,{restricted:true,wholeRegionIds:[],subRegionIds:[]});
      if(!authoredPlace&&field('适用子区')&&!field('适用子区').includes('适用大区全境')&&!rule.subRegions?.length){
        rule.geoScope.restricted=true;rule.geoScope.wholeRegionIds=[];
      }
    }
    delete rule.safetyMin;delete rule.safetyMax;delete rule.ruleError;delete rule.appearTimeText;
    Object.assign(rule,bounds,{crossTickEffects});
    if(parsedAppearTime)rule.appearTime=parsedAppearTime;
    if(phenologyGroup)rule.phenologyGroup=phenologyGroup;
    else delete rule.phenologyGroup;
    const bounded=bounds.safetyMin!=null||bounds.safetyMax!=null;
    const explicitImbalance=Array.isArray(explicitRule.slotGates)?explicitRule.slotGates.some(g=>g?.slot==='imbalance'&&(Number.isFinite(g.min)||Number.isFinite(g.max)||['low','mid','high'].includes(g.stage))) :
      Boolean(trend&&phenoTrendParts(trend).some(p=>p.slot==='imbalance'&&!/不限/.test(p.note)));
    const stormOrSand=(Array.isArray(rule.conditions?.weatherGroups)?rule.conditions.weatherGroups:[]).some(group=>Array.isArray(group)&&
      group.some(p=>typeof p==='string'&&(p==='wind'||p==='sand'||p.startsWith('storm'))));
    rule.explicitNatureGate=Boolean(!bounds.ruleError&&bounded||explicitImbalance||stormOrSand);
    rule.safetyOnly=Boolean(safetyOnly && bounded);
    // The compiler also reads flat dossier weight in mixed cards. Keep it below structured rules and raw weight.
    const structuredWeight = key => natural.sourceMap[key]?.fieldPath === '稀有权重' ? undefined : natural.patch[key];
    const weight = phenoRuleWeight({weight:structuredWeight('weight'),baseWeight:structuredWeight('baseWeight')})
      ?? phenoRuleWeight(legacy) ?? phenoPositiveWeight(raw.weight) ?? phenoPositiveWeight(field('稀有权重'))
      ?? phenoRuleWeight(natural.patch) ?? phenoRuleWeight(v2);
    delete rule.baseWeight;
    if (weight !== undefined) rule.weight = weight;
    else delete rule.weight;
    const categoryLabel = PHENO_VALENCE_LABELS[rule.valence] || '中性';
    const category = hasNatural || (v2?.valence != null && natureCode !== rule.valence)
      ? PHENO_VALENCE_LABELS[rule.valence] || nature : nature;
    const severityLabel = (PHENO_SEVERITIES.find(s=>s[1]===rule.severity)||PHENO_SEVERITIES[2])[0];
    const imageUrls=extractImageUrls(hasNatural?narrativeBody:raw.content);
    const v2GeoScope=!authoredPlace&&w3Entity?.geoScope?.declared?w3Entity.geoScope:null;
    let admission=w3Entity?poolAdmResolve({name,body,fields:dossier.fields,disabled:raw.disable===true||raw.enabled===false,geoScope:v2GeoScope,rule},
      {id:'phenology',hasPoolPrerequisites:()=>Boolean(v2?.slotGates?.length||trend&&rule.slotGates?.length||explicitRule.slotGates?.length||bounded||parsedAppearTime?.valid)}):null;
    if(natural.hasErrors||w3Entity?.xsm?.hasErrors||w3Entity?.geoDenied||(parsedAppearTime&&!parsedAppearTime.valid))admission=xsmFailClosedAdmission(admission);
    return [rememberLoreAuthorSource({
      ...(admission?{admission,scheduleKind:admission.scheduleKind,v2GeoScope,biomeIds:v2?.biomeIds||[],allowedMonths:rule.months||[],excludedMonths:rule.excludedMonths||[],allowedPeriods:rule.allowedPeriods||[],occultProperty:field('性质与神秘学定性')||null}:{}), id:w3Entity?.w3Id||'phenology:'+name,name,category,categoryLabel,
      ...(w3Entity || aliases.length ? { aliases } : {}),...(phenologyGroup ? { phenologyGroup } : {}),...bannerFields,
      severityLabel,summary:field('景象','现象表现','场景表现'),
      hook:field('叙事钩子','旅途钩子'),conditions:hasNatural?rule.conditions:conditions,volume:rule.volume,aftermath,crossTickEffects,imageUrls,imageUrl:imageUrls[0]||'',...(w3Entity?{w3:true,w3Id:w3Entity.w3Id,sourceKey:w3Entity.sourceKey,sourceWorld:w3Entity.sourceWorld,sourceUid:w3Entity.sourceUid,impactText:w3Entity.impactText,impactLine:w3Entity.impactLine}:{}),travelerNote:dossier.travelerNote || field('旅人手记'),travelerNoteLabel:dossier.travelerNoteLabel || (field('旅人手记') ? '旅人手记' : ''),body,rule,explicitRule,...(authored?{diagnostics:authored.diagnostics}:{}),...(natural.hasErrors?{xsmRuleError:true}:{}),disabled:raw.disable===true||raw.enabled===false },raw)];
  });
}

function formatPhenomenonCue(entry) {
  return [`【现象】${entry.name}（${entry.categoryLabel}·${entry.severityLabel}）`,
    entry.summary && `景象: ${entry.summary}`, entry.hook && `叙事钩子: ${entry.hook}`].filter(Boolean).join('\n');
}

function phenoGoodSite(site, imbalance) {
  const { view, location } = site;
  const weather = typeof view.weather === 'string' ? view.weather : view.weather?.kind;
  if (view.hasDisaster || weather === 'disaster' || weather === 'storm' || view.axes.intensity >= 65 || !(imbalance <= 72)) return false;
  const fallback=resolveSafetySite(location);
  const minSafety=location.isOutdoor===true&&(view.ecology?.gateMode??fallback.gateMode)==='wild'
    ? Math.min(58,Math.max(0,(view.ecology?.safetyEquilibrium??fallback.equilibrium)-10)):58;
  return view.axes.safety >= minSafety;
}

function evaluatePhenomenaRule(entry,site,slots) {
  const r=entry.rule, sev=PHENO_SEVERITIES.find(x=>x[1]===r.severity)||PHENO_SEVERITIES[2];
  const value=k=>Number(slots[k]?.value??slots[k]??0), safety=site.view.axes.safety;
  const compatible=(items,v)=>!items?.length||items.includes(v);
  const {regionId,subRegionId} = site.location;
  const place = r.geoMode==='union' ? (r.wholeRegion && r.regions.includes(regionId) || r.wholeRegionIds?.includes(regionId) || r.subRegions.includes(subRegionId))
    : compatible(r.regions,regionId)&&compatible(r.subRegions,subRegionId);
  const geography = (entry.v2GeoScope ? poolAdmMatchGeo(entry.v2GeoScope,site.location) : r.geoScope ? effGeoMatchesScope(r.geoScope,regionId,site.location.geoScopeSubRegionId===null?null:subRegionId) : place && !r.excludedRegions?.includes(regionId) && !r.excludedSubRegions?.includes(subRegionId))
    && (!r.siteTags?.length||r.siteTags.some(t=>site.tags.has(t)));
  const month = site.view.time.month;
  const weatherKind = typeof site.view.weather === 'string' ? site.view.weather : site.view.weather?.kind;
  const signals = site.signals || {};
  const weatherNames = Array.isArray(signals.weatherNames) ? signals.weatherNames : [];
  const calmRegions = Number(signals.calmRegions ?? 0);
  const conditions=r.conditions||r;
  const groups=Array.isArray(conditions.weatherGroups)?conditions.weatherGroups:[];
  const negativeWeather=Array.isArray(conditions.excludeWeather)?conditions.excludeWeather:[];
  const temporal=r.monthsValid!==false&&r.periodsValid!==false&&(!r.appearTime||evaluatePhenologyAppearTime(r.appearTime,site.view))&&compatible(r.allowedPeriods,site.view.time.periodId)
    && (!r.v2SkyGroups||poolAdmMatchSky(r.v2SkyGroups,{base:signals.base||site.view.weather,periodId:site.view.time.periodId,localNames:weatherNames}))
    && compatible(r.seasons,site.season)&&compatible(r.months,month)&&!r.excludedMonths?.includes(month)
    && (!(conditions.nightOnly||r.nightOnly) || site.view.time.periodId==='night') && !conditions.excludeWeatherKinds?.includes(weatherKind)
    && (groups.length ? groups.every(group=>Array.isArray(group)&&group.some(p=>typeof p==='string'&&phenoWeatherMatches(p,site.view.weather,weatherNames))) :
      (!(conditions.requireRainOrSunshower||r.requireRainOrSunshower) || phenoWeatherMatches('rain',site.view.weather,weatherNames)||weatherNames.includes('太阳雨')))
    && !negativeWeather.some(p=>typeof p==='string'&&phenoWeatherMatches(p,site.view.weather,weatherNames))
    && (!conditions.excludeWeatherNames?.length || Array.isArray(signals.weatherNames) && !conditions.excludeWeatherNames.some(name=>weatherNames.includes(name)))
    && (!conditions.minCalmRegions || (signals.calmRegions != null && calmRegions >= conditions.minCalmRegions));
  const safetyGate={value:safety,min:r.safetyMin??null,max:r.safetyMax??null,
    met:!r.ruleError&&(r.safetyMin==null||safety>=r.safetyMin)&&(r.safetyMax==null||safety<=r.safetyMax)};
  const nature=r.valence==='good'?r.explicitNatureGate||phenoGoodSite(site,value('imbalance')):r.valence==='bad'?r.safetyOnly||safety<=62||value('imbalance')>=55:true;
  const requirements=(r.slotGates||[]).map(g=>{
    // Legacy studio 初显/低 stays [45,65); the world's explicit 低平稳定 supplies its own low band.
    const stage=g.stage;
    const range={low:[45,65],mid:[65,88],high:[88,Infinity]}[stage];
    const unbounded=stage==='custom'&&g.min==null&&g.max==null;
    const min=g.min??range?.[0]??(unbounded?0:Infinity),max=g.max??range?.[1]??Infinity,v=value(g.slot);
    const legacyHigh=stage==='high'&&g.min==null&&g.max==null&&!!slots[g.slot]?.released;
    const met=unbounded||v>=min&&(stage==='custom'&&entry.w3?v<=max:v<max)||legacyHigh;
    return {slot:g.slot,min,max,value:v,met,ratio:met?1:v>=max?(v?max/v:0):min?Math.min(1,v/min):0}; });
  const siteMatches=Boolean(geography&&temporal&&safetyGate.met&&nature);
  return {...entry,requirements,safetyGate,...(r.ruleError?{ruleError:r.ruleError}:{}),siteMatches,active:poolAdmissionAllows(entry)&&!entry.xsmRuleError&&siteMatches&&requirements.every(x=>x.met),baseWeight:(phenoRuleWeight(r) ?? phenoPositiveWeight(entry.weight) ?? sev[2])*(r.preferredMonths?.includes(month)?1.5:1),cue:formatPhenomenonCue(entry),worldTags:['phenomena:'+r.valence]};
}
module.exports={parsePhenomenaEntries,evaluatePhenomenaRule,parsePhenologyAppearTime,evaluatePhenologyAppearTime,formatPhenomenonCue,phenoParseCrossTickEffects,PHENO_SEVERITIES,PHENO_V2_STAGE_RANGES};
