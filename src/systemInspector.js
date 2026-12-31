// One transaction-local witness. Never attach this object to a snapshot, prompt, or journal.
const { domainFrozenDto } = require('./domainRegistry');
const { SCRIPT_VERSION } = require('./versioning');
const { BASE_REGIONS } = require('./regions');
const { GEO_BIOME_LABELS } = require('./catalog/geoCatalog');
const { CALENDAR_SEASON_LABELS, PERIOD_CANONICAL_LABELS } = require('./catalog/calendarCatalog');
const { WEATHER_TIER_LABELS, PHENO_SLOT_LABELS, PHENO_SEVERITY_LABELS, PHENO_VALENCE_LABELS } = require('./catalog/domainSignalCatalog');
const { getLoreCompilation } = require('./loreScanner');
const { vglEffectiveCooldown } = require('./virtualGreenLight');

function createSystemInspection() {
  return { layers: [], impacts: [], overrides: [], pressure: new Map(), shelves: new Map() };
}

// Output vocabulary is closed. In particular do not format keys, IDs, custom labels, host strings,
// diagnostic messages, reasons, prompts, entry fields or even the live (patchable) geography names.
const inspectorDomains = { weather:'天象', creature:'魔物', phenology:'现象', material:'植物与材料', book:'书籍' };
const inspectorKinds = { clear:'晴', partly:'少云', cloudy:'多云', mist:'雾', rain_light:'小雨', rain:'雨',
  wind:'风', snow:'雪', storm:'风暴', disaster:'灾厄' };
const inspectorAxes = { temperature:'温度', moisture:'湿度', mana:'魔力', intensity:'环境强度', safety:'安全', multiplier:'生态倍率' };
const inspectorSlots = PHENO_SLOT_LABELS;
const inspectorMicro = { forest:'森林', coast:'海岸', mountain:'山地', desert:'沙漠', swamp:'沼泽', forge:'熔炉',
  battlefield:'战场', church:'教堂', road:'道路', citySquare:'城镇广场', hotspring:'温泉' };
const inspectorList = v => Array.isArray(v) ? v : [];
const inspectorEnum = (values, key) => typeof key === 'string' && Object.hasOwn(values, key) ? values[key] : null;
const inspectorNum = n => Number.isFinite(n) ? String(Number(n.toFixed(4))) : null;
const inspectorSigned = n => Number.isFinite(n) ? (n >= 0 ? '+' : '') + inspectorNum(n) : null;
const inspectorPct = n => Number.isFinite(n) ? `${inspectorNum(n * 100)}%` : null;
const inspectorFlag = v => v === true ? '是' : v === false ? '否' : null;
const inspectorJoin = values => values.filter(Boolean).join(' · ');
const inspectorCount = (items, predicate) => items.filter(predicate).length;
function inspectorSummary(values, labels) {
  return inspectorJoin(Object.entries(labels).map(([key, label]) => Number.isFinite(values?.[key]) && values[key] > 0
    ? `${label} ${inspectorNum(values[key])}` : null));
}
function inspectorSection(sections, stage, title) {
  const rows = [];
  return (label, value) => {
    if (typeof value !== 'string' || !value) return;
    if (!rows.length) sections.push({ stage, title, rows });
    rows.push({ label, value });
  };
}

