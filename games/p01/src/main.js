// p01 — 王国を耳にかけて : one scene, in front of the mirror.
import * as THREE from '../lib/three.min.js';
import { createPrincess } from './princess.js';
import { U } from './materials.js';
import { createRoom, createMirrorFrame, createVanity } from './room.js';
import { createPost } from './post.js';

const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = true;
const DPR = Math.min(window.devicePixelRatio || 1, parseFloat(Q.get('dpr') || '1.5'));
const FOV = 25;
const shared = { uTime: U.uTime };

// ---------------------------------------------------------------- scenes
const scene = new THREE.Scene();
const room = createRoom(shared);
const bgScene = room.bg;
const post = createPost(renderer);

// environment for reflections (gold, eyes, gem): prefiltered capture of the room
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(bgScene, 0.02, 0.5, 80);
scene.environment = envRT.texture; scene.environmentIntensity = 0.55;

// ---------------------------------------------------------------- cameras
const mirrorRig = new THREE.PerspectiveCamera();   // the mirror's point of view (fixed); a camera object so lookAt() aims -Z at the target
mirrorRig.position.set(0, -0.62, 10.6); mirrorRig.lookAt(0, -0.78, 0);
scene.add(mirrorRig);
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 80);
const bgCam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 80);

// ---------------------------------------------------------------- lights
const key = new THREE.SpotLight(0xffe2c4, 2.5, 0, 0.40, 0.7, 0);
key.position.set(-4.4, 4.4, 9.5); key.target.position.set(0.1, -0.7, 0);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 6; key.shadow.camera.far = 18; key.shadow.bias = -0.0009; key.shadow.normalBias = 0.03; key.shadow.radius = 5;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x8fa6ff, 1.1); rim.position.set(4.5, 3.0, -6.0); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffc9a8, 0.32); fill.position.set(5, -1.0, 8); scene.add(fill);
scene.add(new THREE.HemisphereLight(0xc4b4e8, 0x4a2c2c, 0.32));
U.uKeyDir.value.copy(key.position).sub(key.target.position).normalize(); U.uKeyCol.value.set(1.0, 0.87, 0.74).multiplyScalar(1.0);
U.uRimDir.value.copy(rim.position).normalize(); U.uRimCol.value.set(0.55, 0.65, 1.0).multiplyScalar(0.9);

