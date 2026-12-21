// 撮影ツール（ヘッドレス Chromium）: node tools/shot.mjs <path?query> <out.png> [--w=1366 --h=1024 --dpr=1 --wait=ms --timeout=ms --stepsFile=path]
//   --steps="name:js|name2:js2"  … 順に評価して out_<name>.png を保存（js は Promise を返してよい）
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
const urlPath = pos[0] || 'index.html', out = pos[1] || 'shot.png';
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
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|Automatic fallback|GroupMarkerNotSet/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message + '\n' + (e.stack || '')));
const t0 = Date.now();
try {
  await page.goto(`http://127.0.0.1:${port}/${urlPath}`);
  await page.waitForFunction('window.__ready === true', null, { timeout: +opt('timeout', 180000) });
  const sf = opt('stepsFile', '');   // 1ステップ = 「name:js」。ステップの区切りは「---」だけの行
  const steps = sf ? fs.readFileSync(sf, 'utf8').split(/\n---\n/).map((x) => x.trim()).filter(Boolean) : opt('steps', '') ? opt('steps', '').split('|') : null;
  const shotOpt = (p) => (p.endsWith('.jpg') ? { path: p, type: 'jpeg', quality: +opt('quality', 88) } : { path: p });
  if (steps) {
    for (const part of steps) {
      const i = part.indexOf(':'); const name = part.slice(0, i), js = part.slice(i + 1);
      if (js.trim()) { const r = await page.evaluate(js); if (r !== undefined && r !== null) console.log(name + ' → ' + (typeof r === 'string' ? r : JSON.stringify(r))); }
      await page.waitForTimeout(+opt('wait', 150));
      await page.screenshot(shotOpt(out.replace(/\.(png|jpg)$/, '') + '_' + name + (out.endsWith('.jpg') ? '.jpg' : '.png')));
    }
  } else {
    const ev = opt('eval', '');
    if (ev) await page.evaluate(ev);
    await page.waitForTimeout(+opt('wait', 150));
    await page.screenshot(shotOpt(out));
  }
} catch (e) {
  logs.push('[shot error] ' + e.message);
  try { await page.screenshot({ path: out }); } catch {}
}
if (logs.length) console.log(logs.slice(0, +opt('logs', 6)).join('\n').slice(0, 3500));
console.log('done in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await browser.close();
server.close();