function inspectorInputs(sections, { snapshot, statData, floor, domains, evaluated, turnCtx, policyFor }) {
  const input = inspectorSection(sections, 'In', '运行状态');
  input('脚本版本', SCRIPT_VERSION);
  input('当前楼层', inspectorNum(floor));
  input('推演', !snapshot ? '等待当前楼层同步' : snapshot.awaitingWorldTime ? '等待世界时间'
    : turnCtx?.pureChassisMode ? '纯底盘' : '已同步');
  if (!snapshot) return;
  input('神秘学启用', inspectorFlag(turnCtx?.occultSystemEnabled));
  const stat = inspectorSection(sections, 'In', '宿主输入 · stat_data 只读');
  const present = v => v == null || v === '' ? '未提供' : '已读取';
  stat('世界时间', present(statData?.世界?.时间));
  stat('地点原文', present(statData?.世界?.地点));
  stat('事件', present(statData?.事件));
  stat('主角', present(statData?.主角));
  const domain = inspectorSection(sections, 'In', '注册域与本轮启用态');
  const compile = [];
  let custom = 0;
  for (const spec of domains.ordered()) {
    const id = spec.id;
    const label = inspectorEnum(inspectorDomains, id) || `扩展域 ${++custom}`;
    const manifest = spec.manifest;
    const mode = manifest?.mode;
    const origin = !manifest ? '脚本注册' : mode == null ? '未声明模式'
      : inspectorEnum({ sampled:'参与抽选', codex_only:'仅图鉴' }, mode) || '模式未识别';
    const journal = evaluated?.journals?.[id];
    const policy = journal?.policy ?? policyFor?.(id);
    const catalog = domains.getCatalog(id);
    const status = policy?.enabled === false ? '已关闭' : !journal ? (policy?.enabled ? '已启用 · 未裁决' : '未裁决')
      : journal.silent ? '已启用 · 本轮静默' : mode === 'codex_only' ? '已启用' : '已启用 · 参与裁决';
    const all = catalog?.all;
    domain(label, inspectorJoin([manifest ? '清单：' + origin : origin, status,
      Array.isArray(all) && `目录 ${all.length}`, Array.isArray(catalog?.enabled) && `条目启用 ${catalog.enabled.length}`]));
    if (id === 'material') {
      domain('植物启用', inspectorFlag(policy?.plantEnabled));
      domain('材料启用', inspectorFlag(policy?.materialEnabled));
      compile.push(['plant', '植物', catalog?.plants], ['material', '材料', catalog?.materials]);
    } else if (['weather','creature','phenology'].includes(id)) compile.push([id, label, all]);
    if (manifest && !journal?.silent && mode !== 'codex_only') domain(`${label}入选`, inspectorNum(evaluated?.outputs?.[id]?.pickedIds?.length));
  }
  const config = turnCtx?.frequency;
  if (config) {
    const tuning = inspectorSection(sections, 'In', '本轮频率与上限');
    for (const [label,mult,cap,second] of [['天象','weatherFreqMult','weatherMax'],['现象','phenologyFreqMult','phenologyMax'],
      ['魔物','creatureFreqMult','creatureMax'],['植物远景与风闻','floraEchoFreqMult','plantMax','plantRumorMax'],
      ['生物风闻','rumorFreqMult','rumorMax'],['书架城镇与野外','bookFreqMult','bookMax','bookWildMax'],['被动蓝灯','greenLightFreqMult']]) {
      tuning(`${label}频率`, inspectorJoin([Number.isFinite(config[mult]) && `×${inspectorNum(config[mult])}`,
        cap && Number.isFinite(config[cap]) && `上限 ${config[cap]}`,second && Number.isFinite(config[second]) && `另一路上限 ${config[second]}`]));
    }
  }
  const xsm = inspectorSection(sections, 'In', 'XSM 三层编译 · 当前目录');
  for (const [id, label, entries] of compile) {
    if (!Array.isArray(entries)) continue;
    const facts = entries.map(entry => getLoreCompilation(entry, id)).filter(Boolean);
    if (!facts.length) continue;
    const count = key => inspectorCount(facts, row => row[key]);
    xsm(`${label}来源（可重叠）`, `解析 ${facts.length} · 档案层 ${count('dossier')} · 显式规则块 ${count('legacy')} · 自然 YAML ${count('natural')}`);
    const denied = inspectorCount(entries, row => row.admission?.reason === 'xsm_rule_error');
    const overrides = facts.reduce((n, row) => n + row.overrides, 0);
    xsm(`${label}合并与准入`, `自然层覆盖旧块 ${overrides} 处 · 编译报错 ${count('error')} 条 · 规则拒入 ${denied} 条`);
  }
}

