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
const {
  createBookCodexPage,
  bookIsRestrictedInfoTier
} = require('../src/ui/pages/bookCodexPage');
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
      rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
      for (const clsM of rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
        if (!node.classList.contains(clsM[1])) return false;
      }
      rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');
      for (const attrM of rest.matchAll(/\[([a-zA-Z0-9_:-]+)(?:(\^=|\$=|\*=|=)"([^"]*)")?\]/g)) {
        const attrName = attrM[1];
        const op = attrM[2];
        const expected = attrM[3];
        if (!node.hasAttribute(attrName)) return false;
        if (op) {
          const actual = String(node.getAttribute(attrName) || '');
          if (op === '=' && actual !== expected) return false;
          if (op === '^=' && !actual.startsWith(expected)) return false;
          if (op === '$=' && !actual.endsWith(expected)) return false;
          if (op === '*=' && !actual.includes(expected)) return false;
        }
      }
      rest = rest.replace(/\[[a-zA-Z0-9_:-]+(?:(?:\^=|\$=|\*=|=)"[^"]*")?\]/g, '');
      if (rest.trim()) return false;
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
        '  关联词: 无',
        '  核心定义: 仅存数页残片的远古纪事拓本；实为旧纪终末灯塔守望者留下的禁忌遗言。',
        '  出现大区: 萨赫拉赤金沙海',
        '  出现子区: 无',
        '  出现城市/区域: 无',
        '  出现地貌: 遗迹',
        '  外观特征: 灰白色石板拓印残页，边缘呈焦黑状',
        '  正文章节:',
        '    残页其一·无星之夜: 当最后一座灯塔熄灭，海面归于沉寂。',
        '    残页其二·深渊回声: 石阶尽头的铁门永不再开启。',
        '  阅读收获: 知晓沉没遗迹石门封印的古老警告。'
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

test('极简两行筛选栏（3下拉+搜索框）与默认全遮罩/全览下两级地理检索', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  sampleBooks.push({
    ...sampleBooks[2],
    id: '007',
    codexId: 'book:007',
    name: '海雾周刊',
    aliases: ['雾港花边报'],
    relatedTerms: ['学派八卦'],
    chapters: [{ title: '头版·三院趣闻', text: '记录法环三院新近轶事。' }],
    isPeriodical: true,
    isPublishedToday: false
  });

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

  // 1. Strict 2-row filter bar: ZERO chip buttons, strictly 3 <select> controls + 1 search input
  assert.equal(shell.filtersDiv.querySelectorAll('[data-aw-book-periodical]').length, 0, 'periodical chip row is completely removed');
  assert.equal(shell.filterBtnsSpan.querySelectorAll('button').length, 0, 'zero chip buttons inside left filter controls row');
  const filterSelects = shell.filterBtnsSpan.querySelectorAll('select');
  assert.equal(filterSelects.length, 3, 'first row strictly contains 3 dropdowns: category + infoTier + sort');
  assert.equal(shell.filtersDiv.children.length, 2, 'filtersDiv has strictly 2 child rows (selects row + search row)');
  assert.ok(shell.filtersDiv.children[0] === shell.filterBtnsSpan, 'first row is filterBtnsSpan');
  assert.ok(shell.filtersDiv.children[1] === shell.searchRowDiv, 'second row is searchRowDiv');
  assert.ok(shell.searchRowDiv.children[0] === shell.searchInp, 'searchRowDiv contains searchInp');
  assert.equal(shell.mergePacksBtn, undefined, 'redundant 含拓展 mergePacksBtn is removed from shell');
  assert.equal(shell.filtersDiv.querySelector('[data-aw-cx-merge-packs]'), null, 'zero merge-packs capsule in filter toolbar');

  const catSelect = shell.filterBtnsSpan.querySelector('select[data-aw-book-filter="category"]');
  const tierSelect = shell.filterBtnsSpan.querySelector('select[data-aw-book-filter="infoTier"]');
  const sortSelect = shell.filterBtnsSpan.querySelector('select[data-aw-codex-sort="book"]');
  assert.ok(catSelect && tierSelect && sortSelect, 'renders category, infoTier, and book sort selects');

  const pageState = registry.getPageState('book');
  catSelect.value = 'periodical';
  catSelect.onchange({});
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['003', '007']);

  catSelect.value = 'today';
  catSelect.onchange({});
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['003']);

  catSelect.value = 'all';
  catSelect.onchange({});
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 7);

  // 2. Default unrevealed left directory masks ALL book titles & aliases (even 公开/流通) to "??? · 未知典籍"
  const listEl = shell.bodyDiv.querySelector('.aw-book-list');
  for (const tier of ['公开', '流通', '典藏', '孤本', '失传']) {
    assert.ok(listEl.querySelector(`[data-aw-book-tier="${tier}"]`), `directory displays non-spoiler infoTier badge ${tier}`);
  }
  const periodicalRow = listEl.querySelector('[data-aw-book-pick="003"]');
  assert.ok(periodicalRow.textContent.includes('??? · 未知典籍'), 'unrevealed 公开 book 003 displays ??? · 未知典籍');
  assert.ok(!periodicalRow.textContent.includes('衔金之狮') && !periodicalRow.textContent.includes('金狮商报'), 'unrevealed left row leaks ZERO book title or alias');
  assert.ok(periodicalRow.querySelector('[data-aw-book-fresh="1"]'), 'periodical published today displays 今日新刊 badge');

  // Header uses unified 已收录 X/N format and keeps 今日新刊 badge
  assert.ok(shell.headDiv.textContent.includes('已收录 0/7'), 'book header renders unified 已收录 X/N count');
  assert.ok(!shell.headDiv.textContent.includes('典藏 7 册'), 'old 典藏 N 册 header wording is replaced');
  assert.ok(shell.headDiv.textContent.includes('今日新刊 1'), 'keeps 今日新刊 N badge');

  // Anti-spoiler search when unrevealed: cannot reverse-search hidden titles/aliases/chapters OR masked binding names/descriptions
  registry.handleSearchInput('金狮商报');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 0, 'unrevealed alias cannot be reverse-searched');
  registry.handleSearchInput('薄软草纸印册');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 0, 'masked binding appearance cannot reverse-search unrevealed books');
  registry.handleSearchInput('001');
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['001'], 'non-spoiler book id remains searchable');
  registry.handleSearchInput('');

  // 3. Toggle top-bar [全览] -> full titles, aliases, and geo search work
  const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
  assert.ok(browseBtn, 'renders single header [全览] toggle');
  browseBtn.onclick({ stopPropagation() {} });

  const revealedRow = shell.bodyDiv.querySelector('[data-aw-book-pick="003"]');
  assert.ok(revealedRow.textContent.includes('衔金之狮') && revealedRow.textContent.includes('金狮商报'), '[全览] shows real title and alias in directory');

  registry.handleSearchInput('金狮商报');
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['003']);

  registry.handleSearchInput('星光之盾');
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['001']);

  registry.handleSearchInput('万国行市表');
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['003']);

  registry.handleSearchInput('萨赫拉赤金沙海');
  assert.deepEqual(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')), ['004', '006']);

  registry.handleSearchInput('伯伦斯法环');
  const geoPicks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.ok(geoPicks.includes('005') && !geoPicks.includes('003'));

  registry.handleSearchInput('');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 7);
});

