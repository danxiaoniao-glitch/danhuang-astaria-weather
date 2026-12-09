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

test('all configured modules strip CommonJS without leaving runtime references', () => {
  for (const relPath of new Set([...build.ORDER_PLAYER, ...build.ORDER_DEV])) {
    const source = fs.readFileSync(path.join(root, 'src', relPath), 'utf8');
    assert.doesNotThrow(() => build.stripCommonJs(source, relPath), relPath);
  }
});
