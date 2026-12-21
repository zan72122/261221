// かちこち王国と くるりんドレス — main loop, input, camera, world state.
import * as THREE from '../lib/three.module.min.js';
import { loadPack } from './pack.js';
import { makeSky, bakeEnv } from './env.js';
import { Wind } from './wind.js';
import { softU } from './soft.js';
import { createPrincess } from './princess.js';
import { createPlaza } from './plaza.js';
import { createFlora } from './flora.js';
import { createPeople } from './people.js';

const Q = new URLSearchParams(location.search);
const PAUSED = Q.has('paused');
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: PAUSED });
const MAX_DPR = Q.has('dpr') ? +Q.get('dpr') : 1.5;
let pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_DPR);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.environmentIntensity = 0.7;
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 600);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// ---------------------------------------------------------------- light rig
const sky = makeSky();
scene.add(sky.mesh);
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.castShadow = true;
const SH = Q.has('shadow') ? +Q.get('shadow') : 2048;
sun.shadow.mapSize.set(SH, SH);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 110 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2.2;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
scene.add(hemi);
const shared = {
  lightDirWorld: new THREE.Vector3(),
  uLightColor: { value: new THREE.Color() }, uAmbSky: { value: new THREE.Color() }, uAmbGround: { value: new THREE.Color() },
  uTime: { value: 0 },
};
// frozen (cool, flat, overcast) -> alive (warm sun, blue sky) -> dusk (golden, windows glow)
const C = (r, g, b) => new THREE.Color(r, g, b);
const LOOK = {
  frozen: { sun: C(0.84, 0.9, 1.0), sunI: 2.1, sky: C(0.8, 0.86, 0.98), gnd: C(0.6, 0.63, 0.7), hemiI: 0.7, top: C(0.5, 0.58, 0.74), hor: C(0.78, 0.82, 0.9), g: C(0.6, 0.62, 0.66), el: 52, cloud: 0, haze: 0.3 },
  alive: { sun: C(1.0, 0.92, 0.78), sunI: 2.75, sky: C(0.7, 0.83, 1.0), gnd: C(0.66, 0.55, 0.44), hemiI: 0.6, top: C(0.2, 0.46, 0.95), hor: C(0.78, 0.88, 1.0), g: C(0.6, 0.52, 0.44), el: 52, cloud: 1, haze: 1 },
  dusk: { sun: C(1.0, 0.6, 0.36), sunI: 2.4, sky: C(0.62, 0.6, 0.9), gnd: C(0.7, 0.5, 0.42), hemiI: 0.5, top: C(0.26, 0.28, 0.62), hor: C(1.0, 0.68, 0.5), g: C(0.5, 0.4, 0.4), el: 17, cloud: 1, haze: 1.6 },
};
const look = { mood: 0, dusk: 0, bakedMood: -1, bakedDusk: -1, bakeT: 0 };
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const mix3 = (key, m, d, out) => out.copy(LOOK.frozen[key]).lerp(LOOK.alive[key], m).lerp(LOOK.dusk[key], d);
const mix1 = (key, m, d) => lerp(lerp(LOOK.frozen[key], LOOK.alive[key], m), LOOK.dusk[key], d);
let envRT = null;
function applyLook(time, force) {
  const m = look.mood, d = look.dusk * m;
  mix3('sun', m, d, sun.color); sun.intensity = mix1('sunI', m, d) * (1 + 0.05 * Math.sin(time * 0.23) * m);
  mix3('sky', m, d, hemi.color); mix3('gnd', m, d, hemi.groundColor); hemi.intensity = mix1('hemiI', m, d);
  const el = (mix1('el', m, d) * Math.PI) / 180, az = -0.66 - 0.5 * d;
  sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(50);
  mix3('top', m, d, sky.uniforms.uTop.value); mix3('hor', m, d, sky.uniforms.uHorizon.value); mix3('g', m, d, sky.uniforms.uGround.value);
  sky.uniforms.uSunColor.value.copy(sun.color); sky.uniforms.uCloud.value = mix1('cloud', m, d); sky.uniforms.uHaze.value = mix1('haze', m, d);
  shared.lightDirWorld.copy(sun.position).sub(sun.target.position).normalize();
  shared.uLightColor.value.copy(sun.color).multiplyScalar(sun.intensity);
  shared.uAmbSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  shared.uAmbGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
  sky.uniforms.uSunDir.value.copy(shared.lightDirWorld);
  softU.uMood.value = m; softU.uDusk.value = d;
  if (force || ((Math.abs(m - look.bakedMood) > 0.07 || Math.abs(d - look.bakedDusk) > 0.06) && time - look.bakeT > 0.6)) {
    envRT = bakeEnv(renderer, sky, envRT); scene.environment = envRT.texture;
    look.bakedMood = m; look.bakedDusk = d; look.bakeT = time;
  }
}
applyLook(0, true);