function inspectorEnvironment(sections, snap, trace) {
  const { time, location: loc, axes, ecology, celestial: sky, extraAxes } = snap.environment;
  const geo = inspectorSection(sections, 'Decide', '派生历法与现场');
  geo('时间依据', inspectorEnum({ 'stat-data':'宿主世界时间', 'chat-hint':'开场提示', history:'沿用已确认历史时间' }, trace.timeSource));
  if ([time.year,time.month,time.day].every(Number.isSafeInteger)) geo('世界日期', `${time.year}年${time.month}月${time.day}日`);
  if (time.hasExplicitClock && [time.hour,time.minute].every(Number.isSafeInteger)) geo('时刻', `${time.hour}时${time.minute}分`);
  geo('季节与时段', inspectorJoin([Number.isInteger(time.seasonIndex) && CALENDAR_SEASON_LABELS[time.seasonIndex],
    inspectorEnum(PERIOD_CANONICAL_LABELS, time.periodId)]));
  geo('连续时槽', inspectorNum(time.totalSlots));
  const region = BASE_REGIONS.find(r => r.id === loc.regionId);
  const sub = region?.subRegions?.find(s => s.id === loc.subRegionId);
  geo('大区依据', trace.regionFallback === true ? '未命中，使用引擎回退区域' : trace.regionFallback === false ? '位置匹配' : null);
  geo('推演大区', region?.name || '非基线区域');
  geo('子区', loc.ambiguousLocation ? '歧义，子区门控关闭' : inspectorJoin([sub?.name || '非基线子区',
    loc.explicitSubRegionId ? '明确命中' : '推演代表点']));
  geo('微区标记', Object.entries(inspectorMicro).filter(([id]) => loc.microTags?.[id] === true).map(([,text]) => text).join('、'));
  geo('现场地貌', [...new Set(inspectorList(trace.biomes).map(key => inspectorEnum(GEO_BIOME_LABELS, key)).filter(Boolean))].join('、'));
  geo('场所', inspectorJoin([inspectorEnum({wild:'荒野',city:'城镇',sanctuary:'结界庇护'}, ecology.gateMode),
    loc.isOutdoor === true ? '户外' : loc.isOutdoor === false ? '室内' : null, loc.isMaritime && '海上', loc.landmark && '自建地标']));
  const env = inspectorSection(sections, 'Decide', '环境终值与星历');
  for (const [key, label] of Object.entries(inspectorAxes)) if (key !== 'multiplier') env(label, inspectorNum(axes[key]));
  env('气象投影温度', Number.isFinite(axes.celsius) && `${inspectorNum(axes.celsius)} 摄氏度`);
  env('生境强度', inspectorNum(ecology.habitatIntensity));
  env('生境安全', inspectorNum(ecology.habitatSafety));
  env('生境有效光周期', inspectorEnum(PERIOD_CANONICAL_LABELS, ecology.effectivePeriod));
  env('光照', inspectorNum(extraAxes?.light) ?? '无独立读数');
  env('魔力稳定度', inspectorNum(extraAxes?.mana_stability) ?? '无独立读数');
  env('危险度', inspectorNum(extraAxes?.danger) ?? '无独立读数');
  env('天幕', sky?.eternalNight ? '永夜' : sky?.arcticWhiteNight ? '白夜' : '常规昼夜');
  env('三月照明比', inspectorJoin(['blueMoon','silverMoon','redMoon'].map((key, i) => Number.isFinite(sky?.[key]?.illum)
    && `${['青','银','红'][i]}月 ${inspectorNum(sky[key].illum)}%`)));
  env('魔力潮汐', sky?.blueMoon?.manaTide ? '涨潮' : sky?.blueMoon?.manaEbb ? '落潮' : null);
  env('星环可见', inspectorFlag(sky?.ringVisible));
  env('彗星可见', inspectorFlag(sky?.cometVisible));
  env('流星雨峰值', inspectorFlag(sky?.meteorPeak));
  env('社区实时星历', snap.ephemeris?.active ? inspectorJoin(['已接入', inspectorEnum({canonical:'通用名',vernacular:'俗名'}, snap.ephemeris.variant),
    Array.isArray(snap.ephemeris.items) && `${snap.ephemeris.items.length} 项`]) : '无有效读数');
}

