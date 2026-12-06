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
  '> 本拓展的所有前端视觉与交互模块均采用**完全独立解绑设计**：你可以随时在「总控」关闭任意或全部前端界面（地图世界视图、正文世界浮窗、掌中星轨典籍、手账本）。',
  '> 关闭视觉界面**不会影响**世界书同步、五域生态推演、虚拟蓝灯唤醒与剧情运行——即便把前端界面全部关掉，**后台也会照常运转一切核心内容**。请根据设备性能与个人阅读习惯按需开启。',
  '',
  '---',
  '# 欢迎来到《阿斯塔利亚 · 世界 2.0.2》',
  '- **无额外 API 调用** | **日常 Token 稳居 1000 以内**（单脚本日常静态底色实测约 `300–400 Tokens`，连同常驻《世界天象总览》日常合计约 `580–680 Tokens`；按需唤醒默认 `800 Tokens` 封顶护栏，最高支持开放至 `4000 Tokens`）',
  '- **从单一气象蜕变为五域活世界底座**：由 `1.6.2` 的 106 条纯天气脚本（12 个文件），全面重构升级为 **80 个内核与界面模块**；主世界书《世界的世界书》内置 **249 条**（248 启用：73 天象 / 22 灾厄 / 64 现象 / 51 材料 / 22 植物 / 16 精选生灵 / 1 总览），配合可选独立《魔兽拓展》**112 条**（111 启用全配图生灵），共计 **361 条（359 启用）**动态生态档案，覆盖 **13 大区 · 53 子区 · 19 类标准地貌**。',
  '- **四大独立前端模块**：**掌中星轨典籍（五域图鉴、制作台与总控） / 地图世界视图 / 正文随文浮窗 / 旅途手账本**。',
  '',
  '---',
  '## v2.0.2 开局待命与天象强守护 · 全图鉴回滚与锐利画质 · 完整蓝灯与社区星历联动（脚本热修 · 免重导世界书）',
  '',
  '### 1. 开局静默待命与天象强守护（压住模型忘天气、乱推天气）',
  '- **没拿到世界时间前绝不瞎算**：新开局首楼尚未在状态栏产出真实世界时间前，脚本保持干净的「等待首楼世界时间同步」静默待命态——不盲摇假日期、不提前抽天气与生灵池、不发提示词干扰开场、也不误点亮任何图鉴（待命期间仍可随时正常打开浏览图鉴与总控设置，并兼容酒馆助手严格楼层接口）；一旦首楼落盘真实时间，全套生态与界面立刻自动接管。',
  '- **当前天象近端强守护**：将 `<weather_current>` 注入位置拉齐至对话最近端，并收紧自由让步准则——只有玩家在当楼发言里主动改写天色时才顺着玩家走，严禁大模型沿用旧楼层 `<tp>` 或自己脑补晴雨覆盖当轮天气与已抽中的特殊天象。',
  '',
  '### 2. 删楼全图鉴回滚 · 防剧透锁死 · 告别弹窗小字发虚',
  '- **五域图鉴删楼同步回退**：补齐天象、现象、植物、材料四域的首次点亮楼层记录；现在删楼或重骰时，在被删楼层才刚点亮的词条会与魔物手札一样自动恢复暗态（更早楼层已收集的词条与手动永久点亮不受影响）。',
  '- **严锁未收录生灵原图**：未正式收录的魔物即便使用「偷偷看」临时阅读文字，配图也严格保持纯黑剪影且无法点开高清彩图，彻底堵死提前剧透。',
  '- **修复图鉴与总控小字发糊**：修复图鉴、总控弹窗与随文浮层在奇数窗口或系统缩放（125%/150%）下因半像素对齐导致的 10.5–11px 说明小字发虚，双页书壳全程对齐整数像素，阅读更锐利清晰。',
  '',
  '### 3. 虚拟蓝灯告别截断 · 伴生必现与生态族 · 正文浮窗修复',
  '- **整条完整递交，彻底告别 `…` 省略号**：虚拟蓝灯、「问正文」与「告诉正文」全面取消正文、名称、分类、品级、常规产地、栖息地与关联来源的固定字数硬截断——剥除内部规则段后整条原汁原味注入，仅由单轮总 Token 预算护栏（最高支持调至 `4000`）统一兜底，装不下宁可整条不塞也绝不把句子拦腰砍断。',
  '- **纯净蓝灯与默认开关优化**：被动蓝灯自动剔除天象/现象与 `仅图鉴` 条目的环境杂音；支持天象与现象通过 `生物:xxx[必现]` 牵引生灵登场，并支持可选 `生态族` 让同族生灵共享单份名额而不刷屏；神秘学总开关与神秘学蓝灯默认设为关闭，按需手动开启。',
  '- **正文随文浮窗全面恢复**：修复随文高亮浮窗在嵌套框架下找不到聊天区、词条多时点击卡顿，以及刷新后手动点亮的天气图鉴被冲掉的问题。',
  '',
  '### 4. 联动社区实时星历 · 体积瘦身与免重导升级',
  '- **联动社区实时星历（零重复注入）**：移除脚本自造的硬编码星穹节点注入，改由前端只读识别并展示社区《阿斯塔利亚星象与所在星系环境设定》EJS 实时星历（未挂载或未开启该世界书时，星象卡片自动静默隐藏，绝不报错或乱填假月相）；底层静态词典集中归档并预留作者扩展槽。',
  '- **产线包无损瘦身与免重导升级**：正式版单文件脚本无损精简注释与空白缩进，包体净降约 `360 KiB`；本版仅升级脚本至 `v2.0.2`，配套《世界的世界书》与《魔兽拓展》仍为 `v2.0.0`，**无需重新导入世界书**，在「总控」云端热更新或直接覆写脚本即可。',
  '',
  '---',
  '## v2.0.1 性能跃迁与双端交互全面修缮（脚本热修 · 免重导世界书）',
  '',
  '### 1. 图鉴打开与切页告别卡顿',
  '- **脚本级增量缓存**：重构聊天变量读取为脚本级增量缓存，避开每次切域 / 切词条触发的巨型变量深拷贝（`klona`），图鉴展开与多域切换响应大幅提速。',
  '',
  '### 2. 手机端与窄屏视口全面重做',
  '- **真全屏自适应布局**：图鉴在手机浏览器与桌面窄窗下改用真全屏自适应布局与全屏遮罩，兼容跨框架挂载与宿主外层 `transform` 变换，不再出现遮罩只盖半屏、顶栏被顶出屏幕。',
  '- **顶部分页标签恢复横向整排**：关闭 `×` 固定在标题行右上角；目录抽屉上下两块左右边对齐，词条标题不再被概率徽章挤成竖排折行。',
  '- **桌面端瘦身**：精简桌面端右下角缩放页脚。',
  '',
  '### 3. 五域「偷偷看」与联动细节校准',
  '- **五域行为统一**：天象、生物、植物、现象、材料五域「偷偷看」统一为左栏仅揭示当前所选单条，切走或关闭即恢复 `???`。',
  '- **细节修复**：跨宿主状态栏主题跟随、刷新后扉页不再重复弹出、搜索框占位动态同步，以及开发版自建地标图标渲染与套索按正式 53 区边界一键重置。',
  '',
  '### 4. 零折腾升级',
  '- **免重导世界书**：本版仅升级脚本至 `v2.0.1`，配套《世界的世界书》与《魔兽拓展》基准仍为 `v2.0.0`，玩家**无需重新导入世界书**；在「总控」云端热更新或直接覆写导入脚本即可。',
  '',
  '---',
  '## v2.0.0 五域生态合闸 · 物理权威与时光回溯 · 虚拟蓝灯 · 开卷典籍与通用制作台',
  '',
  '### 1. 权威物理气候核 · 五槽能量转化 · 删楼重骰精确回溯',
  '- **引擎气候唯一真值**：四时余弦平滑过渡、海陆热惯性与连续摄氏度体感由底层确定性演算，彻底杜绝大模型在状态栏乱写晴雨带偏世界天气；新档第 1 楼即完成全大陆微气候预热。',
  '- **五道 0-155 趋势槽与因果伴生**：炽暖、严寒、旱燥、魔力、生态失衡五槽随每轮天色暗中蓄压与跨槽流转（良恶解耦，满槽同样孕育丰饶奇景）；特殊天象与现象可通过 `[必现]` 因果牵引让伴生植物与材料自然浮现于屋檐草叶间（仅作环境视觉细节融入场景，未动手采集绝不强塞背包）。',
  '- **重骰与删楼无痕倒流**：天气轨迹、五槽蓄压、动态居所安全度、生灵碎片点亮进度与排入线索全部绑定楼层号，删楼或重骰自动精确回退，零穿帮残留。',
  '',
  '### 2. 去关键词「虚拟蓝灯」 · 市井伴生日常轨 · 荒野远景留白',
  '- **懂俗称的虚拟蓝灯**：彻底废除死板的绿灯关键词强触发。日常俗称或上下文擦过即可按需静默递交百字精炼小卡，严守产地与时令边界，绝不违背地理季节凭空刷在脚下；扫描楼层深度、单楼字符窗与各系统单轮配额均可在「总控 → 高级偏好」自由调节。',
  '- **城邦安全边界与市井伴生分流**：圣域结界 `0%` 刷怪、城邦街巷 `4%` 低频且严格限制体型空间；`魔宠 / 使魔 / 伴生` 无害小生灵彻底脱离刷怪池，进入独立的日常伴生轨（支持村落工坊内 1 至 2 只小家伙温馨同框点缀）。',
  '- **永远给玩家正文让路**：荒野初遇未收录生灵仅递交随天气变换的「远景掠影」而不报真名，走近互动后方逐块点亮全彩立绘与习性碎片；总控提供「纯底盘留白模式」与「神秘学总开关」，想专注日常感情戏时可一键静默全部超凡抽样。',
  '',
  '### 3. 全套防剧透遮罩 · 静默「问正文 / 告诉正文」 · 收录与入池彻底解耦',
  '- **黑影防剧透与无痕「偷偷看」**：图鉴与正文随文浮窗对未收录词条统一采用纯黑剪影与纯大类脱敏；点击「偷偷看」仅在眼前临时掀开遮罩，绝不污染存档真实收集进度。',
  '- **绝不覆盖草稿的「问正文」与主动排戏「告诉正文」**：点击「问正文」**不会清空或改写聊天输入框草稿**，仅在后台静默排入打听线索，并强制 AI 顺着在场角色的身份眼界自然作答，严禁超游背诵设定；点击「告诉正文」则可安排心仪词条在下一轮顺势登场。',
  '- **防看腻避让与「仅图鉴」自由**：支持已收录词条自动降权（`4%`）或暂退随机池，配备五域统一无剧透排序；确立全系统通用入池契约——标注 `刷新模式: 仅图鉴` 或不设刷新条件的剧情唯一生灵与第三方设定卡均可完整入驻图鉴并支持蓝灯唤醒，同时 **100% 脱离随机池**（清晰标示「仅图鉴 · 不随机刷新」）。',
  '',
  '### 4. 「翻开的星轨典籍」独立宿主 · 地图自建地标 · 零代码通用制作台',
  '- **脱离地图常驻顶层**：侧边「掌中星轨典籍」支持跨窗拖拽与贴边半隐，不开地图亦可随时翻阅全五域图鉴与总控；桌面端呈双页对称羊皮卷与书口烫金阶梯耳签，手机端自适应切换单页全高与左侧滑出目录；大地图支持 53 子区疆界高亮与玩家自建地标钉点。',
  '- **白话通用制作台与注入审计**：内置双页对称「通用制作台」，告别隐藏代码与正则，用自然中文与可视化控件即可编写词条并实时预览手账排版，更支持 `domain-manifest` 零代码扩展全新领域分页；开发者模式下可开启「每轮注入审计」，逐项核验门控、倍率与真实上传 Token 明细。',
  '',
  '---',
  '### 常见疑问速查',
  '- **Q：手机或低配设备觉得界面多，关掉前端后 2.0.0 的生态和蓝灯还会生效吗？**',
  '- **A**：100% 照常生效。所有前端窗口仅作视觉呈现与便捷操作，全部关闭后后台推演与世界书注入依然完整运行。',
  '- **Q：从 1.6.x 升级到 2.0.0 需要注意什么？**',
  '- **A**：请同步导入最新 2.0 配套《世界的世界书》（按需选配《魔兽拓展》），并在「总控」确认世界书体检状态匹配即可直接开玩。'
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
