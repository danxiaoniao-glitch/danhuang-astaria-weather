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

test('极简两行筛选栏（移除 chip 排，仅保留分类[含期刊/今日新刊]+分级+排序三下拉 + 搜索框）与两级地理检索', () => {
  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  // Add a second periodical that is NOT published today to test periodical vs today filtering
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

  // 1. Strict 2-row filter bar: ZERO chip buttons in filterBtnsSpan, strictly 3 <select> controls + 1 search input
  assert.equal(shell.filtersDiv.querySelectorAll('[data-aw-book-periodical]').length, 0, 'periodical chip row is completely removed');
  assert.equal(shell.filterBtnsSpan.querySelectorAll('button').length, 0, 'zero chip buttons inside left filter controls row');
  const filterSelects = shell.filterBtnsSpan.querySelectorAll('select');
  assert.equal(filterSelects.length, 3, 'first row strictly contains 3 dropdowns: category + infoTier + sort');
  assert.equal(shell.filtersDiv.children.length, 2, 'filtersDiv has strictly 2 child rows (selects row + search input row)');
  assert.equal(shell.filtersDiv.children[0], shell.filterBtnsSpan);
  assert.equal(shell.filtersDiv.children[1], shell.searchInp);

  const catSelect = shell.filterBtnsSpan.querySelector('select[data-aw-book-filter="category"]');
  const tierSelect = shell.filterBtnsSpan.querySelector('select[data-aw-book-filter="infoTier"]');
  const sortSelect = shell.filterBtnsSpan.querySelector('select[data-aw-codex-sort="book"]');
  assert.ok(catSelect && tierSelect && sortSelect, 'renders category, infoTier, and book sort selects');

  const catOptionPairs = catSelect.querySelectorAll('option').map(o => [o.getAttribute('value'), o.textContent]);
  assert.deepEqual(catOptionPairs, [
    ['all', '全部大类'],
    ['历史地理', '历史地理'],
    ['宗教哲学', '宗教哲学'],
    ['文学民俗', '文学民俗'],
    ['自然百工', '自然百工'],
    ['超凡武学', '超凡武学'],
    ['秘闻禁书', '秘闻禁书'],
    ['periodical', '仅看期刊杂志'],
    ['today', '仅看今日新刊']
  ], 'category dropdown contains 全部大类, 6 canonical categories, 仅看期刊杂志, and 仅看今日新刊');

  // Test filtering via pageState.filterValues.category
  const pageState = registry.getPageState('book');
  catSelect.value = 'periodical';
  catSelect.onchange({});
  assert.equal(pageState.filterValues.category, 'periodical');
  let picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003', '007'], '仅看期刊杂志 filters to both periodicals (today pinned first)');

  catSelect.value = 'today';
  catSelect.onchange({});
  assert.equal(pageState.filterValues.category, 'today');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003'], '仅看今日新刊 filters strictly to periodicals published today');

  catSelect.value = '超凡武学';
  catSelect.onchange({});
  assert.equal(pageState.filterValues.category, '超凡武学');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['005'], 'macro-category filter matches 超凡武学');

  catSelect.value = 'all';
  catSelect.onchange({});
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 7, 'restoring 全部大类 shows all 7 books');

  // 2. All 6 macro-categories rendered in canonical order & all 5 infoTier badges + 今日新刊 badge present in left directory
  const groupHeaders = shell.bodyDiv.querySelectorAll('[data-aw-dir-group]');
  assert.deepEqual(
    groupHeaders.map(el => el.getAttribute('data-aw-dir-group')),
    ['历史地理', '宗教哲学', '文学民俗', '自然百工', '超凡武学', '秘闻禁书'],
    'renders all 6 canonical macro-category groups in order'
  );
  const listEl = shell.bodyDiv.querySelector('.aw-book-list');
  for (const tier of ['公开', '流通', '典藏', '孤本', '失传']) {
    assert.ok(listEl.querySelector(`[data-aw-book-tier="${tier}"]`), `directory displays infoTier badge ${tier}`);
  }
  const periodicalRow = listEl.querySelector('[data-aw-book-pick="003"]');
  assert.ok(periodicalRow && periodicalRow.textContent.includes('金狮商报'), 'directory item shows alias 外号');
  assert.ok(periodicalRow && periodicalRow.textContent.includes('期刊杂志'), 'directory item shows subCategory');
  assert.ok(periodicalRow.querySelector('[data-aw-book-fresh="1"]'), 'periodical published today displays 今日新刊 badge');

  // 3. Search: alias, relatedTerms, chapter title, and codexSearchBuildGeoTokens
  registry.handleSearchInput('金狮商报');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003'], 'searching alias 金狮商报 matches 003 衔金之狮');

  registry.handleSearchInput('星光之盾');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['001'], 'searching relatedTerm 星光之盾 matches 001');

  registry.handleSearchInput('万国行市表');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['003'], 'searching chapter title 万国行市表 matches 003');

  registry.handleSearchInput('萨赫拉赤金沙海');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.deepEqual(picks, ['004', '006'], 'region search matches regional books and excludes 全大陆 unrestricted books');

  registry.handleSearchInput('伯伦斯法环');
  picks = shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick'));
  assert.ok(picks.includes('005') && !picks.includes('003'), 'city/region upward geo token search matches 伯伦斯法环与雾晶港');

  registry.handleSearchInput('');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 7, 'clearing search restores all books');
});

