// お城のドレス、ほどいちゃえ！ — 塔1棟の1場面
import * as THREE from '../lib/three.module.js';
import { createPost } from './post.js';
import { clamp, lerp, damp } from './util.js';

const Q = new URLSearchParams(location.search);
const MANUAL = Q.has('manual');
const canvas = document.getElementById('c');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.setClearColor(0x1c1838, 1);

const post = createPost(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 4 / 3, 0.08, 900);

// 全モジュール共有の文脈
const G = {
  headRes: Q.has('hr') ? +Q.get('hr') : 0,
  THREE, renderer, scene, camera, post,
  time: 0, dt: 0,
  uTime: { value: 0 },
  state: {},
  mods: {},
};

let pixelRatio = Math.min(window.devicePixelRatio || 1, Q.has('pr') ? +Q.get('pr') : 1.5);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  const dw = renderer.domElement.width, dh = renderer.domElement.height;
  post.setSize(dw, dh);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  G.width = w; G.height = h;
}
window.addEventListener('resize', resize);
resize();

async function boot() {
  const { createGame } = await import('./game.js');
  const game = await createGame(G);
  G.game = game;
  const wait = document.getElementById('wait');
  if (wait) { wait.style.opacity = '0'; setTimeout(() => wait.remove(), 700); }

  function tick(dt) {
    G.dt = dt; G.time += dt; G.uTime.value = G.time;
    game.update(dt);
  }
  function render() { post.render(scene, camera, G.time); }

  // 実行時の負荷に合わせて解像度を下げる
  let slow = 0, fast = 0;
  let last = performance.now();
  function frame(now) {
    const raw = (now - last) / 1000; last = now;
    const dt = Math.min(1 / 20, Math.max(1 / 240, raw));
    tick(dt); render();
    if (raw > 1 / 28) slow++; else slow = Math.max(0, slow - 2);
    if (slow > 50 && pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.25); slow = 0; resize(); }
    requestAnimationFrame(frame);
  }
  if (!MANUAL) requestAnimationFrame(frame);

  // 検証用フック（画面には何も出さない）
  window.P03 = {
    G, game, tick, render, ready: true,
    run(sec, step = 1 / 60) { const n = Math.round(sec / step); for (let i = 0; i < n; i++) tick(step); },
  };
}
boot().catch(e => { console.error(e); window.P03 = { error: String(e && e.stack || e) }; });

// ブラウザ既定のジェスチャを止める
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'dblclick', 'selectstart'])
  document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
