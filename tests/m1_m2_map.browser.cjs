const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const WB_PATH = path.join(ROOT, 'worldbooks', '世界的世界书.json');

function resolvePlaywright() {
  const candidates = [
    process.env.AW_PLAYWRIGHT,
    'playwright',
    path.resolve(ROOT, '..', 'pi-web', 'node_modules', 'playwright'),
    'C:\\Users\\39827\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\node_modules\\playwright'
  ].filter(Boolean);
  for (const cand of candidates) {
    try { return require(cand); } catch (e) { /* next */ }
  }
  throw new Error('BLOCKED: Playwright dependency not found');
}

const { chromium } = resolvePlaywright();

const MOCK_MARKERS = [
  { id: 'mk_1', name: '白港', group: '诺斯加德联盟', position: { nx: 0.552, ny: 0.242 } },
  { id: 'mk_2', name: '挽歌堡', group: '诺斯加德联盟', position: { nx: 0.412, ny: 0.268 } },
  { id: 'mk_3', name: '风切港', group: '诺斯加德联盟', position: { nx: 0.585, ny: 0.192 } },
  { id: 'mk_4', name: '霜语孤村', group: '诺斯加德联盟', position: { nx: 0.558, ny: 0.248 } },
  { id: 'mk_5', name: '阿斯塔利亚帝都', group: '奥古斯提姆帝国', position: { nx: 0.500, ny: 0.500 } },
  { id: 'mk_6', name: '索伦蒂斯港', group: '索伦蒂斯自由城邦', position: { nx: 0.720, ny: 0.780 } },
  { id: 'mk_7', name: '寒霜哨所', group: '永冻冰原与放逐之地', position: { nx: 0.180, ny: 0.120 } }
];

function buildMapHtml() {
  const k = 0.24, ox = 20, oy = 15, imgW = 4864, imgH = 2774;
  const overlaysHtml = `<div class="osd-overlays-host">${MOCK_MARKERS.map(m => {
    const left = (k * (m.position.nx * imgW) + ox - 9).toFixed(1);
    const top = (k * (m.position.ny * imgH) + oy - 9).toFixed(1);
    return `<div class="openseadragon-overlay-wrapper" data-marker-id="${m.id}" style="position:absolute;left:${left}px;top:${top}px;width:18px;height:18px"><span class="marker-dot">${m.name}</span></div>`;
  }).join('')}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0; background: #1e1b18; color: #2b2015; font-family: sans-serif; }
    [data-page="map"] { position: relative; width: 1240px; height: 760px; overflow: hidden; }
    .openseadragon-canvas { position: relative; width: 1240px; height: 760px; }
    .osd-overlays-host { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
  </style></head><body>
    <div data-page="map">
      <div class="openseadragon-canvas">${overlaysHtml}</div>
    </div>
    <div id="chat"></div>
  </body></html>`;
}

