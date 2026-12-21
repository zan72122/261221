// Skeleton of the princess.  All bones are flat children of the root group; their matrices are written
// directly in body space every frame (own FK / IK), so skinning never depends on scene-graph order.
import * as THREE from 'three';

export const ARM = { upper: 0.243, fore: 0.222, abduct: 15 * Math.PI / 180 };
export const B = {};
const NAMES = ['hips', 'spine', 'chest', 'neck1', 'neck2', 'head',
  'uaL', 'faL', 'ftL', 'haL', 'uaR', 'faR', 'ftR', 'haR',
  'hb0', 'hb1', 'hb2', 'hb3', 'hb4', 'hb5',
  'hfL0', 'hfL1', 'hfL2', 'hfR0', 'hfR1', 'hfR2'];
NAMES.forEach((n, i) => { B[n] = i; });

// right-handed frame from an X direction and a Y hint
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
export function frameXY(m, pos, xDir, yHint) {
  _x.copy(xDir).normalize();
  _z.crossVectors(_x, yHint);
  if (_z.lengthSq() < 1e-10) _z.crossVectors(_x, new THREE.Vector3(0, 0, 1));
  _z.normalize();
  _y.crossVectors(_z, _x);
  m.makeBasis(_x, _y, _z); m.setPosition(pos);
  return m;
}

export function makeRig() {
  const n = NAMES.length;
  const bindPos = new Array(n);
  const P = (name, x, y, z) => { bindPos[B[name]] = new THREE.Vector3(x, y, z); };
  P('hips', 0, 0.90, 0); P('spine', 0, 1.02, -0.005); P('chest', 0, 1.16, -0.008);
  P('neck1', 0, 1.288, -0.017); P('neck2', 0, 1.326, -0.011); P('head', 0, 1.365, -0.005);
  const a = ARM.abduct;
  const shL = new THREE.Vector3(0.140, 1.262, -0.010);
  const dirL = new THREE.Vector3(Math.sin(a), -Math.cos(a), 0);
  const elL = shL.clone().addScaledVector(dirL, ARM.upper), wrL = elL.clone().addScaledVector(dirL, ARM.fore);
  const midL = elL.clone().addScaledVector(dirL, ARM.fore * 0.5);
  P('uaL', shL.x, shL.y, shL.z); P('faL', elL.x, elL.y, elL.z); P('ftL', midL.x, midL.y, midL.z); P('haL', wrL.x, wrL.y, wrL.z);
  P('uaR', -shL.x, shL.y, shL.z); P('faR', -elL.x, elL.y, elL.z); P('ftR', -midL.x, midL.y, midL.z); P('haR', -wrL.x, wrL.y, wrL.z);
  // hair chains (rest positions).  back: nape downwards; front: temples downwards
  const hbY = [1.325, 1.215, 1.095, 0.965, 0.835, 0.705];
  hbY.forEach((y, i) => P('hb' + i, 0, y, -0.085 - 0.012 * Math.min(i, 2)));
  const hfY = [1.395, 1.300, 1.205];
  hfY.forEach((y, i) => { P('hfL' + i, 0.078 - 0.004 * i, y, 0.045 + 0.012 * i); P('hfR' + i, -0.078 + 0.004 * i, y, 0.045 + 0.012 * i); });

  const bind = [], cur = [], bones = [], inv = [];
  const yL = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);     // dorsal direction of the left hand at bind
  const dirR = new THREE.Vector3(-dirL.x, dirL.y, 0), yR = new THREE.Vector3(-yL.x, yL.y, 0);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Matrix4();
    const nm = NAMES[i];
    if (/^(ua|fa|ft|ha)L$/.test(nm)) frameXY(m, bindPos[i], dirL, yL);
    else if (/^(ua|fa|ft|ha)R$/.test(nm)) frameXY(m, bindPos[i], dirR, yR);
    else m.makeTranslation(bindPos[i].x, bindPos[i].y, bindPos[i].z);
    bind.push(m); cur.push(m.clone()); inv.push(m.clone().invert());
    const b = new THREE.Bone(); b.name = nm; b.matrixAutoUpdate = false; b.matrix.copy(m); bones.push(b);
  }
  const skeleton = new THREE.Skeleton(bones, inv);
  return {
    names: NAMES, bindPos, bind, cur, bones, skeleton, dirL, dirR, yL, yR,
    apply() { for (let i = 0; i < n; i++) { bones[i].matrix.copy(cur[i]); bones[i].matrixWorldNeedsUpdate = true; } },
  };
}

// skin attributes for the neck/torso from the baked neck parameter (0 chest .. 1 head) and height
export function torsoSkin(position, neckParam) {
  const n = position.length / 3;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const set = (v, a, b, t) => { si[v * 4] = a; si[v * 4 + 1] = b; sw[v * 4] = 1 - t; sw[v * 4 + 1] = t; };
  for (let v = 0; v < n; v++) {
    const y = position[v * 3 + 1];
    const k = neckParam ? neckParam[v] : 0;
    if (k > 0.001) {
      const f = k * 3;
      if (f < 1) set(v, B.chest, B.neck1, f); else if (f < 2) set(v, B.neck1, B.neck2, f - 1); else set(v, B.neck2, B.head, f - 2);
    } else if (y > 1.09) set(v, B.spine, B.chest, Math.min(1, (y - 1.09) / 0.09));
    else set(v, B.hips, B.spine, Math.min(1, Math.max(0, (y - 0.96) / 0.10)));
  }
  return { si, sw };
}

// two-bone IK. S shoulder, T wrist target, pole direction hint. Returns elbow position in `outE`,
// and clamps T (in place) to the reachable range.
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
export function solveArm(S, T, pole, L1, L2, outE) {
  _d.subVectors(T, S);
  let dist = _d.length();
  const maxD = (L1 + L2) * 0.985, minD = Math.abs(L1 - L2) + 0.03;
  if (dist > maxD) { _d.multiplyScalar(maxD / dist); T.addVectors(S, _d); dist = maxD; }
  if (dist < minD) { _d.multiplyScalar(minD / Math.max(dist, 1e-5)); T.addVectors(S, _d); dist = minD; }
  _d.multiplyScalar(1 / dist);
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0).addScaledVector(_d, _d.y);
  _p.normalize();
  outE.copy(S).addScaledVector(_d, a).addScaledVector(_p, h);
  void _n;
  return outE;
}
