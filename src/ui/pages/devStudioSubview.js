const { esc } = require('../host/domUtils');
const { triggerStudioJsonDownload } = require('../studio/studioShared');
const { createStudioCovenantHelper } = require('../studio/covenantSubview');
const { createWeatherStudioPlugin } = require('../studio/weatherStudioPlugin');
const { createCreatureStudioPlugin } = require('../studio/creatureStudioPlugin');
const { createPhenologyStudioPlugin } = require('../studio/phenologyStudioPlugin');
const { createManifestAndCustomPlugin } = require('../studio/manifestAndCustomPlugin');
const {
  DEV_TIER_META,
  COVENANT_CLAUSES,
  createDefaultDevForm,
  buildTavernWorldbookEntry,
  listAvailableWorldbooks,
  buildAuthoringGuideText
} = require('../../devEditor');

function createDevStudioController(ctx) {
  const c = ctx || {};
  const getUI = () => c.UI || {};
  const getHost = () => c.host;
  const getOpts = () => c.opts || {};
  const getCtx = () => c;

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

  function getActiveDomain() {
    const UI = getUI();
    if (!UI.devActiveDomain) UI.devActiveDomain = 'weather';
    return UI.devActiveDomain;
  }

  function syncSavedEntryToCodex(domainId, entryName) {
    const UI = getUI();
    const clean = String(entryName || '').trim();
    if (!clean) return;
    if (domainId === 'weather') UI.codexSelectedName = clean;
    else if (domainId === 'creature' && UI.creatureCodex) UI.creatureCodex.selected = clean;
    else if (domainId === 'phenology') UI.phenologySelectedId = clean;
    if (c.pageRegistry && typeof c.pageRegistry.getPageState === 'function') {
      const st = c.pageRegistry.getPageState(domainId);
      if (st) st.selectedId = clean;
    }
    if (UI.codexModal) {
      UI.codexModal._awKey = null;
      if (UI.codexModal._awShell) {
        UI.codexModal._awShell.creatureBodyHtml = null;
        UI.codexModal._awShell.creatureSetupKey = null;
      }
    }
  }

  let weatherPlugin;
  let creaturePlugin;
  let phenologyPlugin;
  let customPlugin;

  function setActiveStatus(formDiv, domainId, msg) {
    const opts = getOpts();
    if (domainId === 'weather') weatherPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'creature') creaturePlugin.ensureDraft().statusMsg = msg;
    else if (domainId === 'phenology') phenologyPlugin.ensureDraft().statusMsg = msg;
    else if (domainId === '__manifest__') customPlugin.ensureManifestDraft().statusMsg = msg;
    else if (String(domainId).startsWith('custom_')) {
      let m = {};
      try { m = opts.api?.authoring?.getDomainMeta?.(domainId) || {}; } catch (e) { m = {}; }
      customPlugin.ensureCustomDomainDraft(domainId, m).statusMsg = msg;
    }
    const stEl = formDiv && formDiv.querySelector ? formDiv.querySelector('[data-aw-dev-status]') : null;
    if (stEl) stEl.textContent = msg;
  }

  const sharedDeps = {
    getUI,
    getHost,
    getOpts,
    getCtx,
    getAuthoringMeta,
    isDevEditionAvailable,
    syncSavedEntryToCodex,
    setActiveStatus,
    triggerRender
  };

  const covenantHelper = createStudioCovenantHelper(sharedDeps);
  weatherPlugin = createWeatherStudioPlugin(sharedDeps);
  creaturePlugin = createCreatureStudioPlugin(sharedDeps);
  phenologyPlugin = createPhenologyStudioPlugin(sharedDeps);
  customPlugin = createManifestAndCustomPlugin(sharedDeps);

  const builtinPlugins = {
    weather: weatherPlugin,
    creature: creaturePlugin,
    phenology: phenologyPlugin
  };

  function listCatalogEntriesForDomain(domainId) {
    const opts = getOpts();
    const domains = opts.api && opts.api.domains;
    if (domainId === 'weather') {
      const cat = (domains && domains.getCatalog && domains.getCatalog('weather'))
        || (typeof opts.getCatalog === 'function' ? opts.getCatalog() : null);
      return (cat && (cat.enabled || cat.all)) || [];
    }
    if (domainId === 'creature') {
      const ev = domains && domains.getEvaluatedState && domains.getEvaluatedState('creature');
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('creature');
      if (cat && (cat.entries || cat.all)) return cat.entries || cat.all;
      const st = typeof opts.getCreatureState === 'function' ? opts.getCreatureState() : null;
      return (st && st.entries) || [];
    }
    if (domainId === 'phenology') {
      const ev = (domains && domains.getEvaluatedState && domains.getEvaluatedState('phenology'))
        || (typeof opts.getPhenology === 'function' ? opts.getPhenology() : null);
      if (ev && Array.isArray(ev.entries) && ev.entries.length) return ev.entries;
      const cat = domains && domains.getCatalog && domains.getCatalog('phenology');
      return (cat && cat.all) || [];
    }
    if (domainId === '__manifest__') {
      const list = (domains && domains.list && domains.list()) || [];
      return list.filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_')).map(d => {
        const m = opts.api?.authoring?.getDomainMeta?.(d.id) || {};
        return { name: `${m.label || d.label || d.id} (${d.id})`, _manifest: m };
      });
    }
    if (typeof domainId === 'string' && domainId.startsWith('custom_')) {
      const cat = domains && domains.getCatalog && domains.getCatalog(domainId);
      return (cat && cat.all) || [];
    }
    return [];
  }

  function hydrateEntryIntoDomain(domainId, entry) {
    const opts = getOpts();
    if (builtinPlugins[domainId]) {
      const labels = { weather: '天象', creature: '魔物', phenology: '现象' };
      builtinPlugins[domainId].applyEntryToDraft(entry);
      builtinPlugins[domainId].ensureDraft().statusMsg = `✓ 已载入${labels[domainId]}「${entry.name}」`;
    } else if (domainId === '__manifest__' && entry._manifest) {
      const mf = customPlugin.ensureManifestDraft();
      Object.assign(mf, entry._manifest, { statusMsg: `✓ 已载入域定义「${entry._manifest.label || entry._manifest.id}」` });
    } else if (String(domainId).startsWith('custom_')) {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(domainId) || {}; } catch (e) { meta = {}; }
      customPlugin.applyEntryToCustomDraft(domainId, entry, meta);
      customPlugin.ensureCustomDomainDraft(domainId, meta).statusMsg = `✓ 已载入词条「${entry.name}」`;
    }
  }

  function openAndLoadEntry(domainId, entryOrId) {
    if (!isDevEditionAvailable()) return false;
    const UI = getUI();
    const targetDomain = domainId === 'phenomena' ? 'phenology' : String(domainId || UI.codexDomain || 'weather');
    UI.devActiveDomain = targetDomain;
    UI.codexStyleMenuOpen = false;

    const list = listCatalogEntriesForDomain(targetDomain);
    let targetEntry = null;
    if (entryOrId && typeof entryOrId === 'object') {
      const key = String(entryOrId.id || entryOrId.codexId || entryOrId.name || '');
      const matched = list.find(en =>
        en && (en === entryOrId || en.id === key || en.codexId === key || en.name === entryOrId.name)
      );
      targetEntry = matched ? Object.assign({}, matched, entryOrId) : entryOrId;
    } else if (entryOrId != null && String(entryOrId)) {
      const key = String(entryOrId);
      targetEntry = list.find(en =>
        en && (en.id === key || en.codexId === key || en.name === key || `phenology:${en.name}` === key)
      ) || null;
    }

    if (targetEntry) {
      UI._devLoadedEntryKey = String(targetEntry.id || targetEntry.codexId || targetEntry.name || '');
      hydrateEntryIntoDomain(targetDomain, targetEntry);
    }

    UI._devForceRebuildNext = true;
    const { COVENANT_CLAUSES: covClauses } = getAuthoringMeta();
    if (isPlayerEdition() && !UI.covenantSigned) {
      UI._covChecks = (covClauses || []).map(() => false);
      if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') c.pageRegistry.pushSubview('covenant');
      else UI.codexCovenantOpen = true;
    } else if (c.pageRegistry && typeof c.pageRegistry.pushSubview === 'function') {
      c.pageRegistry.pushSubview('devStudio');
    } else {
      UI.codexDevOpen = true;
    }
    triggerRender(true);
    return true;
  }

  function renderDevStudioPane(modalOrShell, maybeShell, renderOpts) {
    const shell = maybeShell || modalOrShell;
    if (!shell || !isDevEditionAvailable()) return;
    const UI = getUI();
    const host = getHost();
    const opts = getOpts();

    const rawBooks = Array.isArray(UI._devBooksCache) && UI._devBooksCache.length
      ? UI._devBooksCache
      : listAvailableWorldbooks(host);
    const books = (Array.isArray(rawBooks) ? rawBooks : []).filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));

    const customDomains = ((opts.api && opts.api.domains && opts.api.domains.list && opts.api.domains.list()) || [])
      .filter(d => d && typeof d.id === 'string' && d.id.startsWith('custom_'));

    const builtinDomains = new Set(['weather', 'creature', 'phenology', '__manifest__']);
    let activeDomain = getActiveDomain();
    if (!builtinDomains.has(activeDomain) && !customDomains.some(d => d.id === activeDomain)) {
      activeDomain = 'weather';
      UI.devActiveDomain = 'weather';
    }

    const studioShellSig = `${activeDomain}|${Boolean(UI.devImportOpen)}|${customDomains.map(d => `${d.id}:${d.label || ''}`).join(',')}|${UI.codexTheme || 'journal'}`;
    const existingFormEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-form') : null;
    const existingPreviewEl = shell.bodyDiv && shell.bodyDiv.querySelector ? shell.bodyDiv.querySelector('.aw-dev-preview') : null;
    const forceStudioRebuild = Boolean(UI._devForceRebuildNext);
    if (forceStudioRebuild) UI._devForceRebuildNext = false;
    if (!forceStudioRebuild && renderOpts && renderOpts.fromPageRender && existingFormEl && existingPreviewEl && shell.bodyDiv._awStudioShellSig === studioShellSig) {
      const envSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}`;
      if (shell.bodyDiv._awStudioEnvSig !== envSig) {
        shell.bodyDiv._awStudioEnvSig = envSig;
        if (builtinPlugins[activeDomain]) builtinPlugins[activeDomain].renderPreview(existingPreviewEl);
      }
      return;
    }

    const savedFormScroll = existingFormEl ? (Number(existingFormEl.scrollTop) || 0) : (Number(UI._devFormScrollTop) || 0);
    const savedPreviewScroll = existingPreviewEl ? (Number(existingPreviewEl.scrollTop) || 0) : (Number(UI._devPreviewScrollTop) || 0);
    const savedBodyScroll = shell.bodyDiv ? (Number(shell.bodyDiv.scrollTop) || 0) : 0;

    shell.bodyDiv._awStudioShellSig = studioShellSig;
    shell.bodyDiv._awStudioEnvSig = `${UI.snapshot?.seed || ''}|${UI.snapshot?.location?.raw || ''}|${UI.snapshot?.time?.totalSlots || ''}`;
    shell.bodyDiv.setAttribute('class', 'aw-dev-shell');
    shell.bodyDiv.setAttribute('data-aw-codex-body', '1');
    shell.bodyDiv.innerHTML = '';

    const doc = UI.doc || (shell.bodyDiv && shell.bodyDiv.ownerDocument);
    const topbarDiv = doc.createElement('div');
    topbarDiv.setAttribute('class', 'aw-dev-topbar');

    const loadEntries = listCatalogEntriesForDomain(activeDomain);
    const activeDraftName = builtinPlugins[activeDomain]
      ? (builtinPlugins[activeDomain].ensureDraft().name || '')
      : (UI.devCustomForms && UI.devCustomForms[activeDomain] && UI.devCustomForms[activeDomain].name) || '';
    const loadOptsHtml = '<option value="">从现有图鉴词条载入回填 ▾</option>' +
      loadEntries.map((en, idx) => {
        const isSel = Boolean(
          (activeDraftName && en.name === activeDraftName) ||
          (UI._devLoadedEntryKey && (en.id === UI._devLoadedEntryKey || en.codexId === UI._devLoadedEntryKey || en.name === UI._devLoadedEntryKey))
        );
        return `<option value="${idx}"${isSel ? ' selected' : ''}>${esc(en.name || en.id || `#${idx}`)}</option>`;
      }).join('');

    const customTabsHtml = customDomains.map(d => {
      let meta = {};
      try { meta = opts.api?.authoring?.getDomainMeta?.(d.id) || {}; } catch (e) { meta = {}; }
      return `<button type="button" class="aw-chip ${activeDomain === d.id ? 'aw-chip--on' : ''}" data-aw-dev-domain="${esc(d.id)}">${esc(meta.tabIcon || '🧩')} ${esc(meta.label || d.label || d.id)}二创</button>`;
    }).join('');

    topbarDiv.innerHTML = `
      <div class="aw-dev-domain-tabs">
        <button type="button" class="aw-chip ${activeDomain === 'weather' ? 'aw-chip--on' : ''}" data-aw-dev-domain="weather">☀ 天象二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'creature' ? 'aw-chip--on' : ''}" data-aw-dev-domain="creature">🐾 魔物二创</button>
        <button type="button" class="aw-chip ${activeDomain === 'phenology' ? 'aw-chip--on' : ''}" data-aw-dev-domain="phenology">🌾 现象二创</button>
        ${customTabsHtml}
        <button type="button" class="aw-chip ${activeDomain === '__manifest__' ? 'aw-chip--on' : ''}" data-aw-dev-domain="__manifest__">＋ 新建/管理图鉴域</button>
      </div>
      <div class="aw-dev-json-bar">
        <select class="aw-dev-sel aw-dev-load-sel" data-aw-dev-load-entry="1">${loadOptsHtml}</select>
        <button type="button" class="aw-btn aw-btn--mini" data-aw-dev-export-json="1">📤 一键导出标准世界书 .json</button>
        <button type="button" class="aw-btn aw-btn--mini ${UI.devImportOpen ? 'aw-btn--active' : ''}" data-aw-dev-import-toggle="1">📥 导入世界书 JSON 回填</button>
      </div>
      ${UI.devImportOpen ? `<div class="aw-dev-import-panel">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <input type="file" accept=".json" data-aw-dev-import-file="1" style="font-size:10.5px">
          <button type="button" class="aw-btn aw-btn--active aw-btn--mini" data-aw-dev-import-apply="1">解析并回填表单</button>
        </div>
        <textarea class="aw-dev-ta" data-aw-dev-import-text="1" placeholder="粘贴标准 SillyTavern 世界书 JSON 或单条内容...">${esc(UI.devImportText || '')}</textarea>
      </div>` : ''}
    `;

    const wrapDiv = doc.createElement('div');
    wrapDiv.setAttribute('class', 'aw-dev-wrap');
    const formDiv = doc.createElement('div');
    formDiv.setAttribute('class', 'aw-dev-form');
    const previewDiv = doc.createElement('div');
    previewDiv.setAttribute('class', 'aw-dev-preview');

    wrapDiv.appendChild(formDiv);
    wrapDiv.appendChild(previewDiv);
    shell.bodyDiv.appendChild(topbarDiv);
    shell.bodyDiv.appendChild(wrapDiv);

    const restoreStudioScroll = () => {
      if (savedFormScroll > 0) formDiv.scrollTop = savedFormScroll;
      if (savedPreviewScroll > 0) previewDiv.scrollTop = savedPreviewScroll;
      if (savedBodyScroll > 0) shell.bodyDiv.scrollTop = savedBodyScroll;
    };
    formDiv.addEventListener('scroll', () => { UI._devFormScrollTop = formDiv.scrollTop; }, { passive: true });
    previewDiv.addEventListener('scroll', () => { UI._devPreviewScrollTop = previewDiv.scrollTop; }, { passive: true });

    ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'keyup'].forEach(evt => {
      topbarDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
      formDiv.addEventListener(evt, ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    });

    const rebuildStudio = () => renderDevStudioPane(modalOrShell, maybeShell);

    topbarDiv.querySelectorAll('[data-aw-dev-domain]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const nextDomain = btn.getAttribute('data-aw-dev-domain');
        if (nextDomain) {
          UI.devActiveDomain = nextDomain;
          rebuildStudio();
        }
      };
    });

    const loadSel = topbarDiv.querySelector('[data-aw-dev-load-entry="1"]');
    if (loadSel) {
      loadSel.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const idx = Number(loadSel.value);
        if (!Number.isFinite(idx) || idx < 0 || idx >= loadEntries.length) return;
        hydrateEntryIntoDomain(activeDomain, loadEntries[idx]);
        rebuildStudio();
      };
    }

    const exportBtn = topbarDiv.querySelector('[data-aw-dev-export-json="1"]');
    if (exportBtn) {
      exportBtn.onclick = ev => {
        ev.stopPropagation();
        if (!opts.api?.authoring?.exportWorldbook) {
          setActiveStatus(formDiv, activeDomain, '当前环境缺少 exportWorldbook 接口');
          return;
        }
        try {
          let spec;
          if (builtinPlugins[activeDomain]) {
            spec = builtinPlugins[activeDomain].buildExportSpec();
          } else if (activeDomain === '__manifest__') {
            const clean = customPlugin.buildCleanManifest(customPlugin.ensureManifestDraft());
            spec = { domain: 'weather', entries: [], manifest: clean, fileName: clean.id || 'astaria-domain-manifest' };
          } else {
            let meta = null;
            try { meta = opts.api.authoring.getDomainMeta(activeDomain); } catch (e) { meta = null; }
            const xf = customPlugin.ensureCustomDomainDraft(activeDomain, meta);
            spec = { domain: activeDomain, entries: [customPlugin.buildCustomDomainPayload(activeDomain, xf, meta, true)], manifest: meta, fileName: xf.name || activeDomain };
          }
          const wbObj = opts.api.authoring.exportWorldbook(spec.domain, spec.entries, spec.manifest);
          const jsonStr = JSON.stringify(wbObj, null, 2);
          UI.devLastExportedJson = jsonStr;
          triggerStudioJsonDownload(UI, host, String(spec.fileName).replace(/[\\/:*?"<>|]/g, '_'), jsonStr);
          setActiveStatus(formDiv, activeDomain, '✓ 已导出标准世界书 JSON');
          rebuildStudio();
        } catch (e) {
          setActiveStatus(formDiv, activeDomain, `导出失败：${(e && e.message) || e}`);
        }
      };
    }

    const importToggle = topbarDiv.querySelector('[data-aw-dev-import-toggle="1"]');
    if (importToggle) {
      importToggle.onclick = ev => {
        ev.stopPropagation();
        UI.devImportOpen = !UI.devImportOpen;
        rebuildStudio();
      };
    }

    const importTa = topbarDiv.querySelector('[data-aw-dev-import-text="1"]');
    if (importTa) {
      importTa.oninput = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        UI.devImportText = importTa.value || '';
      };
    }

    const importFile = topbarDiv.querySelector('[data-aw-dev-import-file="1"]');
    if (importFile) {
      importFile.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const file = importFile.files && importFile.files[0];
        if (!file || typeof FileReader === 'undefined') return;
        const reader = new FileReader();
        reader.onload = () => {
          UI.devImportText = String(reader.result || '');
          if (importTa) importTa.value = UI.devImportText;
        };
        reader.readAsText(file);
      };
    }

    const importApply = topbarDiv.querySelector('[data-aw-dev-import-apply="1"]');
    if (importApply) {
      importApply.onclick = ev => {
        ev.stopPropagation();
        const rawJson = String((importTa && importTa.value) || UI.devImportText || '').trim();
        if (!rawJson) {
          setActiveStatus(formDiv, activeDomain, '请先粘贴或选择标准世界书 JSON');
          return;
        }
        if (!opts.api?.authoring?.importWorldbook) {
          setActiveStatus(formDiv, activeDomain, '当前环境缺少 importWorldbook 接口');
          return;
        }
        try {
          const importDomain = activeDomain === '__manifest__' ? 'weather' : activeDomain;
          const imported = opts.api.authoring.importWorldbook(importDomain, rawJson);
          const statusParts = [];
          if (imported && imported.manifest) {
            Object.assign(customPlugin.ensureManifestDraft(), imported.manifest);
            statusParts.push(`域定义「${imported.manifest.label || imported.manifest.id}」`);
          }
          if (imported && Array.isArray(imported.entries) && imported.entries.length > 0) {
            const first = imported.entries[0];
            hydrateEntryIntoDomain(activeDomain, first);
            statusParts.push(`词条「${first.name || first.comment || '未命名'}」`);
          }
          setActiveStatus(
            formDiv,
            activeDomain,
            statusParts.length ? `✓ 已反向导入并回填${statusParts.join('与')}` : '未在 JSON 中找到可导入的条目或域定义'
          );
          rebuildStudio();
        } catch (e) {
          setActiveStatus(formDiv, activeDomain, `JSON 解析失败：${(e && e.message) || e}`);
        }
      };
    }

    const syncBooksAsync = targetForm => {
      restoreStudioScroll();
      if (!opts.api?.authoring?.listWritableBooks) return;
      Promise.resolve(opts.api.authoring.listWritableBooks()).then(rawNextBooks => {
        if (!Array.isArray(rawNextBooks)) return;
        const nextBooks = rawNextBooks.filter(b => typeof b === 'string' && b && !b.includes('[object Promise]'));
        if (books.join('\n') === nextBooks.join('\n')) return;
        UI._devBooksCache = nextBooks.slice();
        if (targetForm && !targetForm.targetBook && nextBooks.length) targetForm.targetBook = nextBooks[0];
        const sel = formDiv.querySelector('[data-aw-dev-sel="targetBook"]');
        if (sel && (!doc || doc.activeElement !== sel)) {
          const curVal = sel.value || (targetForm && targetForm.targetBook) || '';
          sel.innerHTML = nextBooks.length
            ? nextBooks.map(b => `<option value="${esc(b)}" ${curVal === b ? 'selected' : ''}>${esc(b)}</option>`).join('')
            : '<option value="">(暂未发现已有世界书，可切到新建)</option>';
        }
      }).catch(() => {});
    };

    const paneCtx = { formDiv, previewDiv, books, syncBooksAsync, rebuildStudio };
    if (builtinPlugins[activeDomain]) {
      builtinPlugins[activeDomain].mountPane(paneCtx);
    } else if (activeDomain === '__manifest__') {
      customPlugin.mountManifestPane(paneCtx);
    } else {
      customPlugin.mountCustomDomainPane(activeDomain, paneCtx);
    }
  }

  return {
    isDevEditionAvailable,
    isPlayerEdition,
    ensureDevDraft: weatherPlugin.ensureDraft,
    applyEntryToDevDraft: weatherPlugin.applyEntryToDraft,
    applyEntryToCreatureDraft: creaturePlugin.applyEntryToDraft,
    applyEntryToPhenologyDraft: phenologyPlugin.applyEntryToDraft,
    applyEntryToCustomDraft: customPlugin.applyEntryToCustomDraft,
    openAndLoadEntry,
    renderDevPreviewOnly: weatherPlugin.renderPreview,
    playCurtainReveal: covenantHelper.playCurtainReveal,
    renderDevStudioPane,
    renderCovenantSubview: covenantHelper.renderCovenantSubview
  };
}

module.exports = {
  createDevStudioController
};
