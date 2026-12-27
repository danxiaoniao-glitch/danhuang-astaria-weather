const { esc } = require('../host/domUtils');

// One input per persisted key. Frequency and display changes commit on change;
// quota controls share the existing revision-checked Save action, never a second writer.
function masterFrequencyRange(attr, key, label, name, value, min, max, unit = '', disabled = false) {
  // The rich preset is the only backend value between tenths. Don't let the
  // browser round 1.35 to 1.4 when opening the panel or editing a different cap.
  const step = unit === '×' ? (value === 1.35 ? 0.05 : 0.1) : 1;
  return `<label class="aw-mf-range"><span>${label}</span>
    <input type="range" min="${min}" max="${max}" step="${step}" ${attr}="${key}" data-aw-master-range="${key}" aria-label="${name}" value="${esc(String(value))}"${disabled ? ' disabled' : ''}>
    <output data-aw-range-output="${key}">${esc(String(value))}${unit}</output></label>`;
}

function masterFrequencyPercent(value) {
  return Number.isFinite(value) ? `${Math.round(value * 10000) / 100}%` : '待演算';
}

function masterFrequencyWeather(snapshot) {
  const rows = snapshot?.currentRegion?.candidates;
  if (!Array.isArray(rows) || snapshot.timeProvisional || snapshot.awaitingWorldTime) return '待演算';
  // The local plan already accounts for the macro result. Do not add the two
  // channels together or multiply the engine's published probabilities again.
  const totals = { macro: 0, local: 0 };
  for (const row of rows) {
    if (row.channel !== 'macro' && row.channel !== 'local') continue;
    if (Number.isFinite(row.probability)) totals[row.channel] += row.probability;
  }
  if (rows.some(row => row.tier === 'disaster' && !row.channel)) return '灾厄优先';
  return `大区 ${masterFrequencyPercent(totals.macro)} · 局地 ${masterFrequencyPercent(totals.local)}`;
}

function masterFrequencyTracks({ summary, frequency, quota, snapshot, pureChassis, moduleState }) {
  if (!summary?.caps) return '';
  const last = summary.lastEvaluation;
  const cap = (key, label, name) => {
    const [initial, upper] = summary.caps[key];
    return masterFrequencyRange('data-aw-frequency-cap', key, label, name, frequency[key] ?? initial, 0, upper);
  };
  const mult = (key, name) => masterFrequencyRange('data-aw-frequency-field', key, '倍率', `${name}频率倍率`, frequency[key] ?? 1, 0, 2, '×');
  const batch = (key, allowed) => !allowed || !frequency[key] ? '关闭' : frequency[key] > 1
    ? '在上限内增量' : `有候选时保留 ${masterFrequencyPercent(frequency[key])}`;
  const gate = Number.isFinite(last?.monsterGatePct) ? `${last.monsterGatePct}%` : '待演算';
  const cooldown = summary.passiveCooldownTurns;
  const row = (domain, title, cadence, text, controls) => {
    const status = pureChassis ? '纯底盘已暂停' : moduleState[domain] === false ? '此域已关闭' : text;
    return `<section class="aw-mf-track" data-aw-frequency-track="${domain}">
      <div class="aw-mf-line"><strong>${title}</strong><span>${cadence}</span></div>
      <div class="aw-mf-note">${esc(status)}</div>${controls}</section>`;
  };
  return row('weather', '天象', '每天 4 时段', `${masterFrequencyWeather(snapshot)} · 限 1 时大区优先`,
    mult('weatherFreqMult', '天象') + cap('weatherMax', '每时段上限', '天象每时段上限'))
    + row('phenology', '现象', '按时段', `本时段触发 ${masterFrequencyPercent(last?.phenologyChance)}`,
      mult('phenologyFreqMult', '现象') + cap('phenologyMax', '每时段上限', '现象每时段上限'))
    + row('creature', '魔物', '每回合 · 传闻每 2 日',
      `野外遭遇 ${gate}${last?.monsterCooldown ? '（冷却中）' : ''} · 伴生共用倍率，每轮至多 ${quota.companionMaxPerTurn} 只`,
      mult('creatureFreqMult', '魔物野外与伴生') + cap('creatureMax', '野外上限', '魔物野外遭遇上限')
      + `<div class="aw-mf-note">区域传闻 · ${batch('rumorFreqMult', frequency.rumorMax)}</div>`
      + mult('rumorFreqMult', '魔物区域传闻') + cap('rumorMax', '传闻上限', '魔物传闻上限'))
    + row('plant', '植物', '每回合 · 传闻每 2 日',
      `野外远景 ${masterFrequencyPercent(last?.plantChance)} · 传闻${batch('floraEchoFreqMult', frequency.plantRumorMax)}`,
      mult('floraEchoFreqMult', '植物野外与传闻') + cap('plantMax', '野外上限', '植物野外远景上限')
      + cap('plantRumorMax', '传闻上限', '植物传闻上限'))
    + '<div class="aw-mf-note aw-mf-material">材料暂无随机池，仅按需唤醒、随事件或委托传闻出现。</div>'
    + row('book', '书籍', '每轮回复', `书单${batch('bookFreqMult', frequency.bookMax || frequency.bookWildMax)}，不影响主动购书`,
      mult('bookFreqMult', '书籍书单') + cap('bookMax', '书店上限', '书籍书店上限') + cap('bookWildMax', '野外上限', '书籍野外上限'))
    + row('greenLight', '关键词联动', '每回合', cooldown == null ? '已关闭关键词联动' : `有效冷却 ${cooldown} 轮 · 每轮至多 ${quota.greenLightMaxTotal} 条，共用 ${quota.greenLightTokenBudget} Token`,
      mult('greenLightFreqMult', '关键词联动'));
}

