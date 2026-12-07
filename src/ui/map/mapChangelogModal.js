// Built-in changelog content, version-synced changelog modal, and player feedback markdown formatter.

const {
  esc,
  AW_CHANGELOG_CUR_KEY,
  AW_CHANGELOG_PREV_KEY,
  AW_CHANGELOG_BUILT_VER_KEY,
  getUiStorage
} = require('../host/domUtils');
const { SCRIPT_VERSION } = require('../../versioning');
const { resolveCodexOwnerDoc, mountOverlayPortal } = require('../host/docBridge');

const BUILT_IN_CHANGELOG_V155 = [
  '# 【版本安装须知】',
  '本拓展的所有前端视觉与交互模块均采用完全独立解绑设计：你可以随时在总控关闭任意或全部前端界面（地图世界视图、正文世界浮窗、掌中星轨典籍、手账本）。',
  '',
  '关闭视觉界面不会影响世界书同步、五大类生态推演、虚拟蓝灯唤醒与剧情运行。即便把前端界面全部关掉，后台也会照常运转一切核心内容。请根据设备性能与个人阅读习惯按需开启。',
  '',
  '---',
  '# 欢迎来到《阿斯塔利亚 · 世界 2.0.3》',
  '无额外 API 调用，日常 Token 稳居 1000 以内。单脚本日常静态底色实测约 300 至 400 Tokens，连同常驻世界天象总览日常合计约 580 至 680 Tokens；按需唤醒默认 800 Tokens 封顶护栏，最高支持开放至 4000 Tokens。',
  '',
  '从单一气象蜕变为五大类活世界底座（天象、现象、魔物、植物、材料，图鉴合编为四大分页外加总控）：由 1.6.2 的 106 条纯天气脚本全面重构升级为 80 余个内核与界面模块；主世界书内置 249 条（248 启用），配合可选独立魔兽拓展 112 条（111 启用全配图生灵），支持单条散装世界书与 5 合 1 总集世界书双轨无缝运行，覆盖 13 大区、53 子区与 19 类标准地貌。',
  '',
  '四大独立前端模块：掌中星轨典籍（图鉴、制作台与总控）、地图世界视图、正文随文浮窗、旅途手账本。',
  '',
  '---',
  '## v2.0.3 5合1总集双轨适配 · 星穹仅图鉴与日历横幅回归 · 背包别名收录与浮窗全文阅读（脚本升级 · 兼容散装与总集世界书）',
  '',
  '### 1. 5 合 1 总集与散装世界书双轨无缝兼容',
  '完整对接阿斯塔利亚世界书 5 合 1 互转工具格式，自动识别天象、现象、生物、植物、材料五大总集容器与分卷结构，在内存中进行零损耗虚拟拆包，完整继承原始编号、外号别名与启用停用状态。',
  '',
  '无论是沿用传统的数百条散装世界书，还是切换为浓缩的 5 合 1 总集世界书，生态抽选、虚拟蓝灯、图鉴查阅、正文浮窗以及通用制作台的原位块编辑保存均可双轨平顺运行。',
  '',
  '### 2. 星穹天象转为仅图鉴静态典藏 · 霞光雨后初晴门禁 · 预报回写同步',
  '遵照世界书条目声明，星穹天象全面转为仅图鉴静态保留模式：不再进入大区与局部随机抽签池，不在预报面板展示误导性的随机抽签概率，也不主动挤占每轮天象名额，同时完整保留图鉴翻阅与正文随文浮窗词典功能。',
  '',
  '收紧自然天象霞光的触发门槛为雨后初晴硬门禁，仅在刚经历雨雪、雷暴或风沙转晴时方可显现，不再于普通清晨或黄昏高频误触发。',
  '',
  '修复普通天象覆写基础天气时的预报同步：当非灾厄、非局部惊喜的天象改写当前基础天色时，同步回写当日首日预报与时段显示，彻底消除面板预报与实际注入天色不一致的问题。',
  '',
  '### 3. 左下角星象日历小窗回归 · 广度大型现象横幅 · 社区实时星历对齐',
  '修复未挂载社区实时星历时地图左下角空白的问题：未启用实时星历世界书时，自动保底呈现经典的阿斯塔利亚星象历小窗（展示纪元年月日、赤银青三月相、星环与双星状态及近期星象预报，仅作前端展示绝不强注正文）；启用社区菲欧娜实时星历时则自动切换为实时星历详情，并剥除天体名称外层高亮括号以防错位。',
  '',
  '魔力涨潮、世界树盛放等高广度或显著现象触发时，严格按经典主横幅视觉样式接入地图左下角横幅区，直接展示条目名称与持续时间。',
  '',
  '### 4. 主角背包与外号别名全链路收录 · 正文小浮窗取消 56 字截断',
  '新增主角背包只读扫描兜底：自动只读识别状态栏主角背包中的持有物，并打通主名与外号、俗称、别名、次级触发词双向匹配（例如背包中持有颠茄即可点亮暗影颠茄，持有虹冠羽即可点亮对应条目），同时确保脚本当轮主动递出的现象与天象稳定点亮，生物打框识别自动跟随用户自定义括号偏好。',
  '',
  '彻底移除正文随文小浮窗的 56 字硬截断与掐尾省略号，补齐外观特征与核心定义提取；点开夜之眼等长词条浮窗后，可在滑动栏内直接上下滚动阅读完整正文。',
  '',
  '### 5. 词表单一真源收敛 · 世界书主权回归 · 调试日志去重折叠',
  '将散落在各处的中文枚举、地形别名与括号配置统一收敛至目录真源，清理已废弃的旧预设死条目；确立世界书主权优先级，凡世界书条目写明的大区、月份、时段与层级均绝对覆盖内置旧兜底，并支持从世界书配置条目动态覆写六大结界说明与物候景象叙事句；开发者调试日志对多子区重复落选原因做归并折叠，查阅更加清爽。',
  '',
  '---',
  '## v2.0.2 开局待命与天象强守护 · 全图鉴回滚与锐利画质 · 完整蓝灯与社区星历联动',
  '',
  '### 1. 开局静默待命与天象强守护',
  '新开局首楼尚未在状态栏产出真实世界时间前，脚本保持等待首楼世界时间同步的静默待命态，不盲摇假日期、不提前抽池、不发提示词干扰开场、也不误点亮图鉴；一旦首楼落盘真实时间立即自动接管。将当前天象注入拉齐至对话最近端并收紧自由让步准则。',
  '',
  '### 2. 删楼全图鉴回滚 · 防剧透锁死 · 告别弹窗小字发虚',
  '补齐天象、现象、植物、材料四域的首次点亮楼层记录，删楼或重骰时自动恢复暗态；未正式收录的魔物即便使用偷偷看也严格保持纯黑剪影且无法点开原彩大图；双页书壳与浮窗全程对齐整数像素，消除系统缩放下的小字发虚。',
  '',
  '### 3. 虚拟蓝灯告别截断 · 伴生必现与生态族 · 正文浮窗修复',
  '虚拟蓝灯、问正文与告诉正文全面取消固定字数硬截断，剥除内部规则段后整条完整递交，仅由单轮总 Token 预算护栏统一兜底；支持生物必现牵引与可选生态族共享名额；神秘学开关默认设为关闭。',
  '',
  '### 4. 联动社区实时星历 · 体积瘦身与免重导升级',
  '移除脚本自造的硬编码星穹节点注入，改由前端只读识别并展示社区实时星历；正式版单文件脚本无损精简注释与空白缩进，包体净降约 360 KiB。',
  '',
  '---',
  '## v2.0.1 性能跃迁与双端交互全面修缮',
  '',
  '重构聊天变量读取为脚本级增量缓存，图鉴展开与多域切换响应大幅提速；图鉴在手机浏览器与桌面窄窗下改用真全屏自适应布局与全屏遮罩；天象、生物、植物、现象、材料偷偷看行为统一，仅临时揭示当前所选单条。',
  '',
  '---',
  '## v2.0.0 五域生态合闸 · 物理权威与时光回溯 · 虚拟蓝灯 · 开卷典籍与通用制作台',
  '',
  '四时余弦平滑过渡与连续摄氏度体感由底层确定性演算；炽暖、严寒、旱燥、魔力、生态失衡五道 0 至 155 趋势槽随每轮天色蓄压流转；去关键词虚拟蓝灯按需静默递交精炼卡片；圣域结界 0% 刷怪、城邦街巷 4% 低频且独立分流市井伴生小生灵；侧边掌中星轨典籍支持跨窗拖拽与内置通用制作台。',
  '',
  '---',
  '### 常见疑问速查',
  '问：手机或低配设备觉得界面多，关掉前端后生态和蓝灯还会生效吗？',
  '答：100% 照常生效。所有前端窗口仅作视觉呈现与便捷操作，全部关闭后后台推演与世界书注入依然完整运行。',
  '',
  '问：散装世界书和 5 合 1 总集世界书需要改脚本设置吗？',
  '答：无需任何额外设置，脚本会自动识别散装条目与 5 合 1 总集容器，并在总控世界书体检中显示匹配状态。'
].join('\n');

