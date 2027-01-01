const test = require('node:test');
const assert = require('node:assert/strict');
const { createCodexPageRegistry } = require('../src/ui/registry/codexPageRegistry');
const { renderCustomDomainArticleHtml } = require('../src/ui/units/loreDomainCacheUnit');
const { codexManifestPresentation, syncCodexPageTheme } = require('../src/ui/host/codexPageTheme');

const id = 'custom_manifest_fixture';
const field = (key, slot, visibility = 'locked') => ({ key, slot, visibility, type: 'text' });
const spec = {
  id, label: '档案', mode: 'codex_only', styleCss: '.poison{}', rawHTML: '<script>poison</script>',
  presentation: { themePreset: 'arcane-slate', styleCss: '.poison{}' },
  layout: { groupByField: '地区', subtitleField: '外号', filterFields: ['地区', '类别', '外号'] },
  fields: [field('类别', 'pill', 'public'), field('导读', 'quote', 'public'),
    { ...field('地区', 'section'), options: ['SECRET_OPTION'] }, field('外号', 'meta-grid'),
    field('插图', 'illustration'), field('代价', 'hook'), field('暗线', 'prompt-only', 'public')]
};
const rows = ['甲', '乙'].map((name, i) => ({
  id: name, name, aliases: ['SECRET_ALIAS'], fields: {
    类别: `卷${i}`, 导读: '公开导读 <svg onload="alert(1)">', 地区: `SECRET_REGION${i}`,
    外号: 'SECRET_ALIAS', 插图: 'https://secret.example/photo', 代价: `SECRET_COST${i}`, 暗线: 'NEVER_DISPLAY'
  }
}));

function fixture(t, manifest = spec, all = rows) {
  const ledger = { unlocked: {}, manualUnlocked: {} };
  const UI = { codexDomain: id, codexOpen: true, customManualUnlocked: { [id]: { 甲: true } } };
  const api = {
    domains: { list: () => [{ id, capabilities: ['codex'], manifest }], getCatalog: () => ({ all }),
      getEvaluatedState: () => ({ pickedIds: ['甲'] }) },
    authoring: { getDomainMeta: () => manifest }, codex: { getDomainCodex: () => ledger },
    pool: { getItemPolicy: () => { assert.notEqual(manifest.mode, 'codex_only'); }, setItemMode() {} }
  };
  const button = {};
  const fragmentButtons = new Map();
  const bodyDiv = { setAttribute() {}, querySelector: () => null, querySelectorAll(selector) {
    if (selector !== '[data-aw-codex-fragment]') return [];
    fragmentButtons.clear();
    for (const [, key] of this.innerHTML.matchAll(/data-aw-codex-fragment="([^"]+)"/g)) {
      fragmentButtons.set(key, { getAttribute: attr => attr === 'data-aw-codex-fragment' ? key : null });
    }
    return Array.from(fragmentButtons.values());
  } };
  const shell = { bodyDiv, filterBtnsSpan: { ...bodyDiv }, filtersDiv: { style: {} },
    headDiv: { ...bodyDiv, querySelector: s => s === '[data-aw-cx="toggle-browse-all"]' ? button : null } };
  const ctx = { UI, opts: { api }, requestRender: () => registry.renderUnitsPage(id, shell) };
  const registry = ctx.pageRegistry = createCodexPageRegistry(ctx);
  t.after(() => registry.destroy());
  registry.syncManifestPages();
  const page = registry.getPage(id);
  const st = registry.getPageState(id);
  const render = () => {
    ctx.requestRender();
    return shell.headDiv.innerHTML + shell.filterBtnsSpan.innerHTML + bodyDiv.innerHTML;
  };
  const article = () => page.units.article(page.resolveContext(ctx, st), st);
  const flip = key => fragmentButtons.get(`cd:${key}`).onclick({});
  const select = index => bodyDiv.onclick({ target: { getAttribute: a => a === 'data-aw-cd-pick' ? `row:${index}` : null } });
  return { page, st, render, button, ledger, registry, flip, article, select, shell, UI, api };
}