function inspectorChanges(sections, snap, trace, evaluated) {
  const climate = trace.climate;
  const raw = snap.currentRegion?.axes;
  const change = inspectorSection(sections, 'Decide', '修正来源 · 按实际执行顺序');
  const labels = ['温度','湿度','魔力'];
  const vector = (values, signed = true) => inspectorJoin(values.map((v,i) => Number.isFinite(v)
    && labels[i] + ' ' + (signed ? inspectorSigned(v) : inspectorNum(v))));
  const axes = a => vector([a?.temperature, a?.moisture, a?.mana], false);
  if (climate) {
    change('季节基线', vector(climate.normal, false));
    change('时槽漂移', vector(climate.drift));
    if (climate.nightDelta) change('永夜', `温度 ${inspectorSigned(climate.nightDelta)}`);
    change('子区与调律合计', vector(climate.bias));
    const bias = snap.effectiveMageBias;
    if (snap.hasMageBias) change('其中调律', vector([bias.temp,bias.moist,bias.magic]));
    const anomaly = climate.anomalies;
    if (anomaly) change('环流异常', vector([anomaly.temp,anomaly.moist,anomaly.mana]));
  }
  change('底盘取整限幅', vector([raw?.effectiveTemp, raw?.effectiveMoist, raw?.effectiveMagic], false));
  for (const hit of trace.impacts) {
    const d = hit.delta;
    const tier = inspectorEnum({ L1:'一级灾厄', L2:'二级灾厄', L3:'三级灾厄' }, hit.disasterTier);
    const source = inspectorEnum({macro:'大区',local:'局部',global:'全域'}, hit.source);
    change(`${source}天象增量`, inspectorJoin([tier, vector([d?.temp,d?.moist,d?.magic]), Number.isFinite(hit.safety) && hit.safety !== 0 && `安全修正 ${inspectorSigned(hit.safety)}`]));
    change(`${source}天象脉冲声明`, inspectorJoin(Object.entries(inspectorSlots).map(([key,label]) =>
      Number.isFinite(hit.pulses?.[key]) && `${label} ${inspectorSigned(hit.pulses[key])}`)));
  }
  let number = 0;
  for (const layer of trace.layers) {
    const d = layer.delta;
    if (!layer.builtin) change(`环境扩展 ${++number}`, inspectorJoin([vector([d?.temperature,d?.moisture,d?.mana]),
      Number.isFinite(layer.safety) && `安全 ${inspectorSigned(layer.safety)}`]));
    if (layer.before !== layer.after) change('天色覆写', inspectorJoin([inspectorEnum(inspectorKinds, layer.before),
      inspectorEnum(inspectorKinds, layer.after)].map((s,i) => s && (i ? '变为' : '原为') + s)));
    change(layer.builtin ? '天象修正后' : `扩展 ${number} 后`, axes(layer.axes));
  }
  const state = evaluated.safetyState;
  if (state) {
    if (trace.siteBase !== state.eq) change('地点基础安全', inspectorNum(trace.siteBase));
    change('安全平衡值', inspectorNum(state.eq));
    change('安全回放', inspectorJoin([`槽基准 ${inspectorNum(state.slotBase)}`, `环境 ${inspectorSigned(state.ambient)}`, `核心 ${inspectorNum(state.core)}`]));
    if (Number.isFinite(snap.environment.safetyViewDelta) && snap.environment.safetyViewDelta !== 0) {
      change('安全投影偏移', inspectorSigned(snap.environment.safetyViewDelta));
    }
  }
  const effectLabel = name => typeof name === 'string' && (name.startsWith('axis.') ? inspectorEnum(inspectorAxes,name.slice(5))
    : name.startsWith('slot.') && inspectorEnum(inspectorSlots,name.slice(5)) ? `${inspectorEnum(inspectorSlots,name.slice(5))}蓄压` : null);
  for (const [title, effects] of [['跨槽生效',evaluated.blackboard?.activeCrossTickEffects],['后续余波',evaluated.crossTickEffects]]) {
    const totals = new Map();
    for (const e of inspectorList(effects)) {
      const label = effectLabel(e?.axis);
      if (!label || !Number.isFinite(e.offset)) continue;
      const key = `${inspectorEnum(inspectorDomains,e.sourceDomain) || '其他来源'} · ${label}`;
      totals.set(key,(totals.get(key) || 0) + e.offset);
    }
    for (const [label,total] of totals) change(`${title} · ${label}`, inspectorSigned(total));
  }
  if (evaluated.blackboard?.activeCrossTickEffects?.length) change('黑板投影', axes(trace.boardAxes));
  for (const item of trace.overrides) {
    const field = inspectorEnum(inspectorAxes, item.key);
    if (!field) continue;
    const source = inspectorEnum(inspectorDomains, item.domain) || '扩展域';
    change(`${source}覆写 · ${field}`, inspectorJoin([Number.isFinite(item.before) && `原值 ${inspectorNum(item.before)}`,
      `指定 ${inspectorNum(item.value)}`, `限幅后 ${inspectorNum(item.after)}`]));
  }
}

