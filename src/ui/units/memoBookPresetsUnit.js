const { renderWeatherIcon, renderUiIcon, getStickerSvgDataUrl, UI_ICON_PATHS, SVG_PATHS } = require('../../icons');
const { esc, decodeStamp } = require('../host/domUtils');

const MB_RULINGS = {
  dashed: { id: 'dashed', label: '虚线纸页' },
  blank: { id: 'blank', label: '空白纸页' },
  solid: { id: 'solid', label: '横线纸页' },
  grid: { id: 'grid', label: '方格手账' },
  dots: { id: 'dots', label: '点阵纸页' }
}; const MB_TIER_LABELS = {
  region: '大区',
  celestial: '星穹',
  micro: '微观',
  mana: '魔力',
  grace: '神恩',
  sovereign: '尊位',
  disaster: '灾厄'
}; const MB_FONTS = {
  serif: {
    id: 'serif',
    label: '典雅宋体',
    stack: '"Songti SC", "SimSun", "Noto Serif SC", "STSong", Georgia, serif'
  },
  kaiti: {
    id: 'kaiti',
    label: '手写楷体',
    stack: '"KaiTi", "STKaiti", "BiauKai", "Kaiti SC", "FangSong", serif'
  },
  fangsong: {
    id: 'fangsong',
    label: '古籍仿宋',
    stack: '"FangSong", "STFangsong", "Noto Serif SC", "SimSun", serif'
  },
  sans: {
    id: 'sans',
    label: '清雅黑体',
    stack: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
  },
  round: {
    id: 'round',
    label: '温柔圆体',
    stack: '"YouYuan", "STYuanti", "PingFang SC", "Microsoft YaHei", ui-rounded, sans-serif'
  }
}; const MB_TEXTURES = {
  rough_parchment: {
    id: 'rough_parchment',
    label: '粗粝羊皮纸',
    pageBg: '#f3e5c7',
    ink: '#2d2013',
    muted: '#70583d',
    accent: '#8f652c',
    border: 'rgba(130, 96, 52, 0.45)',
    lineStroke: '%23856842',
    dark: false
  },
  eye_cream: {
    id: 'eye_cream',
    label: '护眼米黄',
    pageBg: '#f7f0dd',
    ink: '#2b2217',
    muted: '#72624d',
    accent: '#8d6b38',
    border: 'rgba(145, 118, 76, 0.40)',
    lineStroke: '%238c7656',
    dark: false
  },
  linen_ivory: {
    id: 'linen_ivory',
    label: '素雅棉麻',
    pageBg: '#f3efe4',
    ink: '#252320',
    muted: '#6c665d',
    accent: '#7a6345',
    border: 'rgba(128, 118, 100, 0.42)',
    lineStroke: '%23847b6c',
    dark: false
  },
  night_ink: {
    id: 'night_ink',
    label: '夜灯柔棕',
    pageBg: '#2b241d',
    ink: '#ebd9be',
    muted: '#b59f80',
    accent: '#d8ab62',
    border: 'rgba(210, 174, 114, 0.36)',
    lineStroke: '%23b89b72',
    dark: true
  }
}; const MB_TEXT_COLORS = [
  { id: '#2d2013', label: '墨黑' },
  { id: '#9e2f2b', label: '绯红' },
  { id: '#2d4f7c', label: '靛青' },
  { id: '#8f652c', label: '鎏金' },
  { id: '#f6ead2', label: '奶白' }
]; const MB_STICKER_PACKS = {
  wiki: {
    label: 'Wiki天象',
    items: [
      { emoji: '✦', iconKey: 'stk_comet', label: '彗星' },
      { emoji: '✦', iconKey: 'stk_meteor', label: '流星' },
      { emoji: '✦', iconKey: 'stk_bluemoon', label: '蓝月' },
      { emoji: '✦', iconKey: 'stk_whitenight', label: '白夜' },
      { emoji: '✦', iconKey: 'stk_firmament', label: '星穹' },
      { emoji: '✦', iconKey: 'stk_thunder', label: '雷暴' },
      { emoji: '✦', iconKey: 'stk_frost', label: '霜雪' },
      { emoji: '✦', iconKey: 'stk_grace', label: '圣光' },
      { emoji: '✦', iconKey: 'stk_crown', label: '冠冕' },
      { emoji: '✦', iconKey: 'stk_scroll', label: '卷轴' },
      { emoji: '✦', iconKey: 'stk_astrolabe', label: '星盘' },
      { emoji: '✦', iconKey: 'stk_manatide', label: '魔潮' }
    ]
  },
  mood: {
    label: '心情情绪',
    items: [
      { emoji: '✦', iconKey: 'stk_happy', label: '开心' },
      { emoji: '✦', iconKey: 'stk_joy', label: '欣喜' },
      { emoji: '✦', iconKey: 'stk_sad', label: '难过' },
      { emoji: '✦', iconKey: 'stk_sorrow', label: '悲伤' },
      { emoji: '✦', iconKey: 'stk_peace', label: '安心' },
      { emoji: '✦', iconKey: 'stk_touched', label: '动容' },
      { emoji: '✦', iconKey: 'stk_angry', label: '生气' },
      { emoji: '✦', iconKey: 'stk_sleepy', label: '困倦' },
      { emoji: '✦', iconKey: 'stk_ponder', label: '沉思' },
      { emoji: '✦', iconKey: 'stk_amazed', label: '惊艳' },
      { emoji: '✦', iconKey: 'stk_heart', label: '心动' },
      { emoji: '✦', iconKey: 'stk_company', label: '陪伴' }
    ]
  },
  travel: {
    label: '旅途小物',
    items: [
      { emoji: '✦', iconKey: 'stk_petal', label: '花瓣' },
      { emoji: '✦', iconKey: 'stk_clover', label: '四叶草' },
      { emoji: '✦', iconKey: 'stk_teacup', label: '热茶' },
      { emoji: '✦', iconKey: 'stk_campfire', label: '篝火' },
      { emoji: '✦', iconKey: 'stk_quill', label: '羽毛笔' },
      { emoji: '✦', iconKey: 'stk_lyre', label: '吟游琴' },
      { emoji: '✦', iconKey: 'stk_sword', label: '佩剑' },
      { emoji: '✦', iconKey: 'stk_letter', label: '信笺' },
      { emoji: '✦', iconKey: 'stk_butterfly', label: '蝶影' },
      { emoji: '✦', iconKey: 'stk_footprints', label: '足迹' },
      { emoji: '✦', iconKey: 'stk_ribbon', label: '缎带' },
      { emoji: '✦', iconKey: 'stk_starbadge', label: '星标' }
    ]
  }
}; const MB_STICKER_LABEL_TO_ICON = Object.fromEntries(
  Object.values(MB_STICKER_PACKS).flatMap(pack => (pack.items || []).map(it => [it.label, it.iconKey]))
); function sanitizeFilename(s) {
  return String(s || '阿斯塔利亚存档').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || '阿斯塔利亚存档';
}
function compressImageFileToDataUrl(doc, file, cb, maxDimOpt) {
  if (!file || typeof FileReader === 'undefined') { cb(''); return; }
  void doc; void maxDimOpt; const fr = new FileReader(); fr.onload = () => {
    const rawUrl = String(fr.result || ''); cb(rawUrl || '');
  }; fr.onerror = () => cb(''); fr.readAsDataURL(file);
}