test('static manifest: registry assembly, private rows and reversible reader-only fragments', t => {
  const f = fixture(t);
  const html = f.render();
  assert.equal(f.page.styleCss, '');
  assert.equal(f.page.colorScheme, 'dark');
  assert.match(html, /toggle-browse-all/);
  assert.match(html, /公开导读 &lt;svg/);
  assert.match(html, /data-aw-codex-fragment="cd:代价"/);
  assert.match(html, /data-aw-cd-image-mask="1"/);
  assert.doesNotMatch(html, /SECRET|NEVER_DISPLAY|secret.example|poison|<svg onload|data-aw-img-zoom|本轮选中|已选中|待命中|告诉正文|问正文|data-aw-weight-ctrl/);
  f.flip('代价');
  assert.match(f.render(), /SECRET_COST0/);
  assert.doesNotMatch(f.render(), /SECRET_ALIAS|SECRET_REGION|secret.example/);
  f.flip('插图');
  assert.match(f.render(), /data-aw-img-zoom/);
  f.article().illustrationSpec({ getAttribute: () => 'cd:插图' }).onToggleImagePeek(false);
  assert.doesNotMatch(f.render(), /secret.example/);
  f.flip('代价');
  assert.doesNotMatch(f.render(), /SECRET/);
  f.flip('外号');
  f.select(1);
  assert.equal(f.st.selectedId, '乙');
  assert.equal(f.st.peek.fields.size, 0);
  f.button.onclick({});
  assert.match(f.render(), /SECRET_REGION1/);
  assert.doesNotMatch(f.render(), /NEVER_DISPLAY|SECRET_OPTION/);
  f.select(0);
  assert.equal(f.st.browseAll, false);
  assert.doesNotMatch(f.render(), /SECRET/);
  f.button.onclick({});
  f.registry.resetEphemeralPeeks();
  assert.doesNotMatch(f.render(), /SECRET/);
  assert.deepEqual(f.ledger.unlocked, {});
});

test('search, filter, auto-selection, title and rollback all respect the same disclosure scope', t => {
  const f = fixture(t, { ...spec, layout: { ...spec.layout, hideWhenLocked: true } });
  assert.doesNotMatch(f.render(), /甲|乙|SECRET/);
  assert.match(f.render(), /公开导读/);
  f.article().onTitleMask();
  assert.match(f.render(), /甲/);
  assert.doesNotMatch(f.render(), /SECRET/);
  f.flip('代价');
  f.st.search = '卷1';
  assert.doesNotMatch(f.render(), /甲|乙|SECRET/);
  assert.equal(f.st.peek.fields.size, 0);
  for (const q of ['甲', 'SECRET_REGION', 'SECRET_ALIAS', 'SECRET_COST', 'NEVER_DISPLAY', 'secret.example']) {
    f.st.search = q;
    assert.match(f.render(), /暂无词条/);
  }
  f.st.search = '公开导读';
  f.st.filterValues.cd0 = 'SECRET_REGION0';
  assert.match(f.render(), /2\/2 条/);
  f.ledger.unlocked.甲 = true;
  f.UI._codexDataRevision = 1;
  assert.match(f.render(), /SECRET_REGION0/);
  assert.doesNotMatch(f.render(), /SECRET_REGION1/);
  delete f.ledger.unlocked.甲;
  f.UI._codexDataRevision++;
  assert.doesNotMatch(f.render(), /SECRET|甲|乙/);
});

test('two locked illustrations are independent; malformed and duplicate declarations fail closed', t => {
  const bad = { ...spec, fields: [...spec.fields, field('附图', 'illustration'),
    field('代价', 'section', 'public'), field('异常', 'section', 'unknown')] };
  const f = fixture(t, bad, [{ ...rows[0], fields: { ...rows[0].fields,
    附图: 'http://other.example/image', 异常: 'SECRET_OTHER' } }]);
  assert.doesNotMatch(f.render(), /SECRET|other.example|secret.example/);
  f.flip('附图');
  assert.match(f.render(), /other.example/);
  assert.doesNotMatch(f.render(), /SECRET|secret.example/);
  f.flip('插图');
  assert.match(f.render(), /secret.example/);
  f.registry.resetEphemeralPeeks();
  assert.doesNotMatch(f.render(), /SECRET|other.example|secret.example/);
});

