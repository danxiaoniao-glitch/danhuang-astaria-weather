const assert = require('node:assert/strict');
const { expandWorldbookPackRows, scanActiveWorldbooks } = require('../src/loreScanner');

const bookName = '世界的世界书';
const worldbook = Object.values(require('../worldbooks/世界的世界书.json').entries);

function worldbookHost(rows = worldbook) {
  return {
    getChatWorldbookName: () => bookName,
    getWorldbook: name => {
      assert.equal(name, bookName);
      return rows;
    }
  };
}

function scanFixtureCatalog(host, domains) {
  return scanActiveWorldbooks(host, {}, (rows, { environmentText }) => {
    domains.ingest(rows, { environmentText });
    return domains.getCatalog('weather');
  });
}

// Counterfactual fixtures patch one dossier in its original container, not an
// expanded row passed directly to ingestion. The host still returns the pack.
function editPackedDossier(title, edit) {
  const matches = expandWorldbookPackRows(worldbook).filter(row => row.comment === title && row._isPackedBlock);
  assert.equal(matches.length, 1, title);
  const block = matches[0];
  return worldbook.map(row => {
    if (row.uid !== block._packContainerUid) return row;
    const { _packHeaderEnd: start, _packBodyEnd: end } = block;
    const body = row.content.slice(start, end);
    const updated = edit(body);
    assert.notEqual(updated, body, title);
    return { ...row, content: row.content.slice(0, start) + updated + row.content.slice(end) };
  });
}

// Only version-specific assertions opt into the original six-volume dataset.
function readPack214() {
  return Object.values(require('./historical-worldbooks').readHistoricalWorldbook('pack214').entries);
}

module.exports = { worldbook, worldbookHost, scanFixtureCatalog, editPackedDossier, readPack214 };
