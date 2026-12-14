const { renderWeatherIcon, renderUiIcon, getStickerSvgDataUrl, UI_ICON_PATHS, SVG_PATHS } = require('../../icons');
const { esc, escStamp, decodeStamp } = require('../host/domUtils');
const { Z_LAYER } = require('../host/docBridge');
const {
  MB_RULINGS,
  MB_TIER_LABELS,
  MB_FONTS,
  MB_TEXTURES,
  MB_TEXT_COLORS,
  MB_STICKER_PACKS,
  MB_STICKER_LABEL_TO_ICON,
  sanitizeFilename
} = require('./memoBookPresetsUnit');

function createMemoBookViewHelpers(deps) {
  const {
    MB,
    mb,
    host,
    opts,
    getIconMode,
    getGlobalStyleObj,
    buildPageInlineStyle,
    estimateShareTextStats,
    bindTrackedPointerDrag,
    buildStickerObject,
    setPanelDragGhost,
    renderBook
  } = deps;

  function renderStickersForTarget(stickers, targetKey, favMapOpt) {
    const list = (stickers || []).filter(s => s && s.target === targetKey)
      .slice()
      .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10)); if (!list.length) return ''; const favMap = favMapOpt || {}; let selCtrlHtml = ''; const itemsHtml = list.map(s => {
      const isSel = MB.selectedStickerId === s.id; const resolvedSrc = s.src || (s.favId && favMap[s.favId]) || ''; const isImg = s.kind === 'image' && Boolean(resolvedSrc); const isText = s.kind === 'text'; const hasBoxW = isFinite(Number(s.boxW)) && Number(s.boxW) > 0; const hasBoxH = isFinite(Number(s.boxH)) && Number(s.boxH) > 0; const baseZ = isFinite(Number(s.zIndex)) ? Number(s.zIndex) : 10; let dimStyle = ''; if (isImg) {
        dimStyle = `width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : ''}`;
      } else {
        const wCss = hasBoxW ? `width:${s.boxW}px;` : 'max-width:440px;'; const hCss = hasBoxH ? `min-height:${s.boxH}px;` : ''; dimStyle = `${wCss}${hCss}font-size:${s.size}px;${s.color ? `color:${esc(s.color)};` : ''}`;
      }
      const posTrans = `left:${s.xPct}%;top:${s.yPct}%;${dimStyle}transform:translate(-50%,-50%) rotate(${s.rot}deg);`;
      // Keep the sticker content strictly at its true user zIndex (never pull selected content above foreground layers!)
      const styleStr = `${posTrans}z-index:${baseZ};`; const stkIconKey = (!isImg && !isText)
        ? (s.iconKey || MB_STICKER_LABEL_TO_ICON[s.label] || ((UI_ICON_PATHS[s.emoji] || SVG_PATHS[s.emoji]) ? s.emoji : ''))
        : ''; const stkRenderHtml = stkIconKey
        ? renderUiIcon(stkIconKey, Number(s.size) || 28, { color: s.color || 'currentColor' })
        : esc(s.emoji); const bodyHtml = isImg
        ? `<img class="aw-mb-stk-img" src="${esc(resolvedSrc)}" alt="${esc(s.label || '贴图')}" draggable="false">`
        : (isText ? `<span class="aw-mb-stk-txt">${esc(s.emoji)}</span>` : `<span class="aw-mb-stk-svg" data-aw-mb-svg-key="${esc(stkIconKey)}">${stkRenderHtml}</span>`); if (isSel) {
        const colorBtns = (isText || Boolean(stkIconKey))
          ? MB_TEXT_COLORS.map(c => `<button type="button" class="aw-mb-colordot${s.color === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-stkrecolor="${esc(s.id)}:${c.id}" title="直接换色：${c.label}"></button>`).join('') +
            `<input type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(String(s.color || '')) ? s.color : '#2d2013')}" data-aw-mb-stkcolpick="${esc(s.id)}" title="自选任意颜色" style="width:18px;height:16px;padding:0;border:none;background:transparent;cursor:pointer">`
          : ''; const stepVal = isImg ? 12 : 2; const resetBtn = (hasBoxW || hasBoxH)
          ? `<button type="button" data-aw-mb-stkreset="${esc(s.id)}" title="还原默认自适应宽高">↺</button>`
          : ''; const layerBtns = `<button type="button" data-aw-mb-stklayerbtn="${esc(s.id)}:top" title="置顶到最上层">顶</button><button type="button" data-aw-mb-stklayerbtn="${esc(s.id)}:up" title="上移一层">▲</button><button type="button" data-aw-mb-stklayerbtn="${esc(s.id)}:down" title="下移一层">▼</button><button type="button" data-aw-mb-stklayerbtn="${esc(s.id)}:bottom" title="置底到最下层">底</button>`; const selBar = `<span class="aw-mb-stk-bar" data-aw-mb-stkbar="1">${colorBtns}<button type="button" data-aw-mb-stkfs="${esc(s.id)}:-${stepVal}" title="缩小字号/尺寸">${isImg ? '小-' : 'A-'}</button><input type="number" class="aw-mb-stk-fsinp" min="${isImg ? 24 : 8}" max="${isImg ? 520 : 160}" value="${s.size}" data-aw-mb-stkfsinp="${esc(s.id)}" title="直接输入数字修改字号/大小"><button type="button" data-aw-mb-stkfs="${esc(s.id)}:${stepVal}" title="放大字号/尺寸">${isImg ? '大+' : 'A+'}</button>${layerBtns}${resetBtn}</span>`; const handles = `<span class="aw-mb-stk-rot-stem"></span><span class="aw-mb-stk-rot-knob" data-aw-mb-stkrot="${esc(s.id)}" title="按住围绕中心自由旋转（支持倒转）"></span><button type="button" class="aw-mb-stk-del-x" data-aw-mb-stkdel="${esc(s.id)}" title="撕下贴纸">✕</button><span class="aw-mb-stk-resize-grip" data-aw-mb-stksize="${esc(s.id)}" title="按住单角自由拉宽、拉高与缩放">↘</span>`; const mirrorHtml = isImg
          ? `<span class="aw-mb-stk-mirror"><span style="display:block;width:${s.size}px;${hasBoxH ? `height:${s.boxH}px;` : `height:${s.size}px;`}"></span></span>`
          : `<span class="aw-mb-stk-mirror">${isText ? esc(s.emoji) : stkRenderHtml}</span>`; selCtrlHtml = `<span class="aw-mb-stk-ctrlwrap" data-aw-mb-ctrlfor="${esc(s.id)}" style="${posTrans}z-index:9500;">${handles}${mirrorHtml}${selBar}</span>`;
      }
      const cls = `aw-mb-sticker${isText ? ' aw-mb-sticker--text' : ''}${isSel ? ' aw-mb-sticker--sel' : ''}`; return `<span class="${cls}" data-aw-mb-stkid="${esc(s.id)}" style="${styleStr}" title="拖拽移动 · 点选后可调图层/旋转/大小">${bodyHtml}</span>`;
    }).join(''); return `<div class="aw-mb-sticker-layer" data-aw-mb-stklayer="${esc(targetKey)}">` + itemsHtml + selCtrlHtml + '</div>';
  }
  function renderStyleStepper(key, label, value, width, title = value) {
    const arrow = (direction, glyph, verb) => `<button type="button" data-aw-mb-style-step="${key}:${direction}" aria-label="${verb}${label}" title="${verb}${label}">${glyph}</button>`;
    return `<span class="aw-mb-style-stepper" data-aw-mb-stepper="${key}" role="group" aria-label="${label}" style="--aw-mb-style-value-width:${width}">
      ${arrow(-1, '‹', '上一项')}
      <span class="aw-mb-style-value" title="${esc(title)}">${esc(value)}</span>
      ${arrow(1, '›', '下一项')}
    </span>`;
  }
  function renderFloatingPanelHtml(curPhenom, spreadIdx, maxSpread, favList, scopeCtx, importOpen) {
    if (!MB.panelOpen) return ''; const sc = scopeCtx || { activeSide: 'global', targetKey: '__global__', targetLabel: '全本通用', leftLabel: '左页', rightLabel: '右页', style: getGlobalStyleObj() }; const st = sc.style || getGlobalStyleObj(); let tabBody = ''; if (MB.drawerTab === 'style') {
      const scopeLabel = { left: '左页', right: '右页', global: '全本' }[sc.activeSide]; const fontLabel = st.customFontName || MB_FONTS[st.fontId].label; const customFontUrl = st.customFontSrc || st.customFontName || ''; const bgModeChips = st.customBgSrc ? [
        { id: 'veil', label: '淡雅垫底' },
        { id: 'clear', label: '轻纱透图' },
        { id: 'tile', label: '平铺纸纹' }
      ].map(m =>
        `<button type="button" class="aw-mb-chip${st.customBgMode === m.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-bgmode="${m.id}">${m.label}</button>`
      ).join('') : '';
      tabBody = `<div class="aw-mb-style-row" data-aw-mb-style-row="1">
          ${renderStyleStepper('scope', '生效范围', scopeLabel, '24px', sc.targetLabel)}
          ${renderStyleStepper('font', '字体', fontLabel, '48px')}
          ${renderStyleStepper('size', '字号', `${st.fontSize}px`, '28px')}
          ${renderStyleStepper('ruling', '纸页格式', MB_RULINGS[st.rulingId].label, '48px')}
          ${renderStyleStepper('texture', '纸纹配色', MB_TEXTURES[st.textureId].label, '58px')}
          <button type="button" class="aw-mb-chip" data-aw-mb-act="toggle-style-import" aria-controls="__aw_mb_style_import__" aria-expanded="${Boolean(importOpen)}">导入 ${importOpen ? '▴' : '▾'}</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="style-apply-all" title="将此刻选定样式一键应用到全本所有纸页">同步全本</button>
          ${(sc.targetKey !== '__global__' && st.hasCustom) ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="style-reset-page" title="清除本页独立样式，恢复跟随全本默认">重置本页</button>' : ''}
        </div>
        <div class="aw-mb-style-import" id="__aw_mb_style_import__" data-aw-mb-style-import="1"${importOpen ? '' : ' hidden'}>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cfont-inp="1" aria-label="字体名称或 CSS 链接" value="${esc(customFontUrl)}" placeholder="系统字体名或字体 CSS 链接…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cfont">套用字体</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cfont-file" title="导入本地 .ttf / .otf / .woff2 字体文件">上传字体</button>
            ${customFontUrl ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cfont">↺ 还原字体</button>' : ''}
          </div>
          <div class="aw-mb-drawer-row">
            <input type="text" class="aw-mb-custom-emoji" data-aw-mb-cbg-inp="1" aria-label="底图或纸纹链接" value="${esc(st.customBgSrc && !st.customBgSrc.startsWith('data:') ? st.customBgSrc : '')}" placeholder="底图或平铺纸纹 URL…">
            <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="apply-cbg">套用底图</button>
            <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-cbg-file">上传图片</button>
            ${bgModeChips}
            ${st.customBgSrc ? '<button type="button" class="aw-mb-chip" data-aw-mb-act="clear-cbg">✕ 清除底图</button>' : ''}
          </div>
        </div>`;
    } else if (MB.drawerTab === 'stickers') {
      const cats = Object.keys(MB_STICKER_PACKS); const favCount = (favList && favList.length) || 0; const catTabs = cats.map(k =>
        `<button type="button" class="aw-mb-chip${MB.stickerCat === k ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="${esc(k)}">${esc(MB_STICKER_PACKS[k].label)}</button>`
      ).join('') + `<button type="button" class="aw-mb-chip${MB.stickerCat === 'fav' ? ' aw-mb-chip--on' : ''}" data-aw-mb-stkcat="fav">常用表情(${favCount})</button>`; const targets = [
        { id: 'auto', label: '当前页' },
        { id: 'left', label: '左页' },
        { id: 'right', label: '右页' },
        { id: 'desk', label: '皮壳边' }
      ].map(tg =>
        `<button type="button" class="aw-mb-chip${MB.stickerTargetPref === tg.id ? ' aw-mb-chip--on' : ''}" data-aw-mb-stktgt="${tg.id}">${tg.label}</button>`
      ).join(''); let itemsHtml = ''; if (MB.stickerCat === 'fav') {
        itemsHtml = favCount
          ? favList.map(fv => `<span class="aw-mb-fav-wrap" data-aw-mb-usefav="${esc(fv.id)}" title="${esc(fv.label)}（点击或按住拖进书页）"><img class="aw-mb-fav-img" draggable="false" style="pointer-events:none" src="${esc(fv.src)}" alt="${esc(fv.label)}"><button type="button" class="aw-mb-fav-del" data-aw-mb-delfav="${esc(fv.id)}" title="从常用库移除">×</button></span>`).join('')
          : '<span style="opacity:0.72;font-size:calc(10.5px * var(--aw-font-scale, 1))">尚未收藏常用表情：点下方「上传常用表情」可跨存档永久收藏；只需贴一次请点「上传临时贴图」或直接 Ctrl+V。</span>';
      } else {
        const curCat = MB_STICKER_PACKS[MB.stickerCat] || MB_STICKER_PACKS.wiki; itemsHtml = curCat.items.map(it =>
          `<button type="button" class="aw-mb-stk-btn" data-aw-mb-addstk="${esc(it.emoji)}:${esc(it.label)}" title="${esc(it.label)}（点击贴上或直接按住拖到书页）">${it.iconKey ? renderUiIcon(it.iconKey, 18) : renderWeatherIcon(it.iconKey || 'magic', 'svg', 18)}</button>`
        ).join('');
      }
      const colorDots = MB_TEXT_COLORS.map(c =>
        `<button type="button" class="aw-mb-colordot${MB.customTextColor === c.id ? ' aw-mb-colordot--on' : ''}" style="background:${c.id}" data-aw-mb-txtcol="${c.id}" title="手写便签字色：${c.label}"></button>`
      ).join('');
      tabBody = `<div class="aw-mb-drawer-row" style="justify-content:space-between">
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap">${catTabs}</span>
          <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap"><span style="opacity:0.75">贴至：</span>${targets}</span>
        </div>
        <div class="aw-mb-drawer-row">${itemsHtml}</div>
        <div class="aw-mb-drawer-row">
          <input type="text" class="aw-mb-custom-emoji" data-aw-mb-customemoji="1" placeholder="写短句/颜文字，或 Ctrl+V 临时贴图/贴图网址…">
          <span style="display:inline-flex;align-items:center;gap:4px">${colorDots}</span>
          <button type="button" class="aw-mb-chip aw-mb-chip--on" data-aw-mb-act="add-custom-emoji">＋ 贴上</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-temp-img" title="从手机相册或电脑选取图片作为一次性临时贴图贴到当前页（不加入常用库）">相册/上传临时贴图</button>
          <button type="button" class="aw-mb-chip" data-aw-mb-act="pick-stk-img" title="从手机相册或电脑选取图片并永久加入「常用表情」库，跨存档全局可用">相册/上传常用表情</button>
        </div>
        <div style="font-size:calc(10px * var(--aw-font-scale, 1));opacity:0.74;line-height:1.4">提示：手机端可直接在弹出面板点选「图库/相册」选图；点选或上传后自动贴在空白书页区，按住贴纸或拖曳入页时工具栏会半透明让路。</div>`;
    }
    return `<div class="aw-mb-float-panel${MB.drawerTab === 'style' && !MB.archiveMode ? ' aw-mb-float-panel--style' : ''}" data-aw-mb-panel="1">
      <div class="aw-mb-drawer-row" style="justify-content:space-between">
        <span style="font-weight:700;color:#fde6ba">✦ 手账随身工具 · 第 ${spreadIdx + 1}/${maxSpread + 1} 跨页</span>
        <span style="display:inline-flex;gap:5px;flex-wrap:wrap">
          ${curPhenom ? `<button type="button" class="aw-mb-top-btn" data-aw-mb-act="add-cur">＋ 记「${esc(curPhenom)}」</button>` : ''}
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'stickers' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-stickers">贴纸/插图</button>
          <button type="button" class="aw-mb-top-btn ${MB.drawerTab === 'style' && !MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="tab-style">Aa 字体/纸纹</button>
          <button type="button" class="aw-mb-top-btn ${MB.archiveMode ? 'aw-mb-top-btn--on' : ''}" data-aw-mb-act="toggle-archive">提取/同步</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="go-index">扉页</button>
          <button type="button" class="aw-mb-top-btn" data-aw-mb-act="tuck-panel">收起 ▴</button>
        </span>
      </div>
      ${MB.archiveMode ? '' : tabBody}
    </div>`;
  }
  function renderArchiveSpreadHtml(memo) {
    const saveLbl = typeof opts.getSaveLabel === 'function' ? opts.getSaveLabel() : '阿斯塔利亚存档'; const defaultFname = `${sanitizeFilename(saveLbl)}的天象日记.txt`; const exportedText = mb.exportMemoDiaryText(memo, saveLbl, { host, includeImages: MB.exportIncludeImages }); const syncVal = MB.importSyncChoice === null ? Boolean(memo.syncCodex) : Boolean(MB.importSyncChoice); const vaults = mb.listMemoVaultSnapshots().slice(0, 4); const vaultRows = vaults.map((v, idx) => {
      const dt = v.updatedAt ? new Date(v.updatedAt).toISOString().slice(5, 16).replace('T', ' ') : '';
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;font-size:calc(10px * var(--aw-font-scale, 1))">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">▪ ${esc(v.saveLabel)}（${v.noteCount}篇/${v.stickerCount}贴 · ${dt}）</span>
        <button type="button" class="aw-mb-action-link" data-aw-mb-vault="${idx}">一键捞回</button>
      </div>`;
    }).join('');
    const leftHtml = `<div class="aw-mb-page aw-mb-page--left">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 提取本存档《天象日记》</span>
        <span class="aw-mb-pill">${memo.order.length} 页 · ${(memo.stickers || []).length} 贴纸</span>
      </div>
      <div style="margin-top:6px;display:flex;align-items:center;gap:6px;font-size:calc(10.5px * var(--aw-font-scale, 1))">
        <span style="opacity:0.75;flex-shrink:0">文件名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-fname="1" value="${esc(defaultFname)}">
      </div>
      <label style="margin-top:5px;display:inline-flex;align-items:center;gap:5px;font-size:calc(10px * var(--aw-font-scale, 1));opacity:0.84;cursor:pointer">
        <input type="checkbox" ${MB.exportIncludeImages ? 'checked' : ''} data-aw-mb-expimg="1">
        <span>内嵌表情包图片编码（跨设备备份时勾选；同机换档可不勾，文本干净无乱码）</span>
      </label>
      <textarea class="aw-mb-arch-box" readonly data-aw-mb-exp="1">${esc(exportedText)}</textarea>
      <div style="margin-top:7px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="dl-txt">导出日记文档 (.txt)</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="copy-txt">复制全文</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="go-index">‹ 返回手札</button>
      </div>
      ${MB.archiveMsg ? `<div style="margin-top:4px;font-size:calc(10.5px * var(--aw-font-scale, 1));color:var(--aw-mb-accent,#8f652c)">${esc(MB.archiveMsg)}</div>` : ''}
    </div>`;
    const rightHtml = `<div class="aw-mb-page aw-mb-page--right">
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">✦ 跨存档同步导入 / 防炸档保险箱</span>
        <span class="aw-mb-pill">自动归入分区</span>
      </div>
      <div style="margin-top:5px;display:flex;align-items:center;gap:6px;font-size:calc(10.5px * var(--aw-font-scale, 1))">
        <span style="opacity:0.78;flex-shrink:0">导入分区名：</span>
        <input type="text" class="aw-mb-fname" data-aw-mb-impgrp="1" value="${esc(MB.importGroupDraft)}" placeholder="自动读取档案名，例如《我的吟游诗人的旅程》">
      </div>
      <div class="aw-mb-sync-box">
        <div style="font-weight:700;margin-bottom:2px">✦ 导入后，如何判定大图鉴收录状态？</div>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer">
          <input type="radio" name="aw_mb_imp_sync" value="keep" ${!syncVal ? 'checked' : ''} data-aw-mb-impsync="false">
          <span><b>保持新旅程神秘感（??? 未收录）</b>：仅留在手札回味</span>
        </label>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer;margin-top:2px">
          <input type="radio" name="aw_mb_imp_sync" value="sync" ${syncVal ? 'checked' : ''} data-aw-mb-impsync="true">
          <span><b>同步点亮图鉴（判定已收录）</b>：直接点亮手札条目</span>
        </label>
      </div>
      <textarea class="aw-mb-arch-box" data-aw-mb-imp="1" placeholder="粘贴此前导出的天象日记全文（支持 .txt / .md / .json，或在下方选择文件）…"></textarea>
      <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button type="button" class="aw-mb-btn-solid" data-aw-mb-act="run-import">✦ 合并同步至当前手札</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-act="pick-file">选择文件导入</button>
      </div>
      ${vaultRows ? `<div class="aw-mb-sync-box" style="margin-top:6px"><div style="font-weight:700">✦ 本机防炸档保险箱（旧档炸了也能直接捞回）：</div>${vaultRows}</div>` : ''}
    </div>`; return leftHtml + rightHtml;
  }
  function renderIndexItemRow(it, iconMode) {
    const hasNote = Boolean(String(it.note || '').trim()); const crossTag = it.crossSave ? '<span style="font-size:calc(9.5px * var(--aw-font-scale, 1));opacity:0.72;margin-left:4px">[跨档]</span>' : '';
    return `<div class="aw-mb-index-item" data-aw-mb-row="${esc(it.name)}">
      <button type="button" style="flex:1;min-width:0;display:inline-flex;align-items:center;gap:5px;background:transparent;border:none;padding:0;color:inherit;font-family:inherit;font-size:inherit;cursor:pointer;text-align:left;overflow:hidden" data-aw-mb-jump="${esc(it.name)}">
        ${renderWeatherIcon(it.iconKey, iconMode, 13)}
        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.name)}</b>${crossTag}
      </button>
      <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        <span style="font-size:calc(10px * var(--aw-font-scale, 1));opacity:0.72">${hasNote ? '✎ 已题' : '· 留白'}</span>
        <button type="button" class="aw-mb-pin-mini${it.pinned ? ' aw-mb-pin-mini--on' : ''}" data-aw-mb-pin="${esc(it.name)}" title="${it.pinned ? '取消置顶' : '置顶此条记忆'}">${it.pinned ? '✦' : '☆'}</button>
      </span>
    </div>`;
  }
  function renderPageHtml(page, side, pageNum, optsPage) {
    const iconMode = getIconMode(); const isLeft = side === 'left'; const canPrev = optsPage.spreadIdx > 0; const canNext = optsPage.spreadIdx < optsPage.maxSpread; const smHidden = optsPage.isMobileActive ? '' : ' aw-mb-page--hidden-sm'; const stickers = optsPage.stickers || []; if (!page) {
      const blankKey = `__blank_${side}__`; const blankMeta = buildPageInlineStyle(blankKey);
      return `<div class="aw-mb-page aw-mb-page--${side} ${blankMeta.texCls}${smHidden}" style="${esc(blankMeta.styleAttr)}" data-aw-mb-drop="${blankKey}">
        ${renderStickersForTarget(stickers, blankKey, optsPage.favMap)}
        <div class="aw-mb-page-head"><span class="aw-mb-page-title" style="opacity:0.58">✦ 留白日记页</span></div>
        <div style="flex:1;display:flex;align-items:center;justify-content:center;text-align:center;opacity:0.55;font-size:calc(11.5px * var(--aw-font-scale, 1));padding:18px;line-height:1.9">
          故事的书页仍敞开着，<br>下一次遇见新天象或导入过往记忆时，<br>这一页会为你写满回忆。
        </div>
        ${!isLeft ? '<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev aw-mb-only-sm" data-aw-mb-nav="prev">‹ 上一页</button>' : ''}
        ${!isLeft ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>` : ''}
        <span class="aw-mb-pagenum">P.${pageNum}</span>
      </div>`;
    }
    if (page.kind === 'index') {
      const idxMeta = buildPageInlineStyle('__index__'); const groups = (page.memo && page.memo.groups) || {}; const entries = page.indexEntries || []; const pinnedList = entries.filter(e => e.pinned); const localList = entries.filter(e => !e.groupId || !groups[e.groupId]); const groupedMap = {}; entries.forEach(e => {
        if (e.groupId && groups[e.groupId]) {
          if (!groupedMap[e.groupId]) groupedMap[e.groupId] = []; groupedMap[e.groupId].push(e);
        }
      }); const sections = []; if (pinnedList.length) {
        sections.push(`<div class="aw-mb-group-hdr"><span>✦ 置顶珍藏 (${pinnedList.length})</span></div>`); sections.push(pinnedList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      if (localList.length) {
        if (pinnedList.length || Object.keys(groupedMap).length) {
          sections.push(`<div class="aw-mb-group-hdr"><span>本档见闻 (${localList.length})</span></div>`);
        }
        sections.push(localList.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }
      Object.keys(groupedMap).forEach(gid => {
        const grp = groups[gid]; const items = groupedMap[gid]; if (MB.editingGroupId === gid) {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>分组</span>
            <input type="text" class="aw-mb-group-rename-inp" data-aw-mb-grpnameinp="${esc(gid)}" value="${esc(grp.name)}">
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpsave="${esc(gid)}">保存</button>
          </div>`);
        } else {
          sections.push(`<div class="aw-mb-group-hdr">
            <span>分组 ${esc(grp.name)} (${items.length})</span>
            <button type="button" class="aw-mb-action-link" data-aw-mb-grpedit="${esc(gid)}" title="自定义分区名称">✎ 改名</button>
          </div>`);
        }
        sections.push(items.map(it => renderIndexItemRow(it, iconMode)).join(''));
      }); const rowsHtml = sections.join('') || '<div style="opacity:0.6;font-size:calc(11px * var(--aw-font-scale, 1));padding:12px">尚无记录。剧情遇见天象会自动生成专属页，也可以点右上角「工具」新增天象页或同步旧存档～</div>'; const syncOn = Boolean(page.memo && page.memo.syncCodex); const anyShare = optsPage.activeShare && optsPage.activeShare.active ? optsPage.activeShare : null; const inboxList = Array.isArray(page.memo && page.memo.inbox) ? page.memo.inbox : []; const inboxHtml = (MB.inboxOpen)
        ? `<div class="aw-mb-inbox-drawer" data-aw-mb-inboxdrawer="1">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700">
              <span>重复触发纸页收容筐（图鉴已有条目不直接发页）</span>
              ${inboxList.length ? '<button type="button" class="aw-mb-action-link" data-aw-mb-act="clear-inbox" title="一键销毁所有囤积空白纸页">清空纸库</button>' : ''}
            </div>
            ${inboxList.length
              ? inboxList.map(ib => `<div class="aw-mb-inbox-item" data-aw-mb-inboxid="${esc(ib.id)}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(ib.name)}</b> <span style="opacity:0.72">(${[escStamp(ib.firstAt), esc(ib.region)].filter(Boolean).join(' · ') || '重复邂逅'})</span></span>
                  <span style="display:inline-flex;gap:5px;flex-shrink:0">
                    <button type="button" class="aw-mb-action-link" data-aw-mb-claiminbox="${esc(ib.id)}" title="取一张写进手账">取页</button>
                    <button type="button" class="aw-mb-action-link" data-aw-mb-dropinbox="${esc(ib.id)}" title="撕毁这张重复触发纸页">销毁</button>
                  </span>
                </div>`).join('')
              : '<div style="opacity:0.68;padding:3px 0">当前没有待领取的重复天象纸页。</div>'}
          </div>`
        : '';
      return `<div class="aw-mb-page aw-mb-page--left ${idxMeta.texCls}${smHidden}" style="${esc(idxMeta.styleAttr)}" data-aw-mb-drop="__index__">
        ${renderStickersForTarget(stickers, '__index__', optsPage.favMap)}
        <div class="aw-mb-page-head">
          <span class="aw-mb-page-title">✦ 扉页 · 天象回忆录</span>
          <span class="aw-mb-pill" style="color:#f5e6c8;text-shadow:0 1px 2px rgba(0,0,0,.55)">已写 ${page.totalAnnotated}/${page.totalCollected}</span>
        </div>
        <div class="aw-mb-stamp">
          <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-codex-sync" title="切换是否将手札记录同步点亮到大图鉴">
            ${syncOn ? '图鉴联动：已同步点亮' : '图鉴联动：保持未收录'}
          </button>
          <span style="display:inline-flex;align-items:center;gap:6px">
            <button type="button" class="aw-mb-action-link ${inboxList.length ? 'aw-mb-action-link--share' : ''}" data-aw-mb-act="toggle-inbox" title="查看已收录天象再次触发时收容进来的纸页，可自由取页或销毁">纸页收容(${inboxList.length})</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-act="toggle-filter">${MB.onlyAnnotated ? '查看全部' : '仅看已写'}</button>
          </span>
        </div>
        ${inboxHtml}
        ${anyShare ? `<div class="aw-mb-share-armed-bar" style="margin-top:5px" data-aw-mb-idxshare="1">
          <span>✓ 下轮递出：「${esc(anyShare.name)}」（${anyShare.mode === 'image' ? '快照+文字' : '纯文字'}）</span>
          <span style="display:inline-flex;gap:5px">
            <button type="button" class="aw-mb-action-link" data-aw-mb-jump="${esc(anyShare.name)}">查看页</button>
            <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${esc(anyShare.name)}">取消启用</button>
          </span>
        </div>` : ''}
        <div class="aw-mb-index-scroll">${rowsHtml}</div>
        ${canPrev ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev">‹ 上一页</button>` : ''}
        <button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next aw-mb-only-sm" data-aw-mb-nav="next" ${(optsPage.hasRightPage || canNext) ? '' : 'disabled'}>下一页 ›</button>
        <span class="aw-mb-pagenum">扉页</span>
      </div>`;
    }
    const pageMeta = buildPageInlineStyle(page.name); const tierLbl = MB_TIER_LABELS[page.tier] || '天象'; const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · '); const savedMark = String(page.note || '').trim() ? '✓ 已留存' : '✎ 轻点虚线记下此刻'; const activeShare = optsPage.activeShare && optsPage.activeShare.active && optsPage.activeShare.name === page.name
      ? optsPage.activeShare
      : null; const isShareMenuOpen = MB.shareMenuTerm === page.name; const isConfirmTear = MB.confirmTearTerm === page.name; const shareStats = estimateShareTextStats(page.note, page.name, stampText); const tearCtrlHtml = isConfirmTear
      ? `<span style="display:inline-flex;align-items:center;gap:4px" data-aw-mb-tearbox="${esc(page.name)}"><button type="button" class="aw-mb-action-link aw-mb-action-link--armed" data-aw-mb-tearconfirm="${esc(page.name)}">确认撕毁</button><button type="button" class="aw-mb-action-link" data-aw-mb-tearcancel="1">取消</button></span>`
      : `<button type="button" class="aw-mb-action-link" data-aw-mb-tear="${esc(page.name)}" title="从手账中撕掉并销毁这一页（不会删除大图鉴收录记录）">撕页</button>`;
    return `<div class="aw-mb-page aw-mb-page--${side} ${pageMeta.texCls}${smHidden}" style="${esc(pageMeta.styleAttr)}" data-aw-mb-drop="${esc(page.name)}">
      ${renderStickersForTarget(stickers, page.name, optsPage.favMap)}
      ${page.originTitle ? `<div class="aw-mb-page-origin" data-aw-mb-origin="${esc(page.name)}"><span>溯源 · ${esc(page.originTitle)}</span>${page.crossSave ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</div>` : ''}
      <div class="aw-mb-page-head">
        <span class="aw-mb-page-title">${renderWeatherIcon(page.iconKey, iconMode, 15)}<span>${esc(page.name)}</span>${(!page.originTitle && page.crossSave) ? '<span class="aw-mb-pill">跨档回忆</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:4px">
          <button type="button" class="aw-mb-action-link" data-aw-mb-pin="${esc(page.name)}" title="${page.pinned ? '从置顶区移出' : '置顶到扉页收藏区'}">${page.pinned ? '★ 已置顶' : '☆ 置顶'}</button>
          ${tearCtrlHtml}
          <span class="aw-mb-pill">${esc(tierLbl)}</span>
        </span>
      </div>
      <div class="aw-mb-stamp">
        <span>★ ${escStamp(stampText)}${pageMeta.st.hasCustom ? ' <span class="aw-mb-pill" title="该页拥有独立纸页/字体/底图设置">✦ 独立纸页</span>' : ''}</span>
        <span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${activeShare ? `<span class="aw-mb-pill" data-aw-mb-sharestatus="${esc(page.name)}">✓ 已启用递送(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})</span><button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${esc(page.name)}">取消启用</button>` : ''}
          <span data-aw-mb-saved="${esc(page.name)}" style="opacity:0.74">${savedMark}</span>
        </span>
      </div>
      <div class="aw-mb-tools">
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="draft:${esc(page.name)}" title="一键生成含日期、在场人物与正文摘录的日记模板">✦ 一键拾取本轮记忆</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="chars:${esc(page.name)}" title="从角色管理器导入此刻在场角色与心绪">＋ 在场人物</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="snippet:${esc(page.name)}" title="摘录当前正文里的对话或环境独白">＋ 正文独白</button>
        <button type="button" class="aw-mb-action-link" data-aw-mb-cap="stamp:${esc(page.name)}" title="在文末落款当前年份日期与地点">＋ 落款</button>
        <button type="button" class="aw-mb-action-link ${activeShare ? 'aw-mb-action-link--armed' : 'aw-mb-action-link--share'}" data-aw-mb-sharemenu="${esc(page.name)}" title="${activeShare ? '当前已启用下轮递送，点击可切换模式或取消启用' : '将这一页手账在下一轮对话递给正文角色看'}">${activeShare ? `✓ 已启用(${activeShare.mode === 'image' ? '快照+文字' : '纯文字'})` : '✦ 递给角色看'}</button>
      </div>
      ${isShareMenuOpen ? `<div class="aw-mb-share-box" data-aw-mb-sharebox="${esc(page.name)}">
        ${activeShare ? `<div class="aw-mb-share-armed-bar">
          <span>✓ 本页已启用下轮递送（${activeShare.mode === 'image' ? '快照+文字对照' : '纯文字'}，重复点只覆盖不叠加）</span>
          <button type="button" class="aw-mb-action-link" data-aw-mb-sharecancel="${esc(page.name)}">✕ 取消启用</button>
        </div>` : ''}
        <div class="aw-mb-share-btns">
          <button type="button" class="aw-mb-btn-solid" data-aw-mb-sharetext="${esc(page.name)}">${activeShare && activeShare.mode === 'text' ? '更新文字递送' : '仅传这页文字'}（${shareStats.charCount}字 · 约${shareStats.totalTextModeTokens} Tokens）</button>
          <button type="button" class="aw-mb-action-link aw-mb-action-link--share" data-aw-mb-shareimg="${esc(page.name)}">${activeShare && activeShare.mode === 'image' ? '重拍快照+文字' : '拍这页快照+文字给AI看'}</button>
          <button type="button" class="aw-mb-action-link" data-aw-mb-shareclose="1">收起</button>
        </div>
        <div class="aw-mb-share-note">动态估算：本页手写共 <b>${shareStats.charCount} 字</b> — <b>纯文字</b>本轮约耗 <b>${shareStats.totalTextModeTokens} Tokens</b>（静默后置，不占输入框）；<b>拍快照+附文字</b>会同时把整页表情拼贴截成 PNG 挂进发图栏（图片约 260~990 Tokens）并附带文字原文（+${shareStats.totalImgCompanionTokens} Tokens，防止贴图/贴纸挡住文字让 AI 看不清）；两者发完本轮均自动卸下。<br><i>（记得在故事里铺垫一下翻开手账递过去哦~）</i></div>
      </div>` : ''}
      <textarea class="aw-mb-paper" data-aw-mb-name="${esc(page.name)}" placeholder="第一行可写日期与在场同行，慢慢写下这一刻的故事、心事或拾取本轮剧情……">${esc(page.note)}</textarea>
      ${isLeft
        ? `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev" data-aw-mb-nav="prev" ${canPrev ? '' : 'disabled'}>‹ 上一页</button><button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next aw-mb-only-sm" data-aw-mb-nav="next" ${(optsPage.hasRightPage || canNext) ? '' : 'disabled'}>下一页 ›</button>`
        : `<button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--prev aw-mb-only-sm" data-aw-mb-nav="prev">‹ 上一页</button><button type="button" class="aw-mb-turn-ear aw-mb-turn-ear--next" data-aw-mb-nav="next" ${canNext ? '' : 'disabled'}>下一页 ›</button>`}
      <span class="aw-mb-pagenum">P.${pageNum}</span>
    </div>`;
  }

  function wireStickerInteractions(modal, doc) {
    const getPoint = ev => ev?.touches?.[0] || ev?.changedTouches?.[0] || ev || {};
    const mbStop = ev => ev?.stopPropagation?.();
    const bindMbClick = (el, fn) => { if (el) el.onclick = ev => { mbStop(ev); fn(ev, el); }; };
    const bindMbChange = (el, fn) => { if (el) el.onchange = ev => { mbStop(ev); fn(ev, el); }; };
    const findStEl = stId => modal.querySelector(`[data-aw-mb-stkid="${stId}"]`);
    const findCtrlEl = stId => modal.querySelector(`[data-aw-mb-ctrlfor="${stId}"]`);
    const findSticker = stId => (mb.loadMemoBook().stickers || []).find(x => x.id === stId);
    const patchSticker = (stId, patch) => { const found = findSticker(stId); if (found) mb.upsertMemoSticker(Object.assign({}, found, patch)); return found; };
    // 1. Free 360° Rotation Handle (supports upside-down -180°..180°; syncs real sticker + floating control frame)
    modal.querySelectorAll('[data-aw-mb-stkrot]').forEach(knob => {
      let latestRot = 0;
      bindTrackedPointerDrag(knob, knob, { doc, threshold: 2,
        onStart: () => {
          const stId = knob.getAttribute('data-aw-mb-stkrot');
          const found = findSticker(stId); latestRot = found?.rot || 0;
          const stEl = findStEl(stId), rect = stEl?.getBoundingClientRect?.();
          knob._awRotate = { stId, found, stEl, ctrlEl: findCtrlEl(stId) || knob.parentElement, cx: rect ? rect.left + rect.width / 2 : 0, cy: rect ? rect.top + rect.height / 2 : 0 };
        },
        onMove: pt => {
          const s = knob._awRotate; if (!s?.stEl || !isFinite(pt.x) || !isFinite(pt.y)) return;
          latestRot = ((Math.round((Math.atan2(pt.y - s.cy, pt.x - s.cx) * 180) / Math.PI + 90) + 540) % 360) - 180;
          const tf = `translate(-50%,-50%) rotate(${latestRot}deg)`; s.stEl.style.transform = tf;
          if (s.ctrlEl && s.ctrlEl !== s.stEl) s.ctrlEl.style.transform = tf;
        },
        onEnd: () => { const s = knob._awRotate; if (s?.found) mb.upsertMemoSticker(Object.assign({}, s.found, { rot: latestRot })); knob._awRotate = null; renderBook(); },
        onCancel: () => { knob._awRotate = null; }
      });
    });
    // 2. Unified Single Corner Resize Handle (↘): stretches width (dx), height (dy), or diagonal scale together
    modal.querySelectorAll('[data-aw-mb-stksize]').forEach(grip => {
      bindTrackedPointerDrag(grip, grip, { doc, threshold: 2,
        onStart: () => {
          const stId = grip.getAttribute('data-aw-mb-stksize'), found = findSticker(stId);
          const stEl = findStEl(stId), rect = stEl?.getBoundingClientRect?.();
          const isImg = found?.kind === 'image', isTxt = found?.kind === 'text';
          grip._awResize = { found, stEl, ctrlEl: findCtrlEl(stId) || grip.parentElement, isImg, isTxt,
            baseSz: found?.size || (isImg ? 88 : 28),
            baseW: isImg ? (found?.size || 88) : (found?.boxW > 0 ? found.boxW : Math.round(rect?.width || 180)),
            baseH: found?.boxH > 0 ? found.boxH : Math.round(rect?.height || (isImg ? 88 : 54)) };
        },
        onMove: (pt, dx, dy) => {
          const s = grip._awResize; if (!s?.found || !s.stEl) return;
          let patch;
          if (s.isImg) {
            const w = Math.max(24, Math.min(520, Math.round(s.baseW + dx * 1.8))), h = Math.max(24, Math.min(520, Math.round(s.baseH + dy * 1.8)));
            Object.assign(s.stEl.style, { width: `${w}px`, height: `${h}px` }); patch = { size: w, boxH: h };
          } else if (s.isTxt) {
            const w = Math.max(48, Math.min(560, Math.round(s.baseW + dx * 1.8))), h = Math.max(20, Math.min(420, Math.round(s.baseH + dy * 1.8)));
            Object.assign(s.stEl.style, { width: `${w}px`, minHeight: `${h}px` }); patch = { boxW: w, boxH: h };
          } else {
            const size = Math.max(8, Math.min(160, Math.round(s.baseSz + (dx + dy) * 0.42)));
            s.stEl.style.fontSize = `${size}px`; patch = { size };
          }
          if (s.ctrlEl && s.ctrlEl !== s.stEl) {
            if (s.isImg) Object.assign(s.ctrlEl.style, { width: `${patch.size}px`, height: `${patch.boxH}px` });
            else if (s.isTxt) Object.assign(s.ctrlEl.style, { width: `${patch.boxW}px`, minHeight: `${patch.boxH}px` });
            else s.ctrlEl.style.fontSize = `${patch.size}px`;
          }
          s.patch = patch;
        },
        onEnd: () => { const s = grip._awResize; if (s?.found) mb.upsertMemoSticker(Object.assign({}, s.found, s.patch || {})); grip._awResize = null; renderBook(); },
        onCancel: () => { grip._awResize = null; }
      });
    });
    // 2d. Direct Mini-Toolbar actions for selected sticker (Instant Recolor + A-/A+/Input + Reset)
    modal.querySelectorAll('[data-aw-mb-stkrecolor]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const spec = String(btn.getAttribute('data-aw-mb-stkrecolor') || ''); const sep = spec.indexOf(':'); if (sep < 0) return; const stId = spec.slice(0, sep); const col = spec.slice(sep + 1); const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId); if (found) {
          mb.upsertMemoSticker(Object.assign({}, found, { color: col })); MB.customTextColor = col; renderBook();
        }
      };
    }); modal.querySelectorAll('[data-aw-mb-stkcolpick]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); }; inp.onchange = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const stId = inp.getAttribute('data-aw-mb-stkcolpick'); const col = inp.value || ''; if (col && patchSticker(stId, { color: col })) renderBook();
      };
    }); modal.querySelectorAll('[data-aw-mb-stkfs]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const spec = String(btn.getAttribute('data-aw-mb-stkfs') || ''); const sep = spec.lastIndexOf(':'); if (sep < 0) return; const stId = spec.slice(0, sep); const delta = Number(spec.slice(sep + 1)) || 0; const found = (mb.loadMemoBook().stickers || []).find(x => x.id === stId); if (found && delta) {
          const minSz = found.kind === 'image' ? 24 : 8; const maxSz = found.kind === 'image' ? 520 : 160; const nextSz = Math.max(minSz, Math.min(maxSz, Math.round((found.size || 20) + delta))); mb.upsertMemoSticker(Object.assign({}, found, { size: nextSz })); renderBook();
        }
      };
    }); modal.querySelectorAll('[data-aw-mb-stkfsinp]').forEach(inp => {
      inp.onclick = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); }; inp.onmousedown = ev => { if (ev && ev.stopPropagation) ev.stopPropagation(); }; const applyTypedSize = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const stId = inp.getAttribute('data-aw-mb-stkfsinp'); const raw = Number(inp.value); const found = findSticker(stId); if (found && isFinite(raw) && raw > 0) {
          const minSz = found.kind === 'image' ? 24 : 8; const maxSz = found.kind === 'image' ? 520 : 160; patchSticker(stId, { size: Math.max(minSz, Math.min(maxSz, Math.round(raw))) }); renderBook();
        }
      }; inp.onchange = applyTypedSize; inp.onkeydown = ev => {
        if (ev && ev.key === 'Enter') {
          if (ev.preventDefault) ev.preventDefault(); applyTypedSize(ev);
        }
      };
    }); modal.querySelectorAll('[data-aw-mb-stkreset]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const stId = btn.getAttribute('data-aw-mb-stkreset'); if (patchSticker(stId, { boxW: 0, boxH: 0 })) renderBook();
      };
    });
    // 2e. Sticker z-index Layer Ordering (top / up / down / bottom) — always crosses nearest sibling layer!
    modal.querySelectorAll('[data-aw-mb-stklayerbtn]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const spec = String(btn.getAttribute('data-aw-mb-stklayerbtn') || ''); const sep = spec.lastIndexOf(':'); if (sep < 0) return; const stId = spec.slice(0, sep); const dir = spec.slice(sep + 1); const allStks = mb.loadMemoBook().stickers || []; const found = allStks.find(x => x.id === stId); if (!found) return; const others = allStks.filter(x => x && x.target === found.target && x.id !== found.id); const zVals = others.map(x => Number(x.zIndex) || 10); const curZ = Number(found.zIndex) || 10; let nextZ = curZ; if (dir === 'top') {
          const maxZ = zVals.length ? Math.max(...zVals) : curZ; nextZ = Math.min(999, Math.max(curZ + 1, maxZ + 1));
        } else if (dir === 'bottom') {
          const minZ = zVals.length ? Math.min(...zVals) : curZ; nextZ = Math.max(1, Math.min(curZ - 1, minZ - 1)); if (nextZ === 1 && minZ <= 1) {
            others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
              mb.upsertMemoSticker(Object.assign({}, o, { zIndex: 2 }));
            });
          }
        } else if (dir === 'up') {
          const higher = zVals.filter(z => z > curZ).sort((a, b) => a - b); const equal = zVals.some(z => z === curZ); nextZ = equal ? curZ + 1 : (higher.length ? Math.min(999, higher[0] + 1) : curZ + 1);
        } else if (dir === 'down') {
          const lower = zVals.filter(z => z < curZ).sort((a, b) => b - a); const equal = zVals.some(z => z === curZ); if (equal) {
            if (curZ <= 1) {
              others.filter(o => (Number(o.zIndex) || 10) <= 1).forEach(o => {
                mb.upsertMemoSticker(Object.assign({}, o, { zIndex: 2 }));
              }); nextZ = 1;
            } else {
              nextZ = curZ - 1;
            }
          } else if (lower.length) {
            nextZ = Math.max(1, lower[0] - 1);
          } else {
            nextZ = Math.max(1, curZ - 1);
          }
        }
        mb.upsertMemoSticker(Object.assign({}, found, { zIndex: nextZ })); renderBook();
      };
    });
    // 3. Single Remove X button
    modal.querySelectorAll('[data-aw-mb-stkdel]').forEach(btn => {
      btn.onclick = ev => {
        if (ev && ev.stopPropagation) ev.stopPropagation(); const stId = btn.getAttribute('data-aw-mb-stkdel'); if (stId) {
          mb.removeMemoSticker(stId); if (MB.selectedStickerId === stId) MB.selectedStickerId = ''; renderBook();
        }
      };
    });
    // 4. Body drag repositioning (delta-based so edges NEVER teleport/snap back) & click selection
    modal.querySelectorAll('[data-aw-mb-stkid]').forEach(stEl => {
      bindTrackedPointerDrag(stEl, stEl, { doc, threshold: 4,
        enabled: ev => !(ev?.target?.closest?.('[data-aw-mb-stkbar]') || ['data-aw-mb-stkrot', 'data-aw-mb-stksize', 'data-aw-mb-stkdel'].some(key => ev?.target?.getAttribute?.(key))),
        onStart: () => {
          const stId = stEl.getAttribute('data-aw-mb-stkid'), hostBox = stEl.parentElement?.parentElement, rect = hostBox?.getBoundingClientRect?.();
          const found = findSticker(stId);
          stEl._awMove = { stId, found, rect, ctrlEl: findCtrlEl(stId), moved: false,
            origX: found && isFinite(Number(found.xPct)) ? Number(found.xPct) : (parseFloat(stEl.style.left) || 50),
            origY: found && isFinite(Number(found.yPct)) ? Number(found.yPct) : (parseFloat(stEl.style.top) || 50) };
          if (!rect?.width || !rect?.height) { MB.selectedStickerId = MB.selectedStickerId === stId ? '' : stId; renderBook(); }
        },
        onMove: (pt, dx, dy) => {
          const s = stEl._awMove; if (!s?.rect?.width) return;
          if (!s.moved && MB.panelOpen) setPanelDragGhost(modal, true);
          s.moved = true; s.x = Math.max(2, Math.min(96, s.origX + (dx / s.rect.width) * 100)); s.y = Math.max(2, Math.min(96, s.origY + (dy / s.rect.height) * 100));
          Object.assign(stEl.style, { left: `${s.x.toFixed(1)}%`, top: `${s.y.toFixed(1)}%` });
          if (s.ctrlEl) Object.assign(s.ctrlEl.style, { left: `${s.x.toFixed(1)}%`, top: `${s.y.toFixed(1)}%` });
        },
        onEnd: () => {
          const s = stEl._awMove; setPanelDragGhost(modal, false);
          if (s?.moved) {
            MB._dragGuardUntil = Date.now() + 180;
            if (s.found) mb.upsertMemoSticker(Object.assign({}, s.found, { xPct: Number(s.x.toFixed(1)), yPct: Number(s.y.toFixed(1)) }));
            MB.selectedStickerId = s.stId;
          } else if (s) MB.selectedStickerId = MB.selectedStickerId === s.stId ? '' : s.stId;
          stEl._awMove = null; renderBook();
        },
        onCancel: () => { setPanelDragGhost(modal, false); stEl._awMove = null; }
      });
    });
    // 5. Opaque Custom Pointer Drag-and-Drop from sticker / favorite meme drawer (eliminates Chromium native translucent washout!)
    const removeDragProxy = () => {
      if (!doc || typeof doc.getElementById !== 'function') return; const old = doc.getElementById('__aw_mb_drag_proxy__'); if (old && typeof old.remove === 'function') old.remove();
    }; const resolveDropTargetAtPoint = (cx, cy) => {
      const zones = Array.from(modal.querySelectorAll('[data-aw-mb-drop]') || []); let best = null; zones.forEach(z => {
        const zk = z.getAttribute('data-aw-mb-drop') || 'desk'; const r = typeof z.getBoundingClientRect === 'function' ? z.getBoundingClientRect() : null; if (!r || !r.width || !r.height) return; if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          // Prefer inner book pages over outer desk cover
          if (!best || (best.key === 'desk' && zk !== 'desk')) {
            best = { key: zk, rect: r };
          }
        }
      }); return best;
    }; const wireDrawerPointerDrag = (btn, kind) => {
      bindTrackedPointerDrag(btn, btn, { doc, threshold: 5, enabled: ev => !ev?.target?.getAttribute?.('data-aw-mb-delfav'),
        onStart: () => { btn._awDrawer = { moved: false, proxy: null, x: 0, y: 0 }; },
        onMove: pt => {
          const s = btn._awDrawer; s.x = pt.x; s.y = pt.y;
          if (!s.moved) {
            s.moved = true; setPanelDragGhost(modal, true); removeDragProxy();
            const proxy = s.proxy = doc.createElement('div'); proxy.id = '__aw_mb_drag_proxy__';
            if (kind === 'fav') {
              const fv = mb.loadFavoriteMemes().find(x => x.id === (btn.getAttribute('data-aw-mb-usefav') || ''));
              if (fv?.src) { const im = doc.createElement('img'); im.src = fv.src; im.alt = fv.label || ''; im.style.cssText = 'display:block;width:68px;height:68px;object-fit:contain;opacity:1;filter:none;mix-blend-mode:normal;background:transparent;'; proxy.appendChild(im); }
            } else {
              const spec = String(btn.getAttribute('data-aw-mb-addstk') || ''), sep = spec.indexOf(':');
              const emoji = sep >= 0 ? spec.slice(0, sep) : spec, lbl = sep >= 0 ? spec.slice(sep + 1) : '';
              const iconKey = MB_STICKER_LABEL_TO_ICON[lbl] || ((UI_ICON_PATHS[emoji] || SVG_PATHS[emoji]) ? emoji : '');
              if (iconKey) proxy.innerHTML = renderUiIcon(iconKey, 30, { color: MB.customTextColor || '#2d2013' });
              else { proxy.textContent = emoji; proxy.style.fontSize = '30px'; }
              proxy.style.lineHeight = '1';
            }
            (doc.body || modal).appendChild(proxy);
          }
          if (s.proxy) Object.assign(s.proxy.style, { left: `${Math.round(pt.x)}px`, top: `${Math.round(pt.y)}px` });
        },
        onEnd: () => {
          const s = btn._awDrawer; removeDragProxy(); setPanelDragGhost(modal, false);
          if (s?.moved) {
            MB._dragGuardUntil = Date.now() + 260; const hit = resolveDropTargetAtPoint(s.x, s.y);
            if (hit) {
              const xPct = Math.max(5, Math.min(92, Number((((s.x - hit.rect.left) / hit.rect.width) * 100).toFixed(1))));
              const yPct = Math.max(5, Math.min(92, Number((((s.y - hit.rect.top) / hit.rect.height) * 100).toFixed(1))));
              let st = null;
              if (kind === 'fav') {
                const fv = mb.loadFavoriteMemes().find(x => x.id === (btn.getAttribute('data-aw-mb-usefav') || ''));
                if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: hit.key, xPct, yPct });
              } else {
                const spec = String(btn.getAttribute('data-aw-mb-addstk') || ''), sep = spec.indexOf(':');
                st = buildStickerObject(sep >= 0 ? spec.slice(0, sep) : spec, { label: sep >= 0 ? spec.slice(sep + 1) : '', target: hit.key, xPct, yPct });
              }
              if (st) { mb.upsertMemoSticker(st); MB.selectedStickerId = st.id; renderBook(); }
            }
          }
          btn._awDrawer = null;
        },
        onCancel: () => { removeDragProxy(); setPanelDragGhost(modal, false); btn._awDrawer = null; }
      });
    }; modal.querySelectorAll('[data-aw-mb-addstk]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'stk'); btn.ondragstart = ev => {
        setPanelDragGhost(modal, true); if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'stk:' + (btn.getAttribute('data-aw-mb-addstk') || ''));
        }
      }; btn.ondragend = () => setPanelDragGhost(modal, false);
    }); modal.querySelectorAll('[data-aw-mb-usefav]').forEach(btn => {
      wireDrawerPointerDrag(btn, 'fav'); btn.ondragstart = ev => {
        setPanelDragGhost(modal, true); if (ev && ev.dataTransfer) {
          ev.dataTransfer.setData('text/plain', 'fav:' + (btn.getAttribute('data-aw-mb-usefav') || ''));
        }
      }; btn.ondragend = () => setPanelDragGhost(modal, false);
    }); modal.querySelectorAll('[data-aw-mb-drop]').forEach(zone => {
      zone.ondragover = ev => {
        if (ev && ev.preventDefault) ev.preventDefault();
      }; zone.ondrop = ev => {
        setPanelDragGhost(modal, false); if (!ev || !ev.dataTransfer) return; const payload = String(ev.dataTransfer.getData('text/plain') || ''); if (!payload) return; if (ev.preventDefault) ev.preventDefault(); if (ev.stopPropagation) ev.stopPropagation(); const targetKey = zone.getAttribute('data-aw-mb-drop') || 'desk'; const rect = typeof zone.getBoundingClientRect === 'function' ? zone.getBoundingClientRect() : null; let xPct = 78; let yPct = 22; if (rect && rect.width && rect.height && isFinite(ev.clientX) && isFinite(ev.clientY)) {
          xPct = Math.max(5, Math.min(92, Number((((ev.clientX - rect.left) / rect.width) * 100).toFixed(1)))); yPct = Math.max(5, Math.min(92, Number((((ev.clientY - rect.top) / rect.height) * 100).toFixed(1))));
        }
        let st = null; if (payload.startsWith('fav:')) {
          const favId = payload.slice(4); const fv = mb.loadFavoriteMemes().find(x => x.id === favId); if (fv) st = buildStickerObject('', { favId: fv.id, label: fv.label, target: targetKey, xPct, yPct });
        } else {
          const raw = payload.startsWith('stk:') ? payload.slice(4) : payload; const sep = raw.indexOf(':'); const emoji = sep >= 0 ? raw.slice(0, sep) : raw; const label = sep >= 0 ? raw.slice(sep + 1) : ''; st = buildStickerObject(emoji, { label, target: targetKey, xPct, yPct });
        }
        if (st) {
          mb.upsertMemoSticker(st); MB.selectedStickerId = st.id; renderBook();
        }
      };
    });
  }

  return {
    renderStickersForTarget,
    renderStyleStepper,
    renderFloatingPanelHtml,
    renderArchiveSpreadHtml,
    renderIndexItemRow,
    renderPageHtml,
    wireStickerInteractions
  };
}

module.exports = {
  createMemoBookViewHelpers
};
