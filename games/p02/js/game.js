// game.js — 進行（なぞる→編まれる→リボン→そりで急降下→跳ねて光の群れへ→光に運ばれて帰る→星が残る）・入力・カメラ
import { THREE, G, atmo, LAYOUT, surf, clamp, lerp, damp, sat, smoothstep, noise1, mulberry32, DEG, TAU } from './core.js';
import { createPrincess } from './princess.js';
import { createSled, SLED } from './sled.js';
import { hairU } from './hair.js';

const V3 = THREE.Vector3;
const Q = new URLSearchParams(location.search);

export async function createGame(G) {
  const env = G.mods.env, fx = G.mods.fx, post = G.post, scene = G.scene, cam = G.camera;
  const rnd = mulberry32((Date.now() & 0xffff) + 17);
  G.timeScale = 1;

  // ------------------------------------------------------------ 登場物
  const princess = await createPrincess(G, {});
  scene.add(princess.root); scene.add(princess.dyn);
  const STAND = new V3(0, 0, 0), STAND_YAW = LAYOUT.princessYaw;
  princess.root.position.copy(STAND); princess.root.rotation.y = STAND_YAW;
  princess.setPose('stand', 0);

  const sled = createSled(); scene.add(sled.group);
  const BR = await import('./braid.js');
  const course = BR.createCourse(G); scene.add(course.group);
  const RADIUS = course.radius || 0.15;

  // そりの待機位置（発進台の水平な上面）
  const rampH = new V3(LAYOUT.rampDir.x, 0, LAYOUT.rampDir.z).normalize();
  const REST = new V3().copy(LAYOUT.ramp).addScaledVector(rampH, -1.02); REST.y = 0.915 + SLED.below - 0.02;
  const restQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new V3(), rampH.clone().negate(), new V3(0, 1, 0)));
  const sledS = { pos: REST.clone(), q: restQ.clone(), vel: new V3(), rock: 0 };

  // ------------------------------------------------------------ 状態
  const S = {
    name: 'intro', t: 0, idle: 0, rides: 0,
    drawing: false, strokeLen: 0, lastU: 0, lastY: 0,
    s: 0, v: 0, air: new V3(), airV: new V3(), apexDone: false, slow: 0,
    inCloud: false, mist: 0, wet: 0, ray: 0.3,
    ret: null, retT: 0, mount: null,
    hintT: 3, hintK: -1, auto: null, autoT: 0,
    trail: false, launchT: 0, lastPin: -1, cheer: 0,
    camMode: 'build', camPos: cam.position.clone(), camLook: LAYOUT.buildCam.target.clone(), camFov: LAYOUT.buildCam.fov, camSnap: 3,
    home: new V3(),
  };
  surf.point(LAYOUT.lightsHome.u, LAYOUT.lightsHome.y, S.home); fx.lights.setHome(S.home, 3.2);
  const setState = (n) => { S.name = n; S.t = 0; S.idle = 0; };
  const tmp = { pos: new V3(), tan: new V3(0, 0, -1), up: new V3(0, 1, 0), vel: new V3(), sag: 0 };
  const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _x = new V3(), _y = new V3(), _z = new V3();
  const headW = new V3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hit = { u: 0, y: 0, hit: true };

  // ------------------------------------------------------------ 入力
  const ptr = { id: -1, x: 0, y: 0, x0: 0, y0: 0, moved: 0, t0: 0, stroke: false };
  const toSurf = (x, y) => { ndc.set(x / G.w * 2 - 1, -(y / G.h) * 2 + 1); ray.setFromCamera(ndc, cam); return surf.fromRay(ray.ray.origin, ray.ray.direction, hit); };
  const canDraw = () => S.name === 'build' || S.name === 'ready' || S.name === 'braiding';
  const screenOf = (p, out) => { _a.copy(p).project(cam); out.x = (_a.x * 0.5 + 0.5) * G.w; out.y = (-_a.y * 0.5 + 0.5) * G.h; out.z = _a.z; return out; };
  const scr = { x: 0, y: 0, z: 0 };

  function strokeBegin(u, y) {
    if (course.state !== 'none') course.clear(false);
    S.auto = S.auto && S.auto.live ? S.auto : null;
    course.beginStroke(u, y); S.drawing = true; S.strokeLen = 0; S.lastU = u; S.lastY = y;
    setState('drawing'); princess.setPose('conduct', 0.35); princess.face('focus'); princess.setMagic(1);
  }
  function strokeAdd(u, y) {
    const d = Math.hypot(u - S.lastU, y - S.lastY); if (d < 0.12) return;
    course.addStrokePoint(u, y); S.strokeLen += d; S.lastU = u; S.lastY = y;
  }
  function strokeEnd() {
    S.drawing = false;
    const ok = course.endStroke();
    princess.aim(null);
    if (ok) { setState('braiding'); princess.face('wow'); princess.setPose('stand', 0.8); }
    else { princess.setMagic(0); princess.face('calm'); princess.setPose('stand', 0.6); setState(course.state === 'ready' ? 'ready' : 'build'); }
    return ok;
  }
  function tap(x, y) {
    S.idle = 0;
    const h = toSurf(x, y); surf.point(h.u, h.y, _a);
    const near = (p, r) => { screenOf(p, scr); return scr.z < 1 && Math.hypot(scr.x - x, scr.y - y) < r * G.h; };
    if (S.name === 'ready') {
      if (near(_b.copy(sledS.pos).add(_c.set(0, 0.1, 0)), 0.075)) { beginMount(); return; }
      ndc.set(x / G.w * 2 - 1, -(y / G.h) * 2 + 1); ray.setFromCamera(ndc, cam);
      const pk = course.pick(ray.ray.origin, ray.ray.direction);
      if (pk) { const rb = course.addRibbon(pk.s); if (rb) { fx.sparkles.burst(pk.pos, 26, { color: 0xffb3d1, color2: 0xfff2b0, mixColors: true, speed: 2.2, life: 1.0, size: 0.06 }); princess.nod(); princess.face('happy'); return; } }
      if (near(_b.copy(sledS.pos).add(_c.set(0, 0.1, 0)), 0.15) || near(princess.headWorld(_b), 0.16) || near(_b.copy(princess.root.position).add(_c.set(0, 0.7, 0)), 0.2)) { beginMount(); return; }
    } else if (S.name === 'build' || S.name === 'intro') {
      if (near(princess.headWorld(_b), 0.17)) { princess.setPose('wave', 0.3); princess.face('happy'); S.cheer = 1.6; fx.sparkles.burst(_b.add(_c.set(0, 0.22, 0)), 18, { speed: 1.2, life: 1.2, size: 0.03 }); return; }
      S.hintT = Math.min(S.hintT, 0.6);
    } else if (S.name === 'ride' || S.name === 'air' || S.name === 'return' || S.name === 'launch') {
      S.cheer = 1.2; if (S.name === 'ride') S.v = Math.min(S.v + 1.2, 17);
      fx.sparkles.burst(_b.copy(sledS.pos).add(_c.set(0, 0.5, 0)), 30, { speed: 3.5, life: 0.9, size: 0.05, color: 0xfff0a0 });
      return;
    }
    fx.sparkles.burst(_a, 22, { speed: 2.6, life: 1.1, size: 0.09, color: 0xffe9a8, color2: 0xffc0dd, mixColors: true });
  }
  const cv = G.canvas;
  cv.addEventListener('pointerdown', (e) => {
    if (ptr.id !== -1) return; ptr.id = e.pointerId; ptr.x = ptr.x0 = e.clientX; ptr.y = ptr.y0 = e.clientY; ptr.moved = 0; ptr.t0 = performance.now(); ptr.stroke = false;
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 無視 */ }
    S.idle = 0; S.auto = null; e.preventDefault();
  }, { passive: false });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== ptr.id) return; e.preventDefault();
    ptr.moved += Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y); ptr.x = e.clientX; ptr.y = e.clientY; S.idle = 0;
    if (!ptr.stroke && ptr.moved > Math.max(14, G.h * 0.02) && canDraw()) { const h = toSurf(ptr.x0, ptr.y0); strokeBegin(h.u, h.y); ptr.stroke = true; }
    if (ptr.stroke && S.drawing) { const h = toSurf(ptr.x, ptr.y); strokeAdd(h.u, h.y); }
  }, { passive: false });
  const up = (e) => {
    if (e.pointerId !== ptr.id) return; ptr.id = -1; e.preventDefault();
    if (ptr.stroke) { if (S.drawing) strokeEnd(); } else tap(e.clientX, e.clientY);
  };
  cv.addEventListener('pointerup', up, { passive: false }); cv.addEventListener('pointercancel', up, { passive: false });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // ------------------------------------------------------------ お手本（文字の代わり）と自動進行
  // Σ上の気持ちよい曲線: 空へのぼり、枝をくぐり、大きく落ちて、最後に跳ね上がる
  function demoPath(seed) {
    const r = mulberry32(seed), A = (env.anchors || []).concat(fx.stars && fx.stars.anchors ? fx.stars.anchors() : []);
    const j = (k) => (r() - 0.5) * 2 * k;
    const K = [[1.0 + j(0.4), 4.3 + j(0.5)], [4.3 + j(0.5), 2.0 + j(0.5)], [7.6, 4.9], [10.3 + j(0.5), 8.3 + j(0.7)], [12.9 + j(0.3), 2.1 + j(0.4)], [15.2 + j(0.4), 1.0 + j(0.4)], [17.6, 6.5], [20.4 + j(0.4), 3.3 + j(0.6)], [23.2 + j(0.4), 7.6 + j(0.6)]];
    for (const k of K) for (const a of A) { const au = a.u !== undefined ? a.u : (a.pos.x - surf.Q.x) * surf.d.x + (a.pos.z - surf.Q.z) * surf.d.z, ay = a.y !== undefined ? a.y : a.pos.y, du = au - k[0], dy = ay - k[1]; if (Math.abs(du) < 1.3 && Math.abs(dy) < 1.7) { k[0] = au + 0.15; k[1] = ay + 0.3; } }   // 近くの枝や星へ寄る
    const pts = [], n = K.length, cr = (a, b, c, d, t) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    for (let i = 0; i < n - 1; i++) {
      const p0 = K[Math.max(0, i - 1)], p1 = K[i], p2 = K[i + 1], p3 = K[Math.min(n - 1, i + 2)];
      for (let q = 0; q < 8; q++) { const t = q / 8; pts.push([cr(p0[0], p1[0], p2[0], p3[0], t), clamp(cr(p0[1], p1[1], p2[1], p3[1], t), surf.yMin + 1.2, surf.yMax - 2)]); }
    }
    pts.push(K[n - 1]);
    return pts;
  }
  function startAuto(live) { S.auto = { pts: demoPath(S.rides * 7 + 3 + (live ? 0 : 1000)), i: 0, live, t: 0, dur: live ? 3.4 : 2.2 }; if (live) { const p = S.auto.pts[0]; strokeBegin(p[0], p[1]); S.auto.live = true; } }
  function runAuto(dt) {
    const A = S.auto; if (!A) return;
    A.t += dt; const k = sat(A.t / A.dur), e = k * k * (3 - 2 * k), fi = e * (A.pts.length - 1);
    while (A.i < Math.floor(fi)) { A.i++; const p = A.pts[A.i]; if (A.live) strokeAdd(p[0], p[1]); else { surf.point(p[0], p[1], _a); fx.sparkles.emit(_a, _b.set(0, 0.3, 0), { size: 0.11, life: 0.9, color: 0xfff3b8, glow: 3, gravity: 0.2, jitter: 0.25 }); } }
    if (!A.live) { const i0 = Math.min(A.pts.length - 2, Math.floor(fi)), f = fi - i0, p = A.pts[i0], q = A.pts[i0 + 1]; surf.point(lerp(p[0], q[0], f), lerp(p[1], q[1], f), _a); S.hintTip = S.hintTip || new V3(); S.hintTip.copy(_a); }
    if (k >= 1) { if (A.live) strokeEnd(); S.auto = null; S.hintTip = null; }
  }

  // ------------------------------------------------------------ そりの姿勢
  // そりは必ず三つ編みの「上側」に乗る（逆さにならない）。ほぼ垂直な所だけコース側の向きに従い、なめらかに回る
  const rideUp = new V3(0, 1, 0);
  function courseUp(h, snap) {
    _y.set(0, 1, 0).addScaledVector(tmp.tan, -tmp.tan.y); const l = _y.length();
    if (l > 1e-4) _y.multiplyScalar(1 / l); else _y.copy(tmp.up);
    const k = smoothstep(0.12, 0.34, l); _y.multiplyScalar(k).addScaledVector(tmp.up, 1 - k);
    if (_y.dot(rideUp) < -0.2 && !snap) _y.addScaledVector(rideUp, 0.6);       // 真裏へは飛ばず、回り込む
    _y.addScaledVector(tmp.tan, -_y.dot(tmp.tan)); if (_y.lengthSq() < 1e-6) _y.copy(rideUp); _y.normalize();
    if (snap) rideUp.copy(_y); else rideUp.lerp(_y, 1 - Math.exp(-11 * h)).addScaledVector(tmp.tan, -rideUp.dot(tmp.tan)).normalize();
    return rideUp;
  }
  const seatOff = () => (tmp.top !== undefined ? tmp.top + 0.15 : SLED.below);
  function placeOnCourse(s, h = 1 / 60, snap = false) {
    course.sample(s, tmp); courseUp(h, snap);
    sledS.pos.copy(tmp.pos).addScaledVector(rideUp, seatOff());
    _z.copy(tmp.tan); _y.copy(rideUp); _x.crossVectors(_y, _z).normalize(); _y.crossVectors(_z, _x);
    _m.makeBasis(_x, _y, _z); sledS.q.setFromRotationMatrix(_m);
  }
  function faceDir(dir, upv, lam, dt) {
    _z.copy(dir).normalize(); _y.copy(upv).addScaledVector(_z, -upv.dot(_z)).normalize(); _x.crossVectors(_y, _z); _m.makeBasis(_x, _y, _z); _q.setFromRotationMatrix(_m);
    sledS.q.slerp(_q, 1 - Math.exp(-lam * dt));
  }

  // ------------------------------------------------------------ 進行
  function beginMount() {
    if (S.name !== 'ready') return;
    setState('mount'); princess.face('happy'); princess.setMagic(0.35);
    S.mount = { from: princess.root.position.clone(), yaw0: princess.root.rotation.y };
    fx.sparkles.burst(_a.copy(princess.root.position).add(_b.set(0, 0.2, 0)), 30, { speed: 2.0, life: 1.0, size: 0.05, color: 0xfff0b0 });
  }
  function beginRide() {
    setState('launch'); S.s = 0; S.v = 0; S.launchT = 0; S.apexDone = false; S.lastPin = -1;
    princess.setPose('sitLean', 0.5); princess.face('brace');
    fx.trails.begin(); S.trail = true;
    // 谷へ飛び込む先の雲が、すり鉢のように大きくへこんで姫を迎える（雲に隠れて見えなくならない。へこみはしばらく残る）
    if (env.punch && course.valley && course.valley.pos) env.punch(course.valley.pos, 5.2);
  }
  function beginAir() {
    setState('air');
    course.sample(course.length, tmp); course.setLoad(null);
    // 離陸: 進む速さ＋尾の跳ね上がり。必ず光の群れへ届く高さをもらう
    S.air.copy(sledS.pos); S.airV.copy(tmp.tan).multiplyScalar(S.v).addScaledVector(tmp.vel, 0.9);
    const L = fx.lights.center, need = Math.sqrt(2 * 5.9 * Math.max(2.5, L.y - S.air.y + 0.6));
    // たるんだ尾ほど深く沈み、そのぶん高く弾む
    S.airV.y = clamp(Math.max(S.airV.y, need) + clamp(tmp.dip || 0, 0, 1.5) * 2.2, 6.5, 17.5);
    course.pluck(course.length - 0.5, _a.set(0, -6, 0));
    princess.setPose('sitCheer', 0.45); princess.face('wow'); S.cheer = 0;
    fx.sparkles.burst(sledS.pos, 60, { speed: 5, life: 1.3, size: 0.07, color: 0xfff0a0, color2: 0xffffff, mixColors: true });
  }
  function beginReturn() {
    setState('return'); S.rides++;
    const P0 = sledS.pos.clone(), P3 = REST.clone();
    S.ret = { P0, P1: P0.clone().add(new V3(0, 1.6, 0)).addScaledVector(rampH, -1.5), P2: P3.clone().add(new V3(0, 3.4, 0)).addScaledVector(rampH, 5.5), P3, dur: 6.2, starAt: 1.0, starred: false, hold: null };
    fx.lights.setFollow(sledS.pos); S.ret.hold = fx.lights.holdAt(sledS.pos, 12);
    princess.setPose('sit', 1.0); princess.face('bliss');
    if (course.state !== 'none') course.clear(false);
    fx.trails.end(); S.trail = false;
  }
  function makeStars() {
    // 飛び込んだ場所（Σへ写す）が星になり、次のコースの絡み先になる
    const p = sledS.pos, U0 = surf.uMin + 4.5, U1 = surf.uMax - 6, Y0 = 1.2, Y1 = surf.yMax - 5.0;
    const u0 = clamp((p.x - surf.Q.x) * surf.d.x + (p.z - surf.Q.z) * surf.d.z, U0, U1);
    const out = [], n = 1 + (S.rides % 2);
    const olds = (env.anchors || []).concat(fx.stars.anchors ? fx.stars.anchors() : []);
    for (let i = 0; i < n; i++) {
      let u = clamp(i ? U0 + rnd() * (U1 - U0) : u0 - 2 - rnd() * 5, U0, U1), y = clamp(i ? Y0 + rnd() * (Y1 - Y0) : p.y - 2.5 + (rnd() - 0.5) * 3, Y0, Y1);
      for (let k = 0; k < 10; k++) { surf.point(u, y, _a); let ok = true; for (const o of olds) if (o.pos.distanceTo(_a) < 2.6) ok = false; for (const o of out) if (o.distanceTo(_a) < 2.6) ok = false; if (ok) break; y += 2.1; if (y > Y1) { y = Y0 + rnd() * 5; u = U0 + rnd() * (U1 - U0); } }
      out.push(surf.point(u, y, new V3()));
    }
    fx.lights.toStars(out, () => { /* 星が生まれた */ });
  }

  // ------------------------------------------------------------ カメラ
  const camWant = { pos: new V3(), look: new V3(), fov: 38, lam: 3 };
  const buildCam = LAYOUT.buildCam;
  // そりの座標軸（前 F・上 U・横 R）。滑走中のカメラはそりに付いた「自撮り棒」: 姫の顔がいつも正面に見え、世界のほうが回る
  const F = new V3(), U = new V3(), R = new V3(), camQ = new THREE.Quaternion(), camUp = new V3(0, 1, 0), upWant = new V3(0, 1, 0); let sideSign = 0;
  function sledAxes(lam, rdt) {
    camQ.slerp(sledS.q, 1 - Math.exp(-lam * rdt));
    F.set(0, 0, 1).applyQuaternion(camQ); U.set(0, 1, 0).applyQuaternion(camQ); R.set(1, 0, 0).applyQuaternion(camQ);
    const d = R.dot(surf.n);
    if (sideSign === 0) sideSign = d >= 0 ? 1 : -1; else if (d * sideSign < -0.55) sideSign = -sideSign;   // はっきり反対を向いた時だけ切り替える
    R.multiplyScalar(sideSign);
  }
  const camRel = { on: false, head: new V3(), off: new V3(), look: new V3(), wOff: new V3(), wLook: new V3() };
  function camera(dt, rdt) {
    princess.headWorld(headW);
    const t = G.time; let rel = false, lam = 3, fov = buildCam.fov, back = 0;
    if (S.name === 'intro') {
      // 姫の顔のすぐそばから始まり、空とそりが見える位置へ引く
      const k = smoothstep(0.5, 3.2, S.t);
      _a.copy(headW).add(_b.set(0.34, 0.0, 1.05)); camWant.pos.lerpVectors(_a, buildCam.pos, k);
      camWant.look.copy(headW).add(_b.set(0, -0.02, 0)).lerp(buildCam.target, k); fov = lerp(30, buildCam.fov, k); lam = 7;
    } else if (S.name === 'launch' || S.name === 'ride') {
      const sp = sat(S.v / 14); rel = true;
      sledAxes(S.name === 'launch' ? 4 : 9, rdt);
      camRel.wOff.set(0, 0, 0).addScaledVector(F, 1.7 + 0.35 * sp).addScaledVector(U, 0.38).addScaledVector(R, 1.25 + 0.3 * sp);
      camRel.wLook.set(0, 0, 0).addScaledVector(F, 0.22).addScaledVector(U, -0.14); fov = 46 + 10 * sp; lam = S.name === 'launch' ? 2.2 : 9;
      upWant.set(0, 1, 0).lerp(U, 0.62).normalize();
    } else if (S.name === 'air') {
      const ap = S.slow > 0 ? 1 : 0; rel = true;
      sledAxes(5, rdt); upWant.set(0, 1, 0);
      S.apexK = damp(S.apexK || 0, ap, ap ? 5 : 2.2, rdt); const a = S.apexK;
      camRel.wOff.set(0, lerp(-0.35, 0.06, a), 0).addScaledVector(R, lerp(2.9, 0.85, a)).addScaledVector(F, lerp(2.3, 1.5, a));
      camRel.wLook.set(0, lerp(0.2, 0.0, a), 0); fov = lerp(50, 33, a); lam = lerp(2.6, 5.5, a);
    } else if (S.name === 'return') {
      rel = true; back = smoothstep(0.5, 0.98, S.retT);
      sledAxes(4, rdt); upWant.set(0, 1, 0);
      camRel.wOff.set(0, 0.3, 0).addScaledVector(R, 2.3).addScaledVector(F, 2.0); camRel.wLook.set(0, 0, 0); fov = lerp(42, buildCam.fov, back); lam = 1.8;
    } else {
      camWant.pos.copy(buildCam.pos).add(_a.set(noise1(t * 0.13) * 0.03, noise1(t * 0.17 + 5) * 0.02, noise1(t * 0.11 + 9) * 0.03));
      camWant.look.copy(buildCam.target); lam = S.name === 'dismount' ? 3 : 2.2;
      if (S.name === 'mount') { camWant.look.lerp(sledS.pos, 0.3 * smoothstep(0.2, 1.2, S.t)); fov = buildCam.fov + 2; }
    }
    if (S.camSnap > 0) { lam = 40; S.camSnap--; }
    if (rel) {
      // 姫の頭にぴったり付いていく（遅れて画面の外へ逃がさない）。向きだけゆっくり回る
      if (!camRel.on) { camRel.on = true; camQ.copy(sledS.q); camRel.head.copy(headW); camRel.off.copy(S.camPos).sub(headW); camRel.look.copy(S.camLook).sub(headW); }
      camRel.head.lerp(headW, 1 - Math.exp(-22 * rdt));
      const k = 1 - Math.exp(-lam * rdt);
      camRel.off.lerp(camRel.wOff, k); camRel.look.lerp(camRel.wLook, 1 - Math.exp(-lam * 1.5 * rdt));
      S.camPos.copy(camRel.head).add(camRel.off); S.camLook.copy(camRel.head).add(camRel.look);
      if (back > 0) { S.camPos.lerp(buildCam.pos, back); S.camLook.lerp(buildCam.target, back); }
    } else {
      camRel.on = false; upWant.set(0, 1, 0);
      S.camPos.lerp(camWant.pos, 1 - Math.exp(-lam * rdt)); S.camLook.lerp(camWant.look, 1 - Math.exp(-lam * 1.3 * rdt));
    }
    S.camFov = damp(S.camFov, fov, Math.max(lam, 2.5), rdt);
    camUp.lerp(upWant, 1 - Math.exp(-5 * rdt)).normalize(); cam.up.copy(camUp);
    cam.position.copy(S.camPos);
    if (env.cloudY) { const cy = env.cloudY(cam.position.x, cam.position.z) + 0.5; if (cam.position.y < cy) cam.position.y = cy; }   // カメラは雲の面より上
    cam.lookAt(S.camLook);
    if (Math.abs(cam.fov - S.camFov) > 0.01) { cam.fov = S.camFov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    // 速度ブラーの中心=姫の顔
    screenOf(headW, scr); post.params.focusX = clamp(scr.x / G.w, 0, 1); post.params.focusY = clamp(1 - scr.y / G.h, 0, 1);
  }

  // ------------------------------------------------------------ 毎フレーム
  const relWind = new V3(), floorCol = { type: 'plane', p: new V3(), n: new V3(0, 1, 0) }, seatCol = { type: 'disc', c: new V3(), n: new V3(0, 1, 0), r: 0.27 }, sledCols = [floorCol];
  function update(dt) {
    const rdt = G.rawDt || dt;
    S.t += dt; S.idle += rdt;
    const P = post.params;

    // ---- 状態ごと
    if (S.name === 'intro') {
      if (S.t < 0.1) { princess.setPose('wave', 0.4); princess.face('happy'); }
      if (S.t > 2.4) { princess.setPose('stand', 0.8); princess.face('calm'); setState('build'); S.hintT = 2.2; }
    } else if (S.name === 'build') {
      if (S.cheer > 0) { S.cheer -= dt; if (S.cheer <= 0) { princess.setPose('stand', 0.7); princess.face('calm'); } }
      // お手本: きらめく点が「こうなぞるよ」と動く。放っておくと魔法がひとりでに描く
      if (!S.auto && !S.drawing) {
        S.hintT -= rdt;
        if (S.idle > (Q.has('auto') ? 1.5 : 15) && course.state === 'none') startAuto(true);
        else if (S.hintT <= 0) { startAuto(false); S.hintT = 6.5; }
      }
      princess.lookAt(S.hintTip || null);
    } else if (S.name === 'drawing') {
      const tip = course.strokeTip; if (tip) { princess.lookAt(tip); princess.aim(tip, 1); princess.handWorld('L', _a); _b.copy(tip).sub(_a).normalize().multiplyScalar(6); if (rnd() < dt * 40) fx.sparkles.emit(_a, _b, { size: 0.035, life: 0.7, color: 0xfff0a8, gravity: 0, drag: 0.4, jitter: 0.5 }); if (rnd() < dt * 50) fx.sparkles.emit(tip, _b.set(0, 0.8, 0), { size: 0.09, life: 0.8, color: 0xfff3b8, color2: 0xffc8e0, mixColors: true, gravity: 0.6, jitter: 1.2 }); }
    } else if (S.name === 'braiding') {
      princess.lookAt(course.strokeTip || null);
      if (course.state === 'ready') onBraided();
      if (S.t > 9) onBraided();   // 念のため
    } else if (S.name === 'ready') {
      if (S.cheer > 0) S.cheer -= dt;
      princess.lookAt(S.t % 7 < 3.5 ? sledS.pos : null);
      // そりが「のってね」ときらめく
      if (rnd() < rdt * 5) fx.sparkles.emit(_a.copy(sledS.pos).add(_b.set((rnd() - 0.5) * 0.5, 0.1 + rnd() * 0.3, (rnd() - 0.5) * 0.6)), _c.set(0, 0.6, 0), { size: 0.02, life: 1.0, color: 0xffffff, color2: 0xffd0e8, mixColors: true, gravity: -0.2, glow: 3 });
      sledS.rock = Math.sin(S.t * 3.2) * 0.03 * smoothstep(0, 1, S.t);
      if (S.idle > (Q.has('auto') ? 2.5 : 8)) beginMount();
    } else if (S.name === 'mount') {
      const M = S.mount, T = 1.25, k = sat(S.t / T), e = k * k * (3 - 2 * k);
      if (S.t < dt * 1.5) princess.setPose('sit', 0.95);
      princess.root.position.lerpVectors(M.from, sledS.pos, e); princess.root.position.y += Math.sin(Math.PI * k) * 0.55;
      const yawT = Math.atan2(rampH.x, rampH.z); let dy = yawT - M.yaw0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      princess.root.rotation.set(0, M.yaw0 + dy * e, 0);
      princess.lookAt(null);
      if (S.t > T + 0.55) beginRide();
    } else if (S.name === 'launch') {
      // 発進台を滑り出してコースの根元へ
      S.launchT += dt; const k = sat(S.launchT / 0.9), e = k * k;
      course.sample(0, tmp); courseUp(dt, true); _a.copy(tmp.pos).addScaledVector(rideUp, seatOff());
      sledS.pos.lerpVectors(REST, _a, e); faceDir(_b.copy(rampH).lerp(tmp.tan, e), _c.set(0, 1, 0).lerp(rideUp, e), 12, dt);
      if (k >= 1) { setState('ride'); S.s = 0.01; S.v = 2.6; }
    } else if (S.name === 'ride') {
      const sub = 2;
      for (let i = 0; i < sub; i++) {
        const h = dt / sub; course.sample(S.s, tmp);
        const fr = 0.05 + 0.55 * (tmp.sag || 0);                       // たるんだ髪はやわらかく、少し遅い
        const g = tmp.tan.y > 0 ? 4.4 : 9.8;                           // のぼりは魔法がそっと押してくれる（止まらない）
        S.v += (-g * tmp.tan.y - fr * S.v * 0.35) * h; S.v = clamp(S.v, 3.4, 17);
        S.s += S.v * h;
      }
      if (S.s >= course.length - 0.05) { S.s = course.length; placeOnCourse(S.s, dt); beginAir(); }
      else {
        course.setLoad(S.s, 420, S.v); placeOnCourse(S.s, dt);
        sledS.vel.copy(tmp.tan).multiplyScalar(S.v).add(tmp.vel);
        // ピン（枝・星・リボン）を通る瞬間
        const pins = course.pins || [];
        for (let i = 0; i < pins.length; i++) if (i > S.lastPin && pins[i].s > 0.5 && S.s >= pins[i].s) { S.lastPin = i; const pn = pins[i]; if (pn.kind === 'branch' && pn.id !== undefined && env.shake) env.shake(pn.id, 0.9); fx.sparkles.burst(pn.pos, 24, { speed: 3, life: 0.9, size: 0.06, color: pn.kind === 'ribbon' ? 0xffb3d1 : 0xfff0a0 }); S.cheer = Math.max(S.cheer, 0.5); }
        // 光を集めながら
        fx.lights.collect(sledS.pos, 2.4);
        const sp = sat(S.v / 13);
        princess.face(sp > 0.75 ? 'wow' : S.cheer > 0 ? 'joy' : 'brace'); if (S.cheer > 0) S.cheer -= dt;
        princess.setPose(S.cheer > 0.2 ? 'sitCheer' : 'sitLean', 0.35);
      }
      princess.lookAt((S.t % 3.4) < 1.1 ? _a.copy(sledS.pos).addScaledVector(_b.set(0, 0, 1).applyQuaternion(sledS.q), 6).addScaledVector(_c.set(0, 1, 0).applyQuaternion(sledS.q), 1.5) : null);
    } else if (S.name === 'air') {
      // ふわりと高く。光の群れへ引き寄せられる
      const L = fx.lights.center, g = 5.9;
      const tA = Math.max(0.25, S.airV.y / g);
      if (S.airV.y > 0) { _a.set((L.x - S.air.x) / tA, 0, (L.z - S.air.z) / tA); S.airV.x = damp(S.airV.x, _a.x, 2.2, dt); S.airV.z = damp(S.airV.z, _a.z, 2.2, dt); }
      S.airV.y -= g * dt; S.air.addScaledVector(S.airV, dt); sledS.pos.copy(S.air); sledS.vel.copy(S.airV);
      _b.copy(S.airV); _b.y = 0; if (_b.lengthSq() < 4) _b.set(0, 0, 1).applyQuaternion(sledS.q); _b.y = 0; _b.normalize(); _b.y = clamp(S.airV.y * 0.05, -0.3, 0.45);
      faceDir(_b, _c.set(0, 1, 0), 2.2, dt);
      const got = fx.lights.collect(sledS.pos, 3.4);
      if (got > 0 && rnd() < 0.5) fx.sparkles.burst(sledS.pos, 6, { speed: 2, life: 0.8, size: 0.05 });
      if (!S.apexDone && S.airV.y <= 0.6) {      // 頂点: 時間がゆっくりになり、光に包まれる
        S.apexDone = true; S.slow = 2.3; fx.lights.setFollow(sledS.pos); fx.lights.collect(sledS.pos, 7);
        princess.face('joy'); princess.st.noBlink = 3.2; P.flash = 0.16;
        fx.sparkles.burst(sledS.pos, 60, { speed: 4.5, life: 1.8, size: 0.016, glow: 4, color: 0xfff3b8, color2: 0xbfe0ff, mixColors: true, gravity: 0.3, radius: 0.9 });
      }
      princess.lookAt(S.apexDone ? cam.position : L);
      if (S.apexDone && S.slow <= 0 && S.airV.y < -1.2) beginReturn();
      if (S.t > 14) beginReturn();
    } else if (S.name === 'return') {
      const R = S.ret; S.retT = sat(S.t / R.dur); const k = S.retT, e = k * k * (3 - 2 * k), o = 1 - e;
      sledS.pos.set(0, 0, 0).addScaledVector(R.P0, o * o * o).addScaledVector(R.P1, 3 * o * o * e).addScaledVector(R.P2, 3 * o * e * e).addScaledVector(R.P3, e * e * e);
      _a.set(0, 0, 0).addScaledVector(R.P0, -3 * o * o).addScaledVector(R.P1, 3 * o * o - 6 * o * e).addScaledVector(R.P2, 6 * o * e - 3 * e * e).addScaledVector(R.P3, 3 * e * e);
      _a.y *= 0.3; if (k > 0.8) _a.lerp(rampH, smoothstep(0.8, 1, k)); faceDir(_a, _c.set(0, 1, 0), 3, dt);
      sledS.pos.y += Math.sin(G.time * 2.1) * 0.05 * (1 - smoothstep(0.85, 1, k));
      if (!R.starred && S.t > R.starAt) { R.starred = true; makeStars(); }
      if (k > 0.55) princess.lookAt(null);
      if (k > 0.6) princess.face('happy');
      if (rnd() < rdt * 12) fx.sparkles.emit(_b.copy(sledS.pos).add(_c.set((rnd() - 0.5) * 0.5, -0.25, (rnd() - 0.5) * 0.5)), _d.set(0, -0.6, 0), { size: 0.04, life: 1.2, color: 0xfff0b0, gravity: 0.5 });
      if (k >= 1) {
        fx.lights.release(); fx.lights.setFollow(null);
        surf.point(LAYOUT.lightsHome.u + (rnd() - 0.5) * 10, LAYOUT.lightsHome.y + (rnd() - 0.5) * 3, S.home); fx.lights.setHome(S.home, 3.2);
        setState('dismount'); S.mount = { from: sledS.pos.clone(), yaw0: princess.root.rotation.y }; princess.setPose('stand', 0.9); sledS.pos.copy(REST); sledS.q.copy(restQ);
      }
    } else if (S.name === 'dismount') {
      const M = S.mount, T = 1.15, k = sat(S.t / T), e = k * k * (3 - 2 * k);
      princess.root.position.lerpVectors(M.from, STAND, e); princess.root.position.y += Math.sin(Math.PI * k) * 0.4;
      let dy = STAND_YAW - M.yaw0; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); princess.root.rotation.set(0, M.yaw0 + dy * e, 0);
      if (k >= 1) { princess.root.position.copy(STAND); princess.root.rotation.set(0, STAND_YAW, 0); princess.face('calm'); princess.setMagic(0); setState('build'); S.hintT = 4; }
    }
    runAuto(rdt);

    // ---- そりと姫の位置
    if (S.name === 'ready') { sledS.pos.copy(REST); sledS.q.copy(restQ); }
    sled.group.position.copy(sledS.pos); sled.group.quaternion.copy(sledS.q);
    if (S.name === 'ready' || S.name === 'mount') sled.group.rotateZ(sledS.rock);
    const riding = S.name === 'launch' || S.name === 'ride' || S.name === 'air' || S.name === 'return';
    if (riding) { princess.root.position.copy(sledS.pos); princess.root.quaternion.copy(sledS.q); }
    if (S.trail && ((S.name === 'ride' && S.s > (course.swoopLen || 0) + 1.5) || S.name === 'air')) fx.trails.push(sledS.pos);

    // ---- 時間（頂点のスローモーション）
    if (S.slow > 0) { S.slow -= rdt; G.timeScale = damp(G.timeScale, 0.22, 10, rdt); } else G.timeScale = damp(G.timeScale, 1, 5, rdt);

    // ---- 雲・しずく・光
    let mistT = 0, speedT = 0, rayT = 0.28;
    if (riding && S.name !== 'return') {
      const cy = LAYOUT.cloudTop + 0.3, depth = cy - sledS.pos.y;      // もとの雲の天面より下か（へこみは数えない）
      const inC = depth > -0.25;
      if (inC !== S.inCloud) {
        S.inCloud = inC; if (env.punch) env.punch(sledS.pos, 2.6);
        fx.droplets.burst(sledS.pos, sledS.vel, inC ? 36 : 70);
        if (!inC) { S.wet = 1; S.ray = 1.0; P.flash = Math.max(P.flash, 0.22); }
      }
      mistT = smoothstep(-0.9, 0.9, depth) * 0.3;          // 雲の中でも姫の顔は見える濃さまで
      speedT = smoothstep(6.5, 15, sledS.vel.length()) * 0.55 * (S.name === 'ride' ? 1 : 0.5);
      rayT = S.name === 'air' ? 0.85 : 0.45;
    }
    S.mist = damp(S.mist, mistT, 4, rdt); P.mist = S.mist;
    fx.droplets.setIntensity(Math.max(S.mist * 1.6, S.wet * 0.25), sledS.vel);
    S.wet = Math.max(0, S.wet - rdt / 7); hairU.uWet.value = S.wet;
    S.ray = damp(S.ray, rayT, 1.2, rdt); P.godrays = S.ray;
    P.speed = damp(P.speed, speedT, 5, rdt);
    P.flash = Math.max(0, (P.flash || 0) - rdt * 0.9);
    P.bloom = damp(P.bloom, S.name === 'air' ? 1.15 : 1.0, 2, rdt);
    atmo.u.uFogParams.value.w = S.mist * 0.02;

    // ---- コース・姫
    course.update(dt);
    relWind.copy(G.wind);
    if (riding) { seatCol.n.set(0, 1, 0).applyQuaternion(sledS.q); seatCol.c.copy(sledS.pos).addScaledVector(seatCol.n, -0.012); sledCols[0] = seatCol; }
    else sledCols[0] = floorCol;
    princess.update(dt, { wind: relWind, colliders: sledCols });
    G.shadowFocus.copy(princess.root.position).add(_a.set(0, 0.9, 0));
    camera(dt, rdt);
  }
  function onBraided() {
    if (S.name !== 'braiding') return;
    setState('ready'); princess.face('happy'); princess.setMagic(0.3); princess.nod();
    // 光の群れは、三つ編みの先のジャンプ台の上で待つ
    course.sample(course.length, tmp);
    _a.copy(tmp.pos); _b.copy(tmp.tan); _b.y = 0; _b.normalize();
    S.home.copy(_a).addScaledVector(_b, 4.5); S.home.y = clamp(_a.y + 6.5, LAYOUT.cloudTop + 7, 14.5);
    fx.lights.setHome(S.home, 3.2);
  }
  course.onBraided = onBraided;
  course.onWrap = (a) => { if (a && a.pos) fx.sparkles.burst(a.pos, 40, { speed: 3.2, life: 1.2, size: 0.07, color: 0xffd0e4, color2: 0xfff0a8, mixColors: true }); };

  const api = {
    S, princess, sled, course, update,
    // 確認用: 状態を進める
    demo() { if (S.name === 'build' || S.name === 'intro') { setState('build'); startAuto(true); } },
    go() { beginMount(); },
    tap, strokeBegin, strokeAdd, strokeEnd,
  };
  return api;
}
