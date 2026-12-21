// p08 金つぎ姫と われたお月さま — 起動と毎フレームの進行
import { THREE, U } from './gl.js';
import { Post } from './post.js';
import { Game } from './game.js';

const qs = new URLSearchParams(location.search);
const DEV = qs.has('dev');
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // 仕上げのパスで自前の変換をする
let dpr = Math.min(window.devicePixelRatio || 1, Number(qs.get('dpr')) || 1.5);
const post = new Post(renderer, { samples: 0 });
const game = new Game(renderer, post, { q: Number(qs.get('q')) || (DEV ? 0.6 : 0.85), seed: qs.get('seed') ? Number(qs.get('seed')) : null, fresh: qs.has('fresh'), shafts: qs.get('shafts') !== '0', cam: qs.get('cam') ? qs.get('cam').split(',').map(Number) : null });

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  post.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
  game.resize(w, h, dpr);
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', resize);
resize();

// 入力（タップとドラッグだけ）
const pt = { down: false, x: 0, y: 0, id: -1 };
const pos = (e) => { pt.x = e.clientX; pt.y = e.clientY; };
canvas.addEventListener('pointerdown', (e) => { if (pt.down) return; pt.down = true; pt.id = e.pointerId; pos(e); try { canvas.setPointerCapture(e.pointerId); } catch (_) {} game.pointer('down', pt.x, pt.y); e.preventDefault(); });
canvas.addEventListener('pointermove', (e) => { if (!pt.down || e.pointerId !== pt.id) return; pos(e); game.pointer('move', pt.x, pt.y); e.preventDefault(); });
const up = (e) => { if (!pt.down || e.pointerId !== pt.id) return; pt.down = false; pos(e); game.pointer('up', pt.x, pt.y); };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
window.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

let last = performance.now(), slow = 0, frames = 0;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  game.tick(dt); game.render();
  // 重いときは解像度を下げる
  frames++;
  if (frames > 40) { if (dt > 0.036) slow++; else slow = Math.max(0, slow - 1); if (slow > 45 && dpr > 0.8) { dpr = Math.max(0.8, dpr * 0.85); slow = 0; resize(); } }
  requestAnimationFrame(frame);
}
game.ready.then(() => {
  document.getElementById('veil').classList.add('gone');
  if (DEV) {
    // 開発・検証用: 時間を手で進める
    window.__g = {
      game, U,
      advance(sec, step = 1 / 30) { const n = Math.round(sec / step); for (let i = 0; i < n; i++) game.tick(step); game.render(); return game.info(); },
      render() { game.render(); },
      run(sec, step = 1 / 30) { const n = Math.round(sec / step); for (let i = 0; i < n; i++) game.tick(step); return game.info(); },   // 描かずに進める
      settle() { game.envFace = 0; for (let i = 0; i < 7; i++) { game.tick(1 / 60); game.render(); } return game.info(); },          // 映りこみを撮りなおしてから描く
      tap(x, y) { game.pointer('down', x, y); game.tick(1 / 30); game.pointer('up', x, y); },
      info: () => game.info(),
    };
    if (qs.get('t')) window.__g.advance(Number(qs.get('t')));
    game.render();
    window.__ready = true;
  } else { last = performance.now(); requestAnimationFrame(frame); window.__ready = true; }
});