test('右半区严格零重复与纹章纯装饰化（含已揭示书籍与空关联词省略校验）', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  const unlockedAll = Object.fromEntries(sampleBooks.map(b => [b.id, b]));

  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, unlocked: unlockedAll, occultEnabled: false } : {})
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

  const headerChipsBox = reader.querySelector('.aw-codex-detail-chips');
  assert.deepEqual(
    headerChipsBox.querySelectorAll('.aw-tag-pill').map(el => el.textContent),
    ['历史地理 · 历史编年', '公开']
  );
  assert.equal(headerChipsBox.querySelector('[data-aw-codex-share-story]'), null);

  const emblem = reader.querySelector('[data-aw-book-emblem="1"]');
  assert.ok(emblem && emblem.querySelector('svg[data-aw-ui-icon="book_tome"]'));
  assert.equal(emblem.textContent.trim(), '', 'emblem is pure monochrome icon with zero text');
  assert.equal(reader.querySelector('img'), null);
  assert.equal(reader.querySelector('.aw-codex-img-box'), null);

  for (const removedMetaKey of ['id', 'category', 'infoTier', 'aliases', 'publishSchedule', 'refreshMode', 'rarityWeight']) {
    assert.equal(reader.querySelector(`[data-aw-book-meta="${removedMetaKey}"]`), null);
  }
  const metaRows001 = reader.querySelectorAll('.aw-book-meta-table .aw-lore-tr');
  assert.equal(metaRows001.length, 1);
  assert.equal(reader.querySelector('[data-aw-book-meta="relatedTerms"] .aw-lore-v').textContent, '王朝纪年 · 星光之盾');

  const detailBody = reader.querySelector('.aw-codex-detail-body');
  assert.equal(detailBody.querySelectorAll('.aw-lore-chip').length, 0);
  assert.equal(detailBody.querySelectorAll('.aw-tag-pill').length, 0);

  // Switch to book 006 (关联词: 无): .aw-book-meta-table omitted
  const pageState = registry.getPageState('book');
  pageState.selectedId = '006';
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  const reader006 = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader006.querySelector('.aw-book-meta-table'), null);
  assert.ok(!reader006.textContent.includes('关联词条'));
});

