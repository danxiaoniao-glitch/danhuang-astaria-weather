const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const build = require('../build');
const root = path.resolve(__dirname, '..');

test('build exports canonical catalog and edition orders', () => {
  assert.ok(Array.isArray(build.CATALOG_MODULES));
  assert.ok(Array.isArray(build.ORDER_PLAYER));
  assert.ok(Array.isArray(build.ORDER_DEV));
  assert.equal(build.ORDER_PLAYER[0], build.CATALOG_MODULES[0]);
  assert.ok(build.CATALOG_MODULES.every(file => build.ORDER_PLAYER.includes(file)));
  assert.deepEqual(build.ORDER_DEV, build.createDevOrder(build.ORDER_PLAYER));
  const subRegionIdx = build.ORDER_DEV.indexOf('ui/map/mapSubRegionHighlight.js');
  assert.equal(build.ORDER_DEV.indexOf('ui/map/mapDevLassoGeometry.js'), subRegionIdx + 1);
  assert.equal(build.ORDER_DEV.indexOf('ui/map/mapDevLassoDock.js'), subRegionIdx + 2);
  assert.equal(build.ORDER_DEV.indexOf('ui/map/mapDevLassoTool.js'), subRegionIdx + 3);
});

test('every configured order path exists and missing dev insertion marker fails clearly', () => {
  for (const [label, order] of [['ORDER_PLAYER', build.ORDER_PLAYER], ['ORDER_DEV', build.ORDER_DEV]]) {
    for (const relPath of order) {
      assert.ok(fs.statSync(path.join(root, 'src', relPath)).isFile(), `${label}: ${relPath}`);
    }
  }
  assert.throws(
    () => build.createDevOrder(['main.js']),
    /ORDER_DEV cannot be constructed: required insertion marker "ui\/map\/mapSubRegionHighlight\.js" is missing from ORDER_PLAYER/
  );
});

test('build edition preflights every order path before reading modules', t => {
  const missingPath = 'this-module-must-not-exist.js';
  // Isolate the preflight from unrelated missing worktree modules while keeping the failing path last.
  t.mock.method(fs, 'existsSync', filename => path.basename(filename) !== missingPath);
  t.mock.method(fs, 'statSync', () => ({ isFile: () => true }));
  t.mock.method(fs, 'readFileSync', () => assert.fail('preflight must fail before reading module source'));
  t.mock.method(fs, 'writeFileSync', () => assert.fail('preflight must not write build artifacts'));
  build.ORDER_PLAYER.push(missingPath);
  try {
    assert.throws(
      () => build.buildEdition({ outputDir: path.join(root, 'roming', 'build-contract-must-not-write') }),
      { message: `[build.js] Build order references missing module: ${missingPath}` }
    );
  } finally {
    build.ORDER_PLAYER.pop();
  }
});

test('stripCommonJs rejects leftover require and export forms with module context', () => {
  for (const [code, residue] of [
    ["const value = require('external');", 'require('],
    ['module.exports = value;', 'module.exports'],
    ['exports.value = value;', 'exports.']
  ]) {
    assert.throws(() => build.stripCommonJs(code, 'fixture.js'), error => {
      assert.match(error.message, /CommonJS residue after stripCommonJs in fixture\.js:/);
      assert.ok(error.message.includes(residue), error.message);
      return true;
    });
  }
  assert.doesNotThrow(() => build.stripCommonJs("const { value } = require('./local');\nmodule.exports = { value };", 'fixture.js'));
});

test('import contract rejects missing local exports and missing build targets', () => {
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { value };' },
      { relPath: 'a.js', rawCode: "const { missing } = require('./b');\nmodule.exports = { missing };" }
    ]),
    /Missing imported symbol: a\.js imports "missing" from b\.js, which does not export "missing"/
  );
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'a.js', rawCode: "const { value } = require('./missing');\nmodule.exports = { value };" }
    ]),
    /Local import target missing from build order: a\.js -> missing\.js/
  );
});

test('import contract rejects exports that are neither declared nor imported', () => {
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: 'module.exports = { missing };' },
      { relPath: 'a.js', rawCode: "const { missing } = require('./b');\nmodule.exports = { missing };" }
    ]),
    /Exported symbol is not declared or imported: b\.js exports "missing"/
  );
  assert.doesNotThrow(() => build.assertImportedSymbolsExist([
    { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { value };' },
    { relPath: 'nested/a.js', rawCode: "const { value } = require('../b');\nmodule.exports = { value };" },
    { relPath: 'c.js', rawCode: "const { value } = require('./nested/a.js');\nmodule.exports = { value };" }
  ]));
});

test('import contract rejects an aliased binding when the target export is missing', () => {
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: 'const other = 1;\nmodule.exports = { other };' },
      { relPath: 'nested/a.js', rawCode: "const { value: localValue } = require('../b');\nmodule.exports = { localValue };" }
    ]),
    /Missing imported symbol: nested\/a\.js imports "value" from b\.js, which does not export "value"/
  );
});

test('import contract rejects forward and self dependencies even when the symbols exist', () => {
  const provider = { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { value };' };
  const consumer = { relPath: 'nested/a.js', rawCode: "const { value } = require('../b.js');\nmodule.exports = { value };" };
  assert.doesNotThrow(() => build.assertImportedSymbolsExist([provider, consumer]));
  assert.throws(
    () => build.assertImportedSymbolsExist([consumer, provider]),
    { message: '[build.js] Forward require: nested/a.js -> b.js' }
  );
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'self.js', rawCode: "const { value } = require('./self');\nmodule.exports = { value };" }
    ]),
    { message: '[build.js] Forward require: self.js -> self.js' }
  );
});

