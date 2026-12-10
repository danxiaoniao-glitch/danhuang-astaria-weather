const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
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

test('build edition preflights every order path before reading modules', () => {
  const missingPath = 'this-module-must-not-exist.js';
  build.ORDER_PLAYER.push(missingPath);
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astaria-build-contract-'));
  try {
    assert.throws(
      () => build.buildEdition({ outputDir }),
      new RegExp(`Build order references missing module: ${missingPath}`)
    );
  } finally {
    build.ORDER_PLAYER.pop();
    fs.rmSync(outputDir, { recursive: true, force: true });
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
      { relPath: 'a.js', rawCode: "const { missing } = require('./b');\nmodule.exports = { value };" },
      { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { value };' }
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
      { relPath: 'a.js', rawCode: "const { missing } = require('./b');\nmodule.exports = { missing };" },
      { relPath: 'b.js', rawCode: 'module.exports = { missing };' }
    ]),
    /Exported symbol is not declared or imported: b\.js exports "missing"/
  );
  assert.doesNotThrow(() => build.assertImportedSymbolsExist([
    { relPath: 'a.js', rawCode: "const { value: forwarded } = require('./b');\nmodule.exports = { forwarded };" },
    { relPath: 'b.js', rawCode: 'const inner = 1;\nmodule.exports = { value: inner };' }
  ]));
});

test('import contract rejects an aliased binding when the target export is missing', () => {
  assert.throws(
    () => build.assertImportedSymbolsExist([
      { relPath: 'nested/a.js', rawCode: "const { value: localValue } = require('../b');\nmodule.exports = { localValue };" },
      { relPath: 'b.js', rawCode: 'const value = 1;\nmodule.exports = { other: value };' }
    ]),
    /Missing imported symbol: nested\/a\.js imports "value" from b\.js, which does not export "value"/
  );
});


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