function inspectorWeather(sections, snap, trace, outputs) {
  const weather = inspectorSection(sections, 'Decide', '当前天象与区域事件');
  const env = snap.environment;
  weather('底色', inspectorEnum(inspectorKinds, trace.base));
  weather('大区裁决后', inspectorEnum(inspectorKinds, trace.macroBase));
  weather('局部覆写', inspectorFlag(trace.localOverride));
  weather('最终天色', inspectorEnum(inspectorKinds, env.weather?.kind));
  weather('特殊天象启用', inspectorFlag(snap.specialWeatherEnabled));
  weather('识别灾厄事件', inspectorNum(snap.disasters?.length));
  weather('本地灾厄生效', inspectorFlag(env.hasDisaster));
  weather('本地阶段', inspectorEnum({爆发:'爆发',持续中:'持续中',平息:'平息',进行中:'进行中'}, env.disasterStage));
  weather('全域共鸣', inspectorNum(snap.globalPhenomena?.length));
  const failures = {admission:'不具抽选资格',unique:'唯一窗口',priority:'优先检定占位',conflict:'共鸣冲突',
    occupied:'大区已选',geo:'地域',time:'时令时段',sky:'白夜',axes:'三轴',base:'天色',conditions:'其他规则',muted:'暂退'};
  if (snap.specialWeatherEnabled) {
    const list = inspectorList(snap.currentRegion?.candidates);
    for (const [key,label,hit] of [['macro','大区',trace.macroKind],['local','局部',trace.localKind]]) {
      if (key === 'local' && trace.localBlocked) { weather('局部抽选', trace.localBlocked); continue; }
      if (hit === 'disaster') { weather('大区裁决','宿主灾厄占位，不参与随机抽选'); continue; }
      const pool = list.filter(row => row.channel === key && Number.isFinite(row.probability));
      const result = inspectorEnum(WEATHER_TIER_LABELS,hit);
      weather(`${label}抽选`, inspectorJoin([`概率候选 ${pool.length}`, `总率 ${inspectorPct(pool.reduce((s,e) => s + e.probability,0))}`,
        result ? `命中${result}` : '无命中']));
      weather(`${label}常规池过滤`, inspectorSummary(trace[key],failures));
    }
  }
  const stats = trace.pressure.get('phenology');
  if (!stats) return;
  const ph = outputs.phenology;
  const pressure = inspectorSection(sections,'Decide','现象 · 蓄压与抽选');
  for (const [key,label] of Object.entries(inspectorSlots)) {
    const before = stats.before?.[key], after = ph?.slots?.[key]?.value;
    const start = stats.currentStart?.[key], drive = stats.driving?.drivers?.[key], pulse = stats.driving?.pulse?.[key];
    if (Number.isFinite(before) && Number.isFinite(after)) pressure(label, inspectorJoin([
      Number.isFinite(start) && `槽初 ${inspectorNum(start)}`, Number.isFinite(drive) && `驱动 ${inspectorNum(drive)}`,
      Number.isFinite(pulse) && `脉冲 ${inspectorSigned(pulse)}`, `检定 ${inspectorNum(before)}`, `结算 ${inspectorNum(after)}`]));
  }
  pressure('门控', inspectorJoin([`评估 ${inspectorNum(stats.evaluated)}`, `激活 ${inspectorNum(stats.matched)}`,
    `准入 ${inspectorNum(ph.eligible?.length)}`, `正权候选 ${inspectorNum(stats.count)}`]));
  pressure('未通过（可重叠）', inspectorSummary(stats,{site:'场景条件',pressure:'蓄压',safety:'安全',cooling:'冷却',muted:'暂退'}));
  pressure('场景过滤明细', inspectorSummary(stats.failed,{geo:'地理',temporal:'历法与天色',nature:'性质限制'}));
  pressure('本地命中性质', inspectorJoin([inspectorEnum(PHENO_VALENCE_LABELS, ph.picked?.rule?.valence),
    inspectorEnum(PHENO_SEVERITY_LABELS, ph.picked?.rule?.severity)]));
  pressure('区域保护剩余时槽', inspectorNum(ph.regionGuardRemainingSlots));
  pressure('抽选', inspectorJoin([`频率 ×${inspectorNum(stats.multiplier)}`, `组封顶后总权重 ${inspectorNum(stats.weight)}`,
    stats.guaranteed && `必现候选 ${inspectorNum(stats.guaranteed)}`, ph.picked ? '已命中' : '未命中']));
  pressure('余波数', inspectorNum(ph.crossTickEffects?.length));
}