function createMapChangelogModal(ctx) {
  const c = ctx || {};
  const getUI = () => (typeof c.getUI === 'function' ? c.getUI() : c.UI) || {};
  const getOpts = () => (typeof c.getOpts === 'function' ? c.getOpts() : c.opts) || {};
  const getHost = () => (typeof c.getHost === 'function' ? c.getHost() : c.host) || (typeof window !== 'undefined' ? window : null);

  function renderMiniMarkdown(md) {
    const inlineFmt = raw => {
      let s = esc(raw);
      s = s.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
      s = s.replace(/\*\*([^*]+)\*\*/g, (_, bold) => `<strong>${bold}</strong>`);
      return s;
    };
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inUl = false;
    const closeUl = () => { if (inUl) { out.push('</ul>'); inUl = false; } };
    for (const line of lines) {
      const t = line.trim();
      if (!t) { closeUl(); continue; }
      if (/^---+$/.test(t)) { closeUl(); out.push('<hr>'); continue; }
      if (t.startsWith('### ')) { closeUl(); out.push(`<h3>${inlineFmt(t.slice(4))}</h3>`); continue; }
      if (t.startsWith('## ')) { closeUl(); out.push(`<h2>${inlineFmt(t.slice(3))}</h2>`); continue; }
      if (t.startsWith('# ')) { closeUl(); out.push(`<h1>${inlineFmt(t.slice(2))}</h1>`); continue; }
      if (t.startsWith('> ')) { closeUl(); out.push(`<blockquote>${inlineFmt(t.slice(2))}</blockquote>`); continue; }
      if (t.startsWith('- ') || t.startsWith('* ')) {
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${inlineFmt(t.slice(2))}</li>`);
        continue;
      }
      closeUl();
      out.push(`<p>${inlineFmt(t)}</p>`);
    }
    closeUl();
    return out.join('');
  }

  function getChangelogStorage() {
    const UI = getUI();
    const host = getHost();
    try {
      return getUiStorage(host) || (resolveCodexOwnerDoc(host, UI)?.defaultView?.localStorage) || null;
    } catch (e) { return null; }
  }

  function syncBuiltInChangelog(curVer) {
    try {
      const st = getChangelogStorage();
      if (!st || typeof st.getItem !== 'function' || typeof st.setItem !== 'function') return false;
      const v = String(curVer || '').trim();
      if (!v) return false;
      const prevBuiltVer = st.getItem(AW_CHANGELOG_BUILT_VER_KEY);
      if (prevBuiltVer === v) return false;
      const oldCur = st.getItem(AW_CHANGELOG_CUR_KEY);
      if (oldCur && String(oldCur).trim() && String(oldCur) !== BUILT_IN_CHANGELOG_V155) {
        st.setItem(AW_CHANGELOG_PREV_KEY, String(oldCur));
      }
      if (typeof st.removeItem === 'function') st.removeItem(AW_CHANGELOG_CUR_KEY);
      else st.setItem(AW_CHANGELOG_CUR_KEY, '');
      st.setItem(AW_CHANGELOG_BUILT_VER_KEY, v);
      return Boolean(prevBuiltVer);
    } catch (e) { return false; }
  }

  function readChangelogStore(key, fallback) {
    try {
      const st = getChangelogStorage();
      const v = st && st.getItem(key);
      return v && String(v).trim() ? String(v) : fallback;
    } catch (e) { return fallback; }
  }

  function writeChangelogStore(key, val) {
    try {
      const st = getChangelogStorage();
      if (st && typeof st.setItem === 'function') st.setItem(key, String(val));
    } catch (e) { /* ignore */ }
  }

  function checkAutoPopupChangelog() {
    const opts = getOpts();
    return syncBuiltInChangelog(opts.scriptVersion || SCRIPT_VERSION || '1.6.2');
  }

  function formatFeedbackMarkdown(curVer) {
    const UI = getUI();
    const host = getHost();
    const catLabels = {
      bug: '使用 Bug 反馈',
      opt: '功能优化建议',
      idea: '天象灵感投递',
      auth: '授权 / 合作联系',
      other: '其他综合反馈'
    };
    const catText = catLabels[UI.feedbackCategory] || '问题反馈';
    const ownerDoc = resolveCodexOwnerDoc(host, UI);
    const Win = (ownerDoc && ownerDoc.defaultView) || host;
    const vw = (Win && Win.innerWidth) || 0;
    const devSide = vw && vw <= 640 ? `手机端 (${vw}px)` : `桌面端 (${vw || '?'}px)`;
    const lines = [
      `## [${catText}] 《阿斯塔利亚 · 世界》 v${curVer}`,
      `- 运行环境：${devSide}`,
      `- 反馈分区：${catText}`,
      UI.feedbackContact ? `- 反馈称呼/联系：${UI.feedbackContact}` : '',
      `- 现象 / 内容描述：\n${UI.feedbackBody || '（未填写）'}`,
      UI.feedbackExpect ? `- 补充说明 / 期待效果：\n${UI.feedbackExpect}` : ''
    ].filter(Boolean);
    return lines.join('\n');
  }

  function renderChangelogModal() {
    const UI = getUI();
    const opts = getOpts();
    const doc = resolveCodexOwnerDoc(getHost(), UI);
    if (!doc) return;
    let cm = UI.changelogModal && UI.changelogModal.isConnected ? UI.changelogModal : doc.getElementById('__aw_changelog_modal__');
    if (!UI.changelogOpen) {
      if (cm && cm.style) cm.style.display = 'none';
      if (cm && typeof cm.remove === 'function') cm.remove();
      UI.changelogModal = null;
      return;
    }
    if (!cm) {
      cm = mountOverlayPortal(doc, getHost(), {
        id: '__aw_changelog_modal__',
        zLayer: 'CHANGELOG_MODAL',
        attrs: {
          'data-aw-ignore': '1',
          ...(doc !== UI.doc ? { 'data-aw-top-portal': '1' } : {})
        },
        sourceDoc: UI.doc || doc
      });
    }
    cm.onclick = ev => {
      if (ev && ev.target === cm) {
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      }
    };
    UI.changelogModal = cm;
    syncBuiltInChangelog(opts.scriptVersion || SCRIPT_VERSION || '1.6.2');
    const curMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
    const prevMd = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
    const trimmedCur = curMd.trim();
    const firstHr = trimmedCur.search(/\n---+\s*\n/);
    let pinMd = '';
    let bodyMd = trimmedCur;
    if (firstHr > 0 && /^#\s*【?版本安装须知/.test(trimmedCur)) {
      pinMd = trimmedCur.slice(0, firstHr).trim();
      bodyMd = trimmedCur.slice(firstHr).replace(/^\n---+\s*\n/, '').trim();
    }
    const pinHtml = pinMd ? `<div class="aw-notice-pin aw-md-view">${renderMiniMarkdown(pinMd)}</div>` : '';
    const contentHtml = UI.changelogEditMode
      ? `<textarea class="aw-fb-ta" data-aw-cl-editor="1" style="width:100%;box-sizing:border-box;min-height:240px;font-family:Consolas,'Noto Sans SC',monospace" placeholder="支持标准 Markdown 语法（# 【版本安装须知】、## 标题、- 列表、**加粗**、> 引用，可用 --- 分割顶部须知与正文）">${esc(UI.changelogDraft)}</textarea>`
      : `<div class="aw-md-view" data-aw-cl-rendered="1">${renderMiniMarkdown(bodyMd)}</div>`;
    const footBtns = UI.changelogEditMode
      ? '<button type="button" class="aw-mod-toggle aw-mod-toggle--on" data-aw-cl-save="1">确定并设为当前公告母版</button><button type="button" class="aw-chip" data-aw-cl-cancel="1">取消</button>'
      : `<button type="button" class="aw-chip" data-aw-cl-edit="1">编辑公告</button>${prevMd ? '<button type="button" class="aw-chip" data-aw-cl-restore="1">还原上一次公告</button>' : ''}<button type="button" class="aw-chip" data-aw-cl-copy="1">复制公告 Markdown</button>`;
    cm.innerHTML = `<div class="aw-changelog-card" data-aw-cl-card="1">
      <div class="aw-changelog-head">
        <span style="font-weight:800;font-size:13px">版本更新公告</span>
        <button type="button" class="aw-close-btn" data-aw-cl-close="1">✕</button>
      </div>
      <div class="aw-changelog-body">${pinHtml}${contentHtml}</div>
      <div class="aw-changelog-foot">${footBtns}${UI.changelogStatusMsg ? `<span class="aw-note-muted" style="margin-left:auto">${esc(UI.changelogStatusMsg)}</span>` : ''}</div>
    </div>`;
    cm.style.display = 'flex';

    const cBtn = cm.querySelector('[data-aw-cl-close]');
    if (cBtn) {
      cBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogOpen = false;
        UI.changelogEditMode = false;
        renderChangelogModal();
      };
    }
    const edTa = cm.querySelector('[data-aw-cl-editor]');
    if (edTa) {
      edTa.onclick = ev => ev.stopPropagation();
      edTa.oninput = () => { UI.changelogDraft = edTa.value; };
    }
    const edBtn = cm.querySelector('[data-aw-cl-edit]');
    if (edBtn) {
      edBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogDraft = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        UI.changelogEditMode = true;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const cancelBtn = cm.querySelector('[data-aw-cl-cancel]');
    if (cancelBtn) {
      cancelBtn.onclick = ev => {
        ev.stopPropagation();
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '';
        renderChangelogModal();
      };
    }
    const saveBtn = cm.querySelector('[data-aw-cl-save]');
    if (saveBtn) {
      saveBtn.onclick = ev => {
        ev.stopPropagation();
        const nextMd = String(UI.changelogDraft || '').trim();
        if (!nextMd) {
          UI.changelogStatusMsg = '公告内容不能为空';
          renderChangelogModal();
          return;
        }
        const beforeMd = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        if (beforeMd !== nextMd) writeChangelogStore(AW_CHANGELOG_PREV_KEY, beforeMd);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, nextMd);
        UI.changelogEditMode = false;
        UI.changelogStatusMsg = '已保存并设为当前公告母版';
        renderChangelogModal();
      };
    }
    const restoreBtn = cm.querySelector('[data-aw-cl-restore]');
    if (restoreBtn) {
      restoreBtn.onclick = ev => {
        ev.stopPropagation();
        const backup = readChangelogStore(AW_CHANGELOG_PREV_KEY, '');
        if (!backup) return;
        const current = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        writeChangelogStore(AW_CHANGELOG_CUR_KEY, backup);
        writeChangelogStore(AW_CHANGELOG_PREV_KEY, current);
        UI.changelogStatusMsg = '已还原为上一次保存的公告版本';
        renderChangelogModal();
      };
    }
    const copyBtn = cm.querySelector('[data-aw-cl-copy]');
    if (copyBtn) {
      copyBtn.onclick = ev => {
        ev.stopPropagation();
        const mdTxt = readChangelogStore(AW_CHANGELOG_CUR_KEY, BUILT_IN_CHANGELOG_V155);
        try {
          const nav = (doc && doc.defaultView && doc.defaultView.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
          if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
            nav.clipboard.writeText(mdTxt);
            UI.changelogStatusMsg = '已复制当前公告 Markdown';
          } else {
            UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码';
          }
        } catch (e) { UI.changelogStatusMsg = '可点击「编辑公告」全选复制源码'; }
        renderChangelogModal();
      };
    }
  }

  return {
    syncBuiltInChangelog,
    syncChangelogVersion: syncBuiltInChangelog,
    renderChangelogModal,
    checkAutoPopupChangelog,
    formatFeedbackMarkdown
  };
}

module.exports = {
  BUILT_IN_CHANGELOG_V155,
  createMapChangelogModal
};
