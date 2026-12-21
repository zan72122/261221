// Headless screenshot helper (software GL).
//   node tools/shot.mjs <urlPath> <outPrefix> --steps="name:js|name2:js2" [--w=1366 --h=1024] [--dpr=1] [--timeout=ms] [--jpg=90]
// Serves games/p06 on a local port, waits for window.__ready, then for each step evaluates the JS
// (may be async, e.g. "await P.advance(3)") and writes <outPrefix>_<name>.png (or .jpg).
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
const out = pos[1] || 'shot';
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
const jpg = +opt('jpg', 0);
const ext = jpg ? '.jpg' : '.png';
const snap = async (name) => {
  const p = `${out}_${name}${ext}`;
  await page.screenshot(jpg ? { path: p, type: 'jpeg', quality: jpg } : { path: p });
};
try {
  await page.goto(`http://127.0.0.1:${port}/${urlPath}`);
  await page.waitForFunction('window.__ready === true', null, { timeout: +opt('timeout', 180000) });
  const steps = opt('steps', '');
  if (steps) {
    for (const part of steps.split('|')) {
      const i = part.indexOf(':'); const name = part.slice(0, i), js = part.slice(i + 1);
      if (js.trim()) {
        const r = await page.evaluate(`(async()=>{ const P = window.P06; ${js} })()`);
        if (r !== undefined && r !== null) console.log(`[${name}]`, typeof r === 'string' ? r : JSON.stringify(r));
      }
      if (!name.startsWith('_')) await snap(name);
    }
  } else {
    await snap('0');
  }
} catch (e) {
  logs.push('[shot error] ' + e.message);
  try { await snap('error'); } catch {}
}
if (logs.length) console.log(logs.slice(0, 60).join('\n'));
await browser.close();
server.close();
