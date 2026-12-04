'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../src/calendar');

// The public forecast exposes only hint strings (no ring/white-night state).
// Observe the real calendar consumer without changing the forecast DTO.
test('continental forecast uses the same site visibility options as live subregion weather', t => {
  const getCelestialState = calendar.getCelestialState;
  const calls = [];
  t.mock.method(calendar, 'getCelestialState', (date, opts) => {
    const sky = getCelestialState(date, opts);
    calls.push({date, opts, sky});
    return sky;
  });
  const {computeRawContinentalEnvironment} = require('../src/envKernel');
  const {applyEffectiveGeoPatches} = require('../src/effectiveGeo');
  const {REGIONS} = require('../src/regions');
  t.after(() => applyEffectiveGeoPatches([]));
  const regionId = 'exile_frozen';
  const makeSite = (name, options) => ({isCustom: true, regionId, name, ...options});
  applyEffectiveGeoPatches([{
    r3_open_observatory: makeSite('无覆写观测点'),
    r3_ring_observatory: makeSite('隐环观测点', {ringHiddenOverride: true, whiteNightOverride: false}),
    r3_white_observatory: makeSite('白夜观测点', {ringHiddenOverride: false, whiteNightOverride: true}),
  }]);
  const regionIndex = REGIONS.findIndex(region => region.id === regionId);
  const forecastOffset = REGIONS.slice(0, regionIndex + 1).reduce((n, region, i) =>
    n + region.subRegions.length + (i === regionIndex ? 0 : 2), 0);
  for (const [name, id, whiteNight, ringVisible] of [
    ['无覆写观测点', 'r3_open_observatory', false, true],
    ['隐环观测点', 'r3_ring_observatory', false, false],
    ['白夜观测点', 'r3_white_observatory', true, true],
    ['毒麦原', 'exile_blood_tundra', true, false],
  ]) {
    calls.length = 0;
    const raw = computeRawContinentalEnvironment({worldLocation: name, worldTime: '489年5月5日 22:00'});
    assert.equal(raw.location.subRegionId, id);
    const today = raw.regions[regionId].subRegions.find(row => row.id === id).srCel;
    assert.deepEqual([today.arcticWhiteNight, today.ringVisible], [whiteNight, ringVisible], name);
    const forecast = calls.slice(forecastOffset, forecastOffset + 2);
    assert.deepEqual(forecast.map(call => call.date.day), [6, 7]);
    for (const {opts, sky} of forecast) {
      assert.deepEqual([opts.whiteNightPossible, opts.ringHidden], [whiteNight, !ringVisible], name);
      assert.deepEqual([sky.arcticWhiteNight, sky.ringVisible], [whiteNight, ringVisible], name);
    }
  }
});
