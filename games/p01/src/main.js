// p01 — 王国を耳にかけて : one scene, in front of the mirror.
import * as THREE from '../lib/three.min.js';
import { createPrincess } from './princess.js';
import { U } from './materials.js';
import { createRoom, createMirrorFrame, createVanity } from './room.js';
import { createPost } from './post.js';
import { createKingdom } from './kingdom.js';
import { GEM, buildGem, makeGemUniforms, makeGemMaterial, makeBowl, createEarring, makeCharms } from './gem.js';

const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.autoClear = true;
const DPR = Math.min(window.devicePixelRatio || 1, parseFloat(Q.get('dpr') || '1.5'));
const FOV = 25, FOV_IN = 58;
const shared = { uTime: U.uTime };
const HF = THREE.HalfFloatType;
const clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;

// ---------------------------------------------------------------- scenes
const scene = new THREE.Scene();
const room = createRoom(shared);
const bgScene = room.bg;
const post = createPost(renderer);

// environment for reflections (gold, eyes): prefiltered capture of the room; plus a plain cube for the gem's ray tracer
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(bgScene, 0.02, 0.5, 80);
scene.environment = envRT.texture; scene.environmentIntensity = 0.55;
const roomCubeRT = new THREE.WebGLCubeRenderTarget(256, { type: HF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const cubeCam = new THREE.CubeCamera(0.5, 80, roomCubeRT); cubeCam.position.set(0.8, -0.9, 0.2);
cubeCam.update(renderer, bgScene);

// ---------------------------------------------------------------- cameras
const mirrorRig = new THREE.PerspectiveCamera();   // the mirror's point of view (fixed); a camera object so lookAt() aims -Z at the target
mirrorRig.position.set(0.12, -0.66, 10.6); const MIRROR_LOOK = new THREE.Vector3(0.12, -0.80, 0); mirrorRig.lookAt(MIRROR_LOOK);
scene.add(mirrorRig);
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 80);
const bgCam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 80);
const kCam = new THREE.PerspectiveCamera();
const skyCam = new THREE.PerspectiveCamera(46, 1, 0.3, 60), skyMapCam = new THREE.PerspectiveCamera(46, 1, 0.1, 10);

// ---------------------------------------------------------------- lights
const key = new THREE.SpotLight(0xffe2c4, 2.2, 0, 0.40, 0.7, 0);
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

