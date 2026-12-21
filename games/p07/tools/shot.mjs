// 撮影ツール（ヘッドレス Chromium / SwiftShader）
//   node tools/shot.mjs <urlPath?query> <out.png|jpg> [--w=1366 --h=1024] [--dpr=1] [--wait=ms] [--eval="js"] [--timeout=ms]
//   --multi="name1:js1|name2:js2" で 1 回の起動から複数枚（out は接頭辞として使う）
// games/p07 をルートにした静的サーバを空きポートで立て、window.__ready を待ってから撮る。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const pos = args.filter((a) => !a.startsWith('--'));
const urlPath = pos[0] || 'index.html';
const out = pos[1] || 'shot.png';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(root, p === '/' ? 'index.html' : p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: +opt('w', 1366), height: +opt('h', 1024) }, deviceScaleFactor: +opt('dpr', 1) });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|Automatic fallback|GL Driver Message/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '')));
const save = async (file) => {
  if (/\.jpe?g$/.test(file)) await page.screenshot({ path: file, type: 'jpeg', quality: +opt('q', 88) });
  else await page.screenshot({ path: file });
};
try {
  await page.goto(`http://127.0.0.1:${port}/${urlPath}`);
  await page.waitForFunction('window.__ready === true || window.__bootError', null, { timeout: +opt('timeout', 180000) });
  const be = await page.evaluate('window.__bootError || null'); if (be) logs.push('[boot error] ' + be);
  const ev = opt('eval', '');
  const shots = opt('multi', '');
  if (shots) {
    const ext = path.extname(out) || '.png';
    for (const part of shots.split('|')) {
      const i = part.indexOf(':'); const name = part.slice(0, i), js = part.slice(i + 1);
      if (js.trim()) { const r = await page.evaluate(js); if (r !== undefined && r !== null) logs.push(`[eval ${name}] ` + JSON.stringify(r)); }
      await page.waitForTimeout(+opt('wait', 100));
      await save(out.replace(/\.(png|jpe?g)$/, '') + '_' + name + ext);
    }
  } else {
    if (ev) { const r = await page.evaluate(ev); if (r !== undefined && r !== null) logs.push('[eval] ' + JSON.stringify(r)); }
    await page.waitForTimeout(+opt('wait', 100));
    await save(out);
  }
} catch (e) {
  logs.push('[shot error] ' + e.message);
  try { await save(out); } catch {}
}
if (logs.length) console.log(logs.slice(0, 60).join('\n'));
await browser.close();
server.close();
