'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseBookEntries } = require('../src/bookCatalog');
const { UI_ICON_PATHS, renderUiIcon } = require('../src/icons');
const { createInitialUiState } = require('../src/ui/host/domUtils');
const { ensureWorkbenchShell } = require('../src/ui/units/splitShellUnit');
const { createCodexPageRegistry, resolveTermCrossLink } = require('../src/ui/registry/codexPageRegistry');
const { registerBuiltinCodexPages } = require('../src/ui/pages/builtinCodexPages');
const { createBookCodexPage } = require('../src/ui/pages/bookCodexPage');
const { createMasterControlCodexPage } = require('../src/ui/pages/masterControlCodexPage');

function createStackDom() {
  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'path', 'circle', 'line', 'polygon', 'rect', 'ellipse']);

  function decodeEntities(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function makeEl(tag, doc) {
    const attrs = new Map();
    const classSet = new Set();
    const styleProps = new Map();
    const listeners = {};
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      nodeType: 1,
      ownerDocument: doc,
      parentNode: null,
      parentElement: null,
      children: [],
      value: '',
      placeholder: '',
      disabled: false,
      open: false,
      scrollTop: 0,
      offsetHeight: 36,
      selectionStart: 0,
      selectionEnd: 0,
      selectionDirection: 'none',
      _rawHtml: '',
      _text: '',
      style: {
        display: '',
        cssText: '',
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); }
      },
      classList: {
        add(...names) { names.forEach(n => n && classSet.add(n)); },
        remove(...names) { names.forEach(n => classSet.delete(n)); },
        toggle(name, force) {
          const on = force !== undefined ? Boolean(force) : !classSet.has(name);
          if (on) classSet.add(name); else classSet.delete(name);
          return on;
        },
        contains(name) { return classSet.has(name); }
      },
      setAttribute(k, v) {
        const str = String(v);
        attrs.set(k, str);
        if (k === 'id') el.id = str;
        if (k === 'class') {
          classSet.clear();
          str.split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        }
        if (k === 'value') el.value = str;
        if (k === 'placeholder') el.placeholder = str;
        if (k === 'disabled') el.disabled = true;
        if (k === 'open') el.open = true;
      },
      getAttribute(k) {
        if (k === 'class' && classSet.size) return Array.from(classSet).join(' ');
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'disabled') el.disabled = false;
        if (k === 'open') el.open = false;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode.children) {
          child.parentNode.children = child.parentNode.children.filter(c => c !== child);
        }
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() {
        if (el.parentNode && el.parentNode.children) {
          el.parentNode.children = el.parentNode.children.filter(c => c !== el);
        }
        el.parentNode = null;
        el.parentElement = null;
      },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener(type, fn) { if (listeners[type]) listeners[type] = listeners[type].filter(x => x !== fn); },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = null; },
      setSelectionRange(s, e, dir) { el.selectionStart = s; el.selectionEnd = e; if (dir) el.selectionDirection = dir; },
      get textContent() {
        if (el.children.length) return el.children.map(c => c.textContent).join('');
        return el._text;
      },
      set textContent(v) {
        el.children = [];
        el._text = String(v == null ? '' : v);
        el._rawHtml = el._text;
      }
    };

    Object.defineProperty(el, 'className', {
      get() { return Array.from(classSet).join(' '); },
      set(v) { el.setAttribute('class', v || ''); }
    });

    Object.defineProperty(el, 'innerHTML', {
      get() { return el._rawHtml; },
      set(v) {
        const html = String(v == null ? '' : v);
        el._rawHtml = html;
        el.children = [];
        el._text = '';
        const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)([^>]*?)(\/?)>|([^<]+)/g;
        const stack = [el];
        let m;
        while ((m = tokenRe.exec(html)) !== null) {
          if (m[0].startsWith('<!--')) continue;
          if (m[1]) {
            const closeName = m[1].toUpperCase();
            for (let i = stack.length - 1; i > 0; i--) {
              if (stack[i].tagName === closeName) {
                stack.length = i;
                break;
              }
            }
          } else if (m[2]) {
            const tagName = m[2].toLowerCase();
            const attrStr = m[3] || '';
            const selfClose = Boolean(m[4]) || VOID_TAGS.has(tagName);
            const node = makeEl(tagName, doc);
            const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
            let am;
            while ((am = attrRe.exec(attrStr)) !== null) {
              const ak = am[1];
              const av = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
              node.setAttribute(ak, decodeEntities(av));
            }
            stack[stack.length - 1].appendChild(node);
            if (!selfClose) stack.push(node);
          } else if (m[5]) {
            const txt = decodeEntities(m[5]);
            if (txt) {
              const tNode = makeEl('#text', doc);
              tNode.nodeType = 3;
              tNode._text = txt;
              stack[stack.length - 1].appendChild(tNode);
            }
          }
        }
      }
    });

    const matchSingle = (node, part) => {
      if (node.nodeType !== 1) return false;
      let rest = part.trim();
      if (!rest) return false;
      const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
      if (tagMatch) {
        if (node.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
        rest = rest.slice(tagMatch[0].length);
      }
      for (const idM of rest.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
        if (node.id !== idM[1] && node.getAttribute('id') !== idM[1]) return false;
      }
      for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
        if (!node.classList.contains(clsM[1])) return false;
      }
      for (const attrM of rest.matchAll(/\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]/g)) {
        if (attrM[2] !== undefined) {
          if (node.getAttribute(attrM[1]) !== attrM[2]) return false;
        } else if (!node.hasAttribute(attrM[1])) {
          return false;
        }
      }
      return true;
    };

    const matchChain = (node, chainStr) => {
      const segments = chainStr.trim().split(/\s+/);
      if (!matchSingle(node, segments[segments.length - 1])) return false;
      let cur = node.parentElement;
      for (let i = segments.length - 2; i >= 0; i--) {
        while (cur && !matchSingle(cur, segments[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    };

    el.querySelectorAll = selector => {
      const groups = String(selector || '').split(',').map(s => s.trim()).filter(Boolean);
      const out = [];
      const walk = parent => {
        for (const ch of parent.children || []) {
          if (ch.nodeType === 1 && groups.some(g => matchChain(ch, g))) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    };
    el.querySelector = selector => el.querySelectorAll(selector)[0] || null;
    return el;
  }

  const doc = {
    activeElement: null,
    defaultView: { innerWidth: 1280, innerHeight: 800, localStorage: { getItem: () => null, setItem: () => {} } },
    createElement: tag => makeEl(tag, doc)
  };
  doc.documentElement = makeEl('html', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.getElementById = id => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = sel => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
  return doc;
}

function makeSampleSixMacroBooks() {
  const rows = [
    {
      uid: 101,
      comment: '[DLC][书籍][编年长卷]',
      content: [
        '编号: 001',
        '外号: 帝国古纪',
        '状态: 启用',
        '背后的故事: “史官在星曜塔楼下记下了第一行字。”',
        '编年长卷:',
        '  书籍分类: 历史地理-历史编年',
        '  信息分级: 公开',
        '  装帧与版本: 坊间木刻本（普通）｜书房精装本（优良）｜皇家烫金特典本（稀有）',
        '  性质与神秘学定性: 无',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.85',
        '  关联词: 王朝纪年、星光之盾',
        '  核心定义: 记载古帝国建国历程的通识读本；早年特典版藏于艾瑟嘉德深宫，记载着一段隐秘魔法盟约。',
        '  出现大区: 奥古斯提姆帝国腹地、诺斯加德联盟',
        '  出现子区: 帝国东南沿海地带',
        '  出现城市/区域: 雾晶港',
        '  出现地貌: 城镇、圣地',
        '  外观特征: 坊间木刻本: 薄软草纸印册；书房精装本: 红布硬壳画册；皇家烫金特典本: 纯金与暗红天鹅绒压印纹章',
        '  正文章节:',
        '    第一卷·迷雾初开: 晨光洒在古老的城墙与魔法阵列之上。',
        '    第二卷·白城立约: 诸王在石殿前折剑立誓。',
        '  阅读收获: 熟悉帝国早期疆域变迁。'
      ].join('\n')
    },
    {
      uid: 102,
      comment: '[DLC][书籍][圣律礼赞]',
      content: [
        '编号: 002',
        '外号: 白昼圣咏',
        '状态: 启用',
        '背后的故事: “圣堂钟声响起时，见习修士都会翻开它。”',
        '圣律礼赞:',
        '  书籍分类: 宗教哲学-宗教经典',
        '  信息分级: 流通',
        '  装帧与版本: 圣堂素布本（普通）',
        '  性质与神秘学定性: 蕴含微弱圣律共鸣，夜间诵读可安抚心神',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.60',
        '  关联词: 圣殿祷文、晨曦礼拜',
        '  核心定义: 各大圣堂通用的日常赞美诗与戒律读本。',
        '  出现大区: 全大陆',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 城镇、圣地',
        '  外观特征: 洁白亚麻布封皮，书脊压印银色圣徽',
        '  正文章节:',
        '    首篇·晨钟礼词: 愿光辉照拂旅人。',
        '  阅读收获: 无'
      ].join('\n')
    },
    {
      uid: 103,
      comment: '[DLC][书籍][衔金之狮]',
      content: [
        '编号: 003',
        '外号: 金狮商报',
        '状态: 启用',
        '背后的故事: “银帆城交易所大钟敲响前，信使已守在印坊门外。”',
        '衔金之狮:',
        '  书籍分类: 文学民俗-期刊杂志',
        '  信息分级: 公开',
        '  更新日: 每周一、每周四',
        '  装帧与版本: 商埠双日折页报（普通）｜商行账房精装合订本（优良）',
        '  性质与神秘学定性: 无',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.85',
        '  关联词: 商业报、物价风向',
        '  核心定义: 金狮商会统筹发行的跨国商业大报；全赖商会遍布大陆的传讯晶石与炼金快船网络同步印行。',
        '  出现大区: 全大陆',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 城镇',
        '  外观特征: 商埠双日折页报: 淡金纸对折大报；商行账房精装合订本: 暗褐色硬皮季度档案册',
        '  正文章节:',
        '    头版·万国行市表: 更新粮食、矿产与超凡材料基准牌价。',
        '    尾版·金库钟声: 预告各大贸易都市近期拍卖名录。'
      ].join('\n')
    },
    {
      uid: 104,
      comment: '[DLC][书籍][百工锻冶考]',
      content: [
        '编号: 004',
        '外号: 炉火手札',
        '状态: 启用',
        '背后的故事: “老铁匠留给学徒的炭笔笔记。”',
        '百工锻冶考:',
        '  书籍分类: 自然百工-工艺制造',
        '  信息分级: 典藏',
        '  装帧与版本: 耐火牛皮卷（史诗）',
        '  性质与神秘学定性: 无',
        '  刷新模式: 按需唤醒',
        '  稀有权重: 0.30',
        '  关联词: 锻造配比、淬火工艺',
        '  核心定义: 详述高炉控温与合金折叠锻打的工坊实务手册。',
        '  出现大区: 萨赫拉赤金沙海',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 城镇、荒漠',
        '  外观特征: 厚实的焦褐耐火牛皮封套，搭扣为黄铜铸件',
        '  正文章节:',
        '    第一章·观火辨温: 以焰色判断炉膛温度。'
      ].join('\n')
    },
    {
      uid: 105,
      comment: '[DLC][书籍][星环秘仪纲要]',
      content: [
        '编号: 005',
        '外号: 七曜法典',
        '状态: 启用',
        '背后的故事: “高塔学派严禁外借的星曜魔法讲义。”',
        '星环秘仪纲要:',
        '  书籍分类: 超凡武学-魔法理论',
        '  信息分级: 孤本',
        '  装帧与版本: 星银秘银锁扣典籍（传说）',
        '  性质与神秘学定性: 书页记录了高阶星曜相位与以太回路共鸣律，需具备神秘学素养方可解读',
        '  刷新模式: 仅图鉴',
        '  稀有权重: 0.10',
        '  关联词: 星曜相位、法环回路',
        '  核心定义: 阐述星曜相位、炼金以太与高阶魔法阵拓扑结构的孤本手稿；卷末夹着前代大法师对魔力潮汐的推演秘注。',
        '  出现大区: 伯伦斯法环与雾晶港',
        '  出现子区: 无',
        '  出现城市/区域: 雾晶港',
        '  出现地貌: 城镇',
        '  外观特征: 镶嵌秘银星轨锁扣的深蓝绒面大开本，翻页时墨迹泛起星曜微芒',
        '  正文章节:',
        '    导论·以太与星轨: 星曜魔法并非凭空造物，而是引动高天回响。',
        '  阅读收获: 领悟星轨阵列的几何配平思路。'
      ].join('\n')
    },
    {
      uid: 106,
      comment: '[DLC][书籍][旧纪断章]',
      content: [
        '编号: 006',
        '外号: 失落黑页',
        '状态: 启用',
        '背后的故事: “无人知晓它从哪座沉没遗迹流出。”',
        '旧纪断章:',
        '  书籍分类: 秘闻禁书-禁忌残卷',
        '  信息分级: 失传',
        '  装帧与版本: 灰烬石板拓本（唯一）',
        '  性质与神秘学定性: 触碰墨迹会听见旧纪低语',
        '  刷新模式: 仅图鉴',
        '  稀有权重: 0',
        '  关联词: 沉没纪元',
        '  核心定义: 仅存数页残片的远古纪事拓本。',
        '  出现大区: 萨赫拉赤金沙海',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 遗迹',
        '  外观特征: 灰白色石板拓印残页，边缘呈焦黑状',
        '  正文章节:',
        '    残页其一·无星之夜: 当最后一座灯塔熄灭，海面归于沉寂。'
      ].join('\n')
    }
  ];
  return parseBookEntries(rows).map(b => ({
    ...b,
    isPublishedToday: b.id === '003'
  }));
}

test('书籍图鉴页注册、零彩色 Emoji 图标契约与 stripOccultClause 死代码清理', () => {
  assert.ok(UI_ICON_PATHS.book_tome, 'icons.js provides monochrome book_tome SVG path');
  assert.match(renderUiIcon('book_tome', 16), /<svg\b[^>]*data-aw-ui-icon="book_tome"/);

  const loreArticleSrc = fs.readFileSync(path.join(__dirname, '../src/ui/units/loreArticleUnit.js'), 'utf8');
  assert.ok(!loreArticleSrc.includes('stripOccultClause'), 'dead code stripOccultClause is completely removed from loreArticleUnit.js');

  const bookPageSrc = fs.readFileSync(path.join(__dirname, '../src/ui/pages/bookCodexPage.js'), 'utf8');
  assert.doesNotMatch(bookPageSrc, /[\u{1F300}-\u{1FAFF}]/u, 'bookCodexPage.js contains 0 colored Emoji characters');

  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, occultEnabled: false } : {})
    }
  };
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api }
  };
  const registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  const registeredIds = registerBuiltinCodexPages(ctx, registry);

  assert.ok(registeredIds.includes('book'), 'registerBuiltinCodexPages registers book page');
  const visibleIds = registry.getVisiblePages(ctx).map(p => p.id);
  assert.deepEqual(visibleIds, ['weather', 'creature', 'phenology', 'material', 'book', 'master'], 'book tab sits cleanly between material and master');
  assert.equal(resolveTermCrossLink({ api }, '衔金之狮'), 'book', 'resolveTermCrossLink resolves book names to book domain');
});

