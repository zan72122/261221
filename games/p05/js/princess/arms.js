// Arms and hands: geometry (left baked, right mirrored), skinning weights, and the two-bone IK poser.
import * as THREE from 'three';
import { octDecode } from './binload.js';
import { B, ARM, frameXY, solveArm } from './rig.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// one geometry holding both arms
export function makeArmGeometry(sec, meta) {
  const A = sec.attrs; const p0 = A.position.data, n0 = octDecode(A.normalOct.data), m0 = A.maskA.data, i0 = sec.index;
  const n = p0.length / 3;
  const pos = new Float32Array(n * 6), nrm = new Float32Array(n * 6), mA = new Uint8Array(n * 8), mB = new Uint8Array(n * 8);
  const si = new Uint16Array(n * 8), sw = new Float32Array(n * 8);
  const S = meta.shoulder, D = meta.dir, L1 = meta.upper, L2 = meta.fore;
  for (let v = 0; v < n; v++) {
    const x = p0[v * 3], y = p0[v * 3 + 1], z = p0[v * 3 + 2];
    pos.set([x, y, z], v * 3); pos.set([-x, y, z], (n + v) * 3);
    nrm.set([n0[v * 3], n0[v * 3 + 1], n0[v * 3 + 2]], v * 3); nrm.set([-n0[v * 3], n0[v * 3 + 1], n0[v * 3 + 2]], (n + v) * 3);
    for (let k = 0; k < 4; k++) { mA[v * 4 + k] = m0[v * 4 + k]; mA[(n + v) * 4 + k] = m0[v * 4 + k]; }
    const u = (x - S[0]) * D[0] + (y - S[1]) * D[1] + (z - S[2]) * D[2];
    let a, b, t;
    if (u < L1 + 0.035) { a = 0; b = 1; t = sstep(L1 - 0.03, L1 + 0.03, u); }
    else if (u < L1 + L2 - 0.022) { a = 1; b = 2; t = sstep(L1 + 0.04, L1 + L2 - 0.03, u); }
    else { a = 2; b = 3; t = sstep(L1 + L2 - 0.02, L1 + L2 + 0.012, u); }
    for (const [off, base] of [[0, B.uaL], [n, B.uaR]]) {
      const o = (off + v) * 4; si[o] = base + a; si[o + 1] = base + b; sw[o] = 1 - t; sw[o + 1] = t;
    }
  }
  const idx = new Uint32Array(i0.length * 2);
  idx.set(i0, 0);
  for (let t = 0; t < i0.length; t += 3) { idx[i0.length + t] = n + i0[t]; idx[i0.length + t + 1] = n + i0[t + 2]; idx[i0.length + t + 2] = n + i0[t + 1]; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('maskA', new THREE.BufferAttribute(mA, 4, true));
  g.setAttribute('maskB', new THREE.BufferAttribute(mB, 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// IK poser for both arms.  Everything in body space.
export function makeArmPoser(rig, meta) {
  const L1 = meta.upper, L2 = meta.fore;
  // palm centre in the hand bone's local frame (x along the fingers, y dorsal)
  const palmL = new V3().fromArray(meta.palm).applyMatrix4(rig.bind[B.haL].clone().invert());
  const mk = (side) => ({
    side, ua: side > 0 ? B.uaL : B.uaR,
    sh: rig.bindPos[side > 0 ? B.uaL : B.uaR].clone(),
    w: 0, tgt: new V3(), raw: new V3(), has: false, gw: 0, gpos: new V3(), gn: new V3(0, 0, -1), gf: new V3(), gHasF: false,                     // reach weight / smoothed target (body space)
    W: new V3(), E: new V3(), qHand: new Q4(), palm: new V3(), inited: false,
  });
  const arms = [mk(1), mk(-1)];
  const S = new V3(), T = new V3(), Tr = new V3(), a = new V3(), n = new V3(), f = new V3(), nr = new V3(), fr = new V3(), pole = new V3(), tmp = new V3(), tmp2 = new V3(), ax = new V3();
  const d = new V3(), p = new V3(), yU = new V3(), yH = new V3(), zH = new V3(), mid = new V3();
  const qR = new Q4(), qT = new Q4(), qD = new Q4(), mB = new M4();
  const up = new V3(0, 1, 0), down = new V3(0, -1, 0);
  const chestBindInv = rig.bind[B.chest].clone().invert(), mChest = new M4();

  function handFrame(nIn, aDir, out) {      // palm-facing direction nIn, arm direction aDir -> quaternion (x fingers, y dorsal)
    f.copy(aDir).addScaledVector(nIn, -aDir.dot(nIn));
    if (f.lengthSq() < 1e-4) f.copy(up).addScaledVector(nIn, -nIn.y);
    f.normalize(); n.copy(nIn);
    // limit the wrist bend to ~50 degrees from the forearm
    const c = clamp(f.dot(aDir), -1, 1), ang = Math.acos(c), lim = 0.87;
    if (ang > lim) { ax.crossVectors(f, aDir).normalize(); qD.setFromAxisAngle(ax, ang - lim); f.applyQuaternion(qD); n.applyQuaternion(qD); }
    yH.copy(n).multiplyScalar(-1); zH.crossVectors(f, yH);
    mB.makeBasis(f, yH, zH); out.setFromRotationMatrix(mB);
    return out;
  }

  // dt, breathing phase 0..1, time; reachTargets: body-space V3 or null per arm
  function update(dt, t, br, sway) {
    mChest.multiplyMatrices(rig.cur[B.chest], chestBindInv);
    for (const A of arms) {
      const sd = A.side;
      S.copy(A.sh).applyMatrix4(mChest);
      // ---- rest pose: arm relaxed by the side, a little forward, hand turned towards the skirt
      Tr.set(sd * (0.100 + 0.004 * Math.sin(t * 0.9 + sd)), -0.395 + 0.004 * br, 0.125 + 0.006 * Math.sin(t * 0.7 + sd * 2) + sway * 0.02).applyMatrix3(tmpM3.setFromMatrix4(mChest)).add(S);
      a.subVectors(Tr, S).normalize();
      nr.set(-sd * 0.86, -0.1, -0.5).normalize();
      handFrame(nr, tmp.set(sd * 0.10, -1, 0.22).normalize(), qR);
      // ---- gesture (reactions): blends over the rest pose
      if (A.gw > 0.001 && !A.has) {
        const gk = A.gw * A.gw * (3 - 2 * A.gw);
        tmp2.copy(A.gpos).applyMatrix4(mChest);
        a.subVectors(tmp2, S).normalize();
        nr.copy(A.gn).applyMatrix3(tmpM3).normalize();
        if (A.gHasF) a.copy(A.gf).applyMatrix3(tmpM3).normalize();
        handFrame(nr, a, qT);
        tmp.copy(palmL).applyQuaternion(qT); tmp2.sub(tmp);
        Tr.lerp(tmp2, gk); qR.slerp(qT, gk);
      }
      // ---- reach pose
      A.w += ((A.has ? 1 : 0) - A.w) * (1 - Math.exp(-(A.has ? 5.5 : 4.0) * dt));
      if (A.has) A.tgt.lerp(A.raw, 1 - Math.exp(-14 * dt));
      if (A.w > 0.002) {
        a.subVectors(A.tgt, S); const dist = a.length(); a.multiplyScalar(1 / Math.max(dist, 1e-5));
        const k = clamp((S.y - A.tgt.y) / 0.35, 0, 0.9) * (dist < 0.62 ? 1 : 0.35);
        tmp.copy(a).lerp(down, k).normalize();
        handFrame(tmp, a, qT);
        // wrist so that the palm centre lands on the target
        tmp2.copy(palmL).applyQuaternion(qT);
        T.copy(A.tgt).sub(tmp2);
      } else { T.copy(Tr); qT.copy(qR); }
      const w = A.w * A.w * (3 - 2 * A.w);
      T.lerpVectors(Tr, T, w); A.qHand.copy(qR).slerp(qT, w);
      if (!A.inited) { A.W.copy(T); A.inited = true; }
      A.W.copy(T);
      // ---- solve
      pole.set(sd * 0.55, -1, -0.9).applyMatrix3(tmpM3);
      solveArm(S, A.W, pole, L1, L2, A.E);
      d.subVectors(A.W, S).normalize(); p.subVectors(A.E, S).addScaledVector(d, -tmp.subVectors(A.E, S).dot(d));
      if (p.lengthSq() < 1e-8) p.copy(pole).addScaledVector(d, -pole.dot(d));
      p.normalize();
      yU.crossVectors(d, p).multiplyScalar(sd);                        // bend axis = dorsal/lateral axis of the upper arm
      const c = rig.cur, b0 = A.ua;
      frameXY(c[b0], S, tmp.subVectors(A.E, S), yU);
      tmp.subVectors(A.W, A.E);
      frameXY(c[b0 + 1], A.E, tmp, yU);
      // forearm twist follows the hand
      yH.set(0, 1, 0).applyQuaternion(A.qHand);
      mid.copy(A.E).addScaledVector(tmp, 0.5);
      tmp2.copy(yU).lerp(yH, 0.6); if (tmp2.lengthSq() < 1e-4) tmp2.copy(yU);
      frameXY(c[b0 + 2], mid, tmp, tmp2);
      c[b0 + 3].compose(A.W, A.qHand, one);
      A.palm.copy(palmL).applyMatrix4(c[b0 + 3]);
    }
  }
  const tmpM3 = new THREE.Matrix3(), one = new V3(1, 1, 1);
  return {
    arms, update,
    // target in body space or null; picks the nearer arm (with hysteresis) and releases the other
    reach(tb) {
      if (!tb) { arms[0].has = arms[1].has = false; return -1; }
      let pick = tb.x >= 0 ? 0 : 1;
      const cur = arms[0].has ? 0 : arms[1].has ? 1 : -1;
      if (cur >= 0 && Math.abs(tb.x) < 0.12) pick = cur;
      if (!arms[pick].has && arms[pick].w < 0.05) arms[pick].tgt.copy(tb);
      arms[pick].has = true; arms[pick].raw.copy(tb); arms[1 - pick].has = false;
      return pick;
    },
    gesture(i, pos, n, w, f) { const A = arms[i]; A.gw = w; if (w > 0) { A.gpos.copy(pos); A.gn.copy(n); A.gHasF = !!f; if (f) A.gf.copy(f); } },
    active() { return arms[0].w >= arms[1].w ? (arms[0].w > 0.01 ? 0 : -1) : 1; },
  };
}