test('manual recording is explicit and never revived from the optimistic UI bag', t => {
  const f = fixture(t);
  const calls = [];
  f.api.codex.manualRecord = ({ entryId }) => { calls.push(entryId); f.ledger.manualUnlocked[entryId] = true; };
  f.api.codex.revokeManualRecord = ({ entryId }) => { calls.push(entryId); delete f.ledger.manualUnlocked[entryId]; };
  f.render();
  f.flip('外号');
  f.button.onclick({});
  assert.equal(f.st.peek.fields.size, 0);
  assert.deepEqual(calls, []);
  f.article().onManualRecord();
  assert.equal(f.st.browseAll, false);
  assert.match(f.render(), /撤回手动补录/);
  f.article().onManualRecord();
  assert.doesNotMatch(f.render(), /SECRET/);
  assert.deepEqual(calls, ['甲', '甲']);
});

test('two filters plus sort stay in a single row; auto select, legacy chips and sampled controls', t => {
  const fields = ['a', 'b', 'c'].map(key => ({ key, type: 'select', options: ['1', '2', '3', '4', '5'] }));
  const all = rows.map((row, i) => ({ ...row, fields: { a: String(i + 1), b: '2', c: 'x' } }));
  const manifest = { ...spec, fields, layout: { filterFields: ['a', 'b', 'c'] } };
  const f = fixture(t, manifest, all);
  const html = f.render();
  assert.equal((html.match(/<select /g) || []).length, 3);
  assert.equal((html.match(/aw-filter-row--manifest/g) || []).length, 1);
  f.st.filterValues.cd0 = '2';
  assert.match(f.render(), /1\/2 条/);
  assert.equal(f.st.selectedId, '乙');
  manifest.layout = {};
  assert.equal((f.render().match(/data-aw-cd-filter=/g) || []).length, 1);
  const sampled = fixture(t, { ...manifest, mode: 'sampled', fields: [{ ...fields[0], options: ['1', '2'] }] }, all);
  assert.match(sampled.render(), /data-aw-cd-filter-chip="2"/);
  assert.match(sampled.render(), /data-aw-weight-ctrl/);
  assert.match(sampled.render(), /本轮选中 1/);
});

test('slot limits, invalid illustrations and untrusted markup are enforced before HTML assembly', () => {
  const fields = Array.from({ length: 6 }, (_, i) => field(`f${i}`, 'pill', 'public'));
  fields.push(field('styleCss', 'section', 'public'), field('rawHTML', 'section', 'public'), field('pic', 'illustration', 'public'));
  const render = pic => renderCustomDomainArticleHtml({ fields }, { fields: {
    ...Object.fromEntries(fields.map(fd => [fd.key, `value${fd.key}`])), pic
  } });
  const html = render('https://example.org/1?a=1&b=2');
  assert.equal((html.match(/class="aw-tag-pill"/g) || []).length, 4);
  assert.match(html, /aw-cd-meta-cell.*valuef5/);
  assert.match(html, /src="https:\/\/example.org\/1\?a=1&amp;b=2"/);
  assert.match(render('http://example.org/1'), /<img /);
  for (const url of ['blob:x', 'data:image/svg+xml,<svg/>', '/a', '//example.org', 'https:///fake',
    'http://a:b@host', 'https://@host', 'https://u@host', 'http://a/\nb', 'https://a/ ', 'https://a/\x7f',
    'https://a/%0D', 'https://a/\u200b', 'https://a\\b', 'https://a/"onerror="bad']) {
    assert.doesNotMatch(render(url), /<img |data:image|onerror|styleCss|rawHTML/i);
  }
});