test('6 大一级分类分组、5 档信息分级徽章、今日新刊标记与 codexSearchBuildGeoTokens 检索', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();

  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, occultEnabled: false } : {})
    }
  };

  let registry;
  let shell;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    onSearchInput: val => registry.handleSearchInput(val)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  shell = ensureWorkbenchShell(modal, ctx);
  registry.renderActivePage(shell, { domainChanged: true });

  // 1. All 6 macro-categories rendered in canonical order
  const groupHeaders = shell.bodyDiv.querySelectorAll('[data-aw-dir-group]');
  assert.deepEqual(
    groupHeaders.map(el => el.getAttribute('data-aw-dir-group')),
    ['历史地理', '宗教哲学', '文学民俗', '自然百工', '超凡武学', '秘闻禁书'],
    'renders all 6 canonical macro-category groups in order'
  );

  // 2. All 5 infoTier badges + 今日新刊 badge present in left directory
  const listEl = shell.bodyDiv.querySelector('.aw-book-list');
  assert.ok(listEl, 'renders .aw-book-list directory container');
  for (const tier of ['公开', '流通', '典藏', '孤本', '失传']) {
    assert.ok(listEl.querySelector(`[data-aw-book-tier="${tier}"]`), `directory displays infoTier badge ${tier}`);
  }
  const periodicalRow = listEl.querySelector('[data-aw-book-pick="003"]');
  assert.ok(periodicalRow && periodicalRow.textContent.includes('金狮商报'), 'directory item shows alias 外号');
  assert.ok(periodicalRow && periodicalRow.textContent.includes('期刊杂志'), 'directory item shows subCategory');
  assert.ok(periodicalRow.querySelector('[data-aw-book-fresh="1"]'), 'periodical published today displays 今日新刊 badge');

  // 3. Search: alias, relatedTerms, chapter title, and codexSearchBuildGeoTokens (excluding 全大陆 from single-region search)
  registry.handleSearchInput('金狮商报');
  let picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003'], 'searching alias 金狮商报 matches 003 衔金之狮');

  registry.handleSearchInput('星光之盾');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['001'], 'searching relatedTerm 星光之盾 matches 001');

  registry.handleSearchInput('万国行市表');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003'], 'searching chapter title 万国行市表 matches 003');

  registry.handleSearchInput('萨赫拉赤金沙海');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['004', '006'], 'region search matches regional books and excludes 全大陆 unrestricted books (002, 003)');

  registry.handleSearchInput('伯伦斯法环');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.ok(picks.includes('005') && !picks.includes('003'), 'city/region upward geo token search matches 伯伦斯法环与雾晶港');

  registry.handleSearchInput('');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 6, 'clearing search restores all 6 books');
});

