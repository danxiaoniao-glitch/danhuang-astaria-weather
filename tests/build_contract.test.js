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
  assert.equal(
    build.ORDER_DEV.indexOf('ui/map/mapDevLassoTool.js'),
    build.ORDER_DEV.indexOf('ui/map/mapSubRegionHighlight.js') + 1
  );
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

for (const relPath of ['ui/studio/studioShared.js', 'ui/units/splitShellUnit.js']) {
  test(`${relPath} temporarily permits import and export aliases but still enforces topology and symbols`, () => {
    const provider = { relPath: 'catalog/fixture.js', rawCode: 'const value = 1;\nmodule.exports = { value };' };
    const aliasedImport = {
      relPath,
      rawCode: "const { value: localValue } = require('../../catalog/fixture');\nmodule.exports = { localValue };"
    };
    const aliasedExport = { relPath, rawCode: 'const inner = 1;\nmodule.exports = { value: inner };' };
    assert.doesNotThrow(() => build.assertImportedSymbolsExist([provider, aliasedImport]));
    assert.doesNotThrow(() => build.assertImportedSymbolsExist([aliasedExport]));
    assert.throws(
      () => build.assertImportedSymbolsExist([aliasedImport, provider]),
      { message: `[build.js] Forward require: ${relPath} -> catalog/fixture.js` }
    );
    assert.throws(
      () => build.assertImportedSymbolsExist([
        { relPath, rawCode: "const { value } = require('../../catalog/fixture');\nmodule.exports = { value };" },
        provider
      ]),
      { message: `[build.js] Forward require: ${relPath} -> catalog/fixture.js` }
    );
    assert.throws(
      () => build.assertImportedSymbolsExist([
        provider,
        { relPath, rawCode: "const { missing: localValue } = require('../../catalog/fixture');\nmodule.exports = { localValue };" }
      ]),
      { message: `[build.js] Missing imported symbol: ${relPath} imports "missing" from catalog/fixture.js, which does not export "missing"` }
    );
    assert.throws(
      () => build.assertImportedSymbolsExist([{ relPath, rawCode: 'module.exports = { value: missing };' }]),
      { message: `[build.js] Exported symbol is not declared or imported: ${relPath} exports "value"` }
    );
    for (const otherPath of [relPath.replace('.js', 'Copy.js'), `other/${relPath}`]) {
      const request = path.posix.relative(path.posix.dirname(otherPath), provider.relPath);
      assert.throws(
        () => build.assertImportedSymbolsExist([
          provider,
          { relPath: otherPath, rawCode: `const { value: localValue } = require('${request}');\nmodule.exports = { localValue };` }
        ]),
        { message: `[build.js] Aliased require in ${otherPath}: value as localValue` }
      );
      assert.throws(
        () => build.assertImportedSymbolsExist([{ ...aliasedExport, relPath: otherPath }]),
        { message: `[build.js] Aliased export in ${otherPath}: value from inner` }
      );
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
