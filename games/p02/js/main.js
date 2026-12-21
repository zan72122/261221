// main.js — 起動・レンダーループ・品質自動調整
import { THREE, G, atmo, LAYOUT, clamp, damp } from './core.js';
import { createPost } from './post.js';
import { createEnv } from './env.js';
import { createFx } from './fx.js';

const Q = new URLSearchParams(location.search);
G.debug.still = Q.has('still');          // 自動で回さない（撮影用: __p02.step で進める）
G.debug.noGame = Q.has('nogame');
if (Q.has('tod')) G.tod = parseFloat(Q.get('tod'));

async function boot() {
  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = true;
  G.renderer = renderer; G.canvas = canvas;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(LAYOUT.buildCam.fov, 4 / 3, 0.08, 4000);
  camera.position.copy(LAYOUT.buildCam.pos); camera.lookAt(LAYOUT.buildCam.target);
  scene.add(camera);
  G.scene = scene; G.camera = camera;

  // 組み込みマテリアル用のライト（値は毎フレーム atmo から写す）
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012; sun.shadow.radius = 3.5;
  const sc = sun.shadow.camera; sc.left = -3.2; sc.right = 3.2; sc.top = 3.2; sc.bottom = -3.2; sc.near = 0.5; sc.far = 30;
  scene.add(sun); scene.add(sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  scene.add(hemi);
  const fill = new THREE.DirectionalLight(0xffffff, 0.2);   // カメラ左上からの補助光（顔が沈まないように）
  camera.add(fill); fill.position.set(-0.6, 0.5, 1.0); camera.add(fill.target); fill.target.position.set(0, 0, -3);
  G.sun = sun; G.hemi = hemi; G.fillLight = fill;
  G.shadowFocus = new THREE.Vector3(0, 1, 0);   // 影カメラが追う点（姫）

  atmo.update(G.tod, 0);
  G.post = createPost(G);
  G.mods.env = createEnv(G);
  G.mods.fx = createFx(G);

  // 任意モジュール（順に追加していく）
  if (!G.debug.noGame) {
    const { createGame } = await import('./game.js');
    G.mods.game = await createGame(G);
  }

  resize();
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 200));

  const veil = document.getElementById('veil');
  if (veil) { veil.classList.add('gone'); setTimeout(() => veil.remove(), 1600); }

  window.__p02 = {
    G, THREE,
    step(sec, h = 1 / 60) { let n = Math.max(1, Math.round(sec / h)); while (n--) tick(h); },
    render() { render(); },
    frame(sec = 0) { if (sec > 0) this.step(sec); render(); },
  };
  let last = performance.now();
  let acc = 0, nfr = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (G.debug.still) return;
    const raw = (now - last) / 1000; last = now;
    const dt = clamp(raw, 1 / 240, 1 / 20);
    tick(dt); render();
    // 品質の自動調整: 1.5秒ごとに平均フレーム時間を見て解像度と髪密度を上下
    acc += raw; nfr++;
    if (acc > 1.5) {
      const ms = acc / nfr * 1000; acc = 0; nfr = 0;
      if (!Q.has('pr')) {
        if (ms > 24) { if (G.prScale > 0.6) G.prScale = Math.max(0.6, G.prScale - 0.1); else G.quality = Math.max(0.4, G.quality - 0.1); resize(); }
        else if (ms < 17.5) { if (G.quality < 1) G.quality = Math.min(1, G.quality + 0.05); else if (G.prScale < 1) { G.prScale = Math.min(1, G.prScale + 0.05); resize(); } }
      }
    }
  }
  requestAnimationFrame(loop);
  window.__p02.ready = true;
}

G.prScale = 1;
function resize() {
  const w = Math.max(64, innerWidth), h = Math.max(64, innerHeight);
  const base = Q.has('pr') ? parseFloat(Q.get('pr')) : Math.min(devicePixelRatio || 1, 1.6);
  const pr = base * G.prScale;
  G.w = w; G.h = h; G.pr = pr;
  G.renderer.setPixelRatio(pr); G.renderer.setSize(w, h, false);
  G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
  G.post.setSize(w, h, pr);
  if (G.mods.game && G.mods.game.resize) G.mods.game.resize(w, h);
}

const _v = new THREE.Vector3();
function tick(dt) {
  G.rawDt = dt; dt *= (G.timeScale === undefined ? 1 : G.timeScale);   // 頂点のスローモーション
  G.dt = dt; G.time += dt; G.frame++;
  G.tod = (G.tod + dt / G.dayLength) % 1;
  atmo.update(G.tod, G.time);
  const u = atmo.u;
  // ライトへ反映
  G.sun.color.copy(u.uSunCol.value); G.sun.intensity = 1;
  G.sun.target.position.copy(G.shadowFocus);
  G.sun.position.copy(G.shadowFocus).addScaledVector(u.uSunDir.value, 12);
  G.hemi.color.copy(u.uAmbSky.value); G.hemi.groundColor.copy(u.uAmbGround.value); G.hemi.intensity = 1;
  G.fillLight.color.copy(u.uAmbSky.value).lerp(u.uSunCol.value, 0.25); G.fillLight.intensity = atmo.fill;
  if (G.mods.game) G.mods.game.update(dt);
  G.mods.env.update(dt);
  G.mods.fx.update(dt);
}
function render() {
  G.post.params.exposure = atmo.exposure;
  G.post.render(G.scene, G.camera);
}

boot().catch((e) => { console.error(e); window.__p02err = String(e && e.stack || e); });