test('详情页书名下方核心胶囊精简、无破图单色铭牌、正文区零胶囊去“圈圈疲劳”书卷排版', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();

  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, occultEnabled: false } : {})
    }
  };
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api }
  };
  const registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  const shell = ensureWorkbenchShell(modal, ctx);
  registry.renderActivePage(shell, { domainChanged: true });

  const reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader, 'renders right detail reader pane');

  // 0. Header pills under book title: ONLY category + infoTier for non-periodical 001 (refreshMode moved to metaRows)
  const headerChipsBox = reader.querySelector('.aw-codex-detail-chips');
  assert.ok(headerChipsBox, 'renders .aw-codex-detail-chips under book title');
  const headerPills001 = headerChipsBox.querySelectorAll('.aw-tag-pill');
  assert.deepEqual(
    headerPills001.map(el => el.textContent),
    ['历史地理 · 历史编年', '公开'],
    'non-periodical book header pills only keep category and infoTier (refreshMode excluded)'
  );
  assert.equal(headerChipsBox.querySelector('[data-aw-book-pill="refreshMode"]'), null, 'refreshMode is removed from headerPills');

  // Entire right-pane body below headerPills has ZERO .aw-lore-chip and ZERO .aw-tag-pill
  const detailBody = reader.querySelector('.aw-codex-detail-body');
  assert.ok(detailBody, 'renders .aw-codex-detail-body');
  assert.equal(detailBody.querySelectorAll('.aw-lore-chip').length, 0, 'zero .aw-lore-chip bubbles anywhere in book detail body');
  assert.equal(detailBody.querySelectorAll('.aw-tag-pill').length, 0, 'zero .aw-tag-pill bubbles anywhere in book detail body');

  // Plain-text metadata table rows (infoTier, aliases, relatedTerms, refreshMode, rarityWeight)
  assert.equal(reader.querySelector('[data-aw-book-meta="infoTier"] .aw-lore-v').textContent, '公开');
  assert.equal(reader.querySelector('[data-aw-book-meta="aliases"] .aw-lore-v').textContent, '帝国古纪');
  assert.equal(reader.querySelector('[data-aw-book-meta="relatedTerms"] .aw-lore-v').textContent, '王朝纪年 · 星光之盾');
  assert.equal(reader.querySelector('[data-aw-book-meta="refreshMode"] .aw-lore-v').textContent, '按需唤醒');
  assert.equal(reader.querySelector('[data-aw-book-meta="rarityWeight"] .aw-lore-v').textContent, '0.85');

  // 1. Monochrome emblem frame with zero <img> or .aw-codex-img-box
  assert.ok(reader.querySelector('.aw-cd-emblem-frame.aw-book-emblem-frame'), 'renders monochrome book emblem frame');
  assert.equal(reader.querySelector('img'), null, 'renders zero <img> tags (no empty or broken image box)');
  assert.equal(reader.querySelector('.aw-codex-img-box'), null, 'renders zero .aw-codex-img-box containers');

  // 2. Compact geo summary + folded details.aw-resource-geo-details with plain key-value text (zero .aw-lore-chip)
  const compactGeo = reader.querySelector('.aw-resource-compact-summary[data-aw-book-geo-summary="1"]');
  assert.ok(compactGeo && compactGeo.textContent.includes('流通范围：') && compactGeo.textContent.includes('地貌：'), 'renders compact geo & biome summary line');

  const geoDetails = reader.querySelector('details.aw-lore-details.aw-resource-geo-details[data-aw-book-geo-details="1"]');
  assert.ok(geoDetails, 'renders details.aw-lore-details.aw-resource-geo-details');
  assert.equal(geoDetails.hasAttribute('open'), false, 'geo details is folded by default');
  assert.equal(geoDetails.querySelectorAll('.aw-lore-chip').length, 0, 'geo details contains zero .aw-lore-chip');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="regions"] .aw-lore-k').textContent, '出现大区');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="regions"] .aw-lore-v').textContent, '奥古斯提姆帝国腹地、诺斯加德联盟');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="subRegions"] .aw-lore-k').textContent, '出现子区');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="subRegions"] .aw-lore-v').textContent, '帝国东南沿海地带');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="places"] .aw-lore-k').textContent, '出现城市/区域');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="places"] .aw-lore-v').textContent, '雾晶港');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="biomes"] .aw-lore-k').textContent, '出现地貌');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="biomes"] .aw-lore-v').textContent, '城镇、圣地');

  const dossier = reader.querySelector('.aw-book-dossier');
  assert.ok(dossier && !dossier.textContent.includes('出现大区') && !dossier.textContent.includes('出现子区'), 'geo fields are never dumped into dossier body prose');

  // 3. Multi-version bindings paired with appearances + book-scroll typography (.aw-book-binding-name-text + .aw-book-quality-mark)
  const bindingCards = reader.querySelectorAll('[data-aw-book-binding]');
  assert.equal(bindingCards.length, 3, 'renders 3 paired binding cards for 3-edition book');
  assert.equal(bindingCards[0].getAttribute('data-aw-book-binding'), '坊间木刻本');
  assert.equal(bindingCards[0].getAttribute('data-aw-book-binding-quality'), '普通');
  assert.equal(bindingCards[0].querySelector('.aw-book-binding-name-text').textContent, '坊间木刻本');
  assert.equal(bindingCards[0].querySelector('.aw-book-quality-mark').textContent, '普通');
  assert.ok(bindingCards[0].textContent.includes('薄软草纸印册'));
  assert.equal(bindingCards[2].getAttribute('data-aw-book-binding'), '皇家烫金特典本');
  assert.equal(bindingCards[2].getAttribute('data-aw-book-binding-quality'), '稀有');
  assert.equal(bindingCards[2].querySelector('.aw-book-quality-mark').textContent, '稀有');
  assert.ok(bindingCards[2].textContent.includes('纯金与暗红天鹅绒压印纹章'));

  // 4. Dual-layer coreDefinition (.aw-book-layer-label) + backstory quote + chapters (.aw-book-chapter-title) + readingGain
  assert.ok(reader.querySelector('.aw-lore-quote.aw-book-backstory').textContent.includes('史官在星曜塔楼下记下了第一行字'));
  assert.equal(reader.querySelector('[data-aw-book-def="public"] .aw-book-layer-label').textContent, '表层记述');
  assert.ok(reader.querySelector('[data-aw-book-def="public"]').textContent.includes('记载古帝国建国历程的通识读本'));
  assert.equal(reader.querySelector('[data-aw-book-def="hidden"] .aw-book-layer-label--hidden').textContent, '暗层真意');
  assert.ok(reader.querySelector('[data-aw-book-def="hidden"]').textContent.includes('记载着一段隐秘魔法盟约'));
  const chapters = reader.querySelectorAll('[data-aw-book-chapter]');
  assert.equal(chapters.length, 2, 'renders 2 chapter blocks');
  assert.equal(chapters[0].querySelector('.aw-book-chapter-title').textContent, '第一卷·迷雾初开');
  assert.ok(reader.querySelector('[data-aw-book-gain="1"]').textContent.includes('熟悉帝国早期疆域变迁'));

  // 5. Switch to periodical published today (003 衔金之狮): headerPills show 4 core pills, meta table shows plain text（今日新刊）
  const pageState = registry.getPageState('book');
  pageState.selectedId = '003';
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });

  const reader003 = shell.bodyDiv.querySelector('.aw-codex-reader');
  const headerPills003 = reader003.querySelectorAll('.aw-codex-detail-chips .aw-tag-pill');
  assert.deepEqual(
    headerPills003.map(el => el.textContent),
    ['文学民俗 · 期刊杂志', '公开', '更新日：每周一、每周四', '今日新刊'],
    'today periodical header pills strictly keep category, infoTier, 更新日 and 今日新刊'
  );
  assert.equal(reader003.querySelector('[data-aw-book-meta="publishSchedule"] .aw-lore-v').textContent, '每周一、每周四（今日新刊）');
  assert.equal(reader003.querySelector('.aw-codex-detail-body').querySelectorAll('.aw-lore-chip, .aw-tag-pill').length, 0, 'periodical detail body also has zero .aw-lore-chip / .aw-tag-pill');
});