const wind = new Wind();
shared.windU = wind.uniforms;

// ---------------------------------------------------------------- load + build
const [headPack, bodyPack] = await Promise.all([loadPack('assets/head.bin'), loadPack('assets/body.bin')]);
const world = { scene, shared, wind, packs: { head: headPack, body: bodyPack }, camera, renderer };
const princess = createPrincess(world);
scene.add(princess.root);
const plaza = createPlaza(world);
const flora = createFlora(world);
const people = createPeople(world);
princess.prewarm();

// ---------------------------------------------------------------- game state
const MAX_R = 34;
const game = {
  softR: 1.3, softTarget: 1.3, rings: [], cool: 0, nRings: 0,
  auto: 4.4, autoN: 0, armed: false, sinceInput: 99, sinceTwirl: 99, full: false, tFull: 0, craneT: 0, craneYaw: 0, dir: 1,
};
function emitRing() {
  const first = game.softTarget < MAX_R;
  game.softTarget = Math.min(MAX_R, game.softTarget + 2.2 + 0.09 * game.softTarget);
  game.rings.push({ r: 0.7, target: game.softTarget, a: 1, v: 4.6 + game.softTarget * 0.32 });
  if (game.rings.length > 4) game.rings.shift();
  game.cool = 1.5; game.nRings++;
  flora.burst(0, 0.35, 0, 26, 2.6, 1.6);
  if (game.nRings === 5) game.craneT = 6.5;
  if (first && game.softTarget >= MAX_R) game.craneT = 10;
}
function twirl(power, dir) {
  princess.twirl(power, Math.abs(princess.st.omega) < 1.3 ? dir : 0);
  game.sinceTwirl = 0; game.armed = true;
}
function updateGame(dt, time) {
  game.cool -= dt; game.sinceInput += dt; game.sinceTwirl += dt;
  if (game.armed && princess.st.spin > 0.5 && game.cool <= 0) { game.armed = false; emitRing(); }
  if (princess.st.spin > 0.4) game.sinceTwirl = Math.min(game.sinceTwirl, 0.5);
  // she keeps dancing on her own: the world never waits for input
  game.auto -= dt;
  if (game.auto <= 0) {
    game.dir = -game.dir; twirl(1.0, game.dir); game.autoN++;
    game.auto = game.full ? 10.5 : 7;
    if (game.full && game.autoN % 3 === 0) game.craneT = 8;
  }
  let lastRing = null;
  for (const k of game.rings) {
    k.r += k.v * dt;
    game.softR = Math.max(game.softR, Math.min(k.r, k.target));
    if (k.r > k.target) k.a -= dt * 1.4;
    lastRing = k;
  }
  game.rings = game.rings.filter((k) => k.a > 0);
  wind.rings = game.rings.map((k) => ({ r: k.r, a: 3.4 * Math.max(0, k.a), w: 1.0 }));
  softU.uSoftR.value = game.softR;
  softU.uRingR.value = lastRing ? lastRing.r : -10; softU.uRingA.value = lastRing ? Math.max(0, lastRing.a) : 0;
  if (!game.full && game.softR >= MAX_R - 0.01) game.full = true;
  if (game.full) game.tFull += dt;
  // look
  look.mood = damp(look.mood, sstep(game.softR, 1.3, 25), 1.2, dt);
  const ph = (game.tFull % 230) / 230;
  look.dusk = game.full ? sstep(ph, 0.3, 0.48) - sstep(ph, 0.68, 0.9) : 0;
  applyLook(time, false);
}

