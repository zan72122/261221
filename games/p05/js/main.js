// Boot, frame loop, adaptive resolution, dev hooks.
import * as THREE from 'three';
import { Post } from './post.js';
import { createGame } from './game.js';
import { upgradeNoise } from './shared.js';

const qs = new URLSearchParams(location.search);
const DEV = { paused: qs.has('paused'), nopost: qs.has('nopost') };

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
const post = new Post(renderer);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 4 / 3, 0.12, 220);

let scale = qs.has('scale') ? +qs.get('scale') : Math.min(window.devicePixelRatio || 1, 1.0);
const fixedScale = qs.has('scale');
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const pw = Math.max(2, Math.round(w * scale)), ph = Math.max(2, Math.round(h * scale));
  renderer.setPixelRatio(1); renderer.setSize(pw, ph, false);
  post.setSize(pw, ph, 4);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

if (!qs.has('noise8')) upgradeNoise(renderer);
const game = await createGame({ renderer, scene, camera, canvas, post, qs });

let last = performance.now(), acc = 0, frames = 0, slow = 0, fast = 0;
function render() {
  renderer.info.reset();
  game.preRender();
  if (DEV.nopost) { renderer.setRenderTarget(null); renderer.render(scene, camera); } else post.render(scene, camera);
}
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  if (!DEV.paused) { game.step(dt); render(); }
  // adaptive resolution: keep the frame under ~20 ms
  if (!fixedScale && !DEV.paused) {
    acc += dt; frames++;
    if (acc > 1.5) {
      const ms = (acc / frames) * 1000; acc = 0; frames = 0;
      if (ms > 22) { slow++; fast = 0; } else if (ms < 17.2) { fast++; slow = 0; } else { slow = 0; fast = 0; }
      if (slow >= 2 && scale > 0.6) { scale = Math.max(0.6, scale * 0.86); slow = 0; resize(); game.onPerf && game.onPerf(ms, scale); }
      else if (fast >= 6 && scale < Math.min(window.devicePixelRatio || 1, 1.5)) { scale = Math.min(Math.min(window.devicePixelRatio || 1, 1.5), scale * 1.1); fast = 0; resize(); }
    }
  }
}

// dev hooks (deterministic stepping for headless screenshots)
window.__game = game; window.__renderer = renderer; window.__scene = scene; window.__camera = camera; window.THREE = THREE;
window.__step = (dt = 1 / 30, n = 1) => { for (let i = 0; i < n; i++) game.step(dt); render(); return game.debug ? game.debug() : null; };
window.__render = () => { render(); return renderer.info.render; };

game.step(0); render();
if (DEV.paused) document.getElementById('veil').style.display = 'none';
document.getElementById('veil').classList.add('hide');
window.__ready = true;
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
