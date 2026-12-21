// 入口: 描画の準備・ループ・画面の大きさ・開発用フック
import { THREE, G } from './gl.js';
import { Post } from './post.js';
import { SunShadow } from './shadow.js';
import { Game } from './game.js';

const qs = new URLSearchParams(location.search);
const DEV = qs.has('dev');
const canvas = document.getElementById('c');
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => location.reload(), 600); });
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setClearColor(0x000000, 1);
let scale = qs.has('dpr') ? +qs.get('dpr') : Math.min(window.devicePixelRatio || 1, 2) * 0.75;
let W = 0, H = 0;
const post = new Post(renderer, { width: 4, height: 4, samples: 4 });
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  renderer.setPixelRatio(scale); renderer.setSize(W, H, false);
  post.setSize(Math.round(W * scale), Math.round(H * scale));
  if (game) game.resize(W, H);
}
const shadow = new SunShadow(renderer, +(qs.get('shadow') || 2048));
const game = new Game({ renderer, post, shadow, qs, dev: DEV });
await game.init();
resize();
window.addEventListener('resize', resize);

let last = performance.now(), slow = 0, fast = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (!DEV || game.devRun) game.update(dt);
  game.render();
  // 重いときは描画の細かさを下げる（軽いときは少しもどす）
  if (!qs.has('dpr')) {
    if (dt > 0.042) slow++; else slow = Math.max(slow - 1, 0);
    if (dt < 0.02) fast++; else fast = 0;
    if (slow > 40 && scale > 0.8) { scale = Math.max(0.8, scale * 0.85); slow = 0; resize(); }
    if (fast > 240 && scale < Math.min(window.devicePixelRatio || 1, 2) * 0.75) { scale = Math.min(scale * 1.08, Math.min(window.devicePixelRatio || 1, 2) * 0.75); fast = 0; resize(); }
  }
  requestAnimationFrame(frame);
}
game.update(0.016); game.render();
document.getElementById('veil').classList.add('gone');
window.__ready = true;
if (DEV) window.__g = game.devApi();
requestAnimationFrame(frame);