// ---------------------------------------------------------------- background plate (lens blur)
let rtBg = null, rtBgB = null;
const fsGeo = new THREE.PlaneGeometry(2, 2);
const blurMat = new THREE.ShaderMaterial({
  uniforms: { tSrc: { value: null }, uR: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uR; varying vec2 vUv;
    void main(){ vec3 s = vec3(0.0); float w = 0.0; const float GA = 2.39996;
      for (int i = 0; i < 28; i++){ float fi = float(i); float r = sqrt((fi + 0.5) / 28.0); float a = fi * GA; vec3 c = texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * r * uR).rgb; float k = 1.0 + dot(c, vec3(0.3)) * 0.6; s += c * k; w += k; }
      gl_FragColor = vec4(s / w, 1.0); }`,
});
const blurScene = new THREE.Scene(); const blurQuad = new THREE.Mesh(fsGeo, blurMat); blurQuad.frustumCulled = false; blurScene.add(blurQuad);
const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const plateMat = new THREE.ShaderMaterial({
  uniforms: { tSrc: { value: null }, uDim: { value: 1 } }, depthTest: false, depthWrite: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
  fragmentShader: `uniform sampler2D tSrc; uniform float uDim; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb * uDim, 1.0); }`,
});
const plate = new THREE.Mesh(fsGeo, plateMat); plate.frustumCulled = false; plate.renderOrder = -1000; scene.add(plate);

// ---------------------------------------------------------------- state
const S = { t: 0, W: 1, H: 1, ready: false, manual: Q.get('manual') === '1' };
let princess = null, frame = null, vanity = null;
const pointer = { down: false, id: -1, x0: 0, y0: 0, x: 0, y: 0, t0: 0, moved: 0, yaw0: 0, pitch0: 0 };
const pose = { yaw: -0.42, pitch: 0.02, roll: 0.06 };          // presented toward the mirror: earring side visible

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(DPR); renderer.setSize(w, h, false);
  S.W = Math.round(w * DPR); S.H = Math.round(h * DPR);
  camera.aspect = bgCam.aspect = w / h; camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix();
  post.resize(S.W, S.H);
  if (rtBg) { rtBg.dispose(); rtBgB.dispose(); }
  const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true };
  rtBg = new THREE.WebGLRenderTarget(S.W >> 1, S.H >> 1, o); rtBgB = new THREE.WebGLRenderTarget(S.W >> 1, S.H >> 1, { ...o, depthBuffer: false });
  if (frame) { mirrorRig.remove(frame); }
  frame = createMirrorFrame(w / h, FOV, 1.6, shared.uTime); mirrorRig.add(frame);
  if (vanity) mirrorRig.remove(vanity.group);
  vanity = createVanity(w / h, FOV, shared.uTime); mirrorRig.add(vanity.group);
}

// ---------------------------------------------------------------- input
canvas.addEventListener('pointerdown', (e) => {
  if (pointer.down) return;
  pointer.down = true; pointer.id = e.pointerId; pointer.x0 = pointer.x = e.clientX; pointer.y0 = pointer.y = e.clientY; pointer.t0 = performance.now(); pointer.moved = 0; pointer.yaw0 = pose.yaw; pointer.pitch0 = pose.pitch;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  pointer.moved += Math.abs(e.clientX - pointer.x) + Math.abs(e.clientY - pointer.y);
  pointer.x = e.clientX; pointer.y = e.clientY;
  const k = 2.2 / Math.min(window.innerWidth, window.innerHeight);
  pose.yaw = THREE.MathUtils.clamp(pointer.yaw0 + (pointer.x - pointer.x0) * k, -0.95, 0.95);
  pose.pitch = THREE.MathUtils.clamp(pointer.pitch0 + (pointer.y - pointer.y0) * k * 0.7, -0.40, 0.42);
  pose.roll = THREE.MathUtils.clamp(-pose.yaw * 0.16 + (pointer.x - pointer.x0) * k * 0.30, -0.42, 0.42);
});
const up = (e) => {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  pointer.down = false;
  if (performance.now() - pointer.t0 < 350 && pointer.moved < 14) onTap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
window.addEventListener('contextmenu', (e) => e.preventDefault());
function onTap(x, y) { }

// ---------------------------------------------------------------- simulate / render
function simulate(dt) {
  S.t += dt; U.uTime.value = S.t;
  if (princess) {
    princess.setPose(pose.yaw, pose.pitch, pose.roll);
    princess.st.gaze.copy(mirrorRig.position);
    princess.update(dt, S.t);
  }
  room.update(dt, S.t, 0);
}
function render() {
  camera.position.copy(mirrorRig.position); camera.quaternion.copy(mirrorRig.quaternion); camera.updateMatrixWorld();
  // background plate
  bgCam.position.copy(camera.position); bgCam.quaternion.copy(camera.quaternion); bgCam.fov = camera.fov; bgCam.updateProjectionMatrix();
  renderer.setRenderTarget(rtBg); renderer.render(bgScene, bgCam);
  blurMat.uniforms.tSrc.value = rtBg.texture; blurMat.uniforms.uR.value.set(0.016 * S.H / S.W, 0.016); renderer.setRenderTarget(rtBgB); renderer.render(blurScene, orthoCam);
  blurMat.uniforms.tSrc.value = rtBgB.texture; blurMat.uniforms.uR.value.set(0.006 * S.H / S.W, 0.006); renderer.setRenderTarget(rtBg); renderer.render(blurScene, orthoCam);
  plateMat.uniforms.tSrc.value = rtBg.texture;
  // main
  renderer.setRenderTarget(post.target); renderer.render(scene, camera);
  post.render(S.t);
}
let last = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 1 / 20); last = now;
  if (!S.ready || S.manual) return;
  simulate(dt); render();
}

// ---------------------------------------------------------------- boot
(async () => {
  resize(); window.addEventListener('resize', resize);
  princess = await createPrincess(new URL('..', import.meta.url).href);
  scene.add(princess.group);
  S.ready = true;
  simulate(1 / 60); render();
  const veil = document.getElementById('veil'); veil.style.opacity = '0'; setTimeout(() => veil.remove(), 1600);
  window.__ready = true;
  requestAnimationFrame((n) => { last = n; loop(n); });
})();

// ---------------------------------------------------------------- debug hooks (used for automated screenshots)
window.__dbg = {
  S, pose, U, scene, camera, mirrorRig, renderer, get princess() { return princess; },
  step(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) simulate(dt); render(); },
  render,
  view(px, py, pz, tx, ty, tz, fov) { mirrorRig.position.set(px, py, pz); mirrorRig.lookAt(tx, ty, tz); if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); } mirrorRig.updateMatrixWorld(); },
};