function createMemoBookSnapshotHelpers(deps) {
  const { MB, opts, host, hexToRgba, wrapCanvasLines, trackTimer } = deps;

  function loadCanvasStickerImage(doc, src) {
    return new Promise(resolve => {
      const Win = (doc && doc.defaultView) || host; const ImgCtor = (Win && Win.Image) || (typeof Image !== 'undefined' ? Image : null); if (!src || !ImgCtor) { resolve(null); return; }
      let done = false; const finish = val => { if (!done) { done = true; clearTimeout(timer); MB._timers.delete(timer); resolve(val || null); } }; const timer = trackTimer(() => finish(null), 1800); try {
        const img = new ImgCtor(); if (!/^data:/i.test(src)) img.crossOrigin = 'anonymous'; img.onload = () => { clearTimeout(timer); finish(img); }; img.onerror = () => { clearTimeout(timer); finish(null); }; img.src = src;
      } catch (e) {
        clearTimeout(timer); finish(null);
      }
    });
  }
  function renderMemoPageSnapshotBlob(doc, page, pageStickers, favMap, optsSnap) {
    if (!doc || typeof doc.createElement !== 'function') return Promise.resolve(null); let canvas = null; try { canvas = doc.createElement('canvas'); } catch (e) { canvas = null; }
    if (!canvas || typeof canvas.getContext !== 'function') return Promise.resolve(null); const ctx = canvas.getContext('2d'); if (!ctx) return Promise.resolve(null); const W = 760; const H = 980; canvas.width = W; canvas.height = H; const fontStack = (optsSnap && optsSnap.customFontStack) || (MB_FONTS[(optsSnap && optsSnap.fontId) || MB.fontId] || MB_FONTS.serif).stack; const texSpec = MB_TEXTURES[(optsSnap && optsSnap.textureId) || MB.textureId] || MB_TEXTURES.rough_parchment; const rulingId = (optsSnap && optsSnap.rulingId) || MB.rulingId || 'dashed'; const baseFs = Math.max(11, Math.min(26, Math.round(Number((optsSnap && optsSnap.fontSize) || MB.fontSize) || 14))); const canvasFs = Math.round(baseFs * 1.72); const pageBg = texSpec.pageBg || '#f5ead1'; const ink = texSpec.ink || '#2d2013'; const muted = texSpec.muted || '#70583d'; const accent = texSpec.accent || '#8f652c'; const bgSrc = (optsSnap && optsSnap.customBgSrc) || MB.customBgSrc || ''; const bgMode = (optsSnap && optsSnap.customBgMode) || MB.customBgMode || 'veil'; return loadCanvasStickerImage(doc, bgSrc).then(bgImg => {
      // 1. Paper backdrop + optional custom background/texture image + stitched journal margin
      ctx.fillStyle = pageBg; ctx.fillRect(0, 0, W, H); if (bgImg && bgImg.width && bgImg.height) {
        try {
          if (bgMode === 'tile') {
            const tw = Math.min(320, bgImg.width); const th = Math.round(tw * (bgImg.height / bgImg.width)); for (let tx = 0; tx < W; tx += tw) {
              for (let ty = 0; ty < H; ty += th) ctx.drawImage(bgImg, tx, ty, tw, th);
            }
          } else {
            const ratio = Math.max(W / bgImg.width, H / bgImg.height); const dw = bgImg.width * ratio; const dh = bgImg.height * ratio; ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
          }
          ctx.fillStyle = hexToRgba(pageBg, bgMode === 'clear' ? 0.56 : (bgMode === 'tile' ? 0.62 : 0.80)); ctx.fillRect(0, 0, W, H);
        } catch (e) { /* ignore tainted */ }
      }
      ctx.strokeStyle = texSpec.border || 'rgba(130, 96, 52, 0.38)'; ctx.lineWidth = 2; ctx.strokeRect(16, 16, W - 32, H - 32);
      // 2. Page Header
      ctx.fillStyle = ink; ctx.font = `700 28px ${fontStack}`; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; const titleStr = page.originTitle ? `${page.originTitle} · ${page.name || ''}` : `天象手札 · ${page.name || ''}`; ctx.fillText(titleStr, 44, 38); const tierLbl = MB_TIER_LABELS[page.tier] || '天象'; const tagStr = page.crossSave ? `${tierLbl} · 跨档回忆` : tierLbl; ctx.fillStyle = accent; ctx.font = `700 18px ${fontStack}`; ctx.textAlign = 'right'; ctx.fillText(tagStr, W - 44, 44);
      // Sub-stamp row + header divider
      const stampText = [page.firstAt || '旅途拾遗', page.region].filter(Boolean).join(' · '); ctx.fillStyle = muted; ctx.font = `18px ${fontStack}`; ctx.textAlign = 'left'; ctx.fillText(`★ ${decodeStamp(stampText)}`, 44, 82); ctx.save(); ctx.setLineDash([7, 6]); ctx.strokeStyle = accent; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(44, 118); ctx.lineTo(W - 44, 118); ctx.stroke(); ctx.restore();
      // 3. Ruling lines (blank / dashed / solid / grid / dots) + wrapped diary text
      const startY = 142; const lineH = Math.max(36, Math.round(canvasFs * 1.85)); const maxLines = Math.floor((H - 80 - startY) / lineH); if (rulingId !== 'blank') {
        ctx.save(); ctx.strokeStyle = muted; ctx.fillStyle = muted; ctx.lineWidth = 1; if (rulingId === 'grid') {
          const step = Math.max(28, Math.round(lineH * 0.85)); ctx.globalAlpha = 0.18; for (let gx = 44; gx <= W - 44; gx += step) {
            ctx.beginPath(); ctx.moveTo(gx, startY); ctx.lineTo(gx, H - 64); ctx.stroke();
          }
          for (let gy = startY; gy <= H - 64; gy += step) {
            ctx.beginPath(); ctx.moveTo(44, gy); ctx.lineTo(W - 44, gy); ctx.stroke();
          }
        } else if (rulingId === 'dots') {
          const step = Math.max(24, Math.round(lineH * 0.72)); ctx.globalAlpha = 0.34; for (let gx = 48; gx <= W - 44; gx += step) {
            for (let gy = startY + 14; gy <= H - 64; gy += step) {
              ctx.fillRect(gx, gy, 2, 2);
            }
          }
        } else {
          if (rulingId === 'dashed') ctx.setLineDash([6, 6]); ctx.globalAlpha = rulingId === 'solid' ? 0.26 : 0.34; for (let i = 0; i < maxLines; i++) {
            const ly = startY + (i + 1) * lineH - 6; ctx.beginPath(); ctx.moveTo(44, ly); ctx.lineTo(W - 44, ly); ctx.stroke();
          }
        }
        ctx.restore();
      }
      ctx.fillStyle = ink; ctx.font = `${canvasFs}px ${fontStack}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; const noteBody = String(page.note || '').trim() || '（本页尚留白，唯将这页手账递于眼前。）'; const lines = wrapCanvasLines(ctx, noteBody, W - 92); for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
        ctx.fillText(lines[i], 46, startY + (i + 1) * lineH - Math.round(lineH * 0.28));
      }
      // 4. Footer
      ctx.fillStyle = muted; ctx.font = `16px ${fontStack}`; ctx.textAlign = 'left'; ctx.fillText(`阿斯塔利亚 · 旅途手账快照 · P.${(optsSnap && optsSnap.pageNum) || 1}`, 44, H - 36);
      // 5. Render Stickers / Memes on this page in zIndex layer order
      const list = (pageStickers || []).filter(s => s && s.target === page.name)
        .slice()
        .sort((a, b) => (Number(a.zIndex) || 10) - (Number(b.zIndex) || 10)); return Promise.all(list.map(s => {
        if (s.kind === 'image') {
          const src = s.src || (s.favId && favMap && favMap[s.favId]) || ''; return loadCanvasStickerImage(doc, src);
        }
        if (s.kind !== 'text') {
          const stkKey = s.iconKey || MB_STICKER_LABEL_TO_ICON[s.label] || ((UI_ICON_PATHS[s.emoji] || SVG_PATHS[s.emoji]) ? s.emoji : ''); if (stkKey && typeof getStickerSvgDataUrl === 'function') {
            return loadCanvasStickerImage(doc, getStickerSvgDataUrl(stkKey, s.color || ink));
          }
        }
        return Promise.resolve(null);
      })).then(imgs => {
        const scale = W / 440; list.forEach((s, idx) => {
          ctx.save(); ctx.translate(((Number(s.xPct) || 50) / 100) * W, ((Number(s.yPct) || 50) / 100) * H); ctx.rotate(((Number(s.rot) || 0) * Math.PI) / 180); if (s.kind === 'image' || (s.kind !== 'text' && imgs[idx])) {
            const img = imgs[idx]; if (img) {
              const baseSz = s.kind === 'image' ? (Number(s.size) || 88) : (Number(s.size) || 28); const dw = Math.max(20, Math.round(baseSz * scale)); const dh = (isFinite(Number(s.boxH)) && Number(s.boxH) > 0)
                ? Math.round(Number(s.boxH) * scale)
                : (img.width ? Math.round(dw * ((img.height || dw) / img.width)) : dw); try { ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh); } catch (e) { /* ignore tainted */ }
            }
          } else if (s.kind === 'text') {
            const fsz = Math.max(14, Math.round((Number(s.size) || 20) * scale)); ctx.font = `600 ${fsz}px ${fontStack}`; ctx.fillStyle = s.color || ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const wrapW = (isFinite(Number(s.boxW)) && Number(s.boxW) > 0 ? Number(s.boxW) : 360) * scale; const tLines = wrapCanvasLines(ctx, String(s.emoji || ''), wrapW); const tLh = Math.round(fsz * 1.28); const offsetTop = -((tLines.length - 1) * tLh) / 2; tLines.forEach((tl, ti) => ctx.fillText(tl, 0, offsetTop + ti * tLh));
          } else {
            const emSz = Math.max(20, Math.round((Number(s.size) || 46) * scale)); ctx.font = `${emSz}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(s.emoji || ''), 0, 0);
          }
          ctx.restore();
        }); return new Promise(resolve => {
          try {
            if (typeof canvas.toBlob === 'function') {
              canvas.toBlob(b => resolve(b || null), 'image/png');
            } else {
              resolve(null);
            }
          } catch (e) {
            resolve(null);
          }
        });
      });
    });
  }
  function attachImageBlobToSillyTavern(doc, blob, filename) {
    if (!doc || !blob) return { attachedVia: '', previewUrl: '' }; const Win = doc.defaultView || host; let previewUrl = ''; try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(blob);
      }
    } catch (e) { /* ignore */ }
    let attachedVia = ''; try {
      const FileCtor = (Win && Win.File) || (typeof File !== 'undefined' ? File : null); const DtCtor = (Win && Win.DataTransfer) || (typeof DataTransfer !== 'undefined' ? DataTransfer : null); if (FileCtor && DtCtor) {
        const file = new FileCtor([blob], filename || 'astaria-memo-page.png', { type: 'image/png' }); const dt = new DtCtor(); dt.items.add(file); const fileInp = doc.querySelector && doc.querySelector('#file_form_input'); if (fileInp) {
          try {
            fileInp.files = dt.files; const EvCtor = (Win && Win.Event) || (typeof Event !== 'undefined' ? Event : null); if (EvCtor && typeof fileInp.dispatchEvent === 'function') {
              fileInp.dispatchEvent(new EvCtor('change', { bubbles: true })); attachedVia = 'file_input';
            }
          } catch (e) { /* fallback next */ }
        }
        if (!attachedVia) {
          const sendTa = doc.querySelector && doc.querySelector('#send_textarea'); const ClipCtor = (Win && Win.ClipboardEvent) || (typeof ClipboardEvent !== 'undefined' ? ClipboardEvent : null); if (sendTa && ClipCtor && typeof sendTa.dispatchEvent === 'function') {
            try {
              const pasteEv = new ClipCtor('paste', { bubbles: true, cancelable: true, clipboardData: dt }); sendTa.dispatchEvent(pasteEv); attachedVia = 'textarea_paste';
            } catch (e) { /* ignore */ }
          }
        }
      }
    } catch (e) { /* ignore */ }
    try {
      const nav = (Win && Win.navigator) || (typeof navigator !== 'undefined' ? navigator : null); const ClipItemCtor = (Win && Win.ClipboardItem) || (typeof ClipboardItem !== 'undefined' ? ClipboardItem : null); if (nav && nav.clipboard && typeof nav.clipboard.write === 'function' && ClipItemCtor) {
        nav.clipboard.write([new ClipItemCtor({ 'image/png': blob })]).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    return { attachedVia, previewUrl };
  }

  return {
    loadCanvasStickerImage,
    renderMemoPageSnapshotBlob,
    attachImageBlobToSillyTavern
  };
}

module.exports = {
  MB_RULINGS,
  MB_TIER_LABELS,
  MB_FONTS,
  MB_TEXTURES,
  MB_TEXT_COLORS,
  MB_STICKER_PACKS,
  MB_STICKER_LABEL_TO_ICON,
  sanitizeFilename,
  compressImageFileToDataUrl,
  createMemoBookSnapshotHelpers
};