test('右半区严格零重复（移除重复编号/分类/分级/外号/更新日/刷新模式/权重，纹章纯装饰化，参数表仅留关联词条且无词条时整块省略）', () => {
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

  // 1. Header pills under book title: ONLY category + infoTier for non-periodical 001
  const headerChipsBox = reader.querySelector('.aw-codex-detail-chips');
  const headerPills001 = headerChipsBox.querySelectorAll('.aw-tag-pill');
  assert.deepEqual(
    headerPills001.map(el => el.textContent),
    ['历史地理 · 历史编年', '公开'],
    'non-periodical book header pills only keep category and infoTier'
  );
  assert.equal(headerChipsBox.querySelector('[data-aw-codex-share-story]'), null, 'no broken 告诉正文 button on book detail card');

  // 2. Top emblem ([data-aw-book-emblem="1"]) is pure monochrome ornamental scroll crest with ZERO repeated metadata text
  const emblem = reader.querySelector('[data-aw-book-emblem="1"]');
  assert.ok(emblem, 'renders monochrome book emblem frame');
  assert.ok(emblem.querySelector('svg[data-aw-ui-icon="book_tome"]'), 'emblem retains monochrome book_tome SVG');
  assert.equal(emblem.textContent.trim(), '', 'emblem prints ZERO repeated category / #id / infoTier / schedule words');
  assert.equal(reader.querySelector('img'), null, 'renders zero <img> tags');
  assert.equal(reader.querySelector('.aw-codex-img-box'), null, 'renders zero .aw-codex-img-box containers');

  // 3. Slimmed metadata table: ONLY relatedTerms remains; all 7 duplicated fields are completely eliminated
  for (const removedMetaKey of ['id', 'category', 'infoTier', 'aliases', 'publishSchedule', 'refreshMode', 'rarityWeight']) {
    assert.equal(reader.querySelector(`[data-aw-book-meta="${removedMetaKey}"]`), null, `duplicate meta row ${removedMetaKey} is removed`);
  }
  for (const removedLabel of ['典藏编号', '书籍分类', '信息分级', '外号 / 俗称', '期刊更新日', '刷新模式', '唤醒权重']) {
    assert.ok(!reader.textContent.includes(removedLabel), `right pane does not repeat field label "${removedLabel}"`);
  }
  const metaRows001 = reader.querySelectorAll('.aw-book-meta-table .aw-lore-tr');
  assert.equal(metaRows001.length, 1, 'aw-book-meta-table contains strictly 1 row when relatedTerms exist');
  assert.equal(reader.querySelector('[data-aw-book-meta="relatedTerms"] .aw-lore-v').textContent, '王朝纪年 · 星光之盾');

  // 4. Entire right-pane body below headerPills has ZERO .aw-lore-chip and ZERO .aw-tag-pill
  const detailBody = reader.querySelector('.aw-codex-detail-body');
  assert.equal(detailBody.querySelectorAll('.aw-lore-chip').length, 0, 'zero .aw-lore-chip bubbles anywhere in book detail body');
  assert.equal(detailBody.querySelectorAll('.aw-tag-pill').length, 0, 'zero .aw-tag-pill bubbles anywhere in book detail body');

  // 5. Geo folded section & paired bindings & public chapters remain intact on 公开 book 001
  const geoDetails = reader.querySelector('details.aw-lore-details.aw-resource-geo-details[data-aw-book-geo-details="1"]');
  assert.ok(geoDetails && !geoDetails.hasAttribute('open'), 'geo details is folded by default');
  assert.equal(geoDetails.querySelector('[data-aw-book-geo-row="regions"] .aw-lore-v').textContent, '奥古斯提姆帝国腹地、诺斯加德联盟');
  assert.equal(reader.querySelectorAll('[data-aw-book-binding]').length, 3, 'renders 3 paired binding cards');

  // 6. Switch to periodical 003 衔金之狮: header pills show Update Schedule + Today badge, zero duplicate schedule row in meta table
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
  assert.equal(reader003.querySelector('[data-aw-book-meta="publishSchedule"]'), null, 'periodical schedule is not duplicated in metaRows');
  assert.equal(reader003.querySelector('[data-aw-book-meta="relatedTerms"] .aw-lore-v').textContent, '商业报 · 物价风向');

  // 7. Switch to book 006 旧纪断章 (关联词: 无): .aw-book-meta-table is completely omitted!
  pageState.selectedId = '006';
  ctx.UI._codexDataRevision += 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  const reader006 = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader006.querySelector('.aw-book-meta-table'), null, 'aw-book-meta-table is completely omitted when relatedTerms is empty');
  assert.ok(!reader006.textContent.includes('关联词条'), 'no empty 关联词条 row rendered');
  assert.ok(reader006.querySelector('[data-aw-book-geo="1"]'), 'geo scope block still renders cleanly without empty meta table');
});

