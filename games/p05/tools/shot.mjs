// Headless screenshot helper for games/p05.
//   node tools/shot.mjs <urlPath> <outPrefix> [--w=1366 --h=1024] [--dpr=1] [--wait=ms] [--timeout=ms]
//                        [--multi="name:js|name2:js"] [--eval="js"] [--jpg=quality]
// Serves games/p05 on a throwaway local port, waits for window.__ready === true, then for each
// step evaluates the JS (awaited) and writes <outPrefix>_<name>.png.  With no --multi a single
// <outPrefix>.png is written.  Page console output and errors are echoed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const pos = args.filter((a) => !a.startsWith('--'));
const urlPath = pos[0] || 'index.html';
const out = (pos[1] || 'shot').replace(/\.(png|jpg)$/, '');
const jpg = +opt('jpg', 0);
const ext = jpg ? '.jpg' : '.png';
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
let pageErr = null;
page.on('pageerror', (e) => { pageErr = e; logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '')); });
const snap = async (file) => page.screenshot(jpg ? { path: file, type: 'jpeg', quality: jpg } : { path: file });
try {
  await page.goto(`http://127.0.0.1:${port}/${urlPath}`);
  const tEnd = Date.now() + +opt('timeout', 180000);
  for (;;) {
    if (await page.evaluate('window.__ready === true')) break;
    if (pageErr) throw new Error('page error before ready');
    if (Date.now() > tEnd) throw new Error('timeout waiting for __ready');
    await page.waitForTimeout(250);
  }
  const multi = opt('multi', '');
  if (multi) {
    for (const part of multi.split('|')) {
      const i = part.indexOf(':'); const name = part.slice(0, i), js = part.slice(i + 1);
      if (js.trim()) { const r = await page.evaluate(`(async()=>{ ${js} })()`); if (r !== undefined && r !== null) logs.push(`[${name}] ` + JSON.stringify(r)); }
      await page.waitForTimeout(+opt('wait', 150));
      await snap(`${out}_${name}${ext}`);
    }
  } else {
    const ev = opt('eval', '');
    if (ev) { const r = await page.evaluate(`(async()=>{ ${ev} })()`); if (r !== undefined && r !== null) logs.push('[eval] ' + JSON.stringify(r)); }
    await page.waitForTimeout(+opt('wait', 150));
    await snap(out + ext);
  }
} catch (e) {
  logs.push('[shot error] ' + e.message);
  try { await snap(out + '_error' + ext); } catch {}
}
if (logs.length) console.log(logs.slice(0, 60).join('\n'));
await browser.close();
server.close();
