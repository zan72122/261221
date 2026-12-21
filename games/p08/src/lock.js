// 長い髪: 背中から床へ流れる束（動かない部分）と、指についてくる魔法の毛束（動く部分）
import { THREE } from './gl.js';
import { hairMaterial, lockInto, resample, geoFrom, newArr } from './hair.js';
import { rng, lerp, smooth, clamp } from './util.js';
import { BODY } from './body.js';

// 背中 → 椅子の上 → スカートの横 → 床へ。頭の座標
const FY = -BODY.HY + 0.022;
export const RIVER = [
  [0.0, -0.050, -0.092], [0.0, -0.20, -0.122], [0.005, -0.40, -0.132], [0.03, -0.56, -0.150], [0.13, -0.625, -0.165],
  [0.27, -0.640, -0.115], [0.375, -0.77, -0.065], [0.475, -0.92, -0.020], [0.605, FY + 0.012, 0.070], [0.670, FY, 0.270], [0.640, FY, 0.500],
];

export function buildRiver(FU) {
  const R = rng(4411), arr = newArr();
  const NJ = 11;
  for (let j = 0; j < NJ; j++) {
    const f = (j / (NJ - 1)) * 2 - 1, lay = j % 2;
    const pts = [], nrm = [];
    RIVER.forEach((p, i) => {
      const t = i / (RIVER.length - 1);
      // 流れに直角な向き（おおよそ）へ並べる
      const a = RIVER[Math.max(0, i - 1)], b = RIVER[Math.min(RIVER.length - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      // 面の法線: 背中では後ろ向き、床では上向き
      const onFloor = smooth(0.62, 0.80, t);
      let nx = lerp(0.0, 0.0, onFloor), ny = lerp(0.15, 1.0, onFloor), nz = lerp(-1.0, 0.0, onFloor);
      if (t > 0.35 && t < 0.72) { nx += 0.8 * Math.sin(Math.PI * (t - 0.35) / 0.37); }
      const d = nx * tx + ny * ty + nz * tz; nx -= tx * d; ny -= ty * d; nz -= tz * d; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const spread = lerp(0.040, 0.075, smooth(0.0, 0.25, t)) * (1 + 0.5 * onFloor) * (1 - 0.35 * smooth(0.88, 1.0, t));
      const wav = 0.012 * Math.sin(t * 9 + j * 1.7) * smooth(0.1, 0.4, t);
      const off = f * spread + wav, up = (lay ? 0.010 : 0.0) + 0.006 * Math.sin(j * 2.1 + t * 7);
      pts.push([p[0] + bx * off + nx * up, p[1] + by * off + ny * up, p[2] + bz * off + nz * up]); nrm.push([nx, ny, nz]);
    });
    const rs = resample(pts, 64, nrm);
    lockInto(arr, rs.pts, rs.nrm, {
      K: 8, rnd: R(), width: (t) => (0.028 + 0.008 * Math.sin(t * 20 + j)) * (0.6 + 0.4 * smooth(0, 0.06, t)), thick: () => 0.020,
      sway: (t) => 0.35 * smooth(0.02, 0.3, t) * smooth(0.62, 0.45, t), headW: (t) => 1 - smooth(0.02, 0.20, t),
    });
  }
  const mesh = new THREE.Mesh(geoFrom(arr), hairMaterial({ uniforms: FU }));
  mesh.frustumCulled = false; mesh.name = 'river';
  return mesh;
}

const NN = 34, NJ = 7, K = 6;
// 指についてくる毛束。根もと A（床の上）から先 T まで。世界座標
export class DynLock {
  constructor(scene, FU, anchor) {
    this.A = anchor.clone();
    this.tip = new THREE.Vector3(anchor.x + 0.15, 0.5, anchor.z + 0.25);
    this.nodes = []; for (let i = 0; i < NN; i++) this.nodes.push(new THREE.Vector3().lerpVectors(this.A, this.tip, i / (NN - 1)));
    this.vel = []; for (let i = 0; i < NN; i++) this.vel.push(new THREE.Vector3());
    const R = rng(909);
    this.sub = []; for (let j = 0; j < NJ; j++) this.sub.push({ a: (j / NJ) * Math.PI * 2 + R.range(-0.3, 0.3), r: j === 0 ? 0 : R.range(0.7, 1.1), rnd: R(), tw: R.range(4.5, 7.5), w: R.range(0.8, 1.2) });
    const nv = NJ * NN * K;
    this.pos = new Float32Array(nv * 3); this.nrm = new Float32Array(nv * 3); this.tan = new Float32Array(nv * 4); const lock = new Float32Array(nv * 4), idx = [];
    for (let j = 0; j < NJ; j++) for (let i = 0; i < NN; i++) for (let k = 0; k < K; k++) {
      const v = (j * NN + i) * K + k; lock[v * 4] = k / K; lock[v * 4 + 1] = this.sub[j].rnd; lock[v * 4 + 2] = 0; lock[v * 4 + 3] = 0;
      if (i < NN - 1) { const a0 = v, a1 = (j * NN + i) * K + ((k + 1) % K), b0 = a0 + K, b1 = a1 + K; idx.push(a0, a1, b1, a0, b1, b0); }
    }
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3); this.aNrm = new THREE.BufferAttribute(this.nrm, 3); this.aTan = new THREE.BufferAttribute(this.tan, 4);
    for (const a of [this.aPos, this.aNrm, this.aTan]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('normal', this.aNrm); g.setAttribute('aTan', this.aTan); g.setAttribute('aLock', new THREE.BufferAttribute(lock, 4));
    g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
    this.U = { uTipGlow: { value: 0 } };
    this.mat = hairMaterial({
      uniforms: Object.assign({}, FU, this.U),
      vertHead: `uniform float uTipGlow;`,
      vert: /* glsl */`vGlow = uTipGlow * pow(smoothstep(0.55, 1.0, aTan.w), 2.0) * (0.75 + 0.25 * sin(uTime * 5.0 + aLock.y * 30.0));`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.name = 'lock';
    scene.add(this.mesh);
    this.carry = 0;
    this._b = new THREE.Vector3(); this._c1 = new THREE.Vector3(); this._c2 = new THREE.Vector3(); this._t = new THREE.Vector3(); this._n = new THREE.Vector3(); this._bn = new THREE.Vector3(); this._p = new THREE.Vector3();
    this.target = this.tip.clone();
    for (let i = 0; i < 30; i++) this.update(i * 0.03, 0.03, this.target, 0, 0);
  }

  // target: 毛先の行き先。carry: かけらをのせている度合い。glow: 毛先の光
  update(time, dt, target, carry, glow) {
    const A = this.A, T = this.target;
    // 行き先へ（速すぎない）
    this._p.subVectors(target, T); const d = this._p.length(), maxStep = 2.6 * dt;
    if (d > 1e-5) T.addScaledVector(this._p, Math.min(1, Math.min(d, maxStep) / d) * (1 - Math.exp(-dt * 16)) + (d > maxStep ? 0 : 0));
    if (d <= maxStep) T.lerp(target, 1 - Math.exp(-dt * 14));
    this.carry += (carry - this.carry) * Math.min(1, dt * 6);
    const len = A.distanceTo(T);
    // 床のかけらへは低くすべりこみ、宙では下から持ち上げ、窓へは部屋の側から近づく
    const hi = smooth(0.45, 1.25, T.y), fl = smooth(0.34, 0.12, T.y);
    let hx = T.x - A.x, hz = T.z - A.z; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
    const rise = lerp(0.26 + 0.30 * len, 0.13 + 0.10 * len, fl) + 0.22 * hi;
    this._c1.set(A.x + hx * hl * 0.28, A.y + rise, A.z + hz * hl * 0.28 + 0.14 * (1 - fl) + 0.10 * hi);
    const m = (1 - hi) * (1 - fl);
    this._c2.set(
      T.x - hx * (0.26 * hl * fl + 0.07 * m),
      T.y + 0.10 * fl - 0.20 * m - 0.07 * hi,
      T.z - hz * (0.26 * hl * fl + 0.07 * m) + 0.05 * m + 0.38 * hi);
    const nodes = this.nodes;
    for (let i = 0; i < NN; i++) {
      const u = i / (NN - 1), u1 = 1 - u;
      const b = this._b.set(0, 0, 0).addScaledVector(A, u1 * u1 * u1).addScaledVector(this._c1, 3 * u1 * u1 * u).addScaledVector(this._c2, 3 * u1 * u * u).addScaledVector(T, u * u * u);
      // 生きもののようなゆるいうねり
      const wv = Math.sin(Math.PI * u) * 0.020;
      b.x += wv * Math.sin(time * 1.3 + u * 7.0); b.y += wv * 0.6 * Math.sin(time * 1.7 + u * 5.0 + 1.0); b.z += wv * Math.cos(time * 1.1 + u * 6.0);
      // かけらをのせるときは、先がくるりと受け皿になる
      if (u > 0.86) { const q = (u - 0.86) / 0.14; b.y += 0.030 * this.carry * q * q - 0.018 * this.carry * q; }
      if (i === 0) nodes[i].copy(A);
      else { const k = lerp(7, 26, u * u); nodes[i].lerp(b, 1 - Math.exp(-dt * k)); }
    }
    this.tip.copy(nodes[NN - 1]);
    this.U.uTipGlow.value = glow;
    this.rebuild(time);
  }

  rebuild(time) {
    const nodes = this.nodes, pos = this.pos, nrm = this.nrm, tan = this.tan;
    const T = this._t, N = this._n, B = this._bn;
    N.set(0, 0, 1);
    for (let i = 0; i < NN; i++) {
      const a = nodes[Math.max(0, i - 1)], b = nodes[Math.min(NN - 1, i + 1)];
      T.subVectors(b, a).normalize();
      // 前の輪の向きを引きつぐ（ねじれない枠）
      N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-6) N.set(0, 1, 0).addScaledVector(T, -T.y); N.normalize();
      B.crossVectors(T, N);
      const u = i / (NN - 1);
      const cup = this.carry * smooth(0.84, 1.0, u);
      const R0 = lerp(0.032, 0.020, smooth(0, 0.3, u)) * lerp(1 - 0.90 * smooth(0.50, 1.0, u), 1.15, cup) + 0.0012;   // 先は筆の穂先のようにすぼまる
      for (let j = 0; j < NJ; j++) {
        const s = this.sub[j], ang = s.a + u * s.tw + 0.25 * Math.sin(time * 0.8 + j);
        const ox = Math.cos(ang) * R0 * s.r, oy = Math.sin(ang) * R0 * s.r;
        const cx = nodes[i].x + N.x * ox + B.x * oy, cy = nodes[i].y + N.y * ox + B.y * oy, cz = nodes[i].z + N.z * ox + B.z * oy;
        const w = (0.0125 * s.w * (1 - 0.80 * smooth(0.6, 1.0, u) * (1 - 0.5 * cup)) + 0.0012) * (0.5 + 0.5 * smooth(0, 0.05, u)), h = w * 0.72;
        for (let k = 0; k < K; k++) {
          const an = (k / K) * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an), v = ((j * NN + i) * K + k);
          pos[v * 3] = cx + B.x * c * w + N.x * sn * h; pos[v * 3 + 1] = cy + B.y * c * w + N.y * sn * h; pos[v * 3 + 2] = cz + B.z * c * w + N.z * sn * h;
          let qx = B.x * c * h + N.x * sn * w, qy = B.y * c * h + N.y * sn * w, qz = B.z * c * h + N.z * sn * w; const ql = Math.hypot(qx, qy, qz) || 1;
          nrm[v * 3] = qx / ql; nrm[v * 3 + 1] = qy / ql; nrm[v * 3 + 2] = qz / ql;
          tan[v * 4] = T.x; tan[v * 4 + 1] = T.y; tan[v * 4 + 2] = T.z; tan[v * 4 + 3] = u;
        }
      }
    }
    this.aPos.needsUpdate = true; this.aNrm.needsUpdate = true; this.aTan.needsUpdate = true;
  }
}