// ---------------------------------------------------------------- the kingdom inside the gem
const kScene = new THREE.Scene();
const gemInner = new THREE.Group(); gemInner.matrixAutoUpdate = false; kScene.add(gemInner);
const kingdom = createKingdom(GEM.KS * GEM.S);
kingdom.group.position.set(0, GEM.KY, 0); kingdom.group.scale.setScalar(GEM.KS); gemInner.add(kingdom.group);
gemInner.add(makeBowl(kingdom.uniforms));
const { planes, geo: gemGeo } = buildGem();
const GU = makeGemUniforms(planes);
const gemFront = new THREE.Mesh(gemGeo, makeGemMaterial(GU, false)); gemFront.frustumCulled = false;
const gemSky = new THREE.Mesh(gemGeo, makeGemMaterial(GU, true)); gemSky.frustumCulled = false; gemInner.add(gemSky);
const camL = (mesh) => (r, s, cam) => { GU.uCamL.value.setFromMatrixPosition(cam.matrixWorld); mesh.worldToLocal(GU.uCamL.value); };
gemFront.onBeforeRender = camL(gemFront); gemSky.onBeforeRender = camL(gemSky);
const rtTop = new THREE.WebGLRenderTarget(256, 256, { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
const rtK = new THREE.WebGLRenderTarget(640, 640, { type: HF, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
const rtSky = new THREE.WebGLRenderTarget(640, 640, { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
GU.tRoom.value = roomCubeRT.texture; GU.tTop.value = rtTop.texture; GU.tK.value = rtK.texture; GU.tSky.value = rtSky.texture;
GU.uKeyDir.value.copy(U.uKeyDir.value); GU.uKeyCol.value.copy(U.uKeyCol.value); GU.uRimDir.value.copy(U.uRimDir.value); GU.uRimCol.value.copy(U.uRimCol.value);
const gold = new THREE.MeshPhysicalMaterial({ color: 0xffc860, metalness: 1.0, roughness: 0.24, envMapIntensity: 1.8, emissive: 0x3a2206 });
const crystalMat = new THREE.MeshPhysicalMaterial({ color: 0xa8ecff, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 3.0, emissive: 0x1f5f80, flatShading: true });
const standIn = new THREE.Mesh(gemGeo, crystalMat); standIn.visible = false;

// ---------------------------------------------------------------- state
const S = { t: 0, W: 1, H: 1, ready: false, manual: Q.get('manual') === '1', u: 0, uTarget: 0, z: 0, inside: false, wasInside: false, tsunamiDone: false, lastInput: -100, lastDrag: -100, modeT: 0, dives: 0, autoT: 0, flash: 0, joy: 0 };
let princess = null, frame = null, vanity = null, hero = null, other = null, charms = null;
const pointer = { down: false, id: -1, x0: 0, y0: 0, x: 0, y: 0, t0: 0, moved: 0, yaw0: 0, pitch0: 0 };
const pose = { yaw: -0.42, pitch: 0.02, roll: 0.06 };          // presented toward the mirror: earring side visible
const autoPose = { yaw: -0.42, pitch: 0.02, roll: 0.06, t: 2.5, k: 0 };

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(DPR); renderer.setSize(w, h, false);
  S.W = Math.round(w * DPR); S.H = Math.round(h * DPR);
  camera.aspect = bgCam.aspect = w / h; camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix();
  post.resize(S.W, S.H);
  if (rtBg) { rtBg.dispose(); rtBgB.dispose(); }
  const o = { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true };
  rtBg = new THREE.WebGLRenderTarget(S.W >> 1, S.H >> 1, o); rtBgB = new THREE.WebGLRenderTarget(S.W >> 1, S.H >> 1, { ...o, depthBuffer: false });
  if (frame) { mirrorRig.remove(frame); }
  frame = createMirrorFrame(w / h, FOV, 1.6, shared.uTime); mirrorRig.add(frame);
  if (vanity) mirrorRig.remove(vanity.group);
  vanity = createVanity(w / h, FOV, shared.uTime); mirrorRig.add(vanity.group);
}

// ---------------------------------------------------------------- input: drag = turn her head, tap = dive / splash / come back
canvas.addEventListener('pointerdown', (e) => {
  if (pointer.down) return;
  pointer.down = true; pointer.id = e.pointerId; pointer.x0 = pointer.x = e.clientX; pointer.y0 = pointer.y = e.clientY; pointer.t0 = performance.now(); pointer.moved = 0; pointer.yaw0 = pose.yaw; pointer.pitch0 = pose.pitch;
  S.lastInput = S.t;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  pointer.moved += Math.abs(e.clientX - pointer.x) + Math.abs(e.clientY - pointer.y);
  pointer.x = e.clientX; pointer.y = e.clientY;
  if (pointer.moved < 10) return;
  S.lastInput = S.lastDrag = S.t;
  const k = 2.2 / Math.min(window.innerWidth, window.innerHeight);
  pose.yaw = clamp(pointer.yaw0 + (pointer.x - pointer.x0) * k, -0.95, 0.80);
  pose.pitch = clamp(pointer.pitch0 + (pointer.y - pointer.y0) * k * 0.7, -0.40, 0.42);
  pose.roll = clamp(-pose.yaw * 0.16 + (pointer.x - pointer.x0) * k * 0.30, -0.42, 0.42);
});
const up = (e) => {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  pointer.down = false;
  if (performance.now() - pointer.t0 < 450 && pointer.moved < 18) onTap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
window.addEventListener('contextmenu', (e) => e.preventDefault());
const _ray = new THREE.Vector3(), _ro = new THREE.Vector3(), _inv = new THREE.Matrix4();
function dive() { if (S.uTarget === 1) return; S.uTarget = 1; S.tsunamiDone = false; S.modeT = 0; S.dives++; if (pose.yaw > -0.25 || pose.yaw < -0.8) { pose.yaw = -0.5; pose.roll = 0.05; pose.pitch = 0.0; } }
function surface() { if (S.uTarget === 0) return; S.uTarget = 0; S.modeT = 0; if (pose.yaw > -0.25 || pose.yaw < -0.8) { pose.yaw = -0.48; pose.roll = 0.05; pose.pitch = 0.0; } }
function onTap(x, y) {
  S.lastInput = S.t;
  if (S.uTarget === 0) { if (S.u < 0.3) dive(); return; }
  if (S.u < 0.9) return;
  // inside: tap on the kingdom = splash there, tap on the sky = fly back out
  _ray.set(x / window.innerWidth * 2 - 1, -(y / window.innerHeight * 2 - 1), 0.5).unproject(camera).sub(camera.position).normalize();
  _inv.copy(kingdom.group.matrixWorld).invert(); _ro.copy(camera.position).applyMatrix4(_inv); _ray.transformDirection(_inv);
  if (_ray.y < -0.03) { const t = (0.10 - _ro.y) / _ray.y, hx = _ro.x + _ray.x * t, hz = _ro.z + _ray.z * t; if (Math.hypot(hx, hz) < 0.97) { kingdom.splash(hx, hz, 1); S.joy = 1; return; } }
  surface();
}

// ---------------------------------------------------------------- camera rig: one continuous move between human scale and the miniature
const _kc = new THREE.Vector3(), _ko = new THREE.Vector3(), _d0 = new THREE.Vector3(), _d1 = new THREE.Vector3(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _look = new THREE.Vector3(), _ip = new THREE.Vector3(), _il = new THREE.Vector3(), _gy = new THREE.Vector3(), _t = new THREE.Vector3(), _hc = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0), IDQ = new THREE.Quaternion();
function updateCamera(dt) {
  // zoom parameter
  const dur = S.uTarget > S.u ? 3.6 : 2.8;
  if (S.u !== S.uTarget) S.u = clamp(S.u + Math.sign(S.uTarget - S.u) * dt / dur, 0, 1);
  const u = S.u, z = S.z = u * u * u * (u * (u * 6 - 15) + 10);
  const g = hero.gem;
  _ko.set(0, GEM.KY, 0).applyMatrix4(g.matrixWorld);                     // kingdom origin
  _kc.set(0, GEM.KY + 0.035, 0).applyMatrix4(g.matrixWorld);             // what the camera travels toward
  _gy.set(0, 1, 0).transformDirection(g.matrixWorld); _q.setFromUnitVectors(UPV, _gy); _qi.copy(IDQ).slerp(_q, 0.5);
  const bob = Math.sin(S.t * 0.23) * 0.06, bob2 = Math.sin(S.t * 0.31 + 1.0) * 0.03;
  _ip.set(0.82, 0.50 + bob2, 0.14 + bob).multiplyScalar(GEM.KS * GEM.S).applyQuaternion(_qi).add(_ko);
  const lookUp = 0.26 + 0.08 * Math.sin(S.t * 0.17 + 0.5);
  _il.set(-0.35, lookUp, -0.02).multiplyScalar(GEM.KS * GEM.S).applyQuaternion(_qi).add(_ko);
  _d1.subVectors(_ip, _kc); const dist1 = _d1.length(); _d1.normalize();
  _d0.subVectors(mirrorRig.position, _kc); const dist0 = _d0.length(); _d0.normalize();
  _q.setFromUnitVectors(_d0, _d1); _qi.copy(IDQ).slerp(_q, sstep(z, 0.12, 0.88));
  _t.copy(_d0).applyQuaternion(_qi);
  const dist = Math.exp(lerp(Math.log(dist0), Math.log(dist1), z));
  camera.position.copy(_kc).addScaledVector(_t, dist);
  _look.copy(MIRROR_LOOK).lerp(_kc, sstep(z, 0.0, 0.42)).lerp(_il, sstep(z, 0.72, 1.0));
  camera.up.set(0, 1, 0); camera.lookAt(_look);
  camera.fov = lerp(FOV, FOV_IN, sstep(z, 0.5, 1.0));
  // inside the polyhedron?
  _t.copy(camera.position); g.worldToLocal(_t);
  let m = 1e9; for (const p of planes) m = Math.min(m, p.w - (p.x * _t.x + p.y * _t.y + p.z * _t.z));
  S.inside = m > 0;
  const dC = _t.distanceTo(_ro.set(0, 0.05, 0));
  camera.near = S.inside ? 0.0012 : clamp((dC - 0.27) * 0.3, 0.0012, 0.5); camera.far = S.inside ? 6 : 80;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  // the gem's optics relax as we get close, so that crossing its surface is seamless
  const near = 1 - sstep(dC, 0.30, 1.0), rich = kingdom.state.progress;
  GU.uIor.value = S.inside ? 1.07 : lerp(1.56, 1.07, near);
  GU.uDisp.value = S.inside ? 0.010 : lerp(0.020 + 0.030 * rich, 0.008, near);
  GU.uSkyMix.value = sstep(z, 0.45, 0.85);
  GU.uInGlow.value = kingdom.state.glow; GU.uKGlow.value = kingdom.state.glow; GU.uRich.value = rich; GU.uTime.value = S.t;
  GU.uG2W.value.setFromMatrix4(g.matrixWorld);
  if (S.inside !== S.wasInside) { S.flash = 1; S.wasInside = S.inside; }
  // the sky seen from inside: her profile, from a point beside the earring
  princess.headSpace.updateWorldMatrix(true, false);
  _hc.set(0.0, -0.16, 0.26).applyMatrix4(princess.headSpace.matrixWorld);
  skyCam.position.copy(g.position).add(_t.set(2.15, 0.25, 2.25)); skyCam.lookAt(_hc); skyCam.updateMatrixWorld();
  _t.subVectors(_hc, skyCam.position); const az = Math.atan2(-1.0, -0.12), el = 0.16;
  skyMapCam.position.set(0, 0, 0); skyMapCam.lookAt(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); skyMapCam.updateMatrixWorld();
  GU.uSkyM.value.multiplyMatrices(skyMapCam.projectionMatrix, skyMapCam.matrixWorldInverse);
  GU.uHeadDir.value.subVectors(_hc, g.position).normalize();
}

// ---------------------------------------------------------------- simulate
function simulate(dt) {
  S.t += dt; U.uTime.value = S.t; S.modeT += dt;
  const idle = S.t - S.lastInput;
  // the world never waits: she plays with the earring on her own, and the first dive happens by itself
  if (S.uTarget === 0 && S.u === 0) {
    if (S.t - S.lastDrag > 3.5 && !pointer.down) {
      autoPose.t -= dt;
      if (autoPose.t <= 0) {
        const seq = [[-0.52, 0.03, 0.16], [-0.30, -0.02, -0.12], [-0.62, 0.05, 0.04], [-0.42, 0.02, 0.10], [-0.20, 0.0, -0.05], [-0.55, -0.04, 0.20]];
        const s = seq[autoPose.k++ % seq.length]; pose.yaw = s[0]; pose.pitch = s[1]; pose.roll = s[2]; autoPose.t = 2.2 + Math.random() * 2.2;
      }
    }
    if (S.modeT > (S.dives === 0 ? 7.5 : 16) && idle > (S.dives === 0 ? 4 : 12)) dive();
  } else if (S.uTarget === 1 && S.u === 1) {
    if (S.modeT > 30 && idle > 16) surface();
    if (S.t - S.lastDrag > 5 && !pointer.down) { autoPose.t -= dt; if (autoPose.t <= 0) { pose.yaw = -0.45 + (Math.random() - 0.5) * 0.3; pose.roll = (Math.random() - 0.5) * 0.3; pose.pitch = (Math.random() - 0.5) * 0.1; autoPose.t = 3.5 + Math.random() * 3; } }
  }
  if (S.uTarget === 1 && !S.tsunamiDone && S.z > 0.80) { kingdom.tsunami(1); S.tsunamiDone = true; S.joy = 1; }
  if (kingdom.state.justBuilt) S.joy = 1;
  S.joy = Math.max(0, S.joy - dt * 0.25);

  princess.setPose(pose.yaw, pose.pitch, pose.roll);
  const st = princess.st;
  if (S.z > 0.4) st.gaze.copy(hero.gem.position).add(_t.set(1.2, 0.1, 0.6)); else st.gaze.copy(mirrorRig.position);
  st.tsmile = 0.28 + 0.45 * sstep(S.z, 0.1, 0.8) + 0.3 * S.joy; st.tbrow = 0.7 * S.joy * (S.z > 0.3 ? 1 : 0.4);
  princess.update(dt, S.t);
  hero.update(dt, S.t); other.update(dt, S.t);
  gemInner.matrix.copy(hero.gem.matrixWorld); gemInner.matrixWorldNeedsUpdate = true;
  kingdom.update(dt, S.t, hero.st.gx * 0.55, hero.st.gz * 0.55);
  charms.update(dt, S.t, kingdom.state.progress, Math.min(hero.st.speed * 0.4, 1.5));
  const gl = 0.10 + 0.55 * kingdom.state.glow + 0.25 * kingdom.state.progress;
  U.uGemGlow.value.setRGB(1.0 * gl, 0.62 * gl, 0.38 * gl); U.uGemPos.value.copy(hero.gem.position);
  room.update(dt, S.t, kingdom.state.progress);
  updateCamera(dt);
  S.flash = Math.max(0, S.flash - dt * 2.2);
  const pu = post.uniforms; if (pu.uFlash) pu.uFlash.value = S.flash * 0.22; if (pu.uBloom) pu.uBloom.value = lerp(0.05, 0.036, S.z); if (pu.uCA) pu.uCA.value = 0.0012 + 0.005 * Math.sin(Math.PI * S.z) + 0.004 * S.flash;
}

// ---------------------------------------------------------------- render
const _crop = new THREE.Matrix4(), _c = new THREE.Vector3(), CLEAR0 = new THREE.Color(0, 0, 0);
function setupKCam() {
  kCam.position.copy(camera.position); kCam.quaternion.copy(camera.quaternion); kCam.updateMatrixWorld();
  _c.set(0, 0.055, 0).applyMatrix4(hero.gem.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
  const w = -_c.z, th = Math.tan(camera.fov * Math.PI / 360), R = 0.275 * GEM.S;
  let sx = 1, sy = 1, cx = 0, cy = 0;
  if (w > R * 1.3) { const ry = R / (w * th) * 1.1, rx = ry / camera.aspect; if (rx < 1 && ry < 1) { sx = rx; sy = ry; cx = _c.x / (w * th * camera.aspect); cy = _c.y / (w * th); } }
  _crop.set(1 / sx, 0, 0, -cx / sx, 0, 1 / sy, 0, -cy / sy, 0, 0, 1, 0, 0, 0, 0, 1);
  kCam.projectionMatrix.multiplyMatrices(_crop, camera.projectionMatrix); kCam.projectionMatrixInverse.copy(kCam.projectionMatrix).invert();
  GU.uKM.value.multiplyMatrices(kCam.projectionMatrix, kCam.matrixWorldInverse).multiply(hero.gem.matrixWorld);
}
function render() {
  renderer.setClearColor(CLEAR0, 0);
  // the kingdom seen from straight above: what the gem's inner facets mirror
  gemSky.visible = false;
  renderer.setRenderTarget(rtTop); renderer.render(kScene, kingdom.topCam);
  renderer.shadowMap.needsUpdate = true;
  if (S.z > 0.44) {
    // her giant profile for the gem's sky
    plate.visible = false; frame.visible = false; vanity.group.visible = false; gemFront.visible = false; standIn.visible = true;
    renderer.setRenderTarget(rtSky); renderer.render(scene, skyCam);
    plate.visible = true; frame.visible = true; vanity.group.visible = true; gemFront.visible = true; standIn.visible = false;
  }
  if (!S.inside) {
    // background plate
    bgCam.position.copy(camera.position); bgCam.quaternion.copy(camera.quaternion); bgCam.fov = camera.fov; bgCam.near = 0.5; bgCam.far = 80; bgCam.updateProjectionMatrix(); bgCam.updateMatrixWorld();
    renderer.setRenderTarget(rtBg); renderer.render(bgScene, bgCam);
    blurMat.uniforms.tSrc.value = rtBg.texture; blurMat.uniforms.uR.value.set(0.016 * S.H / S.W, 0.016); renderer.setRenderTarget(rtBgB); renderer.render(blurScene, orthoCam);
    blurMat.uniforms.tSrc.value = rtBgB.texture; blurMat.uniforms.uR.value.set(0.006 * S.H / S.W, 0.006); renderer.setRenderTarget(rtBg); renderer.render(blurScene, orthoCam);
    plateMat.uniforms.tSrc.value = rtBg.texture;
    // the kingdom through the main camera (cropped to the gem), then everything
    setupKCam();
    renderer.setRenderTarget(rtK); renderer.render(kScene, kCam);
    renderer.setRenderTarget(post.target); renderer.render(scene, camera);
  } else {
    gemSky.visible = true;
    renderer.setRenderTarget(post.target); renderer.render(kScene, camera);
  }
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
  hero = createEarring({ scene, anchor: princess.earAnchorL, headSpace: princess.headSpace, gemObject: gemFront, gold });
  hero.gem.add(standIn);
  charms = makeCharms(hero.gem, gold);
  other = createEarring({ scene, anchor: princess.earAnchorR, headSpace: princess.headSpace, gemObject: new THREE.Mesh(gemGeo, crystalMat), gold });
  S.ready = true;
  for (let i = 0; i < 30; i++) simulate(1 / 60);
  S.t = 0; S.modeT = 0; render();
  const veil = document.getElementById('veil'); veil.style.opacity = '0'; setTimeout(() => veil.remove(), 1600);
  window.__ready = true;
  requestAnimationFrame((n) => { last = n; loop(n); });
})();

// ---------------------------------------------------------------- debug hooks (used for automated screenshots)
window.__dbg = {
  S, pose, U, GU, scene, kScene, camera, mirrorRig, renderer, kingdom, get princess() { return princess; }, get hero() { return hero; },
  step(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) simulate(dt); render(); },
  render, dive, surface, sim(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) simulate(dt); },
  top() { gemSky.visible = false; renderer.setRenderTarget(null); renderer.render(kScene, kingdom.topCam); },
  view(px, py, pz, tx, ty, tz, fov) { mirrorRig.position.set(px, py, pz); MIRROR_LOOK.set(tx, ty, tz); mirrorRig.lookAt(tx, ty, tz); mirrorRig.updateMatrixWorld(); },
};
