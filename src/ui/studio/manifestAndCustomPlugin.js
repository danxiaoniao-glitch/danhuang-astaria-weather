const { esc } = require('../host/domUtils');
const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const {
  studioClampNum,
  parseStudioYamlFields,
  triggerStudioJsonDownload,
  renderStudioExportedJsonBlock,
  renderStudioWorldbookSection,
  bindStudioWorldbookEvents
} = require('./studioShared');

const CUSTOM_DOMAIN_RULE_SCHEMA = [
  {
    type: 'details-group',
    open: false,
    summary: '⚙ 可选环境三轴门控（写入 <%# astaria-rules:v1 %>）',
    bodyClass: 'aw-dev-range-grid',
    fields: [
      { type: 'slider-range', key: 'x_temp', label: '寒暑', minKey: 'tempMin', maxKey: 'tempMax', min: 0, max: 100, minAttrs: 'data-aw-dev-x-rule-min="temp"', maxAttrs: 'data-aw-dev-x-rule-max="temp"' },
      { type: 'slider-range', key: 'x_moist', label: '水汽', minKey: 'moistMin', maxKey: 'moistMax', min: 0, max: 100, minAttrs: 'data-aw-dev-x-rule-min="moist"', maxAttrs: 'data-aw-dev-x-rule-max="moist"' },
      { type: 'slider-range', key: 'x_magic', label: '魔力', minKey: 'magicMin', maxKey: 'magicMax', min: 0, max: 100, minAttrs: 'data-aw-dev-x-rule-min="magic"', maxAttrs: 'data-aw-dev-x-rule-max="magic"' }
    ]
  }
];