function inspectorPool(sections, evaluated, inspection) {
  const { outputs, journals } = evaluated;
  const creature = outputs.creature;
  const view = creature?.view;
  const factors = (add, rows, definitions) => {
    for (const [label,get] of definitions) {
      const values = rows.map(get).filter(n => Number.isFinite(n) && n !== 1);
      if (!values.length) continue;
      const min = values.reduce((a,b)=>Math.min(a,b)), max = values.reduce((a,b)=>Math.max(a,b));
      add(label, `${values.length} 项 · ×${inspectorNum(min)}` + (min === max ? '' : ` 至 ×${inspectorNum(max)}`));
    }
    const weights = rows.map(r => r.weight).filter(Number.isFinite);
    if (weights.length) add('候选最终权重合计', inspectorNum(weights.reduce((n,w) => n+w,0)));
  };
  if (!journals.creature?.silent && Array.isArray(view?.rows)) {
    const c = inspectorSection(sections,'Decide','魔物 · 遭遇与伴生');
    const rows = view.rows, pool = rows.filter(r => r.weight > 0);
    const selected = Array.isArray(creature.pickedIds) ? creature.pickedIds.length : (creature.pickedId ? 1 : 0);
    c('遭遇池', `评估 ${rows.length} · 正权 ${pool.length} · 抽中 ${selected}`);
    c('场所门槛', Number.isFinite(view.poolSummary?.poolGatePct) && `${view.poolSummary.poolGatePct}%`);
    c('冷却生效', inspectorFlag(view.cooldownActive));
    c('硬门未过（可重叠）', inspectorJoin(['地理','体型空间','时段休眠','冷暖与水域'].map((label,i) =>
      `${label} ${inspectorCount(rows,r => r.gates?.[i]?.ok === false)}`)));
    c('策略拦截', inspectorJoin([`暂退 ${inspectorCount(rows,r => r.poolMode === 'mute')}`,
      `仅图鉴或伴生 ${inspectorCount(rows,r => ['codex_only','companion'].includes(r.entry?.admission?.channel))}`]));
    factors(c,pool,[['生境',r=>r.ecology?.habitatMultiplier],['活动',r=>r.ecology?.activityMultiplier],
      ['策略',r=>r.policyMultiplier],['近期出现',r=>r.historyMultiplier],['跨域影响',r=>r.impactMultiplier]]);
    const companion = view.companion;
    if (Array.isArray(companion?.rows)) {
      c('伴生轨', `评估 ${companion.rows.length} · 准入 ${inspectorCount(companion.rows,r=>r.eligible)} · 抽中 ${inspectorList(companion.pickedRefs).length}`);
      const reasons = {geography:'地理',physical:'生理条件',site:'场所',muted:'暂退',cooldown:'冷却',occupied:'现场占用',zero_weight:'零权重'};
      c('伴生过滤', inspectorJoin(Object.entries(reasons).map(([id,label]) => {
        const n = inspectorCount(companion.rows,r=>r.reason===id); return n && `${label} ${n}`;
      })));
    }
  }
  const resource = outputs.material;
  if (!journals.material?.silent && Array.isArray(resource?.rows)) for (const plant of [true,false]) {
    const policy = journals.material?.policy;
    if ((plant ? policy?.plantEnabled : policy?.materialEnabled) === false) continue;
    const rows = resource.rows.filter(row => (row.subkind === 'plant') === plant);
    const add = inspectorSection(sections,'Decide',plant ? '植物 · 远景池' : '材料 · 非随机通道');
    const pool = rows.filter(r=>plant ? r.randomPoolEligible : r.guaranteedEffective);
    add('本地检定', `评估 ${rows.length} · 通过 ${inspectorCount(rows,r=>r.localGatePassed)} · 必现有效 ${inspectorCount(rows,r=>r.guaranteedEffective)}`);
    const failure = [ ['地理',g=>['scopeOk','regionOk','subOk','placeOk'].some(k=>g.geography?.[k]===false)],
      ['地貌',g=>g.terrain?.ok===false], ['月份',g=>g.month?.ok===false||g.month?.valid===false],
      ['时段',g=>g.period?.ok===false||g.period?.valid===false], ['天色',g=>g.sky?.ok===false], ['三轴',g=>g.axes?.ok===false],
      ['来源',g=>g.source===false], ['暂退',g=>g.muted===false], ['专属条件',g=>g.exclusive===false] ];
    add('过滤（可重叠）', inspectorJoin(failure.map(([label,failed]) => {
      const n = inspectorCount(rows,r=>r.gates && failed(r.gates)); return n && `${label} ${n}`;
    })));
    if (plant) {
      add('随机分母', inspectorNum(resource.plantPoolSummary?.randomPoolCount));
      add('野外触发率', inspectorPct(resource.plantPoolSummary?.wildAppearChance));
      add('远景抽中', inspectorFlag(Boolean(resource.plantFar)));
      add('近观数', inspectorNum(resource.plantNear?.length));
    }
    factors(add,pool,[['策略',r=>r.policyMultiplier],['地貌',r=>r.terrainAffinity?.multiplier],['近缘',r=>r.kinAffinity],['跨域影响',r=>r.multiplier]]);
  }
  const book = outputs.book;
  if (book && !journals.book?.silent) {
    const add = inspectorSection(sections,'Decide','书籍 · 独立发现通道');
    const shelf = inspection.shelves.get('book');
    add('书架候选', inspectorNum(shelf?.count));
    add('发现过滤', inspectorSummary(shelf?.rejected,{lost:'失传',archive:'仅图鉴',policy:'暂退或排除',geo:'地域',city:'城镇资格或地貌',wild:'期刊或野外地貌'}));
    add('书架抽中', inspectorNum(book.shopPickedIds?.length));
    add('购书引导占槽', inspectorFlag(Boolean(book.shopIntentText)));
    add('互斥占位', inspectorNum(book.shopOccupiedIds?.length));
  }
}

