// 迷子の小舟・アザラシの赤ちゃん・岩・港町の動きと蓄積
import * as THREE from '../lib/three.module.js';
import { U, L } from './shared.js';
import { W, NLIGHT } from './world.js';
import { seaHeight, gerstnerCPU } from './waves.js';
import { objMaterial, buildBoat, buildSailor, buildSeal, buildRock, buildHarbor, HARBOR, BOAT_LEN } from './models.js';
import { rng } from './noise.js';

const SY = L.SEA_Y;
const ROCKS = [
  { x: 8.2, z: -65.8, r: 5.8, h: 1.7, flat: true },   // アザラシの岩
  { x: -14.5, z: -92.5, r: 3.3, h: 6.8 },
  { x: -20.3, z: -98.5, r: 2.3, h: 3.6 },
  { x: 45.6, z: -114.3, r: 4.6, h: 1.3, flat: true },
  { x: -12.2, z: -208, r: 6.2, h: 5.4 },
];
const HDAMP = [30, -138, 16, 44]; // 港の内側は波が静か（x, z, 内側半径, 外側半径）
const COLORS = [
  [[0.80, 0.16, 0.13], [0.95, 0.80, 0.25]], [[0.14, 0.42, 0.62], [0.92, 0.35, 0.25]], [[0.93, 0.72, 0.15], [0.20, 0.45, 0.60]],
  [[0.16, 0.50, 0.40], [0.95, 0.85, 0.55]], [[0.88, 0.88, 0.84], [0.80, 0.20, 0.25]], [[0.55, 0.25, 0.50], [0.95, 0.75, 0.30]],
  [[0.90, 0.45, 0.15], [0.18, 0.30, 0.55]], [[0.25, 0.30, 0.60], [0.95, 0.90, 0.80]], [[0.75, 0.30, 0.35], [0.90, 0.90, 0.85]], [[0.35, 0.55, 0.20], [0.95, 0.70, 0.25]],
];
function ss(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function angDiff(a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); }