function createManifestAndCustomPlugin(deps) {
  const { getUI, getHost, getOpts, syncSavedEntryToCodex, setActiveStatus, triggerRender } = deps;

  function createDefaultManifestForm(baseBook) {
    return {
      bookMode: (baseBook && baseBook.bookMode) || 'new',
      targetBook: (baseBook && baseBook.targetBook) || '',
      newBookName: (baseBook && baseBook.newBookName) || '《阿斯塔利亚植物风物拓展》',
      bindGlobal: true,
      id: 'custom_flora',
      label: '植物',
      tabIcon: '🌿',
      entryPrefix: '[DLC][植物]',
      maxItemsPerTurn: 1,
      promptHeader: '当地可见植物风物',
      fields: [
        { key: '分类', label: '分类', type: 'select', options: ['草本', '木本', '菌菇', '水生'], injectOnHere: false },
        { key: '分布地带', label: '分布地带', type: 'text', options: [], injectOnHere: false },
        { key: '外观特征', label: '外观特征', type: 'textarea', options: [], injectOnHere: true },
        { key: '采摘与用途', label: '采摘与用途', type: 'textarea', options: [], injectOnHere: true }
      ],
      statusMsg: ''
    };
  }

  function ensureManifestDraft() {
    const UI = getUI();
    if (!UI.devManifestForm) UI.devManifestForm = createDefaultManifestForm(UI.devForm);
    return UI.devManifestForm;
  }

  function buildCleanManifest(mf) {
    const id = String(mf.id || '').trim();
    const label = String(mf.label || '').trim() || '自定义域';
    const tabIcon = String(mf.tabIcon || '🧩').trim() || '🧩';
    const entryPrefix = String(mf.entryPrefix || `[DLC][${label}]`).trim();
    const maxItemsPerTurn = Math.min(2, Math.max(1, Number(mf.maxItemsPerTurn) || 1));
    const promptHeader = String(mf.promptHeader || `当地可见${label}`).trim();
    const fields = (Array.isArray(mf.fields) ? mf.fields : [])
      .filter(fd => fd && String(fd.key || '').trim())
      .map(fd => {
        const type = ['text', 'textarea', 'select', 'number'].includes(fd.type) ? fd.type : 'text';
        const out = {
          key: String(fd.key).trim(),
          label: String(fd.label || fd.key).trim(),
          type,
          injectOnHere: Boolean(fd.injectOnHere)
        };
        if (type === 'select') {
          out.options = Array.isArray(fd.options)
            ? fd.options.map(s => String(s).trim()).filter(Boolean)
            : String(fd.options || '').split(/[,，/\n]/).map(s => s.trim()).filter(Boolean);
        }
        return out;
      });
    return { id, label, tabIcon, entryPrefix, maxItemsPerTurn, promptHeader, fields };
  }

  function ensureCustomDomainDraft(domainId, meta) {
    const UI = getUI();
    if (!UI.devCustomForms) UI.devCustomForms = {};
    if (!UI.devCustomForms[domainId]) {
      const baseBook = UI.devForm || {};
      const fieldMap = {};
      ((meta && meta.fields) || []).forEach(fd => {
        fieldMap[fd.key] = fd.type === 'select' && Array.isArray(fd.options) && fd.options.length ? fd.options[0] : '';
      });
      UI.devCustomForms[domainId] = {
        bookMode: baseBook.bookMode || 'existing',
        targetBook: baseBook.targetBook || (meta && meta.book) || '',
        newBookName: `《阿斯塔利亚${(meta && meta.label) || domainId}拓展》`,
        bindGlobal: Boolean(baseBook.bindGlobal),
        name: '',
        fields: fieldMap,
        tempMin: 0,
        tempMax: 100,
        moistMin: 0,
        moistMax: 100,
        magicMin: 0,
        magicMax: 100,
        statusMsg: ''
      };
    }
    return UI.devCustomForms[domainId];
  }

  function applyEntryToCustomDraft(domainId, entry, meta) {
    const xf = ensureCustomDomainDraft(domainId, meta);
    if (!entry) return xf;
    const srcBook = entry._world || entry.world || entry.book || '';
    if (srcBook) xf.targetBook = srcBook;
    xf.name = entry.name || '';
    const parsed = parseStudioYamlFields(entry.body || entry.content || '');
    const srcFields = Object.assign({}, parsed.fields, entry.fields || {});
    ((meta && meta.fields) || []).forEach(fd => {
      if (srcFields[fd.key] != null) xf.fields[fd.key] = String(srcFields[fd.key]);
    });
    const ax = (entry.rule && entry.rule.axes) || (entry.rules && entry.rules.axes) || {};
    xf.tempMin = Array.isArray(ax.temp) ? studioClampNum(ax.temp[0], 0, 100, 0) : 0;
    xf.tempMax = Array.isArray(ax.temp) ? studioClampNum(ax.temp[1], 0, 100, 100) : 100;
    xf.moistMin = Array.isArray(ax.moist) ? studioClampNum(ax.moist[0], 0, 100, 0) : 0;
    xf.moistMax = Array.isArray(ax.moist) ? studioClampNum(ax.moist[1], 0, 100, 100) : 100;
    xf.magicMin = Array.isArray(ax.magic) ? studioClampNum(ax.magic[0], 0, 100, 0) : 0;
    xf.magicMax = Array.isArray(ax.magic) ? studioClampNum(ax.magic[1], 0, 100, 100) : 100;
    return xf;
  }

  function buildCustomDomainPayload(domainId, xf, meta, forEval) {
    const cleanName = String(xf.name || '').trim() || (forEval ? `示例${(meta && meta.label) || '词条'}` : '');
    const axes = {};
    if (xf.tempMin > 0 || xf.tempMax < 100) axes.temp = [xf.tempMin, xf.tempMax];
    if (xf.moistMin > 0 || xf.moistMax < 100) axes.moist = [xf.moistMin, xf.moistMax];
    if (xf.magicMin > 0 || xf.magicMax < 100) axes.magic = [xf.magicMin, xf.magicMax];
    const prefix = (meta && meta.entryPrefix) || `[DLC][${(meta && meta.label) || domainId}]`;
    return {
      bookMode: xf.bookMode,
      targetBook: xf.targetBook,
      newBookName: xf.newBookName,
      bindGlobal: xf.bindGlobal,
      name: cleanName,
      comment: `${prefix}[${cleanName || '未命名词条'}]`,
      fields: Object.assign({}, xf.fields || {}),
      rule: Object.keys(axes).length ? { axes } : null
    };
  }

  function renderManifestPreview(previewEl, mf) {
    if (!previewEl) return;
    const UI = getUI();
    const clean = buildCleanManifest(mf);
    const idOk = /^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id);
    const entryTitle = `[DLC][系统定义][${clean.label}]`;
    const rawContent = `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`;
    const sampleVals = Object.fromEntries(clean.fields.map(fd => [fd.key, fd.type === 'select' ? ((fd.options || [])[0] || '') : '']));

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">第 0 号元词条实时预览</b>
        <span class="aw-tag-pill ${idOk ? '' : 'aw-tag-pill--warn'}">${idOk ? `✓ 域ID合法: ${esc(clean.id)}` : '✕ 域ID须以 custom_ 开头'}</span>
      </div>
      <div class="aw-dev-guard-card">
        <div style="font-weight:700;margin-bottom:3px">🛡 有边界开放 · 四道 Prompt 硬护栏说明</div>
        <ul class="aw-dev-mini-ul">
          <li><b>共享唯一扩展汇总槽</b>：所有自建域仅汇入 <code>[DLC][扩展][前端自定义域汇总注入]</code>，不污染主天象/魔物/现象槽位。</li>
          <li><b>单域硬上限 &lt;= 200 Tokens</b>：超出部分在引擎汇编层自动截断，防止单域刷屏。</li>
          <li><b>全部自建域汇总 &lt;= 450 Tokens 熔断</b>：全局总预算硬熔断，守护上下文窗口。</li>
          <li><b>纯底盘留白总闸统管</b>：所有自建域默认 <code>skipSamplingInPureChassis: true</code>，纯底盘模式下自动静默。</li>
        </ul>
      </div>
      <div class="aw-lore-sec" style="border-style:solid;padding:8px 10px">
        <div class="aw-sec-label">生成的词条表单预览（${esc(clean.tabIcon)} ${esc(clean.label)}二创）</div>
        <div style="pointer-events:none;opacity:0.88">${renderSchemaFormHtml(clean.fields, sampleVals)}</div>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的 uid: 0 元词条（标题: ${esc(entryTitle)}）</div><div class="aw-dev-raw">${esc(rawContent)}</div></div>
      ${renderStudioExportedJsonBlock(UI)}
    `;
  }

  function renderCustomDomainPreview(previewEl, domainId, xf, meta) {
    if (!previewEl) return;
    const UI = getUI();
    const opts = getOpts();
    const payload = buildCustomDomainPayload(domainId, xf, meta, true);
    const preview = opts.api?.authoring?.previewEntry
      ? opts.api.authoring.previewEntry(domainId, payload)
      : { title: payload.comment, content: '' };

    const fieldsHtml = ((meta && meta.fields) || []).map(fd =>
      `<div><b>${esc(fd.label || fd.key)}：</b>${esc(xf.fields[fd.key] || '（未填）')}</div>`
    ).join('');

    previewEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <b style="font-size:12px">${esc((meta && meta.tabIcon) || '🧩')} ${esc((meta && meta.label) || domainId)} 词条实时预览</b>
        <span class="aw-tag-pill">${esc(domainId)}</span>
      </div>
      <div class="aw-lore-sec aw-codex-reader--${esc(UI.codexTheme || 'journal')}" style="border-style:solid">
        <div class="aw-card-title"><span>${esc((meta && meta.tabIcon) || '🧩')} ${esc(xf.name || '未命名词条')}</span></div>
        <div class="aw-dev-preview-kv">${fieldsHtml}</div>
      </div>
      <div><div class="aw-sec-label">即将写入世界书的标准原文（标题: ${esc(preview.title || payload.comment)}）</div><div class="aw-dev-raw">${esc(preview.content || '')}</div></div>
      ${renderStudioExportedJsonBlock(UI)}
    `;
  }

  const MANIFEST_HEADER_SCHEMA = [
    {
      type: 'grid',
      columns: '1.1fr 0.9fr 0.6fr',
      fields: [
        { key: 'id', type: 'text', label: '域 ID（须 custom_ 开头）', placeholder: 'custom_flora', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="id"' },
        { key: 'label', type: 'text', label: '展示名称', placeholder: '植物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="label"' },
        { key: 'tabIcon', type: 'text', label: 'Tab 图标', placeholder: '🌿', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="tabIcon"' }
      ]
    },
    {
      type: 'grid',
      columns: '1fr 0.6fr 1.2fr',
      fields: [
        { key: 'entryPrefix', type: 'text', label: '词条标题前缀', placeholder: '[DLC][植物]', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="entryPrefix"' },
        { key: 'maxItemsPerTurn', type: 'select', label: '每楼最多抽几条', options: [['1', '1 条'], ['2', '2 条']], rowClass: 'aw-dev-row', controlClass: 'aw-dev-sel', extraAttrs: 'data-aw-dev-m-sel="maxItemsPerTurn"' },
        { key: 'promptHeader', type: 'text', label: 'Prompt 汇总小标题', placeholder: '当地可见植物风物', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-m-inp="promptHeader"' }
      ]
    }
  ];

  function mountManifestPane({ formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();
    const mf = ensureManifestDraft();
    if (!mf.targetBook && books.length) mf.targetBook = books[0];

    const fieldsRowsHtml = (mf.fields || []).map((fd, idx) => `<div class="aw-dev-mfield-row">
      <input type="text" class="aw-dev-inp" placeholder="字段键名" value="${esc(fd.key)}" data-aw-dev-m-fkey="${idx}">
      <select class="aw-dev-sel" data-aw-dev-m-ftype="${idx}">
        <option value="text" ${fd.type === 'text' ? 'selected' : ''}>单行文本</option>
        <option value="textarea" ${fd.type === 'textarea' ? 'selected' : ''}>多行描写</option>
        <option value="select" ${fd.type === 'select' ? 'selected' : ''}>下拉单选</option>
        <option value="number" ${fd.type === 'number' ? 'selected' : ''}>数值</option>
      </select>
      <input type="text" class="aw-dev-inp" placeholder="${fd.type === 'select' ? '选项(逗号分隔)' : '展示标签(可选)'}" value="${esc(fd.type === 'select' ? (Array.isArray(fd.options) ? fd.options.join(',') : (fd.options || '')) : (fd.label || fd.key || ''))}" data-aw-dev-m-fopt="${idx}">
      <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;white-space:nowrap;cursor:pointer"><input type="checkbox" ${fd.injectOnHere ? 'checked' : ''} data-aw-dev-m-finj="${idx}">注入</label>
      <button type="button" class="aw-chip" data-aw-dev-m-del-field="${idx}">✕</button>
    </div>`).join('');

    formDiv.innerHTML = `${renderStudioWorldbookSection(mf, books)}${renderSchemaFormHtml(MANIFEST_HEADER_SCHEMA, mf)}<div class="aw-dev-row">
      <label style="display:flex;justify-content:space-between;align-items:center"><span>自定义词条字段表</span><button type="button" class="aw-chip" data-aw-dev-m-add-field="1">+ 新增字段</button></label>
      ${fieldsRowsHtml}
    </div><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-manifest-save="1">🚀 创建/更新该图鉴域到酒馆世界书</button>
      <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-manifest-export="1">📤 导出该新域标准世界书 JSON</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(mf.statusMsg || '')}</span>
    </div>`;

    renderManifestPreview(previewDiv, mf);
    syncBooksAsync(mf);

    bindStudioWorldbookEvents(formDiv, mf, rebuildStudio);
    bindSchemaFormEvents(formDiv, MANIFEST_HEADER_SCHEMA, mf, () => {
      mf.maxItemsPerTurn = Number(mf.maxItemsPerTurn) || 1;
      renderManifestPreview(previewDiv, mf);
    });

    formDiv.querySelectorAll('[data-aw-dev-m-fkey]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const idx = Number(inp.getAttribute('data-aw-dev-m-fkey'));
        if (mf.fields[idx]) { mf.fields[idx].key = inp.value || ''; mf.fields[idx].label = inp.value || ''; }
        renderManifestPreview(previewDiv, mf);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-ftype]').forEach(sel => {
      sel.onchange = ev => {
        ev.stopPropagation();
        const idx = Number(sel.getAttribute('data-aw-dev-m-ftype'));
        if (mf.fields[idx]) mf.fields[idx].type = sel.value || 'text';
        rebuildStudio();
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-fopt]').forEach(inp => {
      inp.oninput = ev => {
        ev.stopPropagation();
        const idx = Number(inp.getAttribute('data-aw-dev-m-fopt'));
        if (mf.fields[idx]) {
          if (mf.fields[idx].type === 'select') {
            mf.fields[idx].options = String(inp.value || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
          } else {
            mf.fields[idx].label = inp.value || mf.fields[idx].key;
          }
        }
        renderManifestPreview(previewDiv, mf);
      };
    });
    formDiv.querySelectorAll('[data-aw-dev-m-finj]').forEach(chk => {
      chk.onchange = ev => {
        ev.stopPropagation();
        const idx = Number(chk.getAttribute('data-aw-dev-m-finj'));
        if (mf.fields[idx]) mf.fields[idx].injectOnHere = Boolean(chk.checked);
        renderManifestPreview(previewDiv, mf);
      };
    });
    const addFld = formDiv.querySelector('[data-aw-dev-m-add-field="1"]');
    if (addFld) {
      addFld.onclick = ev => {
        ev.stopPropagation();
        mf.fields.push({ key: `字段${mf.fields.length + 1}`, label: `字段${mf.fields.length + 1}`, type: 'text', options: [], injectOnHere: false });
        rebuildStudio();
      };
    }
    formDiv.querySelectorAll('[data-aw-dev-m-del-field]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        mf.fields.splice(Number(btn.getAttribute('data-aw-dev-m-del-field')), 1);
        rebuildStudio();
      };
    });

    const mExportBtn = formDiv.querySelector('[data-aw-dev-manifest-export="1"]');
    if (mExportBtn) {
      mExportBtn.onclick = ev => {
        ev.stopPropagation();
        const clean = buildCleanManifest(mf);
        if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
          setActiveStatus(formDiv, '__manifest__', '域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
          return;
        }
        if (!opts.api?.authoring?.exportWorldbook) {
          setActiveStatus(formDiv, '__manifest__', '当前环境缺少 exportWorldbook 接口');
          return;
        }
        const wbObj = opts.api.authoring.exportWorldbook('weather', [], clean);
        const jsonStr = JSON.stringify(wbObj, null, 2);
        UI.devLastExportedJson = jsonStr;
        triggerStudioJsonDownload(UI, host, clean.id, jsonStr);
        setActiveStatus(formDiv, '__manifest__', '✓ 已导出标准世界书 JSON（含 uid: 0 域定义元词条）');
        renderManifestPreview(previewDiv, mf);
      };
    }

    const mSaveBtn = formDiv.querySelector('[data-aw-dev-manifest-save="1"]');
    if (mSaveBtn) {
      mSaveBtn.onclick = ev => {
        ev.stopPropagation();
        const clean = buildCleanManifest(mf);
        if (!/^custom_[a-z][a-z0-9_]{0,48}$/.test(clean.id)) {
          setActiveStatus(formDiv, '__manifest__', '域 ID 须满足 /^custom_[a-z][a-z0-9_]{0,48}$/');
          return;
        }
        if (!clean.entryPrefix.startsWith('[DLC][')) {
          setActiveStatus(formDiv, '__manifest__', '词条标题前缀必须以 [DLC][ 开头');
          return;
        }
        if (!opts.api?.authoring?.saveEntry) {
          setActiveStatus(formDiv, '__manifest__', '当前环境缺少 authoring.saveEntry 接口');
          return;
        }
        const manifestSaveForm = {
          uid: 0,
          name: `[DLC][系统定义][${clean.label}]`,
          comment: `[DLC][系统定义][${clean.label}]`,
          content: `<%# astaria-domain-manifest:v1\n${JSON.stringify(clean, null, 2)}\n%>`,
          bookMode: mf.bookMode,
          targetBook: mf.targetBook,
          newBookName: mf.newBookName,
          bindGlobal: mf.bindGlobal
        };
        Promise.resolve(opts.api.authoring.saveEntry('weather', manifestSaveForm)).then(res => {
          if (!res || !res.ok) {
            setActiveStatus(formDiv, '__manifest__', (res && res.error) || '创建图鉴域失败');
            return;
          }
          mf.statusMsg = `✓ 已${res.replaced ? '更新' : '创建'}图鉴域「${clean.label}」(${clean.id}) -> ${res.bookName || res.book || ''}`;
          triggerRender(true);
        });
      };
    }
  }

  function mountCustomDomainPane(domainId, { formDiv, previewDiv, books, syncBooksAsync, rebuildStudio }) {
    const opts = getOpts();
    let customMeta = { id: domainId, label: domainId, tabIcon: '🧩', entryPrefix: `[DLC][${domainId}]`, fields: [] };
    try {
      const m = opts.api?.authoring?.getDomainMeta?.(domainId);
      if (m) customMeta = m;
    } catch (e) { /* ignore */ }
    const xf = ensureCustomDomainDraft(domainId, customMeta);
    if (!xf.targetBook && books.length) xf.targetBook = books[0];

    const fullCustomSchema = [
      { key: 'name', type: 'text', label: `${customMeta.label || domainId} 词条名称`, placeholder: '输入词条名称…', rowClass: 'aw-dev-row', controlClass: 'aw-dev-inp', extraAttrs: 'data-aw-dev-x-inp="name"' },
      ...((customMeta.fields || []).map(fd => Object.assign({}, fd, { key: `fields.${fd.key}` }))),
      ...CUSTOM_DOMAIN_RULE_SCHEMA
    ];

    formDiv.innerHTML = `${renderStudioWorldbookSection(xf, books)}${renderSchemaFormHtml(fullCustomSchema, xf)}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px">
      <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-x-save="1">💾 保存词条到所选世界书</button>
      <span class="aw-note-muted" data-aw-dev-status="1" style="width:100%;line-height:1.5">${esc(xf.statusMsg || '')}</span>
    </div>`;

    renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
    syncBooksAsync(xf);

    bindStudioWorldbookEvents(formDiv, xf, rebuildStudio);
    bindSchemaFormEvents(formDiv, fullCustomSchema, xf, () => {
      renderCustomDomainPreview(previewDiv, domainId, xf, customMeta);
    });

    const saveX = formDiv.querySelector('[data-aw-dev-x-save="1"]');
    if (saveX) {
      saveX.onclick = ev => {
        ev.stopPropagation();
        const payload = buildCustomDomainPayload(domainId, xf, customMeta, false);
        if (!payload.name) { setActiveStatus(formDiv, domainId, '请填写词条名称'); return; }
        if (!opts.api?.authoring?.saveEntry) { setActiveStatus(formDiv, domainId, '当前环境缺少 authoring.saveEntry 接口'); return; }
        Promise.resolve(opts.api.authoring.saveEntry(domainId, payload)).then(res => {
          if (!res || !res.ok) { setActiveStatus(formDiv, domainId, (res && res.error) || '写入失败'); return; }
          syncSavedEntryToCodex(domainId, payload.name);
          setActiveStatus(formDiv, domainId, `✓ 已${res.replaced ? '更新' : '新增'} ${res.entryName} -> ${res.bookName || res.book || ''}`);
        });
      };
    }
  }

  return {
    ensureManifestDraft,
    buildCleanManifest,
    ensureCustomDomainDraft,
    applyEntryToCustomDraft,
    buildCustomDomainPayload,
    mountManifestPane,
    mountCustomDomainPane
  };
}

module.exports = {
  createManifestAndCustomPlugin
};
