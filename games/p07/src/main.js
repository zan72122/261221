// p07 灯台ひめと あらしの夜 — 起動・ループ・解像度の自動調整
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W } from './world.js';
import { createPost } from './post.js';
import { makeNoiseTextures } from './noise.js';
import { createGame } from './game.js';

const Q = new URLSearchParams(location.search);
const MANUAL = Q.has('manual');

async function boot() {
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 1);
  renderer.info.autoReset = true;

  const noise = makeNoiseTextures();
  W.uNoise.value = noise.tex2; W.uNoiseG.value = noise.texG;

  const post = createPost(renderer, { samples: Q.has('nomsaa') ? 0 : 4 });
  const camera = new THREE.PerspectiveCamera(50, 4 / 3, 0.08, 6000);
  const scene = new THREE.Scene();
  const game = await createGame({ renderer, scene, camera, post, noise, canvas, query: Q });

  // 解像度
  let scale = Math.min(window.devicePixelRatio || 1, Q.has('dpr') ? +Q.get('dpr') : 1.5);
  const maxScale = scale;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(scale);
    renderer.setSize(w, h, false);
    post.setSize(canvas.width, canvas.height);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    game.resize(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  let simT = 0;
  function frame(dt) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    simT += dt; U.uTime.value = simT;
    game.update(dt, simT);
  }
  function render() {
    game.preRender();
    post.render(scene, camera, simT);
  }

  // 実ループ: 重い端末では解像度を下げる
  let last = performance.now(), acc = 0, nfr = 0, slow = 0, fast = 0, warm = 0, ceil = maxScale;
  function loop(now) {
    requestAnimationFrame(loop);
    let dt = (now - last) / 1000; last = now;
    if (dt > 0.25) dt = 0.033;
    frame(dt); render();
    acc += dt; nfr++;
    warm += dt;
    if (acc > 1.5) {
      const avg = acc / nfr; acc = 0; nfr = 0;
      if (warm < 5) return; // 起動直後（シェーダの準備中）は数えない
      // 重ければ下げる。下げた所より上へは戻さない（上下をくり返して引っかからないように）
      if (avg > 1 / 45 && scale > 0.7) { fast = 0; slow++; if (slow >= 2) { scale = Math.max(0.7, scale * 0.85); ceil = scale; resize(); slow = 0; } }
      else if (avg < 1 / 57 && scale < ceil * 0.999) { slow = 0; fast++; if (fast >= 4) { scale = Math.min(ceil, scale * 1.08); resize(); fast = 0; } }
      else { slow = 0; fast = 0; }
    }
  }

  window.__p07 = {
    THREE, U, W, L, game, camera, scene, renderer, post,
    get t() { return simT; },
    frame(dt = 1 / 30) { frame(dt); render(); return simT; },
    // n 秒ぶん進めて最後に 1 回だけ描く
    run(sec, dt = 1 / 30) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) frame(dt); render(); return simT; },
  };
  const wait = document.getElementById('wait');
  if (MANUAL) { frame(1 / 30); render(); }
  else requestAnimationFrame((t) => { last = t; loop(t); });
  if (wait) { wait.style.opacity = '0'; setTimeout(() => wait.remove(), 900); }
  window.__ready = true;
}
boot().catch((e) => { console.error(e); window.__bootError = String(e && e.stack || e); });