export function createFleet({ scene, calm, spray, sea }) {
  const group = new THREE.Group(); scene.add(group);
  const r = rng(909);
  // ---- 岩
  const rockMat = objMaterial({ wetY: SY + 0.9, side: THREE.FrontSide });
  ROCKS.forEach((k, i) => {
    const m = new THREE.Mesh(buildRock(k.r, k.h, k.flat, 31 + i * 7), rockMat); m.position.set(k.x, SY, k.z); m.rotation.y = i * 1.3; m.frustumCulled = false; group.add(m);
    sea.rocks[i].set(k.x, k.z, k.r * 0.92, 1); k.wasHigh = false;
  });
  sea.mat.uniforms.uHarbor.value.set(...HDAMP);
  // ---- 港町
  const harborMat = objMaterial({ lit: 0.06, gain: 7.5, side: THREE.FrontSide });
  const harbor = new THREE.Mesh(buildHarbor(), harborMat); harbor.frustumCulled = false; group.add(harbor);
  // 係留する場所
  const slots = [];
  { const A = HARBOR.pierA, B = HARBOR.pierB; const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); const nx = -dz / len, nz = dx / len; const sgn = nz > 0 ? 1 : -1;
    for (const t of [0.86, 0.60, 0.34, 0.10]) slots.push({ x: A[0] + dx * t + nx * sgn * 6.3, z: A[1] + dz * t + nz * sgn * 6.3, psi: Math.atan2(-nx * sgn, -nz * sgn) + 0.12, used: null }); }
  { const A = HARBOR.quayA, B = HARBOR.quayB; const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz); const nx = -dz / len, nz = dx / len; const sgn = nz > 0 ? 1 : -1;
    for (const t of [0.14, 0.32, 0.50, 0.68, 0.86]) slots.push({ x: A[0] + dx * t + nx * sgn * 7.6, z: A[1] + dz * t + nz * sgn * 7.6, psi: Math.atan2(dx, dz) + Math.PI * (t > 0.5 ? 1 : 0), used: null }); }
  slots.push({ x: 26, z: -129, psi: 2.4, used: null });

  function stormAt(x, z) { return calm.stormAt(x, z) * ss(HDAMP[2], HDAMP[3], Math.hypot(x - HDAMP[0], z - HDAMP[1])); }

  // ---- 小舟
  const sailorGeo = buildSailor(); const sailorMat = objMaterial({ side: THREE.FrontSide });
  const boats = [];
  COLORS.forEach((c, i) => {
    const mat = objMaterial({ lit: 0, gain: 7, flutter: 0.6 });
    const g = new THREE.Group(); g.rotation.order = 'YXZ';
    const hull = new THREE.Mesh(buildBoat(c[0], c[1]), mat); hull.frustumCulled = false; g.add(hull);
    const sailor = new THREE.Group(); sailor.position.set(0, 0.62, -2.55); g.add(sailor);
    const body = new THREE.Mesh(sailorGeo.body, sailorMat); body.frustumCulled = false; sailor.add(body);
    const armL = new THREE.Mesh(sailorGeo.arm, sailorMat), armR = new THREE.Mesh(sailorGeo.arm, sailorMat);
    armL.position.set(0.31, 0.88, 0); armR.position.set(-0.31, 0.88, 0); armL.frustumCulled = armR.frustumCulled = false; sailor.add(armL, armR);
    g.visible = false; group.add(g);
    boats.push({ kind: 'boat', id: i, g, mat, sailor, armL, armR, state: 'idle', x: 0, z: 0, y: 0, psi: 0, speed: 0, found: 0, lit: 0, waveT: 0, slot: null, wp: 0, cx: 0, cz: 0, ph: r() * 6.28, pitch: 0, roll: 0, homeAt: 0, vy: 0, beam: 0 });
  });
  // ---- アザラシ
  const sealMatPup = objMaterial({ fur: 1, side: THREE.FrontSide }), sealMatMom = objMaterial({ fur: 0.25, side: THREE.FrontSide });
  const rock0 = ROCKS[0]; const topY = SY + rock0.h * 0.93;
  const mom = new THREE.Mesh(buildSeal(false), sealMatMom); mom.scale.setScalar(3.1); mom.position.set(rock0.x + 0.9, topY + 0.05, rock0.z - 0.9); mom.rotation.order = 'YXZ'; mom.rotation.y = -0.5; mom.frustumCulled = false; group.add(mom);
  const pupGeo = buildSeal(true); const pups = [];
  const pupSlots = [[-1.9, 1.5, 0.5], [2.3, 2.0, -0.7], [-2.9, -0.9, 1.2]];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(pupGeo, sealMatPup); m.scale.setScalar(2.15); m.rotation.order = 'YXZ'; m.visible = false; m.frustumCulled = false; group.add(m);
    pups.push({ kind: 'pup', id: i, g: m, state: 'idle', x: 0, z: 0, y: 0, psi: 0, found: 0, lit: 0, ph: r() * 6.28, hop: 0, homeAt: 0, beam: 0, sx: rock0.x + pupSlots[i][0], sz: rock0.z + pupSlots[i][1], spsi: pupSlots[i][2] });
  }

  // 嵐ごとの迷子の位置の候補（方位[deg], 距離[m]）。港から遠く、帰り道が岩や突堤を横切らない所
  const NEAR = [[-8.5, 80], [-1, 106], [12, 98], [22, 84], [-6, 128]];
  const FAR = [[-10, 205], [-4, 250], [2.5, 218], [-9.5, 165]];
  const PUPS = [[-9, 58], [5, 52], [21, 66], [-2, 84]];
  let rescuedTotal = 0, stormNo = 0, litFrac = 0.06;
  const events = [];
  function place(o, be, d, blown) {
    const b = be * Math.PI / 180; o.cx = L.CAM.x + Math.sin(b) * d; o.cz = L.CAM.z - Math.cos(b) * d;
    // 2 度目からの嵐では、沖の霧の中から流されてくる
    o.inT = blown ? 1 : 0; o.ox = (-70 - 40 * r()) * (blown ? 1 : 0); o.oz = (-150 - 60 * r()) * (blown ? 1 : 0);
    o.x = o.cx + o.ox * o.inT; o.z = o.cz + o.oz * o.inT;
  }
  const shuffle = (a) => a.map((s) => s).sort(() => r() - 0.5);
  function startStorm() {
    stormNo++; const blown = stormNo > 1;
    const near = shuffle(NEAR), far = shuffle(FAR);
    const picks = [far[0], near[0], far[1], near[1]];
    // 舟: まだ使っていない舟を優先、なければいちばん古い係留中の舟がまた漁に出る
    const pool = boats.filter((b) => b.state === 'idle').concat(boats.filter((b) => b.state === 'home').sort((a, b) => a.homeAt - b.homeAt));
    picks.forEach((sp, k) => {
      const b = pool[k]; if (!b) return;
      if (b.slot) { b.slot.used = null; b.slot = null; }
      place(b, sp[0] + (r() - 0.5) * 3, sp[1] + (r() - 0.5) * 12, blown);
      b.state = 'lost'; b.found = 0; b.lit = 0; b.speed = 0; b.psi = r() * 6.28; b.g.visible = true; b.wp = 0; b.y = 0;
    });
    const p = pups.find((q) => q.state === 'idle') || pups.slice().sort((a, b) => a.homeAt - b.homeAt)[0];
    const ps = PUPS[(stormNo - 1) % PUPS.length];
    place(p, ps[0] + (r() - 0.5) * 3, ps[1] + (r() - 0.5) * 6, false);
    p.state = 'lost'; p.found = 0; p.g.visible = true; p.hop = 0; p.psi = r() * 6.28;
  }

  const tmp = new THREE.Vector3(); const h = { y: 0, sx: 0, sz: 0, jac: 1 };
  function beamOn(o, y) {
    // 光柱の軸からの角度（余裕をもって広めに判定）
    const bp = U.uBeamPos.value, bd = U.uBeamDir.value; if (U.uBeamOn.value < 0.5 || !api.active) return 0;
    tmp.set(o.x - bp.x + bd.x * W.uBeamBack.value, y - bp.y + bd.y * W.uBeamBack.value, o.z - bp.z + bd.z * W.uBeamBack.value);
    const c = tmp.dot(bd) / tmp.length(); const ang = Math.acos(Math.min(1, c)); const half = Math.acos(U.uBeamCos.value);
    return ang < half * 1.55 ? 1 : 0;
  }
  let lightN = 0;
  function setLight(x, y, z, w, cr, cg, cb) { if (lightN >= NLIGHT) return; W.uLights.value[lightN].set(x, y, z, w); W.uLightCol.value[lightN].set(cr, cg, cb); lightN++; }

  function updateBoat(b, dt, t) {
    if (b.state === 'idle') return;
    const st = stormAt(b.x, b.z);
    const lit = b.state !== 'home' ? beamOn(b, SY + 1.5) : 0; b.beam = lit;
    if (b.state === 'lost') {
      // 波にもまれて、ゆっくり円を描いて流される
      b.ph += dt * 0.16; b.inT = Math.max(0, b.inT - dt / 15); const e = b.inT * b.inT * (3 - 2 * b.inT);
      b.x = b.cx + Math.cos(b.ph) * 5 + b.ox * e; b.z = b.cz + Math.sin(b.ph * 0.8) * 5 + b.oz * e;
      b.psi += dt * (0.35 * Math.sin(t * 0.33 + b.id) + 0.12);
      if (lit) { b.found += dt; b.waveT = 2.5; }
      b.lit = Math.min(1, b.found / 1.1);
      if (b.found >= 1.1) { b.state = 'found'; b.wp = 0; b.waveT = 5; events.push({ type: 'found', o: b });
        const s = slots.find((q) => !q.used) || slots[0]; s.used = b; b.slot = s; }
    } else if (b.state === 'found') {
      b.lit = 1; if (lit) b.waveT = Math.max(b.waveT, 1.5);
      const tgt = b.wp === 0 ? { x: HARBOR.entrance[0], z: HARBOR.entrance[1] } : b.slot;
      const dx = tgt.x - b.x, dz = tgt.z - b.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz); const dd = angDiff(want, b.psi);
      b.psi += Math.max(-0.75 * dt, Math.min(0.75 * dt, dd));
      const vmax = (lit ? 9.5 : 3.4) * (b.wp === 1 ? Math.min(1, 0.25 + d / 22) : 1) * (1 - 0.5 * Math.min(1, Math.abs(dd)));
      b.speed += (vmax - b.speed) * Math.min(1, dt * (vmax > b.speed ? 0.9 : 0.45));
      b.x += Math.sin(b.psi) * b.speed * dt; b.z += Math.cos(b.psi) * b.speed * dt;
      // 岩をよける
      for (const k of ROCKS) { const rx = b.x - k.x, rz = b.z - k.z, rd = Math.hypot(rx, rz), lim = k.r + 6; if (rd < lim) { b.x += rx / rd * (lim - rd) * 0.2; b.z += rz / rd * (lim - rd) * 0.2; } }
      if (b.wp === 0 && d < 14) b.wp = 1;
      else if (b.wp === 1 && d < 1.6) { b.state = 'home'; b.homeAt = t; rescuedTotal++; b.waveT = 6; events.push({ type: 'home', o: b }); }
    } else if (b.state === 'home') {
      b.lit = 1; b.speed *= Math.exp(-dt * 2);
      b.x += (b.slot.x - b.x) * Math.min(1, dt * 0.8); b.z += (b.slot.z - b.z) * Math.min(1, dt * 0.8);
      b.psi += angDiff(b.slot.psi, b.psi) * Math.min(1, dt * 0.7);
    }
    b.waveT = Math.max(0, b.waveT - dt);
    // 浮き沈みと傾き
    const fx = Math.sin(b.psi), fz = Math.cos(b.psi), hl = BOAT_LEN * 0.36;
    const hb = seaHeight(b.x + fx * hl, b.z + fz * hl, t, st, h).y, hs = seaHeight(b.x - fx * hl, b.z - fz * hl, t, st, h).y;
    const hp = seaHeight(b.x + fz * 1.0, b.z - fx * 1.0, t, st, h).y, hq = seaHeight(b.x - fz * 1.0, b.z + fx * 1.0, t, st, h).y;
    const ty = (hb + hs + hp + hq) * 0.25, tp = -Math.atan2(hb - hs, hl * 2), tr = Math.atan2(hp - hq, 2.0) * 0.8;
    const k = Math.min(1, dt * 5);
    b.y += (ty - b.y) * k; b.pitch += (tp - b.pitch) * k; b.roll += (tr - b.roll) * k;
    const gd = gerstnerCPU(b.x, b.z, t, st);
    const drift = b.state === 'lost' ? 0.7 : 0.25;
    b.g.position.set(b.x + gd.x * drift, SY + b.y + 0.02, b.z + gd.z * drift);
    b.g.rotation.set(b.pitch, b.psi, b.roll + (b.state === 'lost' ? Math.sin(t * 1.3 + b.id) * 0.05 : 0));
    // 灯り: 迷子の間は弱くまたたくだけ
    const fl = b.state === 'lost' ? 0.30 + 0.035 * Math.max(0, Math.sin(t * 2.1 + b.id * 1.7) + Math.sin(t * 5.3 + b.id) * 0.6) + b.lit * 0.7 : 1.0;
    b.mat.uniforms.uLitFrac.value = fl;
    b.mat.uniforms.uEmitGain.value = b.state === 'lost' ? 2.0 + 6 * b.lit : 7.5;
    b.mat.uniforms.uFlutter.value = b.state === 'lost' ? 0.9 : (b.state === 'home' ? 0.12 : 0.3);
    // 船乗り: 見つけてもらうと灯台へ向いて手を振る
    const wv = b.waveT > 0 ? 1 : 0;
    const toL = Math.atan2(L.LENS.x - b.x, L.LENS.z - b.z) - b.psi;
    b.sailor.rotation.y += angDiff(wv ? toL : Math.sin(t * 0.5 + b.id) * 0.8, b.sailor.rotation.y) * Math.min(1, dt * 4);
    const a = wv ? 2.5 + 0.45 * Math.sin(t * 9 + b.id) : 0.25, a2 = wv ? 2.5 + 0.45 * Math.sin(t * 9 + b.id + 1.6) : 0.25;
    b.armL.rotation.z += (a - b.armL.rotation.z) * Math.min(1, dt * 8); b.armR.rotation.z += (-a2 - b.armR.rotation.z) * Math.min(1, dt * 8);
    b.sailor.position.y = 0.62 + (wv ? Math.abs(Math.sin(t * 7 + b.id)) * 0.10 : 0);
    // 光と航跡
    const lx = b.g.position.x + fx * 2.9, lz = b.g.position.z + fz * 2.9;
    setLight(lx, SY + b.y + 2.7, lz, b.state === 'lost' ? 0.10 + 0.9 * b.lit : 1.6, 1.0, 0.72, 0.36);
  }

  function updatePup(p, dt, t) {
    if (p.state === 'idle') return;
    const st = stormAt(p.x, p.z);
    const lit = p.state === 'lost' || p.state === 'found' ? beamOn(p, SY + 0.3) : 0; p.beam = lit;
    const m = p.g;
    if (p.state === 'lost') {
      p.ph += dt; p.psi += dt * 0.5 * Math.sin(t * 0.4 + p.id);
      if (lit) p.found += dt;
      p.lit = Math.min(1, p.found / 1.0);
      const hh = seaHeight(p.x, p.z, t, st, h).y; p.y = hh;
      m.position.set(p.x, SY + hh - 0.20, p.z); m.rotation.set(-0.30 + 0.12 * Math.sin(t * 1.7 + p.id) - 0.35 * p.lit, p.psi, 0.1 * Math.sin(t * 2.3));
      if (lit) { const to = Math.atan2(L.LENS.x - p.x, L.LENS.z - p.z); p.psi += angDiff(to, p.psi) * Math.min(1, dt * 3); }
      if (((t * 0.6 + p.id) % 1) < dt * 0.6) spray.burst(p.x, SY + hh, p.z, 2, 0.5); // ぱしゃぱしゃ
      if (p.found >= 1.0) { p.state = 'found'; events.push({ type: 'found', o: p }); }
    } else if (p.state === 'found') {
      const ex = rock0.x + (p.x - rock0.x) / Math.max(1, Math.hypot(p.x - rock0.x, p.z - rock0.z)) * (rock0.r + 0.5), ez = rock0.z + (p.z - rock0.z) / Math.max(1, Math.hypot(p.x - rock0.x, p.z - rock0.z)) * (rock0.r + 0.5);
      const dx = ex - p.x, dz = ez - p.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz); p.psi += Math.max(-2.2 * dt, Math.min(2.2 * dt, angDiff(want, p.psi)));
      const v = lit ? 5.2 : 2.4; p.x += Math.sin(p.psi) * v * dt; p.z += Math.cos(p.psi) * v * dt;
      p.ph += dt * (lit ? 5.5 : 3.6);
      const hh = seaHeight(p.x, p.z, t, st, h).y; const jump = Math.sin(p.ph);
      m.position.set(p.x, SY + hh - 0.25 + Math.max(-0.25, jump) * 0.75, p.z); m.rotation.set(-Math.cos(p.ph) * 0.55, p.psi, 0);
      if (jump < -0.2 && Math.sin(p.ph - dt * 5.5) >= -0.2) spray.burst(p.x, SY + hh, p.z, 3, 0.6);
      if (d < 1.5) { p.state = 'hop'; p.hop = 0; p.hx = p.x; p.hz = p.z; p.hy = SY + hh; }
    } else if (p.state === 'hop') {
      p.hop = Math.min(1, p.hop + dt / 1.1); const k = p.hop;
      m.position.set(p.hx + (p.sx - p.hx) * k, p.hy + (topY - p.hy) * k + Math.sin(k * Math.PI) * 1.6, p.hz + (p.sz - p.hz) * k);
      m.rotation.set(-Math.cos(k * Math.PI) * 0.7, p.psi + angDiff(p.spsi, p.psi) * k, 0);
      if (k >= 1) { p.state = 'home'; p.homeAt = t; p.x = p.sx; p.z = p.sz; p.psi = p.spsi; rescuedTotal++; events.push({ type: 'home', o: p }); }
    } else if (p.state === 'home') {
      const since = t - p.homeAt; const wig = Math.exp(-since * 0.5) * Math.sin(since * 12) * 0.25;
      m.position.set(p.sx, topY + 0.02 + Math.abs(wig) * 0.2, p.sz);
      m.rotation.set(-0.12 + 0.07 * Math.sin(t * 0.9 + p.id * 2) - Math.abs(wig) * 0.5, p.spsi + 0.15 * Math.sin(t * 0.37 + p.id), wig);
    }
  }

  const api = {
    active: false,
    group, boats, pups, slots, ROCKS, HDAMP, stormAt,
    get rescued() { return rescuedTotal; }, get stormNo() { return stormNo; }, get litFrac() { return litFrac; },
    startStorm,
    // まだ見つけていない迷子
    lostList() { return boats.filter((b) => b.state === 'lost').concat(pups.filter((p) => p.state === 'lost')); },
    // 帰り道の途中
    movingList() { return boats.filter((b) => b.state === 'found').concat(pups.filter((p) => p.state === 'found' || p.state === 'hop')); },
    pos(o, out) { return out.copy(o.g.position); },
    pollEvents() { const e = events.slice(); events.length = 0; return e; },
    update(dt, t) {
      lightN = 0;
      // 港の灯り: 助けた数だけ増えて戻らない
      const want = Math.min(1, 0.06 + 0.118 * rescuedTotal);
      litFrac += (want - litFrac) * Math.min(1, dt * 0.35);
      harborMat.uniforms.uLitFrac.value = litFrac;
      setLight(58, SY + 7, -150, 1.2 + litFrac * 7, 1.0, 0.74, 0.40);
      const bl = 0.55 + 0.45 * Math.sin(t * 2.2);
      setLight(HARBOR.pierB[0] + 1.2, SY + 6.3, HARBOR.pierB[1] + 0.2, 0.5 * bl, 0.35, 1.0, 0.55);
      // 近い順ではなく、迷子と帰り道の舟を優先して光を割り当てる
      const order = boats.slice().sort((a, b) => (a.state === 'home' ? 1 : 0) - (b.state === 'home' ? 1 : 0));
      for (const b of order) updateBoat(b, dt, t);
      for (const p of pups) updatePup(p, dt, t);
      for (let i = lightN; i < NLIGHT; i++) W.uLights.value[i].w = 0;
      // 航跡（静まりマップに細い跡を残す）
      let wi = 0;
      for (const b of boats) { if (b.state === 'found' && wi < 6) { calm.setWake(wi++, b.x - Math.sin(b.psi) * 3, b.z - Math.cos(b.psi) * 3, 3.2, 0.55 * Math.min(1, b.speed / 8)); } }
      for (const p of pups) { if (p.state === 'found' && wi < 7) calm.setWake(wi++, p.x, p.z, 2.0, 0.4); }
      for (; wi < 8; wi++) calm.setWake(wi, 0, 0, 1, 0);
      // 母アザラシ: いちばん新しい子のほうを見る
      const hp = pups.filter((p) => p.state === 'home' || p.state === 'hop').sort((a, b) => b.homeAt - a.homeAt)[0];
      const lookY = hp ? Math.atan2(hp.g.position.x - mom.position.x, hp.g.position.z - mom.position.z) : -0.5 + 0.5 * Math.sin(t * 0.21);
      mom.rotation.y += angDiff(lookY, mom.rotation.y) * Math.min(1, dt * 1.2);
      mom.rotation.x = -0.10 + 0.05 * Math.sin(t * 0.7);
      // 岩に波が当たってしぶきが上がる
      const m0 = 0.766, m1 = 0.643;
      for (const k of ROCKS) {
        const st = calm.stormAt(k.x, k.z); const hh = seaHeight(k.x - m0 * k.r, k.z - m1 * k.r, t, st, h).y;
        const high = hh > 1.1;
        if (high && !k.wasHigh && st > 0.3) spray.burst(k.x - m0 * k.r * 0.8, SY + hh, k.z - m1 * k.r * 0.8, 10 + ((k.r * 2) | 0), 1.2 + k.h * 0.12);
        k.wasHigh = high;
      }
    },
  };
  return api;
}