test('worldbook colors are paired, hex-only, contrast checked and restored with original CSS priority', () => {
  assert.deepEqual(codexManifestPresentation({ themePreset: 'inherit' }), {});
  const p = codexManifestPresentation({ themePreset: 'obsidian-shadow', cssVars: {
    '--aw-book-page-bg': '#123', '--theme-text-primary': '#eeef', '--aw-book-line': '#ff00aa99',
    '--aw-book-brass': '#8B3A2BFF', '--aw-book-page-deep': 'url(x)', '--aw-book-muted': '#123;',
    '--aw-book-brass-light': 'var(--ink)', '--aw-font-scale': '#123', display: '#abc'
  } });
  assert.equal(p.themeTokens['--theme-card-bg'], '#123');
  assert.equal(p.themeTokens['--aw-book-ink'], '#eeef');
  assert.equal(p.themeTokens['--theme-card-border'], '#ff00aa99');
  assert.doesNotMatch(JSON.stringify(p), /8b3a2b|url|;|var\(|font-scale|display/i);
  const low = codexManifestPresentation({ colorScheme: 'light', cssVars: { '--aw-book-page-bg': '#eee', '--aw-book-ink': '#eee' } });
  assert.notEqual(low.themeTokens['--aw-book-page-bg'], low.themeTokens['--aw-book-ink']);
  const original = [['--theme-card-bg', ['#ffe', 'important']], ['color-scheme', ['light', '']]];
  const el = mockStyleElement(original);
  for (const page of [p, undefined, low, null]) syncCodexPageTheme(el, page, () => {});
  assert.deepEqual(el.props, new Map(original));
});

function mockStyleElement(initial = []) {
  const props = new Map(initial);
  return {
    props,
    style: {
      setProperty: (k, v, priority = '') => props.set(k, [v, priority]),
      removeProperty: k => props.delete(k),
      getPropertyValue: k => props.get(k)?.[0],
      getPropertyPriority: k => props.get(k)?.[1]
    }
  };
}

test('abyss-crimson decouples brass text accent from crimson active capsule and short-circuits unchanged skinSig', () => {
  const { codexResolvePresetKey, codexManifestWatermarkSrc } = require('../src/ui/host/codexPageTheme');
  assert.equal(codexResolvePresetKey('暗红深渊'), 'abyss-crimson');
  assert.equal(codexManifestWatermarkSrc('http://insecure.example/a.png'), '');
  assert.equal(codexManifestWatermarkSrc('https://cdn.example.com/crest.png'), 'https://cdn.example.com/crest.png');

  const crimson = codexManifestPresentation({
    themePreset: '暗红深渊',
    cssVars: { '--aw-book-brass': '#8b3a2b', 'background-image': 'url(https://evil.test/a.png)' }
  });
  assert.equal(crimson.colorScheme, 'dark');
  assert.equal(crimson.themeTokens['--aw-book-page-bg'], '#130a0d');
  assert.equal(crimson.themeTokens['--aw-book-brass'], '#e85d75');
  assert.equal(crimson.themeTokens['--aw-book-active-bg'], '#9f1239');
  assert.equal(crimson.themeTokens['--theme-primary-bg'], '#9f1239');
  assert.equal(crimson.themeTokens['--theme-primary-text'], '#fff5f7');
  assert.doesNotMatch(JSON.stringify(crimson), /8b3a2b|url|;|var\(|font-scale|display/i);

  const el = mockStyleElement();
  let hostCalls = 0;
  syncCodexPageTheme(el, crimson, () => { hostCalls++; }, 'follow:white_sand|h1|journal|1');
  assert.equal(hostCalls, 1);
  syncCodexPageTheme(el, crimson, () => { hostCalls++; }, 'follow:white_sand|h1|journal|1');
  assert.equal(hostCalls, 1);
  syncCodexPageTheme(el, undefined, () => { hostCalls++; });
  assert.equal(hostCalls, 2);
  assert.equal(el.style.getPropertyValue('--aw-book-active-bg'), '#9f1239');
});