function masterFrequencyQuota(UI, quota) {
  const read = key => UI.wakeQuotaDraft?.[key] ?? quota[key] ?? (key === 'capWeatherPheno' ? 1 : key === 'greenLightMaxTotal' ? 4 : 2);
  const slider = (key, label, min, max) => masterFrequencyRange('data-aw-wake-quota', key, label,
    key === 'companionMaxPerTurn' ? '魔物伴生同框上限' : `关键词联动${label}上限`, read(key), min, max);
  return `<div class="aw-mf-note">各类共用每轮总量和 Token 预算。天象和现象不参与关键词联动，调整这里的上限不会改变抽签结果。</div>
    ${slider('greenLightMaxTotal', '每轮总量', 1, 10)}
    ${slider('capMonsterBlue', '魔物', 0, 3)}
    ${slider('capPlant', '植物', 0, 5)}
    ${slider('capMaterial', '材料', 0, 5)}
    ${slider('capBook', '书籍', 0, 2)}
    ${slider('capWeatherPheno', '天象与现象', 0, 3)}
    <div class="aw-mf-track">${slider('companionMaxPerTurn', '伴生同框', 0, 3)}</div>`;
}

function renderMasterFrequency(model) {
  const { UI, frequency, prefs, quota, pureChassis, canReset } = model;
  const enabled = prefs.disclosureCardsEnabled !== false;
  const tracks = masterFrequencyTracks(model);
  const presetNames = { restrained: '0.5× 克制', balanced: '1× 均衡', rich: '1.35× 丰富', dense: '1.8× 密集' };
  const presetHtml = Object.entries(presetNames).map(([id, label]) => {
    const on = frequency.preset === id;
    return `<button type="button" class="aw-chip${on ? ' aw-chip--on' : ''}" data-aw-frequency="${id}" aria-pressed="${on}">${label}</button>`;
  }).join('');
  const commissionState = pureChassis ? '纯底盘模式下暂停'
    : frequency.greenLightFreqMult === 0 ? '已关闭关键词联动，提示暂停' : '根据本轮世界书自动判断';
  return {
    disclosureHtml: `<div class="aw-mod-row aw-mf-display" data-aw-disclosure-settings="1">
      <div class="aw-mf-line"><span class="aw-mod-name">正文卡片</span>
        <button type="button" class="aw-mod-toggle${enabled ? ' aw-mod-toggle--on' : ''}" aria-label="显示正文卡片" aria-pressed="${enabled}" data-aw-disclosure-enabled="1">${enabled ? '已开启' : '已关闭'}</button></div>
      ${masterFrequencyRange('data-aw-disclosure-max', 'disclosureCardsMax', '每轮上限', '正文卡片每轮上限', prefs.disclosureCardsMax ?? 2, 1, 6, ' 张', !enabled)}
      <div class="aw-mf-note">远景、点亮、书单与展卷共用上限，不影响图鉴收录。</div>
      <div class="aw-mf-status" data-aw-disclosure-status role="status">${esc(UI.masterDisclosureError || '')}</div></div>`,
    frequencyHtml: `<div class="aw-mf-presets"><div class="aw-mf-line"><span class="aw-mod-name">触发频率</span><span class="aw-mf-note">${frequency.preset === 'custom' ? '自定义 · ' : ''}切档保留数量上限</span></div>
      <div class="aw-mf-buttons">${presetHtml}</div></div>
      ${tracks ? `<details class="aw-mf-fold" data-aw-frequency-details="1" data-aw-master-fold="frequency">
        <summary>高级选项 · 六域倍率与上限</summary><div class="aw-mf-paper">
        <div class="aw-mf-note">松手即保存，0 关闭对应随机通道。概率取最近一次演算，实际数量还受候选与冷却限制。</div>
        ${tracks}<div class="aw-mf-note">总量、分域和伴生上限在下方配额中调整。</div>
        ${canReset ? '<button type="button" class="aw-chip" data-aw-frequency-reset="1">还原倍率与随机上限</button>' : ''}</div></details>` : ''}
      <div class="aw-mf-status" data-aw-frequency-status role="status">${esc(UI.masterFrequencyError || '')}</div>`,
    quotaHtml: masterFrequencyQuota(UI, quota),
    commissionHtml: `<details class="aw-mf-fold aw-mf-commission" data-aw-master-card="commission" data-aw-master-fold="commission">
      <summary>委托辅助</summary><div class="aw-mf-paper"><strong>${commissionState}</strong>
      <div>如果本轮世界书中出现了合适的角色，系统会顺带提醒 AI，可以让这位角色来发布委托。发不发、委托什么，都由剧情决定。</div></div></details>`
  };
}