// ---------------------------------------------------------------- camera
const cam = { yaw: 0, pitch: 0.03, dist: 1.6, tx: 0, ty: 1.46, tz: 0, fov: 30, cu: 1, crane: 0, manual: false };
function applyCamera() {
  const cp = Math.cos(cam.pitch);
  camera.position.set(cam.tx + Math.sin(cam.yaw) * cp * cam.dist, cam.ty + Math.sin(cam.pitch) * cam.dist, cam.tz + Math.cos(cam.yaw) * cp * cam.dist);
  camera.lookAt(cam.tx, cam.ty, cam.tz);
  if (camera.fov !== cam.fov) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
}
function updateCamera(dt, time) {
  if (cam.manual) { applyCamera(); return; }
  const g = sstep(game.softR, 1.3, 22), spin = princess.st.spin;
  const portrait = clamp(1.25 / camera.aspect, 1, 1.8);          // keep her framed on narrower screens
  // close-up on her face: at the start and in the quiet beat after each twirl
  let cuT = 0;
  if (time < 3.4) cuT = 1;
  else if (game.sinceTwirl > 3.3 && game.sinceTwirl < 6.3 && game.sinceInput > 4.5 && spin < 0.15) cuT = 0.85;
  cam.cu = damp(cam.cu, cuT, cuT > cam.cu ? 1.1 : 2.6, dt);
  game.craneT -= dt;
  cam.crane = damp(cam.crane, game.craneT > 0 ? 1 : 0, 1.1, dt);
  game.craneYaw += dt * 0.16 * cam.crane;
  let dist = (lerp(4.5, 7.6, g) + 1.1 * spin) * portrait, pitch = lerp(0.05, 0.19, g) + 0.07 * spin, ty = lerp(1.04, 1.22, g), fov = lerp(32, 36, g);
  dist = lerp(dist, 1.6 * portrait, cam.cu); pitch = lerp(pitch, 0.02, cam.cu); ty = lerp(ty, 1.46, cam.cu); fov = lerp(fov, 30, cam.cu);
  dist = lerp(dist, 21, cam.crane); pitch = lerp(pitch, 0.98, cam.crane); ty = lerp(ty, 0.4, cam.crane); fov = lerp(fov, 40, cam.crane);
  const yaw = 0.3 * Math.sin(time * 0.061) * (1 - cam.cu * 0.5) + game.craneYaw;
  const k = 2.4;
  cam.dist = damp(cam.dist, dist, k, dt); cam.pitch = damp(cam.pitch, pitch, k, dt); cam.ty = damp(cam.ty, ty + princess.root.position.y, k, dt);
  cam.fov = damp(cam.fov, fov, k, dt); cam.yaw = damp(cam.yaw, yaw, k, dt);
  applyCamera();
}

// ---------------------------------------------------------------- loop
let time = 0;
const _v = new THREE.Vector3();
function step(dt) {
  time += dt;
  shared.uTime.value = time;
  sky.uniforms.uTime.value = time;
  wind.px = princess.root.position.x; wind.pz = princess.root.position.z; wind.omega = princess.st.omega;
  wind.life = 0.45 + 0.55 * look.mood;            // the air itself wakes up with the plaza
  updateGame(dt, time);
  wind.update(dt);
  updateCamera(dt, time);
  princess.update(dt, camera.position);
  // petals fly off her hem while she spins
  if (princess.st.spin > 0.35 && Math.random() < dt * 26 * princess.st.spin) {
    const a = Math.random() * 6.283, rr = 0.55 + princess.flare * 0.4;
    flora.petals.spawn(Math.cos(a) * rr, 0.25 + Math.random() * 0.4, Math.sin(a) * rr, -Math.sin(a) * princess.st.omega * rr * 0.5, 0.8 + Math.random(), Math.cos(a) * princess.st.omega * rr * 0.5);
  }
  if (plaza.fountain.update(dt, game.softR)) { flora.burst(plaza.fountain.group.position.x, 2.4, plaza.fountain.group.position.z, 70, 2.5, 3.0); }
  for (const f of plaza.flags.update(dt, game.softR)) flora.burst(f.p.x, 3.4, f.p.z, 16, 1.6, 1.2);
  for (const P of people.update(dt, game.softR, princess.st.omega)) flora.burst(P.root.position.x, 1.0 * P.s, P.root.position.z, 22, 1.8, 2.2);
  flora.update(dt, game.softR, time);
}
function render() { renderer.render(scene, camera); }
function onResize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);

