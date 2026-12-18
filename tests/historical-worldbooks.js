'use strict';

const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const { mkdirSync, mkdtempSync, rmSync } = require('node:fs');

// Original split worldbooks at 411587e; these blobs also match the last copies
// before their removal in e90a859. Pin object IDs so later book edits cannot
// silently alter historical expectations, and avoid shell-dependent path quoting.
const blobs = {
  weather: '83b40ff29be860452f582c69e7223a62112baa8f',
  creature: '22b5db069d47d73b362300f0bd48f5439406fb43',
  phenology: '6483577ed41a6908ff89409b84223d96c3374d26',
  // c29ff3d: the six-volume pack behind the v2.1.4 count and content assertions.
  pack214: '78914091209015f20f3a38483d3840237196a4e7',
};

function readHistoricalWorldbook(domain) {
  if (!Object.hasOwn(blobs, domain)) throw new Error(`Unknown historical worldbook: ${domain}`);
  let json;
  try {
    json = execFileSync('git', ['cat-file', 'blob', blobs[domain]], {
      cwd: resolve(__dirname, '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    throw new Error(`Historical ${domain} worldbook unavailable (blob ${blobs[domain]}); fetch the repository history`, { cause: error });
  }
  return JSON.parse(json);
}

// Byte fingerprints describe the engine in force when they were captured.
// Replay that source, not today's changed DTOs, without checking it out over the working tree.
function withHistoricalEngine(callback) {
  const cwd = resolve(__dirname, '..');
  const scratch = resolve(cwd, 'roming', 'demo-weather-creature');
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(resolve(scratch, 'engine-411587e-'));
  try {
    execFileSync('git', ['archive', '--output', resolve(dir, 'src.tar'), '411587ebf2790ffacfbfcdad5c5c27adee84b599', 'src'], { cwd });
    execFileSync('tar', ['-xf', 'src.tar'], { cwd: dir });
    return callback(name => require(resolve(dir, 'src', name)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { readHistoricalWorldbook, withHistoricalEngine };
