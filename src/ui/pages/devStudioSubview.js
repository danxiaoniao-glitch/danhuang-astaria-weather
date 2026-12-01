const { esc } = require('../host/domUtils');
const { formatLoreSections } = require('../units/loreArticleUnit');
const { renderWeatherIcon } = require('../../icons');
const { REGIONS } = require('../../regions');
const {
  DEV_TIER_META,
  COVENANT_CLAUSES,
  AUTHOR_DEDICATION,
  COVENANT_AUTHOR_TIP,
  createDefaultDevForm,
  buildLoreEntryContent,
  buildTavernWorldbookEntry,
  listAvailableWorldbooks,
  savePhenomenonToWorldbook,
  buildAuthoringGuideText
} = require('../../devEditor');

function createDevStudioController(ctx) {
  const c = ctx || {};
  const CODEX_THEMES = [
    ['journal', '手札'],
    ['parchment', '卷轴'],
    ['archive', '星穹'],
    ['minimal', '纯文']
  ];

  const getUI = () => c.UI || {};
  const getHost = () => c.host;
  const getOpts = () => c.opts || {};

  function triggerRender(force = true) {
    if (typeof c.renderCodexModal === 'function') c.renderCodexModal(force);
    else if (typeof c.requestRender === 'function') c.requestRender(force);
  }

  function getAuthoringMeta() {
    const apiMeta = getOpts().api?.authoring?.getDomainMeta?.('weather');
    return {
      DEV_TIER_META: (apiMeta && apiMeta.DEV_TIER_META) || DEV_TIER_META,
      COVENANT_CLAUSES: (apiMeta && apiMeta.COVENANT_CLAUSES) || COVENANT_CLAUSES,
      createDefaultDevForm: (apiMeta && apiMeta.createDefaultDevForm) || createDefaultDevForm,
      buildAuthoringGuideText: (apiMeta && apiMeta.buildAuthoringGuideText) || buildAuthoringGuideText
    };
  }

  function isDevEditionAvailable() {
    return Boolean(getOpts().api?.authoring?.previewEntry) || typeof buildTavernWorldbookEntry === 'function';
  }

  function isPlayerEdition() {
    return typeof ASTARIA_EDITION !== 'undefined' && ASTARIA_EDITION === 'player';
  }

  function ensureDevDraft() {
    const UI = getUI();
    if (!UI.devForm) UI.devForm = getAuthoringMeta().createDefaultDevForm();
    return UI.devForm;
  }

  function applyEntryToDevDraft(entry) {
    const f = ensureDevDraft();
    const { DEV_TIER_META: tierMeta } = getAuthoringMeta();
    if (!entry) return f;
    f.name = entry.name || '';
    if (entry.tier && tierMeta && tierMeta[entry.tier]) {
      f.tier = entry.tier;
    }
    if (entry.iconKey) f.icon = entry.iconKey;
    const regIds = Array.isArray(entry.regionIds) ? entry.regionIds.slice() : [];
    if (!regIds.length || regIds.length >= REGIONS.length) {
      f.allRegions = true;
      f.regionIds = [];
    } else {
      f.allRegions = false;
      f.regionIds = regIds;
    }
    if (Array.isArray(entry.months) && entry.months.length) {
      f.monthsText = `${entry.months.join('/')}月`;
    }
    if (entry.summary) f.summary = entry.summary;
    if (entry.imageUrl) f.imageUrl = entry.imageUrl;
    return f;
  }

  function renderDevPreviewOnly(previewEl, f) {
    if (!previewEl || !isDevEditionAvailable()) return;
    const UI = getUI();
    const opts = getOpts();
    const { DEV_TIER_META: tierMeta, buildAuthoringGuideText: getGuideText } = getAuthoringMeta();
    const preview = opts.api?.authoring?.previewEntry ? opts.api.authoring.previewEntry('weather', f) : null;
    const rawContent = preview ? preview.content : buildLoreEntryContent(f);
    const meta = tierMeta[f.tier] || tierMeta.region;
    const entryTitle = (preview && preview.title) || `[DLC][${meta.cat}][${f.name || '未命名天象'}]`;
    const themeCls = `aw-codex-reader--${UI.codexTheme || 'journal'}`;
    let html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
      <b style="font-size:12px">实时图鉴预览（${esc(CODEX_THEMES.find(x => x[0] === UI.codexTheme)?.[1] || '手札')}）</b>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip" data-aw-dev="copy-raw">复制条目文本</button>
        <button type="button" class="aw-chip" data-aw-dev="copy-guide">复制二创格式规范</button>
      </div>
    </div>`;
    const cleanPreviewImg = String(f.imageUrl || '').trim().replace(/^["'“‘<\s]+|["'”’>\s]+$/g, '');
    const previewImgHtml = /^https?:\/\/[^\s"'<>]+$/i.test(cleanPreviewImg)
      ? `<div class="aw-codex-img-wrap" style="margin-top:6px"><img class="aw-codex-img" src="${esc(cleanPreviewImg)}" alt="${esc(f.name || '配图预览')}" loading="lazy"></div>`
      : '';
    html += `<div class="aw-lore-sec ${themeCls}" style="border-style:solid">
      <div class="aw-card-title">${renderWeatherIcon(f.icon === 'auto' ? 'celestial' : f.icon, UI.iconMode, 16)}<span>${esc(f.name || '未命名天象')}</span><span class="aw-tag-pill">${esc(meta.label)}</span></div>
      ${previewImgHtml}
      ${formatLoreSections(rawContent, f.name, f.summary, UI.codexTheme)}
    </div>`;
    html += `<div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(entryTitle)}）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>`;
    previewEl.innerHTML = html;

    const prevImg = previewEl.querySelector('.aw-codex-img');
    if (prevImg) {
      prevImg.onerror = () => {
        if (prevImg.parentElement) prevImg.parentElement.style.display = 'none';
      };
    }

    const copyRaw = previewEl.querySelector('[data-aw-dev="copy-raw"]');
    if (copyRaw) {
      copyRaw.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(rawContent);
          f.statusMsg = '已复制标准条目原文到剪贴板';
        } catch (e) { f.statusMsg = '请手动选中下方原文复制'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
    const copyGuide = previewEl.querySelector('[data-aw-dev="copy-guide"]');
    if (copyGuide) {
      copyGuide.onclick = ev => {
        ev.stopPropagation();
        try {
          const nav = (UI.doc && UI.doc.defaultView && UI.doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') nav.clipboard.writeText(getGuideText());
          f.statusMsg = '已复制《二创天象兼容格式规范》到剪贴板';
        } catch (e) { f.statusMsg = '已生成二创规范'; }
        const stEl = previewEl.parentElement && previewEl.parentElement.querySelector ? previewEl.parentElement.querySelector('[data-aw-dev-status]') : null;
        if (stEl) stEl.textContent = f.statusMsg;
      };
    }
  }

  function playCurtainReveal(cm, onDone) {
    const UI = getUI();
    const doc = UI.doc || (cm && cm.ownerDocument);
    if (!cm || !doc) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const prev = cm.querySelector('.aw-curtain-stage');
    if (prev && typeof prev.remove === 'function') prev.remove();

    const stage = doc.createElement('div');
    stage.setAttribute('class', 'aw-curtain-stage');
    stage.innerHTML = `
      <div class="aw-curtain-panel aw-curtain-left"></div>
      <div class="aw-curtain-panel aw-curtain-right"></div>
      <div class="aw-curtain-msg">
        <div>“${esc(AUTHOR_DEDICATION.line1)}”<br>“${esc(AUTHOR_DEDICATION.line2)}”</div>
        <div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;color:#fde68a;opacity:0.92">—— ${esc(AUTHOR_DEDICATION.author || '蛋黄鸟派')}</div>
        <div class="aw-curtain-skip" data-aw-curtain-skip="1">轻点此处即可步入舞台 ✦</div>
      </div>
    `;
    cm.appendChild(stage);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stage.style.opacity = '0';
      setTimeout(() => {
        if (typeof stage.remove === 'function') stage.remove();
        if (typeof onDone === 'function') onDone();
      }, 280);
    };

    setTimeout(() => {
      if (stage.classList && typeof stage.classList.add === 'function') {
        stage.classList.add('aw-curtain-stage--open');
      } else {
        stage.className = 'aw-curtain-stage aw-curtain-stage--open';
      }
    }, 30);

    stage.onclick = ev => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      finish();
    };
  }

  function renderDevStudioPane(modalOrShell, maybeShell) {
    const shell = maybeShell || modalOrShell;
    if (!shell || !isDevEditionAvailable()) return;
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const { DEV_TIER_META: tierMeta, COVENANT_CLAUSES: covClauses, createDefaultDevForm: createForm } = getAuthoringMeta();
    const f = ensureDevDraft();
    const books = Array.isArray(UI._devBooksCache) && UI._devBooksCache.length
      ? UI._devBooksCache
      : listAvailableWorldbooks(host);
    if (!f.targetBook && books.length) f.targetBook = books[0];

    shell.bodyDiv.setAttribute('class', 'aw-dev-wrap');
    shell.bodyDiv.innerHTML = '';

    const doc = UI.doc || (shell.bodyDiv && shell.bodyDiv.ownerDocument);
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    let fh = `<div class="aw-dev-row"><label>目标世界书（自由选择已有或新建，不绑定角色/对话）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.bookMode === 'existing' ? 'aw-chip--on' : ''}" data-aw-dev="mode-existing">选择已有世界书</button>
        <button type="button" class="aw-chip ${f.bookMode === 'new' ? 'aw-chip--on' : ''}" data-aw-dev="mode-new">+ 新建世界书</button>
      </div>`;
    if (f.bookMode === 'new') {
      fh += `<input type="text" class="aw-dev-inp" placeholder="输入新世界书名称…" value="${esc(f.newBookName)}" data-aw-dev-inp="newBookName">`;
    } else {
      fh += '<select class="aw-dev-sel" data-aw-dev-sel="targetBook">';
      if (!books.length) fh += '<option value="">(暂未发现已有世界书，可切到新建)</option>';
      books.forEach(b => { fh += `<option value="${esc(b)}" ${f.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
      fh += '</select>';
    }
    fh += `<label style="display:flex;align-items:center;gap:5px;font-weight:500;cursor:pointer"><input type="checkbox" ${f.bindGlobal ? 'checked' : ''} data-aw-dev="bind-global"> 保存后顺便挂载为全局启用（不勾则仅静默写入书库）</label></div>`;

    fh += `<div style="display:grid;grid-template-columns:1.2fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>天象名称</label><input type="text" class="aw-dev-inp" placeholder="如：霜星坠野" value="${esc(f.name)}" data-aw-dev-inp="name"></div>
      <div class="aw-dev-row"><label>天象层级</label><select class="aw-dev-sel" data-aw-dev-sel="tier">
        ${Object.entries(tierMeta).map(([k, v]) => `<option value="${k}" ${f.tier === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select></div>
      <div class="aw-dev-row"><label>气象图标</label><select class="aw-dev-sel" data-aw-dev-sel="icon">
        <option value="auto" ${f.icon === 'auto' ? 'selected' : ''}>自动推演</option>
        <option value="sun" ${f.icon === 'sun' ? 'selected' : ''}>☀ 晴朗</option>
        <option value="celestial" ${f.icon === 'celestial' ? 'selected' : ''}>✨ 星穹</option>
        <option value="rain" ${f.icon === 'rain' ? 'selected' : ''}>🌧 降雨</option>
        <option value="thunder" ${f.icon === 'thunder' ? 'selected' : ''}>⚡ 雷暴</option>
        <option value="snow" ${f.icon === 'snow' ? 'selected' : ''}>❄ 冰雪</option>
        <option value="wind" ${f.icon === 'wind' ? 'selected' : ''}>🌪 风系</option>
        <option value="fog" ${f.icon === 'fog' ? 'selected' : ''}>🌫 雾岚</option>
        <option value="magic" ${f.icon === 'magic' ? 'selected' : ''}>💠 魔力</option>
        <option value="grace" ${f.icon === 'grace' ? 'selected' : ''}>🕊 神恩</option>
        <option value="disaster" ${f.icon === 'disaster' ? 'selected' : ''}>⚠ 灾厄</option>
      </select></div>
    </div>`;

    fh += `<div class="aw-dev-row"><label>显现大区（点选即同步，不影响自由手写）</label>
      <div class="aw-chip-row">
        <button type="button" class="aw-chip ${f.allRegions ? 'aw-chip--on' : ''}" data-aw-dev="all-regions">全大陆</button>
        ${REGIONS.map(r => `<button type="button" class="aw-chip ${!f.allRegions && f.regionIds.includes(r.id) ? 'aw-chip--on' : ''}" data-aw-dev-reg="${r.id}">${esc(r.shortName)}</button>`).join('')}
      </div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 0.9fr 0.9fr;gap:6px">
      <div class="aw-dev-row"><label>时令/月份</label><input type="text" class="aw-dev-inp" value="${esc(f.monthsText)}" placeholder="全年皆可 / 4至6月" data-aw-dev-inp="monthsText"></div>
      <div class="aw-dev-row"><label>触发时段</label><select class="aw-dev-sel" data-aw-dev-sel="periodId">
        <option value="all" ${f.periodId === 'all' ? 'selected' : ''}>昼夜皆可</option>
        <option value="morning" ${f.periodId === 'morning' ? 'selected' : ''}>清晨</option>
        <option value="noon" ${f.periodId === 'noon' ? 'selected' : ''}>正午</option>
        <option value="dusk" ${f.periodId === 'dusk' ? 'selected' : ''}>黄昏</option>
        <option value="night" ${f.periodId === 'night' ? 'selected' : ''}>夜晚</option>
      </select></div>
      <div class="aw-dev-row"><label>天色前提</label><select class="aw-dev-sel" data-aw-dev-sel="weatherPremise">
        <option value="晴朗" ${f.weatherPremise === '晴朗' ? 'selected' : ''}>晴朗天空</option>
        <option value="降雨" ${f.weatherPremise === '降雨' ? 'selected' : ''}>降雨期间</option>
        <option value="暴雪" ${f.weatherPremise === '暴雪' ? 'selected' : ''}>寒潮/雪天</option>
        <option value="起雾" ${f.weatherPremise === '起雾' ? 'selected' : ''}>薄雾/阴湿</option>
        <option value="大风" ${f.weatherPremise === '大风' ? 'selected' : ''}>大风/扬沙</option>
        <option value="任意" ${f.weatherPremise === '任意' ? 'selected' : ''}>不限天色</option>
      </select></div>
    </div>`;

    fh += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
      <div class="aw-dev-row"><label>预报简介（地图与概率条悬停展示，可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.summary)}" placeholder="一句话简述" data-aw-dev-inp="summary"></div>
      <div class="aw-dev-row"><label>形成源头（可选）</label><input type="text" class="aw-dev-inp" value="${esc(f.source)}" placeholder="如：魔力涌流与霜气交融" data-aw-dev-inp="source"></div>
    </div>`;
    fh += `<div class="aw-dev-row"><label>图鉴配图外链（选填，支持 imgBB 等直链，留空则零占位）</label><input type="text" class="aw-dev-inp" value="${esc(f.imageUrl || '')}" placeholder="https://i.ibb.co/..." data-aw-dev-inp="imageUrl"></div>`;

    fh += `<div class="aw-dev-row"><label>旅人手记 / 星象纪要（显示为图鉴引言框）</label><textarea class="aw-dev-ta" placeholder="第一人称旅途见闻…" data-aw-dev-ta="quote">${esc(f.quote)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>景象（核心视觉描写，推荐必填）</label><textarea class="aw-dev-ta" placeholder="天空与大地呈现出什么异象…" data-aw-dev-ta="scene">${esc(f.scene)}</textarea></div>`;
    fh += `<div class="aw-dev-row"><label>旅途钩子（角色与玩法互动提示）</label><textarea class="aw-dev-ta" placeholder="旅人、学者或冒险者会有何反应…" data-aw-dev-ta="hook">${esc(f.hook)}</textarea></div>`;

    fh += `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev="save">💾 保存并写入所选世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reset">清空表单</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev="reload-page" title="保存并挂载世界书后，刷新网页即可立即重新读取并搜到新增条目">🔄 刷新网页生效</button>
      <button type="button" class="aw-chip" style="margin-left:auto" data-aw-dev="rewatch-covenant" title="重温共创公约与蛋黄鸟派序言寄语">📜 重温公约与寄语</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(f.statusMsg || '')}</span>
    </div>`;

    formDiv.innerHTML = fh;
    shell.bodyDiv.appendChild(formDiv);
    shell.bodyDiv.appendChild(previewDiv);
    renderDevPreviewOnly(previewDiv, f);

    if (opts.api?.authoring?.listWritableBooks) {
      Promise.resolve(opts.api.authoring.listWritableBooks()).then(nextBooks => {
        if (!Array.isArray(nextBooks)) return;
        const prevSig = books.join('\n');
        const nextSig = nextBooks.join('\n');
        UI._devBooksCache = nextBooks.slice();
        if (prevSig === nextSig) return;
        if (!f.targetBook && nextBooks.length) f.targetBook = nextBooks[0];
        const sel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
        if (sel) {
          let optHtml = '';
          if (!nextBooks.length) optHtml = '<option value="">(暂未发现已有世界书，可切到新建)</option>';
          else nextBooks.forEach(b => { optHtml += `<option value="${esc(b)}" ${f.targetBook === b ? 'selected' : ''}>${esc(b)}</option>`; });
          sel.innerHTML = optHtml;
        }
      }).catch(() => {});
    }

    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    formDiv.querySelectorAll('[data-aw-dev-inp],[data-aw-dev-ta]').forEach(el => {
      el.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-inp') || el.getAttribute('data-aw-dev-ta');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-sel]').forEach(el => {
      el.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const k = el.getAttribute('data-aw-dev-sel');
        if (k) f[k] = el.value || '';
        renderDevPreviewOnly(previewDiv, f);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-reg]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const rid = btn.getAttribute('data-aw-dev-reg');
        f.allRegions = false;
        const ix = f.regionIds.indexOf(rid);
        if (ix >= 0) f.regionIds.splice(ix, 1);
        else f.regionIds.push(rid);
        if (f.regionIds.length === 0) f.allRegions = true;
        renderDevStudioPane(modalOrShell, maybeShell);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev]').forEach(el => {
      const act = el.getAttribute('data-aw-dev');
      if (act === 'bind-global') {
        el.onchange = ev => { ev.stopPropagation(); f.bindGlobal = Boolean(el.checked); };
        return;
      }
      el.onclick = ev => {
        ev.stopPropagation();
        if (act === 'mode-existing') { f.bookMode = 'existing'; renderDevStudioPane(modalOrShell, maybeShell); }
        else if (act === 'mode-new') { f.bookMode = 'new'; renderDevStudioPane(modalOrShell, maybeShell); }
        else if (act === 'all-regions') { f.allRegions = true; f.regionIds = []; renderDevStudioPane(modalOrShell, maybeShell); }
        else if (act === 'rewatch-covenant') {
          if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
            c.pageRegistry.clearSubviews();
            c.pageRegistry.pushSubview('covenant');
          } else {
            UI.codexDevOpen = false;
            UI.codexCovenantOpen = true;
          }
          UI._covChecks = (covClauses || []).map(() => true);
          triggerRender(true);
        } else if (act === 'reset') {
          UI.devForm = createForm();
          UI.devForm.bookMode = f.bookMode;
          UI.devForm.targetBook = f.targetBook;
          UI.devForm.newBookName = f.newBookName;
          renderDevStudioPane(modalOrShell, maybeShell);
        } else if (act === 'reload-page') {
          try {
            const topW = (host && host.top) || host;
            if (topW && topW.location && typeof topW.location.reload === 'function') {
              topW.location.reload();
            }
          } catch (e) { /* ignore */ }
        } else if (act === 'save') {
          const useApiSave = Boolean(opts.api?.authoring?.saveEntry);
          const saveP = useApiSave
            ? opts.api.authoring.saveEntry('weather', f)
            : savePhenomenonToWorldbook(host, f);
          Promise.resolve(saveP).then(res => {
            if (!res || !res.ok) {
              f.statusMsg = (res && res.error) || '写入失败';
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
              return;
            }
            const bookName = res.bookName || res.book || '';
            f.statusMsg = `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${bookName}（共${res.count}条）` +
              (f.bindGlobal
                ? ' · 已挂载全局世界书！请记得刷新网页（或点击上方「🔄 刷新网页生效」），只有刷新网页后脚本才会重新读取世界书，从而搜索到新增条目。'
                : ' · 请记得在启用目标世界书后刷新网页，只有刷新网页后脚本才会重新读取，从而搜索到新增条目。');
            const refreshP = useApiSave
              ? Promise.resolve()
              : (opts.api?.domains?.refreshCatalogs
                ? opts.api.domains.refreshCatalogs(true)
                : (typeof opts.refreshCatalog === 'function' ? opts.refreshCatalog() : Promise.resolve()));
            Promise.resolve(refreshP).then(() => {
              const stEl = formDiv.querySelector('[data-aw-dev-status]');
              if (stEl) stEl.textContent = f.statusMsg;
            });
          });
        }
      };
    });
  }

  function renderCovenantSubview(modalOrShell, maybeShell) {
    const modal = maybeShell ? modalOrShell : (getUI().codexModal || null);
    const shell = maybeShell || modalOrShell;
    if (!shell) return;
    const UI = getUI();
    shell.bodyDiv.setAttribute('class', 'aw-covenant-wrap');
    const clauses = Array.isArray(getAuthoringMeta().COVENANT_CLAUSES) ? getAuthoringMeta().COVENANT_CLAUSES : [];
    if (!Array.isArray(UI._covChecks) || UI._covChecks.length !== clauses.length) {
      UI._covChecks = clauses.map(() => Boolean(UI.covenantSigned));
    }
    const allChecked = clauses.length > 0 && UI._covChecks.every(Boolean);

    let html = `<div class="aw-covenant-scroll">
      <div class="aw-covenant-title">📜 《阿斯塔利亚 · 天象共创公约》</div>
      <div class="aw-covenant-sub">原作者 / 共创发起：<b>蛋黄鸟派</b> ｜ 在推开天象创作台的幕布前，请逐项确认并共护这份约定</div>
      <div class="aw-covenant-heart">喜欢这份内容的话，记得给我的帖子和创意工坊版本点个心！这很重要！</div>`;

    clauses.forEach((clause, idx) => {
      const ck = Boolean(UI._covChecks[idx]);
      html += `<label class="aw-cov-clause">
        <input type="checkbox" ${ck ? 'checked' : ''} data-aw-cov-chk="${idx}">
        <div><div style="font-weight:700;font-size:12px">${idx + 1}. ${esc(clause.title)}</div><div class="aw-note-muted" style="margin-top:2px;line-height:1.55">${esc(clause.desc)}</div></div>
      </label>`;
    });

    html += `<div class="aw-cov-actions">
      <button type="button" class="aw-btn aw-btn--mini" data-aw-cov-act="cancel">暂不签署，返回图鉴</button>
      <button type="button" class="aw-btn aw-btn--active ${allChecked ? '' : 'aw-btn--disabled'}" ${allChecked ? '' : 'disabled'} data-aw-cov-act="sign">${UI.covenantSigned ? '✦ 重温帷幕寄语并步入舞台' : '✦ 签署公约，步入舞台'}</button>
    </div>
    <div class="aw-cov-tip">${esc(COVENANT_AUTHOR_TIP)}</div>
    </div>`;

    shell.bodyDiv.innerHTML = html;
    shell.bodyDiv.querySelectorAll('[data-aw-cov-chk]').forEach(inp => {
      inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const i = Number(inp.getAttribute('data-aw-cov-chk'));
        if (isFinite(i)) {
          UI._covChecks[i] = Boolean(inp.checked);
          renderCovenantSubview(modalOrShell, maybeShell);
        }
      };
    });

    const cancelBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="cancel"]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        triggerRender(true);
      };
    }
    const signBtn = shell.bodyDiv.querySelector('[data-aw-cov-act="sign"]');
    if (signBtn) {
      signBtn.onclick = ev => {
        ev.stopPropagation();
        if (!UI._covChecks.every(Boolean)) return;
        UI.covenantSigned = true;
        if (typeof c.savePrefs === 'function') c.savePrefs();
        if (c.pageRegistry && typeof c.pageRegistry.clearSubviews === 'function') {
          c.pageRegistry.clearSubviews();
        } else {
          UI.codexCovenantOpen = false;
        }
        playCurtainReveal(modal || UI.codexModal, () => {
          if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
            c.pageRegistry.pushSubview('devStudio');
          } else {
            UI.codexDevOpen = true;
          }
          triggerRender(true);
        });
      };
    }
  }

  return {
    isDevEditionAvailable,
    isPlayerEdition,
    ensureDevDraft,
    applyEntryToDevDraft,
    renderDevPreviewOnly,
    playCurtainReveal,
    renderDevStudioPane,
    renderCovenantSubview
  };
}

module.exports = {
  createDevStudioController
};