test('神秘学开关严格联动：关闭仅隐藏定性栏，完整保留正文中所有魔法/星曜/炼金超凡描写', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  let occultOn = false;

  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, occultEnabled: occultOn } : {})
    }
  };
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api }
  };
  const registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  const shell = ensureWorkbenchShell(modal, ctx);

  // Select book 005 (has occultNote AND rich 星曜 / 魔法 / 炼金 / 魔力潮汐 prose across fields)
  const pageState = registry.getPageState('book');
  pageState.selectedId = '005';

  // Case A: occultEnabled = false
  registry.renderActivePage(shell, { domainChanged: true });
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'occult section is hidden when occultEnabled is false');
  assert.ok(!reader.textContent.includes('性质与神秘学定性'), 'occult heading is absent when occultEnabled is false');
  for (const preservedPhrase of [
    '高塔学派严禁外借的星曜魔法讲义',
    '阐述星曜相位、炼金以太与高阶魔法阵拓扑结构的孤本手稿',
    '魔力潮汐的推演秘注',
    '翻页时墨迹泛起星曜微芒',
    '星曜魔法并非凭空造物'
  ]) {
    assert.ok(reader.textContent.includes(preservedPhrase), `occultEnabled=false MUST preserve magical prose verbatim: "${preservedPhrase}"`);
  }

  // Case B: occultEnabled = true on book 005 (non-empty occultNote !== '无') -> shows occult section
  occultOn = true;
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const occultSec = reader.querySelector('[data-aw-book-occult="1"]');
  assert.ok(occultSec && occultSec.textContent.includes('高阶星曜相位与以太回路共鸣律'), 'occult section renders when occultEnabled=true and occultNote is valid');

  // Case C: occultEnabled = true on book 001 (occultNote === '无') -> still hidden!
  pageState.selectedId = '001';
  ctx.UI._codexDataRevision += 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'occult section stays hidden when occultNote is 无 even if occultEnabled=true');
});