test('彻底全遮罩高保密契约：所有书籍（含公开/流通）默认全遮罩，仅露无字纹章+装帧外观+胶囊；无偷看全部暗线按钮；单块偷看与唯一全览均纯内存复位', () => {
  for (const openTier of ['公开', '流通']) {
    assert.equal(bookIsRestrictedInfoTier(openTier), false);
  }
  for (const secretTier of ['典藏', '孤本', '失传', '隐秘', '禁书']) {
    assert.equal(bookIsRestrictedInfoTier(secretTier), true);
  }

  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();

  let savePrefsCalls = 0;
  let manualRecordCalls = 0;
  let patchPrefsCalls = 0;

  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: sampleBooks, books: sampleBooks, enabled: sampleBooks } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: sampleBooks, occultEnabled: true } : {}),
      manualRecord: () => { manualRecordCalls += 1; }
    },
    store: {
      getPrefs: () => ({ occultSystemEnabled: true }),
      patchPrefs: () => { patchPrefsCalls += 1; }
    }
  };

  let registry;
  let shell;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api },
    savePrefs: () => { savePrefsCalls += 1; },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    onSearchInput: val => registry.handleSearchInput(val)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  shell = ensureWorkbenchShell(modal, ctx);
  registry.renderActivePage(shell, { domainChanged: true });

  // 1. Even 公开 book 001 defaults to COMPLETE MASKING (including per-version bindings!)
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.querySelector('[data-aw-book-emblem="1"] svg[data-aw-ui-icon="book_tome"]'), 'keeps monochrome book_tome emblem when no imageUrl');
  assert.equal(reader.querySelector('[data-aw-book-emblem="1"]').textContent.trim(), '', 'emblem has zero text');
  assert.ok(reader.textContent.includes('装帧版本与外观特征') && reader.textContent.includes('共 3 档版本'), 'keeps non-spoiler bindings heading and version count');
  assert.equal(reader.querySelectorAll('[data-aw-book-mask="bindings"]').length, 1, 'all binding versions and appearance share one single bindings mask block');
  assert.equal(reader.querySelectorAll('[data-aw-book-mask^="binding_"]').length, 0, 'per-version binding_0..N mask keys are unified into single bindings mask');
  assert.ok(reader.querySelector('[data-aw-book-geo-heading="1"]')?.textContent.includes('流通地域'), 'book meta renders 流通地域 subheading beside/below 关联词条');
  assert.deepEqual(
    reader.querySelectorAll('.aw-codex-detail-chips .aw-tag-pill').map(el => el.textContent),
    ['历史地理', '公开'],
    'unrevealed header pills show only non-spoiler macroCategory & infoTier'
  );
  // Book detail hides useless edit button and does NOT add tell/ask story buttons
  assert.equal(reader.querySelector('[data-aw-codex-edit-entry="1"]'), null, 'book detail hides useless edit button');
  assert.equal(reader.querySelector('[data-aw-codex-ask-story="1"]'), null, 'book detail does not add ask-story button');
  assert.equal(reader.querySelector('[data-aw-codex-share-story="1"]'), null, 'book detail does not add tell-story button');

  // Unrevealed masks use unified solid diagonal .aw-creature-mask with ZERO visible instructional text!
  const titleBtn = reader.querySelector('[data-aw-book-mask="title"]');
  assert.ok(titleBtn && titleBtn.querySelector('.aw-creature-mask'), 'unrevealed title mask renders solid diagonal .aw-creature-mask');
  assert.equal(titleBtn.textContent.trim(), '', 'unrevealed title mask button carries zero visible hint text');
  assert.ok(reader.textContent.includes('??? · 未知典籍'), 'unrevealed book displays ??? · 未知典籍');
  const maskedBlocks = reader.querySelectorAll('[data-aw-book-mask-state="masked"]');
  assert.ok(maskedBlocks.length >= 6, 'renders multiple unified masked blocks');
  for (const blk of maskedBlocks) {
    assert.ok(blk.querySelector('.aw-creature-mask'), 'each masked block uses unified .aw-creature-mask');
    assert.equal(blk.textContent.trim(), '', 'each masked block carries zero visible hint text');
  }
  for (const forbidden of [
    '编年长卷',
    '帝国古纪',
    '星曜塔楼下记下了第一行字',
    '薄软草纸印册',
    '皇家烫金特典本',
    '记载古帝国建国历程的通识读本',
    '隐秘魔法盟约',
    '第一卷·迷雾初开',
    '晨光洒在古老的城墙',
    '熟悉帝国早期疆域变迁',
    '星光之盾',
    '奥古斯提姆帝国腹地'
  ]) {
    assert.ok(!reader.textContent.includes(forbidden), `unrevealed 公开 book 001 must NOT leak "${forbidden}" in DOM`);
  }

  // Unified bindings click-to-peek reveals ALL binding versions & appearance in ONE click, click again re-hides all
  reader.querySelector('[data-aw-book-mask="bindings"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(
    reader.textContent.includes('薄软草纸印册') && reader.textContent.includes('皇家烫金特典本'),
    'clicking unified bindings mask reveals ALL binding versions and descriptions at once'
  );
  assert.ok(reader.querySelector('[data-aw-book-mask="bindings"] .aw-peek-rehide-note')?.textContent.includes('临时偷看 · 点击盖回'), 'peeked bindings shows minimal corner rehide note');
  assert.ok(reader.querySelector('[data-aw-book-mask="bindings"] .aw-book-mask-revealed--rich'), 'rich HTML bindings wrapper avoids pre-wrap whitespace bloat');
  reader.querySelector('[data-aw-book-mask="bindings"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(!reader.textContent.includes('薄软草纸印册') && !reader.textContent.includes('皇家烫金特典本'), 'clicking peeked bindings re-hides all versions cleanly');

  // Legacy duplicate [偷看全部暗线] buttons remain deleted; compact [偷看本条目] returns for single-entry full peek!
  assert.equal(reader.querySelector('[data-aw-book-peek-all]'), null, '[偷看全部暗线] button remains deleted');
  assert.equal(reader.querySelector('[data-aw-book-rehide-all]'), null, 'legacy [data-aw-book-rehide-all] remains deleted');
  const peekEntryBtn = reader.querySelector('[data-aw-book-peek-entry="1"]');
  assert.ok(peekEntryBtn && peekEntryBtn.textContent.includes('偷看本条目'), 'renders compact 偷看本条目 button in book detail header');

  // 2. Single-block click-to-peek on title syncs left directory item from 未知典籍 to real title!
  let leftItem001 = shell.bodyDiv.querySelector('[data-aw-book-item="001"]');
  assert.ok(leftItem001.textContent.includes('??? · 未知典籍') && !leftItem001.textContent.includes('编年长卷'), 'left directory starts masked as 未知典籍');
  reader.querySelector('[data-aw-book-mask="title"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  leftItem001 = shell.bodyDiv.querySelector('[data-aw-book-item="001"]');
  assert.ok(reader.textContent.includes('编年长卷'), 'clicking masked title reveals book name temporarily');
  assert.ok(leftItem001.textContent.includes('编年长卷') && leftItem001.getAttribute('data-aw-book-dir-peeked') === '1', 'left directory item temporarily syncs real title when title mask is opened');
  assert.ok(!shell.bodyDiv.querySelector('[data-aw-book-item="006"]').textContent.includes('星露周刊'), 'other books in left directory stay masked');
  assert.ok(!reader.textContent.includes('第一卷·迷雾初开'), 'other blocks remain masked when only title is peeked');

  // Chapter mask reveal shows real title ONCE (never duplicated in body, even when raw text repeats the title prefix!)
  reader.querySelector('[data-aw-book-mask="chapter_0"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const ch0El = reader.querySelector('[data-aw-book-chapter="0"]');
  const ch0TitleMatches = (ch0El.textContent.match(/第一卷·迷雾初开/g) || []).length;
  assert.equal(ch0TitleMatches, 1, 'revealed chapter prints its title exactly ONCE (never duplicated inside body)');
  assert.ok(ch0El.textContent.includes('晨光洒在古老的城墙'), 'revealed chapter body renders prose cleanly');
  assert.ok(!reader.textContent.includes('第二卷·白城立约'), 'chapter_1 remains masked');

  // Also test raw text that repeats its own chapter title at the beginning ("第二卷·白城立约：...")
  sampleBooks[0].chapters[1].text = '第二卷·白城立约：白城的钟声敲响于星历初年。';
  reader.querySelector('[data-aw-book-mask="chapter_1"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const ch1El = reader.querySelector('[data-aw-book-chapter="1"]');
  assert.equal((ch1El.textContent.match(/第二卷·白城立约/g) || []).length, 1, 'leading duplicate chapter title prefix in raw text is stripped so title still prints once');
  assert.ok(ch1El.textContent.includes('白城的钟声敲响于星历初年'), 'remaining rich prose after stripped duplicate prefix stays intact');
  reader.querySelector('[data-aw-book-mask="chapter_1"]').onclick({ stopPropagation() {} });

  // Click chapter_0 again to cover right back
  reader.querySelector('[data-aw-book-mask="chapter_0"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(!reader.textContent.includes('第一卷·迷雾初开'), 'clicking peeked chapter_0 covers it back immediately');

  // 3. Switching to another book auto-resets peek AND restores left directory to 未知典籍!
  shell.bodyDiv.querySelector('[data-aw-book-pick="006"]').onclick({ stopPropagation() {} });
  leftItem001 = shell.bodyDiv.querySelector('[data-aw-book-item="001"]');
  assert.ok(leftItem001.textContent.includes('??? · 未知典籍') && !leftItem001.textContent.includes('编年长卷'), 'switching books immediately restores left directory item to 未知典籍');
  shell.bodyDiv.querySelector('[data-aw-book-pick="001"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(!reader.textContent.includes('编年长卷'), 'switching books immediately resets title peek');

  // 3b. Compact [偷看本条目] reveals ALL masks of current book + syncs left directory, and [盖回遮罩] covers all back!
  reader.querySelector('[data-aw-book-peek-entry="1"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  leftItem001 = shell.bodyDiv.querySelector('[data-aw-book-item="001"]');
  assert.ok(reader.textContent.includes('编年长卷') && reader.textContent.includes('薄软草纸印册') && reader.textContent.includes('皇家烫金特典本') && reader.textContent.includes('第一卷·迷雾初开'), '偷看本条目 reveals title, bindings, chapters & all masks for current book');
  assert.ok(leftItem001.textContent.includes('编年长卷'), '偷看本条目 also syncs current book title in left directory');
  assert.equal(reader.querySelector('[data-aw-book-peek-entry="1"]')?.textContent, '盖回遮罩', 'button label toggles to 盖回遮罩 while entry is fully peeked');
  reader.querySelector('[data-aw-book-peek-entry="1"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  leftItem001 = shell.bodyDiv.querySelector('[data-aw-book-item="001"]');
  assert.ok(!reader.textContent.includes('编年长卷') && !reader.textContent.includes('薄软草纸印册') && leftItem001.textContent.includes('??? · 未知典籍'), 'clicking 盖回遮罩 re-masks entire book and restores left directory');

  // 4. Sole top-bar [全览] reveals all titles & content ephemerally, then resetEphemeralPeeks() clears it
  const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
  assert.ok(browseBtn, 'renders sole header [全览] toggle');
  browseBtn.onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-book-pick="006"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('旧纪断章') && reader.textContent.includes('当最后一座灯塔熄灭') && reader.textContent.includes('禁忌遗言'));

  registry.resetEphemeralPeeks();
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(registry.getPageState('book').browseAll, false, 'resetEphemeralPeeks resets browseAll to false');
  assert.ok(!reader.textContent.includes('旧纪断章') && !reader.textContent.includes('当最后一座灯塔熄灭'), 'full mask restored immediately after resetEphemeralPeeks');

  assert.equal(savePrefsCalls, 0);
  assert.equal(manualRecordCalls, 0);
  assert.equal(patchPrefsCalls, 0);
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
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell)
  };
  const registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  const shell = ensureWorkbenchShell(modal, ctx);

  const pageState = registry.getPageState('book');
  pageState.selectedId = '005';

  // Case A: occultEnabled = false -> occult section completely omitted (even under [全览]), while ordinary magical prose is preserved verbatim!
  registry.renderActivePage(shell, { domainChanged: true });
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'occult section is completely omitted when occultEnabled is false');
  assert.ok(!reader.textContent.includes('性质与神秘学定性'), 'occult heading is absent when occultEnabled is false');
  assert.ok(!reader.textContent.includes('翻页时墨迹泛起星曜微芒'), 'unrevealed binding appearance stays masked until peek or browseAll');

  // Toggle [全览] with occultEnabled=false: ordinary magical prose (including binding appearance) intact, occultNote STILL omitted
  shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  for (const magicPhrase of [
    '翻页时墨迹泛起星曜微芒',
    '高塔学派严禁外借的星曜魔法讲义',
    '阐述星曜相位、炼金以太与高阶魔法阵拓扑结构的孤本手稿',
    '魔力潮汐的推演秘注',
    '星曜魔法并非凭空造物'
  ]) {
    assert.ok(reader.textContent.includes(magicPhrase), `occultEnabled=false preserves ordinary magical prose verbatim: "${magicPhrase}"`);
  }
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'even in [全览], occultNote stays omitted when occultEnabled=false');

  // Case B: occultEnabled = true on unrevealed book 005 -> occultNote rendered as masked block, single-click peek reveals it
  occultOn = true;
  registry.resetEphemeralPeeks();
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  let occultSec = reader.querySelector('[data-aw-book-occult="1"]');
  assert.ok(occultSec, 'occult section renders when occultEnabled=true and occultNote is valid');
  assert.equal(occultSec.querySelector('[data-aw-book-mask="occultNote"]').getAttribute('data-aw-book-mask-state'), 'masked');
  occultSec.querySelector('[data-aw-book-mask="occultNote"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  occultSec = reader.querySelector('[data-aw-book-occult="1"]');
  assert.ok(occultSec.textContent.includes('高阶星曜相位与以太回路共鸣律'));

  // Case C: occultEnabled = true on book 001 (occultNote === '无') -> omitted!
  pageState.selectedId = '001';
  ctx.UI._codexDataRevision += 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null);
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

  const bookToggle = shell.bodyDiv.querySelector('[data-aw-domain-toggle="book"]');
  assert.ok(bookToggle, 'master control renders [data-aw-domain-toggle="book"] chip');
  assert.equal(bookToggle.getAttribute('data-aw-mod'), 'book');
  assert.equal(bookToggle.textContent, '书籍');
  assert.equal(bookToggle.getAttribute('aria-pressed'), 'true');
  assert.ok(bookToggle.classList.contains('aw-chip--on'));

  await bookToggle.onclick({ stopPropagation() {} });
  assert.equal(bookDomainEnabled, false, 'clicking book toggle calls setDomainEnabled("book", false)');
  const bookToggleAfter = shell.bodyDiv.querySelector('[data-aw-domain-toggle="book"]');
  assert.equal(bookToggleAfter.getAttribute('aria-pressed'), 'false');
  assert.ok(!bookToggleAfter.classList.contains('aw-chip--on'));
  assert.match(shell.bodyDiv.querySelector('[data-aw-domain-toggle-status="1"]').textContent, /已关闭：书籍/);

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

test('书籍可选配图（图鉴配图）：未揭示纯黑剪影且禁灯箱、点击黑影可临时翻看与盖回、揭示态开原彩灯箱、无图保持纹章', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const sampleBooks = makeSampleSixMacroBooks();
  const imgUrl = 'https://cdn.example.com/books/astral-tome-cover.webp';
  const illustratedBook = Object.assign({}, sampleBooks[0], {
    id: '099',
    name: '星图秘典',
    imageUrl: imgUrl
  });
  const plainBook = Object.assign({}, sampleBooks[1], {
    id: '098',
    name: '无图典籍',
    imageUrl: ''
  });
  let revealedMap = {};
  const bookList = [illustratedBook, plainBook];
  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: bookList, books: bookList, enabled: bookList } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books: bookList, unlocked: revealedMap, revealedIds: Object.keys(revealedMap), revealedNames: [], occultEnabled: false } : {})
    },
    store: {
      getPrefs: () => ({ occultSystemEnabled: false })
    },
    pool: {
      isDomainEnabled: () => true
    }
  };

  let registry;
  let shell;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell)
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  shell = ensureWorkbenchShell(modal, ctx);
  registry.renderActivePage(shell, { domainChanged: true });

  // 1. Unrevealed illustrated book renders pure black silhouette without lightbox or URL/title leak
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-emblem="1"]'), null, 'illustrated book replaces ornamental emblem with illustration');
  const silBox = reader.querySelector('[data-aw-img-box="silhouette"]');
  const silImg = reader.querySelector('.aw-codex-img');
  assert.ok(silBox && silImg && silImg.classList.contains('aw-codex-img--silhouette'), 'unrevealed book illustration renders pure black silhouette');
  assert.equal(silImg.getAttribute('alt'), '', 'silhouette img keeps empty alt');
  assert.equal(silImg.getAttribute('aria-hidden'), 'true', 'silhouette img keeps aria-hidden=true');
  assert.equal(reader.querySelector('[data-aw-img-zoom="1"]'), null, 'silhouette blocks lightbox');

  // 2. Clicking silhouette temporarily unmasks color image with corner rehide note; clicking rehide restores silhouette
  silBox.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const peekImg = reader.querySelector('.aw-codex-img');
  assert.ok(peekImg && !peekImg.classList.contains('aw-codex-img--silhouette'), 'clicking silhouette temporarily shows color image');
  const rehideBtn = reader.querySelector('[data-aw-silhouette-rehide="1"]');
  assert.ok(rehideBtn && rehideBtn.textContent.includes('临时偷看 · 点击盖回'), 'peeked book illustration shows minimal corner rehide note');
  rehideBtn.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.querySelector('.aw-codex-img')?.classList.contains('aw-codex-img--silhouette'), 'clicking corner rehide restores pure black silhouette');

  // 3. Revealed book shows color image with zoom lightbox target
  revealedMap = { '099': true };
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(shell.headDiv.textContent.includes('已收录 1/2'), 'header updates to 已收录 1/2 when 1 book is revealed');
  const revImg = reader.querySelector('.aw-codex-img');
  assert.ok(revImg && !revImg.classList.contains('aw-codex-img--silhouette'), 'revealed book shows color illustration');
  assert.ok(reader.querySelector('[data-aw-img-zoom="1"]'), 'revealed book enables lightbox zoom');

  // 4. Book without imageUrl keeps ornamental monochrome emblem
  const pickPlain = shell.bodyDiv.querySelector('[data-aw-book-pick="098"]');
  pickPlain.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.querySelector('[data-aw-book-emblem="1"] svg[data-aw-ui-icon="book_tome"]'), 'book without imageUrl preserves ornamental monochrome emblem');
  assert.equal(reader.querySelector('[data-aw-img-box]'), null, 'book without imageUrl renders no image box');
});