function inspectorDelivery(sections, { computed, evaluated, inspection, turnCtx, commitDelivery, injection }) {
  const { breakdown, receipts } = computed;
  const slots = inspectorSection(sections,'Out','注入槽 · 本轮实际渲染');
  const names = { weather:'天气与现象', creature:'生物生态', extensions:'扩展汇总', material:'风物材料', book:'书籍唤醒', bookShop:'书店目录与引导' };
  const registered = new Map(inspectorList(injection?.listSlots?.()).map(slot => [slot.varKey,slot]));
  let unknown = 0;
  for (const slot of breakdown.slots) {
    const label = inspectorEnum(names, slot.slotId) || `扩展槽 ${++unknown}`;
    const spec = registered.get(slot.varKey);
    slots(label, inspectorJoin([slot.enabled ? '启用' : '关闭',
      Number.isSafeInteger(spec?.depth) && `深度 ${spec.depth}`, Number.isSafeInteger(spec?.order) && `顺序 ${spec.order}`,
      Number.isSafeInteger(slot.chars) && `${slot.chars} 字符`, Number.isFinite(slot.tokens) && `估算 ${inspectorNum(slot.tokens)} 令牌`,
      slot.truncated && '已截断']));
  }
  slots('令牌估算合计', inspectorNum(breakdown.totalTokens));
  const add = inspectorSection(sections,'Out','虚拟蓝灯 · 配额与回执');
  const wake = inspection.wake;
  if (!wake) {
    if (turnCtx.pureChassisMode) add('投递', '纯底盘未运行');
    return;
  }
  const count = kind => inspectorCount(receipts,r=>r.kind===kind);
  const total = count('passive');
  const ratio = (used,limit) => Number.isFinite(used) && Number.isFinite(limit) ? `${inspectorNum(used)} / ${inspectorNum(limit)}` : null;
  add('被动回执 / 有效总额', ratio(total, wake.totalCap));
  add('回执口径', commitDelivery ? '本轮渲染并结算' : '本轮渲染，未新增结算');
  if (total !== wake.proposed) add('被动裁决通过（验槽前）', inspectorNum(wake.proposed));
  add('其他回执', `必现 ${count('guaranteed')} · 资源 ${count('resource')} · 主动线索 ${count('cue')}`);
  const bucketLabels = {monster:'魔物',plant:'植物',material:'材料',book:'书籍',weatherPheno:'天象与现象'};
  for (const [key,label] of Object.entries(bucketLabels)) {
    const used = wake.counts[key] ?? 0;
    const accepted = inspectorCount(receipts,r => r.kind !== 'cue' && wake.buckets.get(r.key) === key);
    const quota = ratio(used,wake.limits[key]);
    if (quota) add(`${label}扣额（含资源、必现）`, accepted === used ? quota : `${quota} · 验槽回执 ${accepted}`);
  }
  const companion = evaluated.outputs.creature?.view?.companion;
  if (Array.isArray(companion?.pickedRefs)) add('伴生轨（独立上限）',ratio(companion.pickedRefs.length,turnCtx.wakeConfig?.companionMaxPerTurn));
  const otherBuckets = Object.entries(wake.counts).filter(([key]) => !Object.hasOwn(bucketLabels,key));
  if (otherBuckets.length) add('其他额度桶合计', inspectorNum(otherBuckets.reduce((n,[,used])=>n+used,0)));
  add('被动与资源增量令牌 / 预算', ratio(wake.passiveCost,wake.passiveBudget));
  add('主动令牌 / 预算', ratio(wake.activeCost,wake.activeBudget));
  const cooldown = vglEffectiveCooldown(turnCtx.wakeConfig, turnCtx.frequency);
  if (Number.isFinite(turnCtx.wakeConfig?.greenLightMaxTotal) && turnCtx.wakeConfig.greenLightMaxTotal !== wake.totalCap) {
    add('配置总额', inspectorNum(turnCtx.wakeConfig.greenLightMaxTotal));
  }
  add('被动冷却', cooldown === null ? '被动频率关闭' : `${inspectorNum(cooldown)} 轮`);
  add('命中后拦截', inspectorSummary(wake.rejected, { '冷却中':'冷却','达到总上限':'总额','达到分域上限':'分域',
    'Token预算截断':'令牌预算','已由其他通道投递':'通道互斥','条目已停用':'停用','无效档案不可被动投递':'无效档案',
    '被动通道剔除 weather/phenology':'无被动通道','无有效正文描述':'无可投递内容' }));
}

function buildSystemInspector(context = {}) {
  const sections = [];
  try {
    inspectorInputs(sections,context);
    const { snapshot, inspection, evaluated } = context;
    if (snapshot?.environment && inspection && evaluated) {
      inspectorEnvironment(sections,snapshot,inspection);
      inspectorChanges(sections,snapshot,inspection,evaluated);
      inspectorWeather(sections,snapshot,inspection,evaluated.outputs);
      inspectorPool(sections,evaluated,inspection);
      inspectorDelivery(sections,context);
    }
    return domainFrozenDto({ sections });
  } catch {
    // Diagnostics must never abort a host transaction or disclose an extension error.
    return domainFrozenDto({ sections:[{ stage:'In', title:'运行状态', rows:[{label:'只读检查',value:'本轮数据不可用'}] }] });
  }
}

module.exports = { createSystemInspection, buildSystemInspector };
