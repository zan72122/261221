// 撮影ツール: node tools/shot.cjs <path?query> <out.png> [--size 1366x1024] [--wait ms] [--eval "js"] [--step sec] [--dpr 1]
// games/p02 をルートにした静的サーバを空きポートで立て、ヘッドレス Chromium(SwiftShader) で開いて撮る。
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const url = args[0] || '/index.html', out = args[1] || 'shot.png';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const [W, H] = opt('size', '1366x1024').split('x').map(Number);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(root, p === '/' ? '/index.html' : p);
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end('404'); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d); });
});
srv.listen(0, async () => {
  const port = srv.address().port;
  const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: Number(opt('dpr', 1)) });
  pg.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver Message/.test(t)) console.log('[console]', t); });
  pg.on('pageerror', (e) => console.log('[pageerror]', e.message));
  try {
    await pg.goto(`http://localhost:${port}${url}`);
    await pg.waitForFunction('window.__p02 && window.__p02.ready || window.__p02err || window.__ready', null, { timeout: 120000 });
    const err = await pg.evaluate('window.__p02err || null'); if (err) console.log('[boot error]', err);
    const step = opt('step', null); if (step) await pg.evaluate(`window.__p02.frame(${Number(step)})`);
    const ev = opt('eval', null); if (ev) { const r = await pg.evaluate(ev); if (r !== undefined) console.log('[eval]', JSON.stringify(r)); }
    await pg.waitForTimeout(Number(opt('wait', 300)));
    await pg.screenshot({ path: out });
    console.log('saved', out);
  } catch (e) { console.log('[shot error]', e.message); }
  await b.close(); srv.close();
});