// adaptive resolution: hold the frame rate on tablets
let fAcc = 0, fN = 0, last = performance.now();
function frame(now) {
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(0.05, raw);
  step(dt); render();
  fAcc += raw; fN++;
  if (fN >= 45) {
    const avg = fAcc / fN; fAcc = 0; fN = 0;
    if (avg > 0.026 && pixelRatio > 0.75) { pixelRatio = Math.max(0.75, pixelRatio - 0.15); onResize(); }
    else if (avg > 0.03 && !world.lite) {            // still slow at the lowest resolution: lighten the crowd sim + shadows
      world.lite = true; sun.shadow.mapSize.set(1024, 1024);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    else if (avg < 0.0175 && pixelRatio < Math.min(window.devicePixelRatio || 1, MAX_DPR)) { pixelRatio = Math.min(Math.min(window.devicePixelRatio || 1, MAX_DPR), pixelRatio + 0.1); onResize(); }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- input: tap = twirl, drag = spin her by hand
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let ptr = null;
function tapPoint(x, y, out) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(groundPlane, out);
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  ptr = { id: e.pointerId, lx: e.clientX, lt: performance.now(), moved: 0, v: 0 };
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  game.sinceInput = 0; game.auto = Math.max(game.auto, 6.5);
  twirl(1, e.clientX < innerWidth / 2 ? -1 : 1);
  if (tapPoint(e.clientX, e.clientY, _v)) {
    if (_v.length() < 40) { princess.lookAt(_v.clone().setY(1.0), 0.8); if (_v.length() < game.softR) flora.burst(_v.x, 0.05, _v.z, 12, 1.2, 2.0); }
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const now = performance.now(), dx = e.clientX - ptr.lx, dtm = Math.max(4, now - ptr.lt) / 1000;
  ptr.moved += Math.abs(dx); ptr.lx = e.clientX; ptr.lt = now;
  ptr.v = lerp(ptr.v, dx / dtm, 0.5);
  if (ptr.moved > 18) {
    const om = clamp((ptr.v / innerWidth) * 9.5, -10.5, 10.5);
    if (Math.abs(om) > Math.abs(princess.st.omega) * 0.8 || Math.sign(om) !== Math.sign(princess.st.omega)) princess.drive(lerp(princess.st.omega, om, 0.35));
    game.sinceInput = 0; game.sinceTwirl = 0; game.auto = Math.max(game.auto, 6.5); game.armed = true;
  }
});
const endPtr = (e) => { if (ptr && e.pointerId === ptr.id) ptr = null; };
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.__dbg = {
  THREE, scene, camera, cam, princess, wind, sun, hemi, renderer, game, look, plaza, flora, people, softU,
  advance(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) step(dt); render(); },
  setSoft(r) { game.softR = game.softTarget = r; look.mood = sstep(r, 1.3, 25); },
  view(o) { cam.manual = true; Object.assign(cam, o); applyCamera(); render(); },
  tap() { game.sinceInput = 0; twirl(1, 1); },
  render,
};
step(1 / 60); render();
if (PAUSED) document.getElementById('veil').remove(); else document.getElementById('veil').classList.add('hide');
window.__ready = true;
if (!PAUSED) requestAnimationFrame((t) => { last = t; frame(t); });
