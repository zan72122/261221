// かちこち王国と くるりんドレス — main loop, input, camera, world state.
import * as THREE from '../lib/three.module.min.js';
import { loadPack } from './pack.js';
import { makeSky, bakeEnv } from './env.js';
import { Wind } from './wind.js';
import { createPrincess } from './princess.js';

const Q = new URLSearchParams(location.search);
const PAUSED = Q.has('paused');
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: PAUSED });
let pixelRatio = Math.min(window.devicePixelRatio || 1, Q.has('dpr') ? +Q.get('dpr') : 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 600);
camera.position.set(0, 1.5, 4.2);

// ---------------------------------------------------------------- light rig
const sky = makeSky();
scene.add(sky.mesh);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.8);
sun.position.set(-7, 13, 9);
sun.castShadow = true;
const SH = Q.has('shadow') ? +Q.get('shadow') : 2048;
sun.shadow.mapSize.set(SH, SH);
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 50 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x9a8a7a, 0.95);
scene.add(hemi);
const shared = {
  lightDirWorld: new THREE.Vector3(),
  uLightColor: { value: new THREE.Color() }, uAmbSky: { value: new THREE.Color() }, uAmbGround: { value: new THREE.Color() },
  uTime: { value: 0 },
};
function syncLightUniforms() {
  shared.lightDirWorld.copy(sun.position).sub(sun.target.position).normalize();
  shared.uLightColor.value.copy(sun.color).multiplyScalar(sun.intensity);
  shared.uAmbSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  shared.uAmbGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
  sky.uniforms.uSunDir.value.copy(shared.lightDirWorld);
}
syncLightUniforms();
let envRT = bakeEnv(renderer, sky);
scene.environment = envRT.texture;

const wind = new Wind();

// ---------------------------------------------------------------- load
const [headPack, bodyPack] = await Promise.all([loadPack('assets/head.bin'), loadPack('assets/body.bin')]);
const world = { scene, shared, wind, packs: { head: headPack, body: bodyPack }, camera, renderer };
const princess = createPrincess(world);
scene.add(princess.root);

// temporary ground
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0xb9b2a8, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

princess.prewarm();

// ---------------------------------------------------------------- camera
const cam = { yaw: 0, pitch: 0.06, dist: 4.4, tx: 0, ty: 1.02, tz: 0, fov: 32 };
function applyCamera() {
  const cp = Math.cos(cam.pitch);
  camera.position.set(cam.tx + Math.sin(cam.yaw) * cp * cam.dist, cam.ty + Math.sin(cam.pitch) * cam.dist, cam.tz + Math.cos(cam.yaw) * cp * cam.dist);
  camera.lookAt(cam.tx, cam.ty, cam.tz);
  if (camera.fov !== cam.fov) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------- loop
let time = 0;
function step(dt) {
  time += dt;
  shared.uTime.value = time;
  wind.px = princess.root.position.x; wind.pz = princess.root.position.z; wind.omega = princess.st.omega;
  wind.update(dt);
  sky.uniforms.uTime.value = time;
  applyCamera();
  princess.update(dt, camera.position);
}
function render() { renderer.render(scene, camera); }
function onResize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt); render();
  requestAnimationFrame(frame);
}
canvas.addEventListener('pointerdown', () => princess.twirl(1));

window.__dbg = {
  THREE, scene, camera, cam, princess, wind, sun, hemi, renderer,
  advance(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) step(dt); render(); },
  render,
};
step(1 / 60); render();
if (PAUSED) document.getElementById('veil').remove(); else document.getElementById('veil').classList.add('hide');
window.__ready = true;
if (!PAUSED) requestAnimationFrame((t) => { last = t; frame(t); });
