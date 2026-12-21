// なめらかな道すじ（Catmull-Rom を等間隔に取りなおす）。点ごとに「横」と「上」の向きを持つ
import { THREE } from './gl.js';

export class Path {
  // pts: [[x,y,z], ...], up: 各点の上向き（省略時は (0,1,0)）
  constructor(pts, ups, ds = 0.01) {
    const P = pts.map((p) => new THREE.Vector3(...p));
    const U = (ups || pts.map(() => [0, 1, 0])).map((u) => new THREE.Vector3(...u).normalize());
    const dense = [], denseU = [];
    const n = P.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = P[Math.max(i - 1, 0)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(i + 2, n - 1)];
      const steps = Math.max(2, Math.ceil(p1.distanceTo(p2) / (ds * 0.5)));
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        const v = new THREE.Vector3();
        v.x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        v.y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        v.z = 0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
        dense.push(v); denseU.push(new THREE.Vector3().lerpVectors(U[i], U[i + 1], t).normalize());
      }
    }
    dense.push(P[n - 1].clone()); denseU.push(U[n - 1].clone());
    // 等間隔に
    const L = [0]; for (let i = 1; i < dense.length; i++) L.push(L[i - 1] + dense[i].distanceTo(dense[i - 1]));
    this.length = L[L.length - 1];
    const m = Math.max(2, Math.ceil(this.length / ds) + 1);
    this.ds = this.length / (m - 1);
    this.p = new Float32Array(m * 3); this.t = new Float32Array(m * 3); this.u = new Float32Array(m * 3); this.sd = new Float32Array(m * 3);
    let j = 0;
    for (let i = 0; i < m; i++) {
      const d = i * this.ds; while (j < dense.length - 2 && L[j + 1] < d) j++;
      const f = Math.min(Math.max((d - L[j]) / Math.max(L[j + 1] - L[j], 1e-9), 0), 1);
      const v = new THREE.Vector3().lerpVectors(dense[j], dense[j + 1], f), u = new THREE.Vector3().lerpVectors(denseU[j], denseU[j + 1], f).normalize();
      this.p.set([v.x, v.y, v.z], i * 3); this.u.set([u.x, u.y, u.z], i * 3);
    }
    this.n = m;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), u = new THREE.Vector3();
    for (let i = 0; i < m; i++) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, m - 1);
      a.fromArray(this.p, i1 * 3).sub(b.fromArray(this.p, i0 * 3)).normalize();
      this.t.set([a.x, a.y, a.z], i * 3);
      u.fromArray(this.u, i * 3); u.addScaledVector(a, -u.dot(a)).normalize(); this.u.set([u.x, u.y, u.z], i * 3);
      b.crossVectors(a, u).normalize(); this.sd.set([b.x, b.y, b.z], i * 3);   // 横
    }
  }
  // 距離 s の点: out = {p, t, u, s(横)}（Vector3）
  eval(s, out) {
    const f = Math.min(Math.max(s / this.ds, 0), this.n - 1.0001), i = Math.floor(f), k = f - i;
    for (const [arr, o] of [[this.p, out.p], [this.t, out.t], [this.u, out.u], [this.sd, out.s]]) {
      o.set(arr[i * 3] + (arr[i * 3 + 3] - arr[i * 3]) * k, arr[i * 3 + 1] + (arr[i * 3 + 4] - arr[i * 3 + 1]) * k, arr[i * 3 + 2] + (arr[i * 3 + 5] - arr[i * 3 + 2]) * k);
    }
    // 道の先へはまっすぐのばす
    if (s > this.length) out.p.addScaledVector(out.t, s - this.length);
    if (s < 0) out.p.addScaledVector(out.t, s);
    return out;
  }
}
export const newPathOut = () => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), u: new THREE.Vector3(), s: new THREE.Vector3() });