test('区域今日新刊计数/筛选、可购书详情「买这本/问最新一期」入口与独立可拖拽轻提醒条（与手账零干扰）', () => {
  const {
    BOOK_SHOP_TOAST_ID,
    bookShopToastClampPosition,
    bookShopSyncToast,
    bookShopDestroyToast
  } = require('../src/ui/units/bookShopToastUnit');
  const { Z_LAYER } = require('../src/ui/host/docBridge');

  assert.ok(Z_LAYER.BOOK_SHOP_TOAST > Z_LAYER.MEMO_TOAST, 'Z_LAYER.BOOK_SHOP_TOAST stays above MEMO_TOAST');

  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);

  const books = [
    {
      id: '001',
      name: '公开游记',
      category: '历史地理-游记见闻',
      macroCategory: '历史地理',
      subCategory: '游记见闻',
      infoTier: '公开',
      isPeriodical: false,
      isPurchasable: true,
      isPublishedToday: false,
      isPublishedTodayHere: false,
      coreDefinition: '旅途见闻。',
      bindings: [{ name: '平装本', quality: '普通' }]
    },
    {
      id: '015',
      name: '世界的口舌',
      category: '文学民俗-期刊杂志',
      macroCategory: '文学民俗',
      subCategory: '期刊杂志',
      infoTier: '典藏',
      publishSchedule: '每月1日19:00',
      isPeriodical: true,
      isPurchasable: true,
      isPublishedToday: true,
      isPublishedTodayHere: true,
      isPublishPendingToday: true,
      publishReleaseClock: '19:00',
      coreDefinition: '全大陆美食季刊。',
      bindings: [
        { name: '季刊绒面典藏册', quality: '稀有' },
        { name: '协会金章编号本', quality: '史诗' }
      ]
    },
    {
      id: '021',
      name: '异区晨报',
      category: '文学民俗-期刊杂志',
      macroCategory: '文学民俗',
      subCategory: '期刊杂志',
      infoTier: '公开',
      publishSchedule: '每日0:00',
      isPeriodical: true,
      isPurchasable: true,
      isPublishedToday: true,
      isPublishedTodayHere: false,
      coreDefinition: '远方他区的本地报纸。',
      bindings: [{ name: '单张报页', quality: '普通' }]
    },
    {
      id: '022',
      name: '丝特拉纪事',
      category: '秘闻禁书-古史密录',
      macroCategory: '秘闻禁书',
      subCategory: '古史密录',
      infoTier: '典藏',
      isPeriodical: false,
      isPurchasable: false,
      isPublishedToday: false,
      isPublishedTodayHere: false,
      coreDefinition: '稀世典藏。',
      bindings: [{ name: '金装秘本', quality: '史诗' }]
    }
  ];

  let activeIntent = null;
  let memoShareAlive = true;
  let unlockedMap = {};
  const api = {
    domains: {
      getCatalog: domain => (domain === 'book' ? { all: books, books, enabled: books } : { all: [] }),
      getEvaluatedState: () => ({})
    },
    codex: {
      getDomainCodex: domain => (domain === 'book' ? { books, unlocked: unlockedMap, occultEnabled: false } : {}),
      getBookShopIntent: () => activeIntent,
      queueBookShopIntent: ({ entryId, mode }) => {
        const hit = books.find(b => b.id === entryId);
        activeIntent = hit ? {
          active: true,
          entryId: hit.id,
          name: hit.name,
          mode: mode === 'latest' ? 'latest' : 'buy',
          publishSchedule: hit.publishSchedule || '',
          isPublishedToday: Boolean(hit.isPublishedToday),
          isPublishPendingToday: Boolean(hit.isPublishPendingToday),
          publishReleaseClock: hit.publishReleaseClock || '',
          bindingName: hit.bindings?.[hit.bindings.length - 1]?.name || '',
          bindingQuality: hit.bindings?.[hit.bindings.length - 1]?.quality || '',
          at: Date.now()
        } : null;
        return { ok: Boolean(activeIntent), intent: activeIntent };
      },
      clearBookShopIntent: () => {
        activeIntent = null;
        return { ok: true, intent: null };
      }
    },
    store: { getPrefs: () => ({ occultSystemEnabled: false }) },
    pool: { isDomainEnabled: () => true }
  };

  let registry;
  let shell;
  const ctx = {
    UI: Object.assign(createInitialUiState('『』'), { doc, hostDoc: doc, codexModal: modal, codexOpen: true, codexDomain: 'book' }),
    opts: { api },
    renderCodexModal: () => registry.renderActivePage(shell),
    requestRender: () => registry.renderActivePage(shell),
    syncBookShopToast: toastOpts => bookShopSyncToast(ctx, Object.assign({ doc }, toastOpts))
  };
  registry = createCodexPageRegistry(ctx);
  ctx.pageRegistry = registry;
  registry.registerPage(createBookCodexPage(ctx));
  shell = ensureWorkbenchShell(modal, ctx);
  registry.renderActivePage(shell, { domainChanged: true });

  // 1. Regional 今日新刊 count counts ONLY isPublishedTodayHere === true (1 instead of 2)
  assert.ok(shell.headDiv.textContent.includes('今日新刊 1'), 'header counts regional isPublishedTodayHere=1 (excludes cross-region 021)');

  // 2. Masked book hides purchase buttons to preserve anti-spoiler
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelectorAll('[data-aw-book-shop-action]').length, 0, 'completely masked book hides buy buttons');

  // 3. Reveal all books -> non-periodical 公开 001 shows ONLY [买这本]
  unlockedMap = { '001': true, '015': true, '021': true, '022': true };
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const btns001 = reader.querySelectorAll('[data-aw-book-shop-action]');
  assert.equal(btns001.length, 1, 'public non-periodical exposes only 买这本');
  assert.equal(btns001[0].getAttribute('data-aw-book-shop-action'), 'buy');

  // 4. Periodical (even 典藏 世界的口舌!) shows BOTH [买这本] and [问最新一期]
  shell.bodyDiv.querySelector('[data-aw-book-pick="015"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const btns015 = Array.from(reader.querySelectorAll('[data-aw-book-shop-action]'));
  assert.deepEqual(btns015.map(b => b.getAttribute('data-aw-book-shop-action')), ['buy', 'latest']);

  // Clicking [问最新一期] queues intent and mounts independent #__aw_book_shop_toast__
  btns015[1].onclick({ stopPropagation() {} });
  const toast = doc.getElementById(BOOK_SHOP_TOAST_ID);
  assert.ok(toast, 'independent #__aw_book_shop_toast__ is mounted');
  assert.equal(toast.style.display, 'flex');
  assert.equal(toast.style.zIndex, String(Z_LAYER.BOOK_SHOP_TOAST));
  assert.match(toast.textContent, /世界的口舌/);
  assert.match(toast.textContent, /19:00/);
  assert.equal(doc.getElementById('__aw_memo_toast__'), null, 'does not touch or mount memo toast');

  // Clicking cancel on book shop toast clears ONLY book shop intent, never memoShare
  toast.querySelector('[data-aw-bs-cancel="1"]').onclick({ stopPropagation() {} });
  assert.equal(activeIntent, null);
  assert.equal(memoShareAlive, true);
  assert.equal(toast.style.display, 'none');

  // 5. Non-periodical 典藏 022 hides purchase buttons completely
  shell.bodyDiv.querySelector('[data-aw-book-pick="022"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelectorAll('[data-aw-book-shop-action]').length, 0, 'non-periodical 典藏 exposes zero purchase buttons');

  // 6. Clamping stays inside 390x844 mobile viewport using actual box dimensions
  const clamped = bookShopToastClampPosition(320, 800, {
    getBoundingClientRect: () => ({ width: 354, height: 120 })
  }, { defaultView: { innerWidth: 390, innerHeight: 844 } }, null);
  assert.equal(clamped.left, 28, 'clamps left using actual width: 390 - 354 - 8 = 28');
  assert.equal(clamped.top, 716, 'clamps top using actual height: 844 - 120 - 8 = 716');

  bookShopDestroyToast(ctx);
  assert.equal(doc.getElementById(BOOK_SHOP_TOAST_ID), null, 'destroy removes independent toast node cleanly');
});
