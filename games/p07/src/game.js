// 進行・入力・カメラ・光柱のねらい・嵐の移ろい
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W } from './world.js';
import { createCalm } from './calm.js';
import { createSea } from './sea.js';
import { createSky } from './sky.js';
import { createVolumetric } from './volumetric.js';
import { createPavilion } from './pavilion.js';
import { createRain, createSpray } from './rain.js';
import { createFleet } from './fleet.js';
import { createHairRope } from './hairrope.js';
import { HAIR_U } from './princess/hair.js';

const DEG = Math.PI / 180;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const damp = (cur, tgt, rate, dt) => cur + (tgt - cur) * (1 - Math.exp(-rate * dt));

function placeholderPrincess() {
  const group = new THREE.Group(); group.position.copy(L.PRINCESS); group.rotation.y = L.PRINCESS_YAW;
  const m = new THREE.MeshBasicMaterial({ color: 0x806040 });
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.9, 6, 12), m); b.position.y = 0.65; group.add(b);
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), m); h.position.y = 1.4; group.add(h);
  return { placeholder: true, group, worldHair: new THREE.Group(), coil: null, update() {}, headPos(o) { return o.set(L.PRINCESS.x, 1.40, L.PRINCESS.z); } };
}

export async function createGame({ renderer, scene, camera, post, noise, canvas, query }) {
  const calm = createCalm(renderer);
  post.volumetric = createVolumetric(noise);
  const sky = createSky(); scene.add(sky.mesh);
  const sea = createSea(); scene.add(sea.mesh);
  const pav = createPavilion(); scene.add(pav.group);
  const rain = createRain(); scene.add(rain.mesh);
  const spray = createSpray(calm); scene.add(spray.mesh);
  const fleet = createFleet({ scene, calm, spray, sea });
  let princess;
  if (query.has('noprincess')) princess = placeholderPrincess();
  else {
    const mod = await import('./princess/index.js');
    princess = await mod.createPrincess({ THREE, U, L });
  }
  scene.add(princess.group); if (princess.worldHair) scene.add(princess.worldHair);
  // 腰の房の先から床・台座・レンズの芯へつづく長い三つ編み
  if (princess.update && princess.hairEnd) princess.update(0, 0, { camPos: L.CAM, lookCam: 1, lookTarget: null, joy: 0, wave: 0, charge: 0, awe: 0 });
  const rope = createHairRope({ princess, pav });
  (princess.worldHair || scene).add(rope.group);
  const coil = princess.coil || new THREE.Group(); coil.add(rope.coilMesh); if (!coil.parent) scene.add(coil);
  princess.coil = coil;

  // ---------------- 状態
  const S = {
    phase: 'intro', pt: 0, t: 0,
    charge: 0, lit: 0, holding: false, idle: 99, everTouched: false,
    storm: 1, wet: 0.0, flash: 0, flashT: 6, flashEnv: 0,
    joy: 0, joyT: 0, waveT: 0, aweT: 0, closeT: 0, gaze: 'cam', gazeT: 2,
    cycle: 0, spawnPending: false, finaleT: 0,
    autoO: null, autoPh: 0, autoHold: 0,
  };
  const aim = new THREE.Vector3(-3, L.SEA_Y, -150);      // 指（または自動）がねらう海面の点
  const target = new THREE.Vector3(2, L.SEA_Y, -30);   // 実際に光が向かう点（なめらかに追う）
  const head = new THREE.Vector3(); princess.headPos(head);
  fleet.startStorm();

  // ---------------- カメラ
  const shots = {
    intro: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 34 },
    charge: { pos: new THREE.Vector3(-1.55, 1.45, 2.25), look: new THREE.Vector3(-0.85, 1.86, -0.1), fov: 52 },   // 姫とレンズを一緒に
    chargeA: { pos: new THREE.Vector3(-1.58, 1.40, 1.15), look: new THREE.Vector3(-1.45, 1.42, -0.30), fov: 46 }, // 髪を手にした姫（ともす前）
    chargeMix: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50 },
    search: { pos: L.CAM.clone(), look: L.CAM.clone().add(new THREE.Vector3(0, -Math.tan(6 * DEG), -1).multiplyScalar(10)), fov: 50 },
    close: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 },
    finale: { pos: new THREE.Vector3(-1.42, 1.50, 1.25), look: new THREE.Vector3(-0.55, 1.80, -8.0), fov: 48 },
  };
  function faceShot(sh, dist, side, up) {
    const yaw = princess.group.rotation.y; const fx = Math.sin(yaw), fz = Math.cos(yaw);
    sh.pos.set(head.x + fx * dist + fz * side, head.y + up, head.z + fz * dist - fx * side);
    sh.look.set(head.x, head.y - 0.015, head.z);
  }
  faceShot(shots.intro, 0.66, 0.10, 0.075);
  const camPos = shots.intro.pos.clone(), camLook = shots.intro.look.clone(); let camFov = shots.intro.fov;
  const goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50 };
  let camRate = 2.0;
  const v3 = new THREE.Vector3(), v3b = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let viewW = 1, viewH = 1;

  // ---------------- 入力（タップとドラッグのみ）
  const ptr = { down: false, x: 0, y: 0, t0: 0, x0: 0, y0: 0, moved: 0, onP: false };
  function aimFromScreen(px, py) {
    ndc.set(px / viewW * 2 - 1, -(py / viewH) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let dy = Math.min(d.y, -0.022); // 水平線より上をさわったら、いちばん遠くの海へ
    const hx = d.x, hz = d.z, hl = Math.hypot(hx, hz) || 1;
    let dist = (o.y - L.SEA_Y) / -dy * hl; dist = Math.min(330, Math.max(46, dist));
    let be = Math.atan2(hx, -hz); be = Math.max(-0.72, Math.min(0.72, be));
    aim.set(o.x + Math.sin(be) * dist, L.SEA_Y, o.z - Math.cos(be) * dist);
  }
  function onDown(e) {
    e.preventDefault(); ptr.down = true; ptr.x = ptr.x0 = e.clientX; ptr.y = ptr.y0 = e.clientY; ptr.t0 = S.t; ptr.moved = 0;
    S.idle = 0; S.everTouched = true; S.holding = true;
    if (S.phase === 'intro' && S.pt > 0.8) setPhase('charge');
    ptr.onP = overPrincess(ptr.x, ptr.y);
    if (!ptr.onP && (S.phase === 'search' || S.phase === 'finale' || S.phase === 'ignite')) aimFromScreen(ptr.x, ptr.y);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function onMove(e) {
    if (!ptr.down) return; e.preventDefault();
    ptr.moved += Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y); ptr.x = e.clientX; ptr.y = e.clientY; S.idle = 0;
    if (ptr.onP && ptr.moved > 40) ptr.onP = false;
    if (!ptr.onP && (S.phase === 'search' || S.phase === 'finale' || S.phase === 'ignite')) aimFromScreen(ptr.x, ptr.y);
  }
  function onUp(e) {
    if (!ptr.down) return; ptr.down = false; S.holding = false; S.idle = 0;
    const tap = (S.t - ptr.t0) < 0.4 && ptr.moved < 24;
    if (tap && S.phase === 'charge') S.charge = Math.min(1, S.charge + 0.10);
    if (tap && overPrincess(ptr.x, ptr.y)) { S.joyT = 2.2; S.gaze = 'cam'; S.gazeT = 2.8; } // 姫をタップ → よろこぶ
  }
  function overPrincess(px, py) {
    v3.copy(head).project(camera); const hx = (v3.x * 0.5 + 0.5) * viewW, hy = (-v3.y * 0.5 + 0.5) * viewH;
    v3.set(head.x, head.y - 0.55, head.z).project(camera); const bx = (v3.x * 0.5 + 0.5) * viewW, by = (-v3.y * 0.5 + 0.5) * viewH;
    const rad = Math.abs(by - hy) * 0.75 + 30;
    return Math.hypot(px - hx, py - hy) < rad || Math.hypot(px - bx, py - by) < rad;
  }
  canvas.addEventListener('pointerdown', onDown, { passive: false });
  canvas.addEventListener('pointermove', onMove, { passive: false });
  canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function setPhase(p) { S.phase = p; S.pt = 0; }
  // 姫の体の正面から左へ aDeg・上へ pDeg の向きにある見かけの注視点
  function gazePoint(out, aDeg, pDeg, dist = 4) {
    const a = aDeg * DEG, yw = princess.group.rotation.y, c = Math.cos(a), s2 = Math.sin(a);
    const fx = Math.sin(yw), fz = Math.cos(yw), lx = Math.cos(yw), lz = -Math.sin(yw);
    return out.set(head.x + (fx * c + lx * s2) * dist, head.y + Math.tan(pDeg * DEG) * dist, head.z + (fz * c + lz * s2) * dist);
  }

  // ---------------- 自動のねらい（さわらない時は姫が自分でゆっくり探す）
  function autoAim(dt) {
    const lost = fleet.lostList(), moving = fleet.movingList();
    let o = S.autoO;
    // 帰り道の子がいれば港まで送り、いなければ近くの迷子を探しに行く
    if (o && o.state !== 'lost' && o.state !== 'found') o = null;
    if (o && o.state === 'lost' && moving.length) o = null;
    if (!o) {
      let best = 1e9;
      for (const q of (moving.length ? moving : lost)) { if (q.state === 'hop') continue; const d = Math.hypot(q.x - aim.x, q.z - aim.z); if (d < best) { best = d; o = q; } }
      S.autoO = o; S.autoHold = 0;
    }
    S.autoPh += dt;
    let gx, gz, sp;
    if (o && o.state === 'lost') {
      // 見当をつけて、大きくゆれながら近づく
      gx = o.x + Math.sin(S.autoPh * 0.55) * 20; gz = o.z + Math.cos(S.autoPh * 0.41) * 34; sp = 8.5;
      const d = Math.hypot(o.x - aim.x, o.z - aim.z); if (d < 40) { gx = o.x + Math.sin(S.autoPh * 0.9) * 5; gz = o.z + Math.cos(S.autoPh * 0.6) * 9; sp = 6; }
    } else if (o) {
      gx = o.x + Math.sin(S.autoPh * 0.8) * 3; gz = o.z + Math.cos(S.autoPh * 0.6) * 5; sp = 16;
      S.autoHold += dt; if (S.autoHold > 9 && moving.length > 1) { S.autoO = moving[(moving.indexOf(o) + 1) % moving.length]; S.autoHold = 0; }
    } else { gx = L.CAM.x + Math.sin(S.autoPh * 0.21) * 60 - 10; gz = L.CAM.z - 150 - Math.sin(S.autoPh * 0.13) * 80; sp = 9; }
    const dx = gx - aim.x, dz = gz - aim.z, d = Math.hypot(dx, dz), st = sp * dt;
    if (d > st) { aim.x += dx / d * st; aim.z += dz / d * st; } else { aim.x = gx; aim.z = gz; }
  }

  // ---------------- 毎フレーム
  function update(dt, t) {
    S.t = t; S.pt += dt; S.idle += dt;
    // ---- 進行
    if (S.phase === 'intro') {
      if (S.pt > 3.4) setPhase('charge');
    } else if (S.phase === 'charge') {
      if (S.holding) S.charge += dt / 2.3;
      else if (S.idle > 4.0 && S.pt > 5.0) S.charge += dt / 6.0; // 放っておいても、姫が自分でともす
      if (S.charge >= 1) { S.charge = 1; setPhase('ignite'); S.joyT = 2.5; }
    } else if (S.phase === 'ignite') {
      if (S.pt > 2.2) { setPhase('search'); S.gaze = 'cam'; S.gazeT = 2.4; }
    } else if (S.phase === 'search') {
      if (fleet.lostList().length === 0 && fleet.movingList().length === 0 && !S.spawnPending) { setPhase('finale'); S.aweT = 6; S.cycle++; }
    } else if (S.phase === 'finale') {
      if (S.pt > 26) { setPhase('search'); S.spawnPending = true; S.finaleT = 0; }
    }
    // 嵐の強さ: 助け終えると晴れわたり、しばらくすると次の嵐が来る
    if (S.phase === 'finale') S.storm = damp(S.storm, 0, 0.35, dt);
    else if (S.spawnPending) {
      S.finaleT += dt; S.storm = Math.min(1, S.storm + dt / 13);
      calm.fade(Math.exp(-dt / 5.5));
      if (S.storm > 0.72) { fleet.startStorm(); S.spawnPending = false; S.autoO = null; }
    } else S.storm = damp(S.storm, 1, 0.5, dt);
    U.uStorm.value = S.storm;
    const lit = S.phase === 'ignite' ? ss(0.0, 1.2, S.pt) : (S.phase === 'intro' || S.phase === 'charge' ? 0 : 1);
    S.lit = lit; U.uLit.value = lit; U.uCharge.value = S.charge;
    const pulse = 0.5 + 0.5 * Math.sin(t * (2.0 + 5.0 * S.charge));
    U.uLensGlow.value = (0.20 + 0.42 * S.charge * (0.7 + 0.3 * pulse)) * (1 - lit) + lit * (1.0 + 0.04 * Math.sin(t * 13.0) + 0.5 * Math.max(0, 1 - S.pt / 1.5) * (S.phase === 'ignite' ? 1 : 0));
    U.uHairGlow.value = 0.45 + 0.25 * S.charge + 0.22 * lit;
    U.uBeamOn.value = lit;

    // ---- 光柱のねらい
    if (S.phase === 'search' || S.phase === 'finale') { if (S.idle > 6.0 && !ptr.down) autoAim(dt); }
    else if (S.phase === 'ignite') { if (!ptr.down) aim.set(-3, L.SEA_Y, -150); }
    const k = 1 - Math.exp(-dt * (S.phase === 'ignite' ? 2.2 : 7.5));
    target.lerp(aim, k);
    U.uBeamDir.value.copy(target).sub(U.uBeamPos.value).normalize();

    // ---- 世界
    const cover = calm.coverage();
    W.uRainAmt.value = S.storm * (1 - 0.55 * cover);
    S.wet += dt * (W.uRainAmt.value / 55 - (W.uRainAmt.value < 0.25 ? (S.wet > 0.5 ? 1 / 240 : 0) : 0));
    S.wet = Math.min(1, Math.max(0, S.wet)); W.uWet.value = S.wet;
    const gust = 0.5 + 0.3 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 1.13 + 1.0);
    U.uGust.value = gust * (0.25 + 0.75 * S.storm);
    U.uWind.value.set(5.5, 0, 1.6).multiplyScalar(0.3 + 0.7 * S.storm);
    // 遠い稲光（やわらかく、まれに）
    S.flashT -= dt * S.storm;
    if (S.flashT < 0) { S.flashT = 9 + Math.random() * 12; S.flashEnv = 1; const a = (Math.random() - 0.5) * 1.4; U.uFlashDir.value.set(Math.sin(a), 0.28 + Math.random() * 0.2, -Math.cos(a)).normalize(); }
    if (S.flashEnv > 0) { S.flashEnv = Math.max(0, S.flashEnv - dt / 0.9); const e = S.flashEnv; S.flash = (Math.sin(e * Math.PI) * 0.55 + Math.max(0, Math.sin(e * Math.PI * 3)) * 0.2) * S.storm; } else S.flash = 0;
    U.uFlash.value = S.flash;

    calm.update(dt);
    fleet.active = S.phase === 'search' || S.phase === 'finale';
    fleet.update(dt, t);
    for (const e of fleet.pollEvents()) {
      if (e.type === 'found') { S.joyT = 2.6; S.waveT = 3.2; S.gaze = 'sea'; S.gazeT = 3.0; }
      else if (e.type === 'home') { S.joyT = 3.4; S.gaze = 'cam'; S.gazeT = 3.6; if (!ptr.down) S.closeT = 3.6; } // 指で光を動かしている間はカメラを寄せない
    }
    rain.update(dt, viewH); spray.update(dt, t);

    // ---- 姫
    princess.headPos(head);
    S.joyT = Math.max(0, S.joyT - dt); S.waveT = Math.max(0, S.waveT - dt); S.aweT = Math.max(0, S.aweT - dt);
    S.closeT = Math.max(0, S.closeT - dt);
    // 視線: こちら（プレイヤー）／レンズを見上げる／肩ごしに光の先の海、を行き来する。
    // 海とレンズは姫の斜めうしろにあるので、顔が見える角度（横顔まで）に収まる見かけの注視点を渡す
    S.gazeT -= dt;
    if (S.gazeT <= 0) {
      S.gaze = S.gaze === 'lens' ? 'sea' : (S.gaze === 'sea' ? 'cam' : 'lens');
      S.gazeT = S.gaze === 'lens' ? 3.6 + Math.random() * 2.4 : (S.gaze === 'cam' ? 2.8 + Math.random() * 1.4 : 2.0 + Math.random() * 1.2);
    }
    const searching = S.phase === 'search' || S.phase === 'finale';
    let lookCam = 1, lookTarget = null;
    const be = Math.atan2(target.x - L.CAM.x, -(target.z - L.CAM.z));
    if (S.phase === 'charge') {
      const up = S.holding || S.charge > 0.05;
      lookCam = up && (t % 5.2) < 4.0 ? 0 : 1; lookTarget = gazePoint(v3b, 40, 24);
    } else if (S.phase === 'ignite') { lookCam = S.pt > 1.6 ? 1 : 0; lookTarget = S.pt < 0.9 ? gazePoint(v3b, 40, 24) : gazePoint(v3b, 66, 2); }
    else if (searching) {
      if (S.aweT > 0) { lookCam = 0; lookTarget = gazePoint(v3b, 64, 12); }           // 月を見上げる
      else if (S.gaze === 'cam') lookCam = 1;
      else if (S.gaze === 'lens') { lookCam = 0; lookTarget = gazePoint(v3b, 38, 22); }
      else { lookCam = 0; lookTarget = gazePoint(v3b, 66 - be * 14, -3); }
    }
    S.joy = damp(S.joy, S.joyT > 0 ? 1 : (S.phase === 'intro' ? 0.35 : 0.12), 5, dt);
    princess.update(dt, t, { camPos, lookCam, lookTarget, joy: S.joy, wave: S.waveT > 0 ? 1 : 0, charge: S.phase === 'charge' ? Math.max(S.charge, S.holding ? 0.4 : 0) : 0, awe: S.aweT > 0 ? 1 : 0 });
    if (princess.coil) princess.coil.rotation.y -= dt * (0.25 + 5.0 * S.charge * (1 - lit) + 0.8 * lit);
    pav.setPrincess(princess.group.position.x, princess.group.position.z);
    U.uMoonLocal.value = damp(U.uMoonLocal.value, calm.moonSeenFrom(L.PRINCESS.x, 1.4, L.PRINCESS.z), 1.5, dt);
    // 床を這う髪の明かり（石と水たまりに映る）
    const hg = U.uHairGlow.value * 0.30;
    rope.update();
    if (princess.placeholder) HAIR_U.uHairPhase.value += dt * (0.05 + 0.30 * (S.phase === 'charge' ? S.charge : 0) + 0.06 * lit);
    for (let i = 0; i < 4; i++) { const q = rope.lights[i]; pav.rope[i].set(q.x, q.y, q.z, hg); }

    // ---- カメラ
    let sh = shots.search; camRate = 1.6;
    if (S.phase === 'intro') { sh = shots.intro; camRate = 3; }
    else if (S.phase === 'charge') { // 髪を持つ姫から、光の脈を追ってレンズへ引いていく
      const k = ss(0.06, 0.75, S.charge); sh = shots.chargeMix;
      sh.pos.lerpVectors(shots.chargeA.pos, shots.charge.pos, k); sh.look.lerpVectors(shots.chargeA.look, shots.charge.look, k); sh.fov = shots.chargeA.fov + (shots.charge.fov - shots.chargeA.fov) * k;
      camRate = 1.8;
    }
    else if (S.phase === 'ignite') { sh = S.pt < 0.9 ? shots.charge : shots.search; camRate = 1.3; }
    else if (S.phase === 'finale' && S.pt > 1.5 && S.pt < 13) { sh = shots.finale; camRate = 0.9; }
    goal.pos.copy(sh.pos); goal.look.copy(sh.look); goal.fov = sh.fov;
    if (sh === shots.search) {
      // 光の向きへ少しだけ首を振る。うれしい時・しばらく触らない時は姫へ寄る
      const be = Math.atan2(target.x - L.CAM.x, -(target.z - L.CAM.z));
      const yaw = Math.max(-0.07, Math.min(0.075, be * 0.16));
      goal.look.x += Math.sin(yaw) * 10; goal.look.y += ss(60, 200, Math.hypot(target.x - L.CAM.x, target.z - L.CAM.z)) * 0.25 - 0.1;
      const idleClose = S.idle > 16 && (t % 26) < 6 ? 1 : 0;
      const c = Math.max(S.closeT > 0.3 ? 0.5 : 0, idleClose * 0.62);
      if (c > 0) { faceShot(shots.close, 0.95, 0.18, 0.04); goal.pos.lerp(shots.close.pos, c); goal.look.lerp(shots.close.look, c * 0.9); goal.fov = 50 - 9 * c; camRate = 1.4; }
    }
    const kc = 1 - Math.exp(-camRate * dt);
    camPos.lerp(goal.pos, kc); camLook.lerp(goal.look, kc); camFov += (goal.fov - camFov) * kc;
    // 手持ちのようなごく小さな揺れ
    const sw = 0.006 + 0.004 * S.storm;
    camera.position.set(camPos.x + Math.sin(t * 0.43) * sw, camPos.y + Math.sin(t * 0.57 + 1) * sw, camPos.z + Math.sin(t * 0.31 + 2) * sw);
    v3.set(camLook.x + Math.sin(t * 0.27) * sw * 4, camLook.y + Math.sin(t * 0.36 + 0.5) * sw * 3, camLook.z);
    camera.lookAt(v3);
    if (Math.abs(camera.fov - camFov) > 0.01) { camera.fov = camFov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }

  const api = {
    S, calm, sea, sky, pav, rain, spray, fleet, princess, rope, aim, target, shots,
    resize(w, h) { viewW = w; viewH = h; },
    update,
    preRender() { sky.mesh.position.copy(camera.position); sky.mesh.scale.setScalar(3000); },
    // 確認用
    setPhase,
    point(px, py) { aimFromScreen(px, py); S.idle = 0; },
  };
  return api;
}
