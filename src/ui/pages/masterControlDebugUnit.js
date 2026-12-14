const { esc } = require('../host/domUtils');

const MASTER_FREQUENCY_PRESETS = Object.freeze({ restrained: 0.5, balanced: 1, rich: 1.35, dense: 1.8 });
const MASTER_FREQUENCY_FIELDS = Object.freeze(['weatherFreqMult', 'phenologyFreqMult', 'creatureFreqMult', 'floraEchoFreqMult']);

function defaultFrequency(preset = 'balanced') {
  const mult = MASTER_FREQUENCY_PRESETS[preset] ?? 1;
  return { version: 1, preset, ...Object.fromEntries(MASTER_FREQUENCY_FIELDS.map(key => [key, mult])) };
}
async function writeOccultSystemEnabled(store, opts, enabled) {
  const normalized = Boolean(enabled);
  if (typeof store?.setOccultSystemEnabled === 'function') return store.setOccultSystemEnabled(normalized);
  if (typeof opts?.setOccultSystemEnabled === 'function') return opts.setOccultSystemEnabled(normalized);
  if (typeof store?.patchPrefs === 'function') return store.patchPrefs({ occultSystemEnabled: normalized });
  throw new Error('没有可用的神秘学系统写入接口');
}

const WAKE_QUOTA_DEFAULTS = Object.freeze({
  version: 1,
  revision: 0,
  greenLightScanFloors: 4,
  greenLightScanCharsPerFloor: 3000,
  greenLightCooldownTurns: 2,
  greenLightAllowAliases: true,
  greenLightMaxTotal: 4,
  greenLightTokenBudget: 800,
  capPlant: 2,
  capMaterial: 2,
  capBook: 2,
  companionMaxPerTurn: 2,
  capMonsterBlue: 2,
  capWeatherPheno: 1
});

function readWakeQuotaConfig(store) {
  if (store && typeof store.getWakeQuotaConfig === 'function') {
    try {
      const cfg = store.getWakeQuotaConfig();
      if (cfg && typeof cfg === 'object') return cfg;
    } catch (e) { /* fallback to defaults */ }
  }
  return WAKE_QUOTA_DEFAULTS;
}

function readDebugLogEnabled(store, opts) {
  try {
    if (store && typeof store.getPrefs === 'function') {
      return store.getPrefs()?.debugInjectionLog === true;
    }
    if (opts?.api?.debug && typeof opts.api.debug.diag === 'function') {
      return opts.api.debug.diag()?.enabled === true;
    }
  } catch (e) { /* default false */ }
  return false;
}

function readLastTurnDebugReport(store, opts) {
  try {
    if (opts?.api?.debug && typeof opts.api.debug.getLastTurnReport === 'function') {
      return opts.api.debug.getLastTurnReport() || null;
    }
    if (store && typeof store.getLastTurnDebugReport === 'function') {
      return store.getLastTurnDebugReport() || null;
    }
  } catch (e) { /* default null */ }
  return null;
}

function formatDebugProbPct(val) {
  const numVal = Number(val);
  if (!Number.isFinite(numVal)) return '-';
  return `${Math.round(numVal * 10000) / 100}%`;
}