async function runBrowserAcceptanceForEdition(browser, edition) {
  const isDev = edition === 'dev';
  const bundleFile = isDev ? 'astaria-weather.dev.bundle.js' : 'astaria-weather.bundle.js';
  const bundlePath = path.join(DIST, bundleFile);
  assert.ok(fs.existsSync(bundlePath), `Missing dist bundle: ${bundlePath}`);
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');
  const sha256 = crypto.createHash('sha256').update(bundleCode).digest('hex');

  const worldRows = Object.values(JSON.parse(fs.readFileSync(WB_PATH, 'utf8')).entries);
  const rawPatchObj = {
    augustium_capital: { regionId: 'augustium', name: '帝都核心圈', polygon: [[0.45, 0.45], [0.55, 0.45], [0.55, 0.55], [0.45, 0.55]] }
  };
  const geoRows = [{
    uid: 901,
    comment: '[DLC][地理] 阿斯塔利亚53子区校准包',
    disable: true,
    enabled: false,
    constant: false,
    key: [],
    content: `<%# astaria-geo-patch:v1\n${JSON.stringify(rawPatchObj)}\n%>`
  }];

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  await page.route('https://**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  page.on('pageerror', err => pageErrors.push(String((err && err.stack) || err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.setContent(buildMapHtml());
  await page.evaluate(({ markers, worldRows, geoRows }) => {
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ([]), text: async () => '[]' });

    const clone = v => JSON.parse(JSON.stringify(v));
    window.__charVars = { map_markers: clone(markers) };
    window.__chats = {
      chatA: {
        maxFloor: 20,
        vars: {
          stat_data: { 世界: { 地点: '悲鸣沼泽', 时间: '复兴纪元488年-3月-15日-星期一-14:00' } }
        }
      },
      chatB: {
        maxFloor: 5,
        vars: {
          stat_data: { 世界: { 地点: '奥古斯提姆帝国', 时间: '复兴纪元488年-3月-15日-星期一-14:00' } }
        }
      }
    };
    window.__activeChatId = 'chatA';
    window.__geoBookMounted = true;
    window.__worldbooks = {
      '世界的世界书': worldRows,
      '[DLC][地理] 阿斯塔利亚53子区校准包': geoRows
    };
    window.__eventListeners = {};

    // Install real OpenSeadragon-compatible viewport host on window.viewer
    const state = { k: 0.24, ox: 20, oy: 15, handlers: { animation: [], 'update-viewport': [] } };
    window.viewer = {
      viewport: {
        imageToViewerElementCoordinates(pt) {
          return { x: pt.x * state.k + state.ox, y: pt.y * state.k + state.oy };
        },
        imageToViewportCoordinates(ix, iy) {
          return { x: ix / 4864, y: iy / 4864 };
        },
        panTo(vpPt) {
          state.ox = 620 - (vpPt.x * 4864 * state.k);
          state.oy = 380 - (vpPt.y * 4864 * state.k);
          state.handlers['update-viewport'].forEach(fn => fn());
        }
      },
      addHandler(evt, fn) {
        if (!state.handlers[evt]) state.handlers[evt] = [];
        state.handlers[evt].push(fn);
      },
      removeHandler(evt, fn) {
        if (state.handlers[evt]) {
          state.handlers[evt] = state.handlers[evt].filter(x => x !== fn);
        }
      },
      _setTransform(k, ox, oy) {
        state.k = k;
        state.ox = ox;
        state.oy = oy;
        state.handlers.animation.forEach(fn => fn());
        state.handlers['update-viewport'].forEach(fn => fn());
      },
      _getState() { return state; }
    };

    window.getVariables = ({ type } = {}) => {
      if (type === 'character') return window.__charVars;
      return window.__chats[window.__activeChatId].vars;
    };
    window.insertOrAssignVariables = (patch, { type } = {}) => {
      if (type === 'character') Object.assign(window.__charVars, patch);
      else Object.assign(window.__chats[window.__activeChatId].vars, patch);
      return window.getVariables({ type });
    };
    window.replaceVariables = (next, { type } = {}) => {
      if (type === 'character') window.__charVars = next;
      else window.__chats[window.__activeChatId].vars = next;
      return next;
    };
    window.getGlobalWorldbookNames = () => Object.keys(window.__worldbooks).filter(n =>
      n !== '[DLC][地理] 阿斯塔利亚53子区校准包' || window.__geoBookMounted
    );
    window.getWorldbook = name => window.__worldbooks[name] || [];
    window.getLastMessageId = () => window.__chats[window.__activeChatId].maxFloor;
    window.getCurrentMessageId = () => window.__chats[window.__activeChatId].maxFloor;
    window.getChatMessages = () => [{ message_id: window.getLastMessageId(), message: '旅途继续。' }];
    window.eventOn = (evt, fn) => {
      (window.__eventListeners[evt] = window.__eventListeners[evt] || []).push(fn);
    };
    window.tavern_events = {
      CHAT_CHANGED: 'chat_changed',
      MESSAGE_DELETED: 'message_deleted',
      MESSAGE_RECEIVED: 'message_received'
    };
    window.__emitTavernEvent = async (evt, payload) => {
      for (const fn of (window.__eventListeners[evt] || [])) {
        await fn(payload);
      }
    };
  }, { markers: MOCK_MARKERS, worldRows, geoRows });

  const markersBeforeJson = await page.evaluate(() => JSON.stringify(window.__charVars.map_markers));
  const wrapperChildCountsBefore = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.openseadragon-overlay-wrapper')).map(el => el.childNodes.length)
  );

  await page.addScriptTag({ content: bundleCode });
  await page.waitForSelector('#__aw_toolbar__', { timeout: 6000 });
  await page.evaluate(() => {
    const cancelBtn = document.querySelector('#__aw_reload_notice__ [data-aw-rld="cancel"]');
    if (cancelBtn) cancelBtn.click();
    return window.AstariaWeather.api.domains.refreshCatalogs(true);
  });

  // Expand toolbar
  await page.locator('[data-aw-act="toggle-tb-fold"]').click();
  await page.waitForSelector('[data-aw-act="toggle-subreg"]');
  await page.waitForSelector('[data-aw-act="toggle-landmark-place"]');

  // 1. Edition Isolation & 53-Subregion Effective Polygon Rendering
  const lassoBtnCount = await page.locator('[data-aw-act="toggle-dev-lasso"]').count();
  if (!isDev) {
    assert.equal(lassoBtnCount, 0, 'Player edition must not render [划区] button');
    assert.ok(!bundleCode.includes('createMapDevLassoTool'), 'Player bundle must not contain createMapDevLassoTool');
  } else {
    assert.equal(lassoBtnCount, 1, 'Dev edition must render [划区] button');
  }

  // Open SubRegion drawer and toggle [🌐 全陆区划] -> verify 53 polygon paths from mounted worldbook!
  await page.locator('[data-aw-act="toggle-subreg"]').click();
  await page.waitForSelector('#__aw_subreg_pop__', { state: 'visible' });
  await page.locator('[data-aw-sr-mesh-toggle="1"]').click();

  const effectiveGeoInfo = await page.evaluate(() => {
    const g = window.AstariaWeather.api.environment.getEffectiveGeo();
    return {
      regCount: g.regions.length,
      subCount: Object.keys(g.subRegionById).length,
      capital: g.subRegionById.augustium_capital.name
    };
  });
  assert.equal(effectiveGeoInfo.capital, '帝都核心圈', 'Worldbook patch overrides the built-in capital');
  assert.equal(effectiveGeoInfo.regCount, 13, 'Mounted geo patch activates 13 effective macro regions');
  assert.equal(effectiveGeoInfo.subCount, 53, 'Mounted geo patch activates 53 effective subregions');

  const drawnPolyCount = await page.locator('#__aw_geo_svg__ path.aw-geo-envelope--polygon').count();
  assert.equal(drawnPolyCount, 53, `Expected 53 polygon paths rendered in #__aw_geo_svg__, got ${drawnPolyCount}`);

  // 2. Crosshair Placement: drag (>5px) ignored, wheel ignored, Esc cancels, stationary click (<5px) opens editor
  await page.locator('[data-aw-act="toggle-landmark-place"]').click();
  await page.waitForSelector('#__aw_landmark_banner__', { state: 'visible' });
  const bannerTxt = await page.locator('#__aw_landmark_banner__').textContent();
  assert.ok(bannerTxt.includes('点击地图任意位置安放地标 · 按 Esc 取消'), 'Banner displays exact placement instruction');

  // Dragging 30px must NOT open landmark editor
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(435, 320, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.locator('#__aw_landmark_pop__').isVisible(), false, 'Drag >= 5px must not trigger landmark placement');

  // Wheel scrolling must NOT cancel placement or open editor
  await page.mouse.wheel(0, -120);
  assert.equal(await page.locator('#__aw_landmark_banner__').isVisible(), true, 'Wheel zoom does not abort placement mode');

  // Esc cancels placement mode
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#__aw_landmark_banner__').isVisible(), false, 'Esc key cancels placement mode');

  // Re-enter placement mode and do a clean stationary click (<5px)
  await page.locator('[data-aw-act="toggle-landmark-place"]').click();
  await page.mouse.click(520, 360);
  await page.waitForSelector('#__aw_landmark_pop__', { state: 'visible' });
  assert.equal(await page.locator('#__aw_landmark_banner__').isVisible(), false, 'Placement banner closes upon stationary click');

  // 3. Create Temporary Landmark at floor 20 + Permanent Landmark at floor 0
  await page.locator('[data-aw-lm-inp="name"]').fill('灰苇哨所营地');
  await page.locator('[data-aw-lm-inp="aliases"]').fill('灰苇营地、芦苇哨所');
  await page.locator('[data-aw-lm-inp="notes"]').fill('高坡木栅与驱虫篝火，夜间可避沼瘴');
  const seqPreviewTxt = await page.locator('[data-aw-lm-seq-preview="1"]').textContent();
  assert.ok(seqPreviewTxt.includes('Seq:'), `Expected Seq preview badge, got: ${seqPreviewTxt}`);
  await page.locator('[data-aw-lm-act="save"]').click();

  await page.waitForSelector('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_1"]');
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin').count(), 1, '1 pin rendered on #__aw_custom_pins__');

  // Create a 2nd permanent landmark via API / UI
  await page.evaluate(async () => {
    await window.AstariaWeather.api.environment.createLandmark({
      name: '晨星常驻方尖碑',
      aliases: ['晨星碑'],
      nx: 0.48,
      ny: 0.52,
      kind: 'sanctuary',
      safetyMode: 'override',
      safetyValue: 88,
      sanctuary: true,
      pinnedPermanent: true,
      notes: '古老结界守护之地'
    });
  });
  await page.waitForSelector('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]');
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin').count(), 2, '2 pins rendered (temporary lm_1 + permanent lm_2)');

  // Test export & idempotent merge import in Landmark Book
  await page.locator('[data-aw-lm-tab="book"]').click();
  await page.locator('[data-aw-lm-act="export-json"]').click();
  const exportedLmJson = await page.locator('[data-aw-lm-export-ta="1"]').inputValue();
  assert.ok(exportedLmJson.includes('灰苇哨所营地') && exportedLmJson.includes('晨星常驻方尖碑'), 'Exported JSON contains both landmarks');
  await page.locator('[data-aw-lm-act="toggle-import"]').click();
  await page.locator('[data-aw-lm-import-ta="1"]').fill(exportedLmJson);
  await page.locator('[data-aw-lm-act="preview-import"]').click();
  await page.waitForSelector('[data-aw-lm-import-preview="1"]');
  await page.locator('[data-aw-lm-act="confirm-import"]').click();
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin').count(), 2, 'Idempotent merge import does not duplicate existing pins');

  // 4. Floor Rollback (20 -> 18) removes floor-20 temporary camp while preserving permanent landmark
  await page.evaluate(async () => {
    window.__chats.chatA.maxFloor = 18;
    await window.__emitTavernEvent('message_deleted', 19);
  });
  await page.waitForFunction(() => document.querySelectorAll('#__aw_custom_pins__ .aw-custom-pin').length === 1);
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]').count(), 1, 'Permanent landmark lm_2 survives floor rollback 20->18');
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_1"]').count(), 0, 'Temporary floor-20 landmark lm_1 is pruned on rollback to 18');

  // 5. Chat Switch (Chat A -> Chat B -> Chat A)
  await page.evaluate(async () => {
    window.__activeChatId = 'chatB';
    await window.__emitTavernEvent('chat_changed', 'chatB');
  });
  await page.waitForFunction(() => document.querySelectorAll('#__aw_custom_pins__ .aw-custom-pin').length === 0);
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin').count(), 0, 'Switching to empty Chat B clears all Chat A pins');

  await page.evaluate(async () => {
    window.__activeChatId = 'chatA';
    await window.__emitTavernEvent('chat_changed', 'chatA');
  });
  await page.waitForFunction(() => document.querySelectorAll('#__aw_custom_pins__ .aw-custom-pin').length === 1);
  assert.equal(await page.locator('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]').count(), 1, 'Switching back to Chat A restores Chat A permanent landmark');

  // 6. 60fps OpenSeadragon Viewport Frame Tracking with Forecast OFF (64 consecutive frames, error <= 1 CSS px)
  await page.locator('[data-aw-lm-close="1"]').click();
  // Turn forecast mode OFF
  const modeBtnText = await page.locator('[data-aw-act="toggle-mode"]').textContent();
  if (modeBtnText && modeBtnText.includes('返回地图')) {
    await page.locator('[data-aw-act="toggle-mode"]').click();
  }

  const trackingStats = await page.evaluate(async () => {
    const pinEl = document.querySelector('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]');
    const canvasEl = document.querySelector('.openseadragon-canvas');
    const nx = 0.48, ny = 0.52;
    const frameDurMs = [];
    let maxErrPx = 0;
    const totalFrames = 64;

    for (let f = 0; f < totalFrames; f++) {
      const t0 = performance.now();
      const k = 0.22 + (f / totalFrames) * 0.18;
      const ox = 18 + Math.sin(f * 0.15) * 45;
      const oy = 12 + Math.cos(f * 0.15) * 30;
      window.viewer._setTransform(k, ox, oy);

      const cRect = canvasEl.getBoundingClientRect();
      const pRect = pinEl.getBoundingClientRect();
      const actualTipX = (pRect.left + pRect.width / 2) - cRect.left;
      const actualTipY = pRect.bottom - cRect.top;
      const expectedX = nx * 4864 * k + ox;
      const expectedY = ny * 2774 * k + oy;
      const err = Math.hypot(actualTipX - expectedX, actualTipY - expectedY);
      if (err > maxErrPx) maxErrPx = err;

      await new Promise(r => requestAnimationFrame(r));
      frameDurMs.push(performance.now() - t0);
    }

    const sorted = frameDurMs.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    const avg = frameDurMs.reduce((s, v) => s + v, 0) / frameDurMs.length;
    return {
      frames: totalFrames,
      maxErrPx: Number(maxErrPx.toFixed(4)),
      avgFrameMs: Number(avg.toFixed(2)),
      p95FrameMs: Number(p95.toFixed(2))
    };
  });

  assert.ok(trackingStats.maxErrPx <= 1.0, `Expected pin tip tracking error <= 1.0 CSS px across 64 frames, got ${trackingStats.maxErrPx}px`);

  // 7. Dev-only: Lasso .is-lasso-passthrough elementFromPoint & live 54th subregion projection
  if (isDev) {
    // Verify before Lasso opens, elementFromPoint on pin head hits .aw-custom-pin
    const hitPinBeforeLasso = await page.evaluate(() => {
      const pinEl = document.querySelector('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]');
      const r = pinEl.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 8);
      return Boolean(hit && hit.closest && hit.closest('.aw-custom-pin'));
    });
    assert.equal(hitPinBeforeLasso, true, 'Before Lasso opens, elementFromPoint hits .aw-custom-pin');

    // Open Dev Lasso -> #__aw_custom_pins__ gets .is-lasso-passthrough and elementFromPoint passes right through!
    await page.locator('[data-aw-act="toggle-dev-lasso"]').click();
    await page.waitForSelector('#__aw_lasso_dock__', { state: 'visible' });

    const passthroughState = await page.evaluate(() => {
      const layer = document.querySelector('#__aw_custom_pins__');
      const pinEl = document.querySelector('#__aw_custom_pins__ .aw-custom-pin[data-aw-lm-id="lm_2"]');
      const r = pinEl.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 8);
      return {
        hasClass: layer.classList.contains('is-lasso-passthrough'),
        hitsPin: Boolean(hit && hit.closest && hit.closest('.aw-custom-pin'))
      };
    });
    assert.equal(passthroughState.hasClass, true, '#__aw_custom_pins__ has .is-lasso-passthrough while Dev Lasso is active');
    assert.equal(passthroughState.hitsPin, false, 'elementFromPoint passes through custom pin while Dev Lasso is active');

    // Test exporting <%# astaria-geo-patch:v1 %> worldbook entry from Dev Lasso
    await page.locator('[data-aw-lasso-act="create-custom-sub"]').click();
    await page.locator('[data-aw-lasso-act="export-wb-geopatch"]').click();
    const exportedGeoWb = await page.locator('[data-aw-lasso-export-out="1"]').inputValue();
    assert.ok(exportedGeoWb.includes('<%# astaria-geo-patch:v1') && exportedGeoWb.includes('"disable": true'), 'Dev Lasso exports standard disabled <%# astaria-geo-patch:v1 %> worldbook entry');

    // Apply 54th subregion via setLocalGeoPatch, check the shared signal and shape, then clear back to 53
    await page.evaluate(async () => {
      window.__geoBookMounted = false;
      await window.AstariaWeather.api.domains.refreshCatalogs(true);
      await window.AstariaWeather.api.environment.setLocalGeoPatch({
        enabled: true,
        patch: {
          schema: 'astaria.geo-patch.v1',
          subRegionPatches: {
            augustium_custom_54: {
              regionId: 'augustium',
              name: '曜金新垦区',
              keywords: ['曜金谷'],
              polygon: [[0.42, 0.51], [0.46, 0.51], [0.46, 0.55], [0.42, 0.55]]
            }
          }
        }
      });
    });

    const readGeo = () => page.evaluate(() => {
      const { environment, authoring } = window.AstariaWeather.api;
      const geo = environment.getEffectiveGeo();
      const options = authoring.resolveSignalOptions('geo.subRegions');
      const id = 'augustium_custom_54';
      return {
        count: Object.keys(geo.subRegionById).length,
        name: geo.subRegionById[id]?.name || null,
        capital: geo.subRegionById.augustium_capital.name,
        labels: options.filter(o => o.value === id).map(o => o.searchText),
        shape: geo.subRegionById[id] ? environment.getSubRegionShape(id).source : null
      };
    });
    const patched = await readGeo();
    assert.equal(patched.count, 54);
    assert.equal(patched.name, '曜金新垦区');
    assert.equal(patched.shape, 'polygon');
    assert.equal(patched.labels.length, 1);
    assert.match(patched.labels[0], /曜金谷/);
    await page.evaluate(() => window.AstariaWeather.api.environment.setLocalGeoPatch(null));
    const restored = await readGeo();
    assert.equal(restored.count, 53);
    assert.equal(restored.name, null);
    assert.deepEqual(restored.labels, []);
    assert.equal(restored.capital, '王都中部腹地');
  }

  // Both editions consume the same read-only inspector; the lasso remains dev-only.
  await page.locator('[data-aw-act="toggle-codex"]').click();
  await page.waitForSelector('#__aw_codex_modal__', { state: 'visible' });
  for (let step = 0; step < 4; step++) {
    const heroNext = page.locator('#__aw_codex_modal__ [data-aw-codex-hero] [data-aw-codex-hero-next]');
    if (await heroNext.count() === 0) break;
    await heroNext.click();
    await page.waitForTimeout(80);
  }
  await page.waitForSelector('#__aw_codex_modal__ [data-aw-codex-hero], #__aw_codex_modal__ [data-aw-codex-hero-exit]', { state: 'detached' });
  const header = page.locator('#__aw_codex_modal__ [data-aw-cx="xsm-system"]');
  await header.click();
  const status = await page.evaluate(() => {
    const dto = window.AstariaWeather.api.debug.getSystemInspector();
    return dto.sections.find(s => s.stage === 'In' && s.title === '运行状态');
  });
  assert.ok(status?.rows.some(row => row.label === '推演'));
  await page.waitForFunction(title => document.documentElement.innerText.includes(title), status.title);
  assert.equal(await page.locator('[data-aw-cx="toggle-dev"], [data-aw-codex-edit-entry]').count(), 0);

  // 8. Verify chr.map_markers and .openseadragon-overlay-wrapper were NEVER mutated
  const markersAfterJson = await page.evaluate(() => JSON.stringify(window.__charVars.map_markers));
  const wrapperChildCountsAfter = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.openseadragon-overlay-wrapper')).map(el => el.childNodes.length)
  );
  assert.equal(markersAfterJson, markersBeforeJson, 'chr.map_markers JSON must remain byte-for-byte identical');
  assert.deepEqual(wrapperChildCountsAfter, wrapperChildCountsBefore, '.openseadragon-overlay-wrapper child node counts must remain unchanged');

  assert.equal(pageErrors.length, 0, `Expected 0 pageerror in ${edition}, got: ${pageErrors.join('\n')}`);
  assert.equal(consoleErrors.length, 0, `Expected 0 console.error in ${edition}, got: ${consoleErrors.join('\n')}`);

  console.log(
    `[PASS] m1_m2_map.browser.cjs --edition ${edition} | file=${bundleFile} | sha256=${sha256} | browser=Chromium/${browser.version()} | frames=${trackingStats.frames} avgMs=${trackingStats.avgFrameMs} p95Ms=${trackingStats.p95FrameMs} maxPinErrPx=${trackingStats.maxErrPx} | pageErrors=0 consoleErrors=0`
  );
  await context.close();
}

(async () => {
  const args = process.argv.slice(2);
  let targetEditions = ['player', 'dev'];
  const eqArg = args.find(a => a.startsWith('--edition='));
  const idxArg = args.indexOf('--edition');
  if (eqArg) {
    targetEditions = [eqArg.split('=')[1]];
  } else if (idxArg >= 0 && args[idxArg + 1]) {
    targetEditions = [args[idxArg + 1]];
  }

  let browser;
  for (const launchOpts of [{ headless: true }, { headless: true, channel: 'chrome' }, { headless: true, channel: 'msedge' }]) {
    try { browser = await chromium.launch(launchOpts); break; } catch (e) { /* try fallback channel */ }
  }
  if (!browser) throw new Error('BLOCKED: Unable to launch headless Chromium/Chrome/Edge');
  try {
    for (const ed of targetEditions) {
      await runBrowserAcceptanceForEdition(browser, ed);
    }
  } finally {
    await browser.close();
  }
})();