test('轻量防剧透遮罩契约：公开/流通书仅遮暗层真意，高保密书(典藏/孤本/失传/隐秘/禁书)遮章节正文与收获但保留章节标题，纯前端内存态自动复位零持久化', () => {
  for (const openTier of ['公开', '流通']) {
    assert.equal(bookIsRestrictedInfoTier(openTier), false, `${openTier} is open/public tier`);
  }
  for (const secretTier of ['典藏', '孤本', '失传', '隐秘', '禁书']) {
    assert.equal(bookIsRestrictedInfoTier(secretTier), true, `${secretTier} is restricted high-confidentiality tier`);
  }

  const doc = createStackDom();
  const modal = doc.createElement('div');
  doc.body.appendChild(modal);
  const sampleBooks = makeSampleSixMacroBooks();
  // Add explicit 隐秘 and 禁书 entries to verify custom/author confidential tiers as well
  sampleBooks.push(
    {
      ...sampleBooks[5],
      id: '007',
      codexId: 'book:007',
      name: '雾港密档',
      infoTier: '隐秘',
      publicSummary: '港口税务司封存的旧航线记录',
      hiddenSummary: '暗页记录了走私魔晶的贵族名单。',
      chapters: [{ title: '密卷一·夜航船', text: '无旗黑船在子夜停靠三号暗桩。' }],
      readingGain: '掌握雾港走私暗语。',
      occultNote: '封泥带有静音术式印记'
    },
    {
      ...sampleBooks[5],
      id: '008',
      codexId: 'book:008',
      name: '深渊残典',
      infoTier: '禁书',
      publicSummary: '圣堂明令销毁的异端抄本',
      hiddenSummary: '抄本夹层绘有逆向召唤阵。',
      chapters: [{ title: '禁篇·灰烬祷词', text: '不可直视深渊之下的倒影。' }],
      readingGain: '识破逆向法阵节点。',
      occultNote: '带有强烈精神污染残留'
    }
  );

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

  // --- A. 公开书 (001 编年长卷): chapters & readingGain & bindings & publicSummary visible; ONLY hiddenSummary masked ---
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('记载古帝国建国历程的通识读本'), 'publicSummary is visible on 公开 book');
  assert.ok(reader.textContent.includes('薄软草纸印册'), 'bindings & appearances are visible on 公开 book');
  assert.ok(reader.textContent.includes('第一卷·迷雾初开'), 'chapter title is visible on 公开 book');
  assert.ok(reader.textContent.includes('晨光洒在古老的城墙与魔法阵列之上'), 'chapter body is directly visible on 公开 book');
  assert.ok(reader.textContent.includes('熟悉帝国早期疆域变迁'), 'readingGain is directly visible on 公开 book');

  let hiddenMask001 = reader.querySelector('[data-aw-book-mask="hiddenSummary"]');
  assert.ok(hiddenMask001, 'renders [data-aw-book-mask="hiddenSummary"] on 公开 book');
  assert.equal(hiddenMask001.getAttribute('data-aw-book-mask-state'), 'masked', 'hiddenSummary defaults to masked state');
  assert.ok(!reader.textContent.includes('隐秘魔法盟约'), 'masked hiddenSummary spoiler prose is NOT in DOM');
  assert.equal(reader.querySelector('[data-aw-book-mask="chapter_0"]'), null, '公开 book chapters are NOT masked');

  // Click hiddenSummary mask to peek in place, then click again to cover back
  hiddenMask001.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  hiddenMask001 = reader.querySelector('[data-aw-book-mask="hiddenSummary"]');
  assert.equal(hiddenMask001.getAttribute('data-aw-book-mask-state'), 'peeked', 'clicking hiddenSummary reveals it in peeked state');
  assert.ok(reader.textContent.includes('隐秘魔法盟约'), 'peeked hiddenSummary displays secret prose');
  assert.equal(reader.querySelector('.aw-codex-detail-body').querySelectorAll('.aw-lore-chip, .aw-tag-pill').length, 0, 'peeked state keeps zero .aw-lore-chip / .aw-tag-pill in detail body');

  hiddenMask001.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-mask="hiddenSummary"]').getAttribute('data-aw-book-mask-state'), 'masked', 'clicking peeked hiddenSummary covers it right back');
  assert.ok(!reader.textContent.includes('隐秘魔法盟约'), 'covered hiddenSummary removes secret prose again');

  // --- B. 流通书 (002 圣律礼赞): occultNote & chapter body directly visible when occultEnabled=true ---
  const pick002 = shell.bodyDiv.querySelector('[data-aw-book-pick="002"]');
  pick002.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('愿光辉照拂旅人'), '流通 book chapter body is directly visible');
  assert.ok(reader.textContent.includes('蕴含微弱圣律共鸣'), '流通 book occultNote is directly visible when occultEnabled=true');

  // --- C. 高保密书籍 (006 失传, 007 隐秘, 008 禁书): preserves title/capsules/bindings/backstory/publicSummary/chapter titles, masks hiddenSummary + chapter bodies + readingGain + occultNote ---
  for (const [bookId, expectedPub, expectedTitle, secretChapter, secretHidden, secretGain, secretOccult] of [
    ['006', '仅存数页残片的远古纪事拓本', '残页其一·无星之夜', '当最后一座灯塔熄灭', '禁忌遗言', '知晓沉没遗迹石门封印', '触碰墨迹会听见旧纪低语'],
    ['007', '港口税务司封存的旧航线记录', '密卷一·夜航船', '无旗黑船在子夜停靠三号暗桩', '贵族名单', '掌握雾港走私暗语', '封泥带有静音术式印记'],
    ['008', '圣堂明令销毁的异端抄本', '禁篇·灰烬祷词', '不可直视深渊之下的倒影', '逆向召唤阵', '识破逆向法阵节点', '带有强烈精神污染残留']
  ]) {
    shell.bodyDiv.querySelector(`[data-aw-book-pick="${bookId}"]`).onclick({ stopPropagation() {} });
    reader = shell.bodyDiv.querySelector('.aw-codex-reader');
    assert.ok(reader.textContent.includes(expectedPub), `restricted book ${bookId} keeps publicSummary visible`);
    assert.ok(reader.textContent.includes('灰白色石板拓印残页'), `restricted book ${bookId} keeps bindings & appearance visible`);
    assert.ok(reader.textContent.includes(expectedTitle), `restricted book ${bookId} keeps chapter title "${expectedTitle}" visible`);

    assert.ok(!reader.textContent.includes(secretChapter), `restricted book ${bookId} masks chapter body by default`);
    assert.ok(!reader.textContent.includes(secretHidden), `restricted book ${bookId} masks hiddenSummary by default`);
    assert.ok(!reader.textContent.includes(secretGain), `restricted book ${bookId} masks readingGain by default`);
    assert.ok(!reader.textContent.includes(secretOccult), `restricted book ${bookId} masks occultNote by default`);
  }

  // Test per-segment toggle & whole-card [偷看全部暗线 / 盖回遮罩] on 006 (失传, 2 chapters)
  shell.bodyDiv.querySelector('[data-aw-book-pick="006"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  const ch0Btn = reader.querySelector('[data-aw-book-mask="chapter_0"]');
  assert.ok(ch0Btn, 'renders mask button for chapter_0');
  ch0Btn.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('当最后一座灯塔熄灭'), 'clicking chapter_0 reveals chapter 0 prose');
  assert.ok(!reader.textContent.includes('石阶尽头的铁门永不再开启'), 'chapter_1 stays masked when only chapter_0 is peeked');
  assert.ok(!reader.textContent.includes('禁忌遗言'), 'hiddenSummary stays masked when only chapter_0 is peeked');

  // Click [偷看全部暗线] on top-right of card
  const peekAllBtn = reader.querySelector('[data-aw-book-peek-all="1"]');
  assert.ok(peekAllBtn, 'renders [偷看全部暗线] button while masked segments remain');
  peekAllBtn.onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('当最后一座灯塔熄灭') && reader.textContent.includes('石阶尽头的铁门永不再开启'), 'peek-all reveals all chapters');
  assert.ok(reader.textContent.includes('禁忌遗言'), 'peek-all reveals hiddenSummary');
  assert.ok(reader.textContent.includes('知晓沉没遗迹石门封印'), 'peek-all reveals readingGain');
  assert.ok(reader.textContent.includes('触碰墨迹会听见旧纪低语'), 'peek-all reveals occultNote');
  assert.equal(reader.querySelector('[data-aw-book-peek-all="1"]'), null, '[偷看全部暗线] hides once all masks are open');
  const rehideAllBtn = reader.querySelector('[data-aw-book-rehide-all="1"]');
  assert.ok(rehideAllBtn, 'renders [盖回遮罩] button when segments are peeked');

  // --- D. Pure frontend memory redline: switching book auto-resets peek; [全览] previews globally and resets on domain switch / close; ZERO persistence ---
  // Switch from 006 to 001 and back to 006 -> all masks on 006 must automatically cover back!
  shell.bodyDiv.querySelector('[data-aw-book-pick="001"]').onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-book-pick="006"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(!reader.textContent.includes('当最后一座灯塔熄灭'), 'switching books automatically resets chapter peek');
  assert.ok(!reader.textContent.includes('禁忌遗言'), 'switching books automatically resets hiddenSummary peek');

  // Search anti-spoiler gate: masked chapter prose does NOT leak via search, while visible chapter title DOES match!
  registry.handleSearchInput('最后一座灯塔熄灭');
  assert.equal(shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').length, 0, 'masked chapter body prose cannot be reverse-searched');
  registry.handleSearchInput('无星之夜');
  assert.deepEqual(
    shell.bodyDiv.querySelectorAll('[data-aw-book-pick]').map(el => el.getAttribute('data-aw-book-pick')),
    ['006'],
    'visible chapter title on restricted book remains searchable'
  );
  registry.handleSearchInput('');

  // Toggle header [全览] ([data-aw-book-browse="1"]) -> reveals across books, then resetEphemeralPeeks() clears it
  const browseBtn = shell.headDiv.querySelector('[data-aw-cx="toggle-browse-all"]');
  assert.ok(browseBtn, 'book header provides temporary [全览] toggle');
  browseBtn.onclick({ stopPropagation() {} });
  shell.bodyDiv.querySelector('[data-aw-book-pick="006"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('当最后一座灯塔熄灭') && reader.textContent.includes('禁忌遗言'), '[全览] temporarily previews all masked book content');

  registry.resetEphemeralPeeks();
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(registry.getPageState('book').browseAll, false, 'resetEphemeralPeeks (tab switch / modal close) resets book browseAll to false');
  assert.ok(!reader.textContent.includes('当最后一座灯塔熄灭'), 'masks are restored immediately after resetEphemeralPeeks');

  assert.equal(savePrefsCalls, 0, 'peeking and [全览] write ZERO times to savePrefs');
  assert.equal(manualRecordCalls, 0, 'peeking and [全览] write ZERO times to codex.manualRecord');
  assert.equal(patchPrefsCalls, 0, 'peeking and [全览] write ZERO times to store.patchPrefs');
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

  // Select book 005 (孤本: has occultNote AND rich 星曜 / 魔法 / 炼金 / 魔力潮汐 prose across fields)
  const pageState = registry.getPageState('book');
  pageState.selectedId = '005';

  // Case A: occultEnabled = false -> occult section completely hidden (not even masked heading), visible fields keep magical prose, and peeking reveals magical prose in hiddenSummary/chapters too!
  registry.renderActivePage(shell, { domainChanged: true });
  let reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'occult section is completely hidden when occultEnabled is false');
  assert.ok(!reader.textContent.includes('性质与神秘学定性'), 'occult heading is absent when occultEnabled is false');
  for (const visiblePhrase of [
    '高塔学派严禁外借的星曜魔法讲义',
    '阐述星曜相位、炼金以太与高阶魔法阵拓扑结构的孤本手稿',
    '翻页时墨迹泛起星曜微芒',
    '导论·以太与星轨'
  ]) {
    assert.ok(reader.textContent.includes(visiblePhrase), `occultEnabled=false preserves public magical prose verbatim: "${visiblePhrase}"`);
  }
  reader.querySelector('[data-aw-book-peek-all="1"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  assert.ok(reader.textContent.includes('魔力潮汐的推演秘注') && reader.textContent.includes('星曜魔法并非凭空造物'), 'peeking restricted book with occultEnabled=false still preserves all magical prose');
  assert.equal(reader.querySelector('[data-aw-book-occult="1"]'), null, 'peeking with occultEnabled=false still keeps occultNote section hidden');

  // Case B: occultEnabled = true on restricted book 005 -> shows occult section (masked by default, reveals when peeked)
  occultOn = true;
  registry.resetEphemeralPeeks();
  ctx.UI._codexDataRevision = (ctx.UI._codexDataRevision || 0) + 1;
  registry.renderActivePage(shell, { forceRebuild: true });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  let occultSec = reader.querySelector('[data-aw-book-occult="1"]');
  assert.ok(occultSec, 'occult section renders when occultEnabled=true and occultNote is valid');
  assert.equal(occultSec.querySelector('[data-aw-book-mask="occultNote"]').getAttribute('data-aw-book-mask-state'), 'masked', 'restricted book occultNote defaults to masked');
  occultSec.querySelector('[data-aw-book-mask="occultNote"]').onclick({ stopPropagation() {} });
  reader = shell.bodyDiv.querySelector('.aw-codex-reader');
  occultSec = reader.querySelector('[data-aw-book-occult="1"]');
  assert.ok(occultSec.textContent.includes('高阶星曜相位与以太回路共鸣律'), 'clicking occultNote mask reveals full occult qualification');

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