// Keep native fold and keyboard state through store broadcasts and skin changes.
function captureMasterFrequencyState(root) {
  const folds = new Map();
  root.querySelectorAll('[data-aw-master-fold]').forEach(el => folds.set(el.getAttribute('data-aw-master-fold'), el.open));
  const focused = root.ownerDocument?.activeElement;
  const active = focused && root.contains?.(focused) ? focused : null;
  const attr = ['data-aw-master-range', 'data-aw-frequency', 'data-aw-frequency-reset', 'data-aw-disclosure-enabled', 'data-aw-wake-quota'].find(key => active?.getAttribute?.(key));
  const fold = active?.parentNode?.getAttribute?.('data-aw-master-fold');
  const selector = attr ? `[${attr}="${active.getAttribute(attr)}"]` : fold ? `[data-aw-master-fold="${fold}"] > summary` : '';
  return () => {
    root.querySelectorAll('[data-aw-master-fold]').forEach(el => {
      const open = folds.get(el.getAttribute('data-aw-master-fold'));
      if (typeof open === 'boolean') el.open = open;
    });
    if (selector) root.querySelector(selector)?.focus?.({ preventScroll: true });
  };
}

function bindMasterFrequency(root, { UI, store, write, refresh, isActive }) {
  async function commit(save, display = false) {
    const field = display ? 'masterDisclosureError' : 'masterFrequencyError';
    const before = root.querySelector('.aw-master-workbench');
    const revision = UI._tickRevision;
    UI[field] = '';
    try { await save(); }
    catch (err) {
      if (!isActive()) return;
      UI[field] = `${display ? '正文卡片' : '频率'}设置保存失败，请重试：${err?.message || err}`;
    }
    // A frequency publication can be waiting for its evaluated snapshot without replacing the DOM yet.
    if (isActive() && (UI[field] || (revision === UI._tickRevision && root.querySelector('.aw-master-workbench') === before))) refresh();
  }
  root.querySelectorAll('[data-aw-frequency]').forEach(btn => {
    btn.onclick = ev => {
      ev.stopPropagation();
      return commit(() => write({ preset: btn.getAttribute('data-aw-frequency') }));
    };
  });
  const reset = root.querySelector('[data-aw-frequency-reset]');
  if (reset) reset.onclick = ev => {
    ev.stopPropagation();
    return commit(() => store.resetTriggerFrequencyConfig());
  };
  const toggle = root.querySelector('[data-aw-disclosure-enabled]');
  if (toggle) toggle.onclick = ev => {
    ev.stopPropagation();
    const enabled = toggle.getAttribute('aria-pressed') !== 'true';
    return commit(() => store.patchPrefs({ disclosureCardsEnabled: enabled }), true);
  };
  root.querySelectorAll('[data-aw-master-range]').forEach(input => {
    const key = input.getAttribute('data-aw-master-range');
    const output = root.querySelector(`[data-aw-range-output="${key}"]`);
    const display = key === 'disclosureCardsMax';
    const multiplier = input.getAttribute('data-aw-frequency-field');
    // Quota inputs retain their draft handler and explicit save transaction.
    const draft = input.oninput;
    input.oninput = ev => {
      draft?.(ev);
      if (multiplier && Number(input.value) !== 1.35) input.value = String(Math.round(Number(input.value) * 10) / 10);
      if (output) output.textContent = input.value + (display ? ' 张' : multiplier ? '×' : '');
    };
    if (input.getAttribute('data-aw-wake-quota')) return;
    input.onchange = ev => {
      ev.stopPropagation();
      const patch = { [key]: Number(input.value) };
      return commit(() => display ? store.patchPrefs(patch) : write(patch), display);
    };
  });
}

function renderCommissionLimit(max) {
  return `<span class="aw-mage-grp" role="group" aria-label="每轮委托上限">上限
    <button type="button" class="aw-mini-step" data-aw-commission-max="${max - 1}"${max <= 1 ? ' disabled' : ''} aria-label="减少委托上限">−</button>
    <b data-aw-commission-max-val="1">${esc(max)}</b>
    <button type="button" class="aw-mini-step" data-aw-commission-max="${max + 1}"${max >= 6 ? ' disabled' : ''} aria-label="增加委托上限">+</button></span>`;
}

function bindCommissionLimit(root, setMax) {
  root.querySelectorAll('[data-aw-commission-max]').forEach(btn => {
    btn.onclick = ev => {
      ev.stopPropagation();
      const value = Number(btn.getAttribute('data-aw-commission-max'));
      if (!btn.disabled && Number.isInteger(value) && value >= 1 && value <= 6) return setMax(value);
    };
  });
}

module.exports = { renderCommissionLimit, bindCommissionLimit, renderMasterFrequency, captureMasterFrequencyState, bindMasterFrequency };