test('import contract rejects aliased imports and exports independently of topology', () => {
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { value };' },
      { relPath: 'nested/a.js', rawCode: "const { value: localValue } = require('../b');\nmodule.exports = { localValue };" }
    ]),
    { message: '[build.js] Aliased require in nested/a.js: value as localValue' }
  );
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: 'const inner = 1;\nmodule.exports = { value: inner };' },
      { relPath: 'a.js', rawCode: "const { value } = require('./b');\nmodule.exports = { value };" }
    ]),
    { message: '[build.js] Aliased export in b.js: value from inner' }
  );
  for (const [body, error] of [['value: inner, value', /Duplicate export/], ["'value': inner", /Unsupported export/]]) {
    assert.throws(() => build.assertImportedSymbolsExist([
      { relPath: 'b.js', rawCode: `const value = 1;\nconst inner = 2;\nmodule.exports = { ${body} };` }
    ]), error);
  }
});

for (const relPath of ['ui/registry/codexPageRegistry.js', 'ui/units/splitShellUnit.js']) {
  test(`${relPath} strictly rejects import and export aliases with zero exceptions`, () => {
    const provider = { relPath: 'catalog/fixture.js', rawCode: 'const value = 1;\nmodule.exports = { value };' };
    const aliasedImport = {
      relPath,
      rawCode: "const { value: localValue } = require('../../catalog/fixture');\nmodule.exports = { localValue };"
    };
    const aliasedExport = { relPath, rawCode: 'const inner = 1;\nmodule.exports = { value: inner };' };
    assert.throws(
      () => build.assertImportedSymbolsExist([provider, aliasedImport]),
      { message: `[build.js] Aliased require in ${relPath}: value as localValue` }
    );
    assert.throws(
      () => build.assertImportedSymbolsExist([aliasedExport]),
      { message: `[build.js] Aliased export in ${relPath}: value from inner` }
    );
  });
}

for (const [edition, order] of [['player', build.ORDER_PLAYER], ['dev', build.ORDER_DEV]]) {
  test(`${edition} flat IIFE: inspector uses the public DTO, never backend compiler bindings`, () => {
    const entries = order.map(relPath => {
      const rawCode = fs.readFileSync(path.join(root, 'src', relPath), 'utf8');
      return { relPath, rawCode, strippedCode: build.stripCommonJs(rawCode, relPath) };
    });
    assert.doesNotThrow(() => build.assertImportedSymbolsExist(entries));
    assert.doesNotThrow(() => build.assertNoTopLevelCollisions(entries));
    assert.ok(order.includes('domainPersistence.js'));
    assert.ok(order.includes('systemInspector.js'));
    assert.ok(order.includes('ui/units/xsmInspectorUnit.js'));
    assert.ok(order.includes('ui/styles/xsmInspectorStyles.js'));
    for (const file of order) {
      assert.doesNotMatch(file, /^(?:devEditor\.js|ui\/(?:studio\/|styles\/studioStyles\.js|registry\/studioPluginRegistry\.js|units\/schemaFormUnit\.js))/);
    }
    const frontend = entries.filter(e => /^(?:ui\/|(?:ui|icons|textFloat|memoBook)\.js$)/.test(e.relPath));
    const code = frontend.map(e => e.strippedCode).join('\n');
    assert.match(code, /\bgetSystemInspector\b/);
    assert.match(code, /data-aw-cx="xsm-system"/);
    assert.doesNotMatch(code, /\b(?:buildSystemInspector|createSystemInspection|xsmYaml(?:Merge|Get|Set|Equal)|compileXsmNaturalYaml|normalizeToXsmIR|validateXsmIR|mergeThreeLayerRules)\b/);
    assert.doesNotMatch(code, /\b(?:devStudio|registerStudioPlugin|unregisterStudioPlugin|renderEditEntryBtnHtml|bindDetailEditEntryAction)\b|data-aw-codex-edit-entry|data-aw-cx="toggle-dev"/);
    for (const { rawCode, relPath } of frontend) {
      const { imports } = build.parseLocalModuleContract(rawCode, relPath);
      for (const { request } of imports) {
        if (relPath.startsWith('ui/units/')) assert.doesNotMatch(request, /\/(?:pages|studio)\//, relPath);
        assert.doesNotMatch(request, /\/(?:systemInspector|xsmYamlCompiler|authoringRegistry)(?:\.js)?$/, relPath);
      }
    }
  });
}

test('top-level collision scanner rejects const, destructured, class, and function collisions', () => {
  for (const [left, right, symbol] of [
    ['const duplicate = 1;', 'let duplicate = 2;', 'duplicate'],
    ['const { duplicate } = source;', 'const duplicate = 2;', 'duplicate'],
    ['class Duplicate {}', 'function Duplicate() {}', 'Duplicate']
  ]) {
    assert.throws(
      () => build.assertNoTopLevelCollisions([
        { relPath: 'left.js', strippedCode: `${left}\n` },
        { relPath: 'right.js', strippedCode: `${right}\n` }
      ]),
      new RegExp(`Top-level symbol collision: "${symbol}" declared in both left\\.js and right\\.js`)
    );
  }
});

test('all configured modules strip CommonJS without leaving runtime references', () => {
  for (const relPath of new Set([...build.ORDER_PLAYER, ...build.ORDER_DEV])) {
    const source = fs.readFileSync(path.join(root, 'src', relPath), 'utf8');
    assert.doesNotThrow(() => build.stripCommonJs(source, relPath), relPath);
  }
});
