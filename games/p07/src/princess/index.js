// 姫モジュール: createPrincess({ THREE, U, L }) → { group, worldHair, coil, update(dt, t, s), headPos(out), hairEnd(outPos, outDir), HAIR, hairMaterial }
//   s（すべて省略可）: camPos: Vector3（視線の先にするカメラ位置）, lookCam 0..1, lookTarget: Vector3|null, joy, wave, charge, awe 0..1
//   worldHair / coil は空の Group（床〜台座〜レンズ芯の髪は世界側が hairEnd() の先へつなぐ）
import * as THREE from '../../lib/three.module.js';
import { loadBin } from './binload.js';
import { makeFaceUniforms } from './skin.js';
import { buildHead, updateEyeUniforms } from './head.js';
import { buildHeadHair, buildRope, hairMaterial, HAIR, HAIR_U, GLSL_HAIR } from './hair.js';
import { makeBodyUniforms, makeClothMaterial, COL } from './cloth.js';
import { buildBody } from './body.js';
import { FD } from './facedef.js';

export { HAIR, HAIR_U, GLSL_HAIR, hairMaterial };

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export async function createPrincess({ U, L }) {
  const base = new URL('../../assets/', import.meta.url);
  const [headBin, bodyBin, hairBin] = await Promise.all(['princess_head.bin', 'princess_body.bin', 'princess_hair.bin'].map((f) => loadBin(new URL(f, base))));
  const faceU = makeFaceUniforms();
  const bodyU = makeBodyUniforms(); bodyU.uHeadCenter = faceU.uHeadCenter;

  const group = new THREE.Group();
  group.position.copy(L.PRINCESS); group.rotation.y = L.PRINCESS_YAW;
  const upper = new THREE.Group(); group.add(upper);                 // 上半身（ひねる）
  const headSpace = new THREE.Group(); headSpace.position.set(0, FD.HEAD_Y, FD.HEAD_Z); upper.add(headSpace);

  const head = buildHead(headBin, faceU);
  headSpace.add(head.skin, head.brows, head.lashes, head.headJoint);
  head.headJoint.scale.setScalar(FD.headScale);
  const hair = buildHeadHair(hairBin, faceU);
  headSpace.add(hair.cap, hair.locks, hair.fly);
  const rope = buildRope({ g0: 0.05, g1: 0.12 });
  headSpace.add(rope.mesh);
  const body = buildBody(bodyBin, hairBin, faceU, bodyU);
  headSpace.add(...body.upper); group.add(...body.lower); head.headRigid.add(...body.headRigid);
  // 束ねた所のリボン（金の輪と結び目）
  const tie = new THREE.Group();
  {
    const m = makeClothMaterial(bodyU, { colA: COL.roseDeep, rough: 0.35, spec: 0.3 });
    const mk = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set(c, i * 4); g.setAttribute('aC', new THREE.BufferAttribute(a, 4)); return new THREE.Mesh(g, m); };
    const r1 = mk(new THREE.TorusGeometry(0.0285, 0.0062, 8, 28), [0, 0, 0, 1]); r1.scale.set(1, 1, 1.9);
    const r2 = mk(new THREE.TorusGeometry(0.0300, 0.0026, 6, 28), [0, 1, 0, 1]); r2.position.z = 0.012;
    const r3 = mk(new THREE.TorusGeometry(0.0300, 0.0026, 6, 28), [0, 1, 0, 1]); r3.position.z = -0.012;
    tie.add(r1, r2, r3); tie.traverse((o) => { o.frustumCulled = false; });
    headSpace.add(tie);
  }
  const worldHair = new THREE.Group(); const coil = new THREE.Group(); worldHair.add(coil);

  // ---- 房の節（頭ローカル）
  const RN = hairBin.rope, NN = RN.length / 4;
  const rest = [], nodes = [];
  for (let i = 0; i < NN; i++) { rest.push([RN[i * 4], RN[i * 4 + 1], RN[i * 4 + 2], RN[i * 4 + 3]]); nodes.push([RN[i * 4], RN[i * 4 + 1], RN[i * 4 + 2], RN[i * 4 + 3]]); }
  const chargeTo = [null, null, null, [0.058, -0.258, 0.094], [0.030, -0.330, 0.130], [0.030, -0.410, 0.138], [0.042, -0.490, 0.150], [0.052, -0.560, 0.175], [0.058, -0.630, 0.200]];
  const headW = [1, 0.35, 0.08];
  const swayOff = nodes.map(() => new THREE.Vector3());
  function ropeAt(f, pos, tan) {
    const m = NN - 1, k = clamp(Math.floor(f), 0, m - 1), u = f - k;
    const p0 = nodes[Math.max(k - 1, 0)], p1 = nodes[k], p2 = nodes[k + 1], p3 = nodes[Math.min(k + 2, m)];
    const u2 = u * u, u3 = u2 * u;
    const b0 = -0.5 * u3 + u2 - 0.5 * u, b1 = 1.5 * u3 - 2.5 * u2 + 1, b2 = -1.5 * u3 + 2 * u2 + 0.5 * u, b3 = 0.5 * u3 - 0.5 * u2;
    const d0 = -1.5 * u2 + 2 * u - 0.5, d1 = 4.5 * u2 - 5 * u, d2 = -4.5 * u2 + 4 * u + 0.5, d3 = 1.5 * u2 - u;
    pos.set(p0[0] * b0 + p1[0] * b1 + p2[0] * b2 + p3[0] * b3, p0[1] * b0 + p1[1] * b1 + p2[1] * b2 + p3[1] * b3, p0[2] * b0 + p1[2] * b1 + p2[2] * b2 + p3[2] * b3);
    if (tan) tan.set(p0[0] * d0 + p1[0] * d1 + p2[0] * d2 + p3[0] * d3, p0[1] * d0 + p1[1] * d1 + p2[1] * d2 + p3[1] * d3, p0[2] * d0 + p1[2] * d1 + p2[2] * d2 + p3[2] * d3).normalize();
  }
  const ropeR = (f) => { const k = clamp(Math.floor(f), 0, NN - 2), u = f - k; return nodes[k][3] + (nodes[k + 1][3] - nodes[k][3]) * u; };

  // ---- 状態
  const S = {
    yawB: 0, yawH1: 0, yawH: 0, pitH1: 0, pitH: 0, rollH: 0, eye: [{ y: 0, p: 0 }, { y: 0, p: 0 }],
    wLT: 0, lt: new THREE.Vector3(), side: 1, waveSide: -1, waveW: 0,
    nextBlink: 1.2, blinkT: -1, dbl: false, sacT: 0, sac: new THREE.Vector3(), lastYawG: 0,
    lag: new THREE.Vector3(), prevHead: new THREE.Vector3(), hasPrev: false, joyT: 0,
  };
  const gz = new THREE.Vector3(), idleP = new THREE.Vector3(), v = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ');
  const pivot = new THREE.Vector3(...FD.headPivot), aim = new THREE.Vector3(), wl = new THREE.Vector3(), tp = new THREE.Vector3(), tt = new THREE.Vector3();
  const bodySt = { dt: 0, t: 0, charge: 0, awe: 0, wave: 0, waveSide: -1, aim, ropeAt, ropeR };
  const ZAX = new THREE.Vector3(0, 0, 1);
  let rnd = 1234567; const rand = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296; };

  function update(dt, t, s = {}) {
    dt = clamp(dt || 0.016, 0.0005, 0.05);
    const camPos = s.camPos || null, lookCam = camPos ? clamp(s.lookCam ?? 0, 0, 1) : 0;
    const joy = clamp(s.joy ?? 0, 0, 1), wave = clamp(s.wave ?? 0, 0, 1), charge = clamp(s.charge ?? 0, 0, 1), awe = clamp(s.awe ?? 0, 0, 1);
    const still = !!s.still;
    const breath = still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.55);
    group.updateMatrixWorld(true);

    // ---- 視線の先（世界座標）
    idleP.set(0.10 + (still ? 0 : 0.5 * Math.sin(t * 0.23) + 0.25 * Math.sin(t * 0.61 + 1.0)), FD.HEAD_Y - 0.03 + (still ? 0 : 0.12 * Math.sin(t * 0.31 + 2.0)), 3.0);
    group.localToWorld(idleP);
    gz.copy(idleP); if (camPos) gz.lerp(camPos, lookCam);
    if (s.lookTarget) S.lt.copy(s.lookTarget);
    S.wLT += ((s.lookTarget ? 1 : 0) - S.wLT) * (1 - Math.exp(-dt / 0.12));
    if (S.wLT > 0.002) gz.lerp(S.lt, S.wLT);
    if (awe > 0.002) { v.set(0.6, FD.HEAD_Y + 7.0, 6.0); group.localToWorld(v); gz.lerp(v, awe); }
    // 姫ローカルでの向き
    v.copy(gz); group.worldToLocal(v); v.y -= FD.HEAD_Y; v.z -= FD.HEAD_Z;
    let yawG = Math.atan2(v.x, v.z); const pitG = Math.atan2(v.y, Math.hypot(v.x, v.z));
    if (Math.abs(yawG) > 2.5) yawG = S.side * Math.abs(yawG); else if (Math.abs(yawG) > 0.3) S.side = Math.sign(yawG);
    if (Math.abs(yawG - S.lastYawG) > 0.6 && S.blinkT < 0 && !still) { S.blinkT = 0; S.dbl = false; }
    S.lastYawG = yawG;
    const yawBt = Math.sign(yawG) * sstep(0.30, 1.9, Math.abs(yawG)) * 0.52;
    const yawHt = clamp((yawG - yawBt) * 0.80, -1.32, 1.32);
    const pitHt = clamp(pitG * 0.62, -0.42, 0.62);
    S.yawB += (yawBt - S.yawB) * (1 - Math.exp(-dt / 0.42));
    const kh = 1 - Math.exp(-dt / 0.11);
    S.yawH1 += (yawHt - S.yawH1) * kh; S.yawH += (S.yawH1 - S.yawH) * kh;
    S.pitH1 += (pitHt - S.pitH1) * kh; S.pitH += (S.pitH1 - S.pitH) * kh;
    S.joyT += dt * (1 + joy * 2);
    const rollT = (still ? 0 : 0.022 * Math.sin(t * 0.31 + 2.0)) + 0.035 * lookCam * (1 - S.wLT) + 0.05 * joy * Math.sin(S.joyT * 1.7) - 0.03 * charge;
    S.rollH += (rollT - S.rollH) * (1 - Math.exp(-dt / 0.3));
    const idY = still ? 0 : 0.030 * Math.sin(t * 0.41) + 0.016 * Math.sin(t * 0.97 + 1.3), idP = still ? 0 : 0.016 * Math.sin(t * 0.63 + 0.7) + (breath - 0.5) * 0.010;
    eu.set(-(S.pitH + idP), S.yawH + idY, S.rollH, 'YXZ'); q.setFromEuler(eu);
    faceU.uHeadQ.value.set(q.x, q.y, q.z, q.w);
    head.headJoint.quaternion.copy(q);
    upper.rotation.y = S.yawB; bodyU.uTwist.value = S.yawB;
    upper.position.y = (breath - 0.5) * 0.0022 + joy * 0.006 * Math.abs(Math.sin(S.joyT * 3.2));
    upper.rotation.z = still ? 0 : 0.006 * Math.sin(t * 0.47);
    bodyU.uBreath.value = breath;
    group.updateMatrixWorld(true);
    faceU.uHeadCenter.value.set(0, 0.02, 0).applyMatrix4(head.headRigid.matrixWorld);

    // ---- 目（細かな動き・寄り目）
    S.sacT -= dt;
    if (S.sacT <= 0 && !still) { S.sacT = 0.35 + rand() * 1.6; const big = rand() < 0.12 ? 3.0 : 1.0; S.sac.set((rand() - 0.5) * 0.035 * big, (rand() - 0.5) * 0.022 * big, 0); }
    const dist = v.copy(gz).sub(faceU.uHeadCenter.value).length();
    let eyePit = 0;
    for (let i = 0; i < 2; i++) {
      const e = head.eyes[i], st = S.eye[i];
      v.copy(gz); e.sock.worldToLocal(v);
      const ey = clamp(Math.atan2(v.x, v.z) + S.sac.x * Math.min(dist, 3) / Math.max(dist, 0.3) * 1.0, -0.62, 0.62);
      const ep = clamp(Math.atan2(v.y, Math.hypot(v.x, v.z)) + S.sac.y, -0.40, 0.36);
      const ke = 1 - Math.exp(-dt / 0.035);
      st.y += (ey - st.y) * ke; st.p += (ep - st.p) * ke;
      e.ball.rotation.set(-st.p, st.y, 0, 'YXZ');
      eyePit += st.p * 0.5;
    }
    updateEyeUniforms(head.eyes);
    const pup = 0.475 - 0.05 * clamp(U.uLensGlow.value, 0, 1) + 0.03 * awe + 0.015 * charge;
    head.eyes[0].mat.uniforms.uPupil.value = pup; head.eyes[1].mat.uniforms.uPupil.value = pup;

    // ---- 瞬き（ときどき二度）
    let blink = 0;
    if (S.blinkT < 0) { S.nextBlink -= dt; if (S.nextBlink <= 0 && !still) { S.blinkT = 0; S.dbl = rand() < 0.24; } }
    else {
      S.blinkT += dt;
      const total = S.dbl ? 0.52 : 0.25, x = S.dbl ? S.blinkT % 0.27 : S.blinkT;
      const c = x < 0.065 ? x / 0.065 : x < 0.095 ? 1 : Math.max(0, 1 - (x - 0.095) / 0.14);
      blink = c * c * (3 - 2 * c);
      if (S.blinkT > total) { S.blinkT = -1; S.nextBlink = 2.0 + rand() * 3.8; }
    }
    // ---- 表情
    const lidRest = clamp(0.090 - eyePit * 0.38 - awe * 0.15 - charge * 0.05 - joy * 0.015, -0.2, 0.26);
    const lid = clamp(lidRest + blink * (1 - lidRest), -0.22, 1);
    const smile = clamp(0.30 + 0.22 * lookCam * (1 - S.wLT * 0.5) + 0.48 * joy + 0.30 * awe + 0.12 * charge, 0, 1.05);
    faceU.uFace.value.set(lid, lid, smile, clamp(0.08 + 0.30 * joy + 0.10 * lookCam + 0.08 * awe, 0, 1));
    faceU.uFace2.value.set(clamp(0.80 * awe + 0.40 * charge + 0.12 * joy - 0.10 * blink, -0.2, 1), clamp(0.50 * charge * (1 - awe) + 0.10 * awe, 0, 1), 0, breath);

    // ---- 風（姫ローカル）と髪の遅れ
    const wv = U.uWind.value, wlen = Math.hypot(wv.x, wv.y, wv.z) || 1, gust = U.uGust.value;
    const cy = Math.cos(group.rotation.y), sy = Math.sin(group.rotation.y);
    wl.set((wv.x * cy - wv.z * sy) / wlen, 0, (wv.x * sy + wv.z * cy) / wlen);
    bodyU.uPWind.value.set(wl.x, 0, wl.z, clamp(wlen / 6.0, 0, 1.3) * (0.75 + 0.25 * gust));
    v.copy(faceU.uHeadCenter.value);
    if (S.hasPrev) { v2.copy(v).sub(S.prevHead).multiplyScalar(-0.055 / dt).clampLength(0, 0.035); S.lag.lerp(v2, 1 - Math.exp(-dt / 0.22)); }
    S.prevHead.copy(v); S.hasPrev = true;
    HAIR_U.uHairLag.value.copy(S.lag);
    HAIR_U.uHairPhase.value += dt * (0.085 + 0.42 * U.uCharge.value + 0.20 * U.uLit.value);

    // ---- 房の節
    const cw = charge * (1 - awe);
    const ws = bodyU.uPWind.value.w;
    for (let i = 0; i < NN; i++) {
      const r = rest[i], n = nodes[i];
      tp.set(r[0], r[1], r[2]);
      if (i < 3) { v.copy(tp).sub(pivot).multiplyScalar(FD.headScale).applyQuaternion(q).add(pivot); tp.lerp(v, headW[i]); }
      if (chargeTo[i]) { const c = chargeTo[i]; tp.x += (c[0] - tp.x) * cw; tp.y += (c[1] - tp.y) * cw; tp.z += (c[2] - tp.z) * cw; }
      // 手より下は風で少しゆれる（頭の動きにも遅れる）
      const free = clamp((i - (6.4 - 2.4 * cw - 1.5 * awe)) / 2.2, 0, 1);
      if (free > 0 && !still) {
        const a = (0.010 + 0.022 * gust) * ws * free;
        tt.set(wl.x * a * (0.6 + 0.4 * Math.sin(t * 2.3 + i * 1.1)), 0, wl.z * a * (0.6 + 0.4 * Math.sin(t * 2.3 + i * 1.1)) + 0.004 * free * Math.sin(t * 3.1 + i));
        swayOff[i].lerp(tt, 1 - Math.exp(-dt / 0.15));
        tp.add(swayOff[i]);
      }
      n[0] = tp.x; n[1] = tp.y; n[2] = tp.z;
    }
    // ---- 腕・手・袖
    // 振る腕は、振りはじめに見ている側で決める（入力の wave は段差で来るので中でならす）
    if (S.waveW < 0.12) S.waveSide = yawG > 0.2 ? 1 : -1;
    S.waveW += (wave - S.waveW) * (1 - Math.exp(-dt / 0.16));
    aim.set(Math.sin(clamp(yawG - S.yawB, -1.5, 1.5)), 0, Math.cos(clamp(yawG - S.yawB, -1.5, 1.5)));
    if (!s.lookTarget) aim.set(0, 0, 1);
    bodySt.dt = dt; bodySt.t = t; bodySt.charge = cw; bodySt.awe = awe; bodySt.wave = S.waveW; bodySt.waveSide = S.waveSide;
    body.update(bodySt);
    rope.update(nodes);
    ropeAt(0.32, tie.position, v); tie.quaternion.setFromUnitVectors(ZAX, v); tie.scale.setScalar(ropeR(0.32) / 0.0285 * 1.03);
    group.updateMatrixWorld(true);
  }
  const vertexCount = { head: head.vertexCount, hair: hair.vertexCount + rope.vertexCount, body: body.vertexCount };
  return {
    group, worldHair, coil, update, HAIR, hairMaterial, vertexCount, faceU, head,
    // 頭の中心（目の高さあたり）の世界座標
    headPos(out) { return out.set(0, -0.005, 0.03).applyMatrix4(head.headRigid.matrixWorld); },
    // 肩から垂れる房の終端（世界座標）と、そこでの進行方向。終端の半径は約 0.035 m
    hairEnd(outPos, outDir) {
      outPos.copy(rope.endPos).applyMatrix4(headSpace.matrixWorld);
      if (outDir) outDir.copy(rope.endDir).transformDirection(headSpace.matrixWorld);
      return outPos;
    },
    hairEndRadius: rest[NN - 1][3],
  };
}
