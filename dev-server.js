const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { build } = require('./build');

async function startDevServer({ host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT || 8788),
  source = path.join(__dirname, 'src'), buildProject = build } = {}) {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astaria-dev-'));
  const jsonName = '阿斯塔利亚 · 世界.json';
  const legacyJsonName = '阿斯塔利亚 · 世界天象预报.json';
  let files = new Map();
  let buildError = null;
  let timer;
  let watcher;
  let closing;
  function rebuild() {
    try {
      const { player, dev, manifest } = buildProject({ outputDir });
      const playerJson = fs.readFileSync(player.json);
      files = new Map([
        ['/astaria-weather.bundle.js', fs.readFileSync(player.js)],
        ['/astaria-weather.dev.bundle.js', fs.readFileSync(dev.js)],
        [`/${jsonName}`, playerJson],
        [`/${legacyJsonName}`, playerJson],
        ['/version.json', fs.readFileSync(manifest)]
      ]);
      buildError = null;
    } catch (error) {
      buildError = error.message;
      console.error('[Astaria dev] Build failed:', error.message);
    }
  }
  const server = http.createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end();
      return;
    }
    let route;
    try { route = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { response.writeHead(400).end(); return; }
    if (route === '/health') {
      response.writeHead(files.size ? 200 : 503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ready: files.size > 0, buildError }));
      return;
    }
    const content = files.get(route);
    if (!content) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': route.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/javascript; charset=utf-8' });
    response.end(content);
  });
  function close() {
    if (!closing) closing = (async () => {
      clearTimeout(timer);
      watcher?.close();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      fs.rmSync(outputDir, { recursive: true, force: true });
    })();
    return closing;
  }
  try {
    rebuild();
    watcher = fs.watch(source, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(rebuild, 150);
    });
    watcher.on('error', error => console.error('[Astaria dev] Watch failed:', error.message));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => { server.off('error', reject); resolve(); });
    });
    return { address: server.address(), close };
  } catch (error) {
    await close();
    throw error;
  }
}

if (require.main === module) startDevServer().then(({ address, close }) => {
  console.log(`[Astaria dev] http://${address.address}:${address.port}/astaria-weather.dev.bundle.js`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    close().catch(error => { console.error(error); process.exitCode = 1; });
  });
}).catch(error => { console.error(error); process.exitCode = 1; });

module.exports = { startDevServer };