function renderTurnDebugReportHtml(report, UI) {
  if (!report || typeof report !== 'object') {
    return '<div class="aw-note-muted" data-aw-debug-report-empty="1" style="padding:5px 7px;border-radius:6px;border:1px dashed var(--aw-book-line)">尚无本轮调试记录；开启开关并在新回合提交后自动显示最近一轮快照</div>';
  }
  const coord = report.coord || {};
  const totals = report.totals || {};
  const delivered = Array.isArray(report.delivered) ? report.delivered : [];
  const poolDraws = Array.isArray(report.poolDraws) ? report.poolDraws : [];
  const poolCandidates = Array.isArray(report.poolCandidates) ? report.poolCandidates : [];
  const skipped = Array.isArray(report.skipped) ? report.skipped : [];
  const greenLightHits = Array.isArray(report.greenLightHits) ? report.greenLightHits : [];
  const scanWarnings = Array.isArray(report.scanWarnings) ? report.scanWarnings : [];
  const injectedPayloads = Array.isArray(report.injectedPayloads) ? report.injectedPayloads : [];

  const placeStr = coord.place || [coord.region, coord.subRegion, coord.landmark].filter(Boolean).join('·') || '-';
  const timeStr = `${coord.month ? `${coord.month}月` : ''}${coord.season ? `(${coord.season})` : ''}·${coord.periodLabel || coord.period || '-'}`;
  const fmtWeatherObj = w => {
    if (!w) return '';
    if (typeof w === 'string') return w;
    if (typeof w === 'object') {
      const parts = [w.base || w.baseLabel || w.skyLabel || w.weatherLabel || w.kind, w.special || w.name || w.title || w.label || w.specialName].filter(Boolean);
      return [...new Set(parts)].join('·') || '-';
    }
    return String(w);
  };
  const macroW = fmtWeatherObj(coord.macroWeather) || '-';
  const microW = fmtWeatherObj(coord.microWeather);
  const weatherStr = `${macroW}${microW && microW !== '-' && microW !== macroW ? ` / ${microW}` : ''}`;

  const deliveredRowsHtml = delivered.length
    ? delivered.map(d => `<div style="padding:2px 0;border-bottom:1px dotted color-mix(in srgb,var(--aw-book-line) 45%,transparent)"><b>[${esc(d.domain || '-')}·${esc(d.channel || '-')}] ${esc(d.name || '-')}</b> → 槽位 ${esc(d.slotId || '-')} ｜ ${esc(d.reason || '-')}（${esc(String(d.estimatedChars ?? 0))}字 / ~${esc(String(d.estimatedTokens ?? 0))} Tokens）</div>`).join('')
    : '<div class="aw-note-muted">本轮无实际条目注入</div>';

  const drawRowsHtml = poolDraws.map((dr, idx) => {
    const cands = Array.isArray(dr.candidates) ? dr.candidates : [];
    const pickedNames = Array.isArray(dr.picked) && dr.picked.length
      ? dr.picked.map(pid => {
        const hit = cands.find(c => c && (c.id === pid || c.name === pid));
        return (hit && hit.name) || pid;
      }).join('、')
      : '未命中';
    const rollStr = dr.roll == null ? '未执行抽签' : `roll=${Math.round(Number(dr.roll) * 10000) / 10000}`;
    const candLines = cands.slice(0, 8).map(c => `${c.picked ? '[命中]' : '[落选]'} ${c.name || c.id || '-'} (${c.weight != null ? `w=${Math.round(Number(c.weight) * 1000) / 1000}, ` : ''}p=${formatDebugProbPct(c.probability)} · ${c.reason || '-'})`).join('；');
    return `<div style="padding:2px 0;border-bottom:1px dotted color-mix(in srgb,var(--aw-book-line) 45%,transparent)"><b>#${idx + 1} [${esc(dr.domain || '-')}${dr.channel ? `·${esc(dr.channel)}` : ''}${dr.subRegionId ? `·${esc(dr.subRegionId)}` : ''}]</b> 结果：${esc(dr.outcome || '-')}（${esc(pickedNames)}｜${esc(rollStr)}）${candLines ? `<div class="aw-note-muted" style="font-size:calc(9.8px * var(--aw-font-scale, 1));margin-top:1px">${esc(candLines)}${cands.length > 8 ? ` 等共 ${cands.length} 项` : ''}</div>` : ''}</div>`;
  }).join('');

  const candSummaryHtml = poolCandidates.length
    ? `<div class="aw-note-muted" style="font-size:calc(9.8px * var(--aw-font-scale, 1));margin-top:2px">候选汇总（共 ${poolCandidates.length} 项）：${esc(poolCandidates.slice(0, 10).map(c => `${c.picked ? '★' : ''}${c.name || c.id}(${formatDebugProbPct(c.probability)}·${c.reason || '-'})`).join('、'))}${poolCandidates.length > 10 ? ` 等` : ''}</div>`
    : '';

  const poolsHtml = (drawRowsHtml || candSummaryHtml)
    ? `${drawRowsHtml}${candSummaryHtml}`
    : '<div class="aw-note-muted">本轮无随机池/伴生池候选记录</div>';

  const hitLines = greenLightHits.map(h => `[蓝灯·第${h.floor ?? '-'}楼] 「${h.term || '-'}」→ ${h.status || '-'}${h.reason ? ` (${h.reason})` : ''}`);
  const skipLines = skipped.map(s => `[跳过${s.domain ? `·${s.domain}` : ''}] ${s.name || '-'}：${s.reason || '-'}`);
  const warnLines = scanWarnings.map(w => `[告警·${w.code || '-'}] ${w.name || (w.uid != null ? `uid:${w.uid}` : '-')}：${w.message || '-'}`);
  const allWarnLines = [...hitLines, ...skipLines, ...warnLines];
  const warningsHtml = allWarnLines.length
    ? allWarnLines.slice(0, 14).map(line => `<div style="padding:1.5px 0">${esc(line)}</div>`).join('') + (allWarnLines.length > 14 ? `<div class="aw-note-muted">…其余 ${allWarnLines.length - 14} 条详见复制报告或 F12 控制台</div>` : '')
    : '<div class="aw-note-muted">无拦截跳过或世界书解析告警</div>';

  const payloadsHtml = injectedPayloads.length
    ? injectedPayloads.map(slot => `<div style="margin-top:4px"><div style="font-weight:700;font-size:calc(11px * var(--aw-font-scale, 1))">${esc(slot.label || slot.slotId || '-')} (${esc(slot.varKey || slot.slotId || '-')}) · ${esc(String(slot.estimatedChars ?? 0))} 字 / ~${esc(String(slot.estimatedTokens ?? 0))} Tokens</div><pre data-aw-debug-payload-slot="${esc(slot.slotId || '')}" style="margin:2px 0 0;padding:5px 7px;max-height:140px;overflow:auto;white-space:pre-wrap;word-break:break-all;border-radius:5px;border:1px solid var(--aw-book-line);background:color-mix(in srgb,var(--aw-book-page-deep) 55%,var(--aw-book-page-bg));font-size:calc(10.5px * var(--aw-font-scale, 1));line-height:1.42">${esc(slot.text || '')}</pre></div>`).join('')
    : '<div class="aw-note-muted">本轮无非空槽位写入</div>';

  return `<div style="display:flex;flex-direction:column;gap:5px;font-size:calc(11px * var(--aw-font-scale, 1));line-height:1.45" data-aw-debug-report-content="1">
    <div data-aw-debug-sec="summary" style="padding:4px 7px;border-radius:6px;border:1px solid var(--aw-book-line);background:color-mix(in srgb,var(--aw-book-page-deep) 45%,transparent)">
      <div><b>轮次与坐标汇总</b> ｜ 修订 #${esc(String(report.revision ?? 0))} · 楼层 #${esc(String(report.floor ?? coord.msgId ?? '-'))} · ${esc(placeStr)} · ${esc(timeStr)}</div>
      <div class="aw-note-muted" style="font-size:calc(10.5px * var(--aw-font-scale, 1))">天色：${esc(weatherStr)} ｜ 神秘学：${coord.occultEnabled ? '已开启' : '已关闭'} ｜ 实际注入 ${esc(String(totals.delivered ?? delivered.length))} 条 ｜ 写入 ${esc(String(totals.injectedPayloads ?? injectedPayloads.length))} 槽（${esc(String(totals.estimatedChars ?? 0))} 字 / 约 ${esc(String(totals.estimatedTokens ?? 0))} Tokens）</div>
    </div>
    <div data-aw-debug-sec="delivered" style="padding:4px 7px;border-radius:6px;border:1px dashed var(--aw-book-line)">
      <div style="font-weight:700;margin-bottom:2px">实际注入与触发原因 (delivered · ${delivered.length})</div>
      ${deliveredRowsHtml}
    </div>
    <div data-aw-debug-sec="pools" style="padding:4px 7px;border-radius:6px;border:1px dashed var(--aw-book-line)">
      <div style="font-weight:700;margin-bottom:2px">入池候选与落选原因 (poolCandidates ${poolCandidates.length} / poolDraws ${poolDraws.length})</div>
      ${poolsHtml}
    </div>
    <div data-aw-debug-sec="warnings" style="padding:4px 7px;border-radius:6px;border:1px dashed var(--aw-book-line)">
      <div style="font-weight:700;margin-bottom:2px">蓝灯线索、拦截跳过与解析告警 (hits ${greenLightHits.length} / skipped ${skipped.length} / warnings ${scanWarnings.length})</div>
      ${warningsHtml}
    </div>
    <details data-aw-debug-sec="payloads" ${UI.debugPayloadsOpen ? 'open' : ''} style="padding:4px 7px;border-radius:6px;border:1px dashed var(--aw-book-line)">
      <summary style="cursor:pointer;font-weight:700">最终写入槽位正文 (injectedPayloads · ${injectedPayloads.length} 槽)</summary>
      ${payloadsHtml}
    </details>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:2px">
      <span class="aw-note-muted" style="font-size:calc(10.5px * var(--aw-font-scale, 1))">仅只读展示内存中最近一轮提交快照，不写入聊天变量或 localStorage</span>
      <button type="button" class="aw-chip aw-chip--on" data-aw-debug-copy-report="1">复制本轮调试报告</button>
    </div>
    ${UI.debugCopyStatusMsg ? `<div class="aw-mod-desc" data-aw-debug-status="1" style="font-weight:600;color:var(--aw-book-brass,#7a5c2e)">${esc(UI.debugCopyStatusMsg)}</div>` : '<div class="aw-mod-desc" data-aw-debug-status="1"></div>'}
  </div>`;
}


module.exports = {
  MASTER_FREQUENCY_PRESETS,
  MASTER_FREQUENCY_FIELDS,
  WAKE_QUOTA_DEFAULTS,
  defaultFrequency,
  writeOccultSystemEnabled,
  readWakeQuotaConfig,
  readDebugLogEnabled,
  readLastTurnDebugReport,
  formatDebugProbPct,
  renderTurnDebugReportHtml
};