test('总控页同步体现 book 世界书籍模块开关与 capBook (0-2) 虚拟蓝灯配额调节', async () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  let bookDomainEnabled = true;
  let materialDomainEnabled = true;
  let quota = {
    version: 1,
    revision: 1,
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
  };
  let savedPatch = null;

  let masterPage;
  let shell;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'master' }),
    opts: {
      api: {
        pool: {
          isDomainEnabled: id => (id === 'book' ? bookDomainEnabled : materialDomainEnabled),
          setDomainEnabled: async (id, next) => {
            if (id === 'book') bookDomainEnabled = Boolean(next);
            if (id === 'material') materialDomainEnabled = Boolean(next);
            return Boolean(next);
          }
        },
        store: {
          getPrefs: () => ({ pureChassis: false, occultSystemEnabled: false }),
          subscribe: () => () => {},
          getWakeQuotaConfig: () => quota,
          setWakeQuotaConfig: async (patch, { expectedRevision } = {}) => {
            savedPatch = patch;
            quota = Object.assign({}, quota, patch, { revision: (expectedRevision || 0) + 1 });
            return quota;
          }
        }
      }
    },
    renderAll: () => masterPage.render(ctx, shell, {}, { forceRebuild: true })
  };

  shell = ensureWorkbenchShell(modal, ctx);
  masterPage = createMasterControlCodexPage(ctx);
  masterPage.render(ctx, shell, {}, { domainChanged: true });

  const bookToggle = shell.bodyDiv.querySelector('[data-aw-mod="book"]');
  assert.ok(bookToggle, 'master control renders [data-aw-mod="book"] toggle');
  assert.equal(bookToggle.textContent, '已开启');

  await bookToggle.onclick({ stopPropagation() {} });
  assert.equal(bookDomainEnabled, false, 'clicking book toggle calls setDomainEnabled("book", false)');
  assert.equal(shell.bodyDiv.querySelector('[data-aw-mod="book"]').textContent, '已关闭');

  const capBookInp = shell.bodyDiv.querySelector('input[data-aw-wake-quota="capBook"]');
  assert.ok(capBookInp, 'master control renders capBook quota input');
  assert.equal(capBookInp.getAttribute('min'), '0');
  assert.equal(capBookInp.getAttribute('max'), '2');
  assert.equal(capBookInp.value, '2');

  capBookInp.value = '1';
  capBookInp.oninput({ stopPropagation() {} });
  await shell.bodyDiv.querySelector('[data-aw-wake-quota-save="1"]').onclick({ stopPropagation() {} });
  assert.equal(savedPatch.capBook, 1, 'saving wake quota submits capBook=1');
  assert.equal(quota.capBook, 1);
});
