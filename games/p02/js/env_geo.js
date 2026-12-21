// env_geo.js — 環境用のメッシュ組み立て補助（頂点色つき・面ごとの法線）
import { THREE } from './core.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.i = []; this.count = 0; }
  // 面ごとの法線（石・瓦など角のある物）
  tri(a, b, c, col, up = 0) {
    _a.subVectors(b, a); _b.subVectors(c, a); _n.crossVectors(_a, _b);
    if (up !== 0 && _n.y * up < 0) { const t = b; b = c; c = t; _n.negate(); }
    _n.normalize();
    const k = this.count;
    for (const v of [a, b, c]) { this.p.push(v.x, v.y, v.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(col.r, col.g, col.b); this.uv.push(0, 0); }
    this.i.push(k, k + 1, k + 2); this.count += 3;
  }
  quad(a, b, c, d, col) {   // a→b→c→d が反時計回りで表
    _a.subVectors(b, a); _b.subVectors(d, a); _n.crossVectors(_a, _b);
    if (_n.lengthSq() < 1e-12) { _a.subVectors(c, b); _b.subVectors(d, b); _n.crossVectors(_a, _b); }
    _n.normalize();
    const k = this.count;
    for (const v of [a, b, c, d]) { this.p.push(v.x, v.y, v.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(col.r, col.g, col.b); this.uv.push(0, 0); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); this.count += 4;
  }
  // 任意の向きの箱。m: Matrix4（単位立方体 [-.5,.5]^3 に掛ける）。bevel>0 で上面の縁を面取り。
  box(m, col, skipBottom = false) {
    const P = [];
    for (let k = 0; k < 8; k++) P.push(new THREE.Vector3((k & 1) - 0.5, ((k >> 1) & 1) - 0.5, ((k >> 2) & 1) - 0.5).applyMatrix4(m));
    const q = m.determinant() < 0 ? (a, b, c, d) => this.quad(a, d, c, b, col) : (a, b, c, d) => this.quad(a, b, c, d, col);
    q(P[4], P[5], P[7], P[6]);     // +z
    q(P[1], P[0], P[2], P[3]);     // -z
    q(P[5], P[1], P[3], P[7]);     // +x
    q(P[0], P[4], P[6], P[2]);     // -x
    q(P[6], P[7], P[3], P[2]);     // +y
    if (!skipBottom) q(P[0], P[1], P[5], P[4]); // -y
  }
  // 2D多角形(反時計回り, 凸でなくて可)を高さ y0..y1 の柱に。map(x2, y2, h) → Vector3
  prism(poly, map, y0, y1, col, { top = true, bottom = false, sides = true, colSide = null } = {}) {
    const n = poly.length;
    if (sides) for (let k = 0; k < n; k++) {
      const p = poly[k], q = poly[(k + 1) % n];
      const a = map(p[0], p[1], y0), b = map(q[0], q[1], y0), c = map(q[0], q[1], y1), d = map(p[0], p[1], y1);
      this.quadAuto(a, b, c, d, colSide || col, poly, k, map, y0, y1);
    }
    if (top || bottom) {
      const tris = THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p[0], p[1])), []);
      for (const t of tris) {
        if (top) this.triFacing(map(poly[t[0]][0], poly[t[0]][1], y1), map(poly[t[1]][0], poly[t[1]][1], y1), map(poly[t[2]][0], poly[t[2]][1], y1), col, map, poly, y1 - y0);
        if (bottom) this.triFacing(map(poly[t[0]][0], poly[t[0]][1], y0), map(poly[t[1]][0], poly[t[1]][1], y0), map(poly[t[2]][0], poly[t[2]][1], y0), col, map, poly, y0 - y1);
      }
    }
  }
  // 柱の側面: 多角形は反時計回り前提で外向きにする
  quadAuto(a, b, c, d, col, poly, k, map, y0, y1) {
    _a.subVectors(b, a); _b.subVectors(d, a); _n.crossVectors(_a, _b);
    const p = poly[k], q = poly[(k + 1) % poly.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const out2 = map(p[0] + ey * 0.01, p[1] - ex * 0.01, y0).sub(a);
    if (_n.dot(out2) < 0) this.quad(a, d, c, b, col); else this.quad(a, b, c, d, col);
  }
  triFacing(a, b, c, col, map, poly, dirH) {
    // 上面/下面: 柱の軸方向（map の高さ方向）を向かせる
    const p0 = map(poly[0][0], poly[0][1], 0), p1 = map(poly[0][0], poly[0][1], 1);
    _c.subVectors(p1, p0).multiplyScalar(Math.sign(dirH) || 1);
    _a.subVectors(b, a); _b.subVectors(c, a); _n.crossVectors(_a, _b);
    if (_n.dot(_c) < 0) this.tri(a, c, b, col); else this.tri(a, b, c, col);
  }
  // 既存ジオメトリを行列で変換して取り込む（滑らかな法線を保つ）
  merge(geo, m, col, uvScale = null) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, colA = geo.attributes.color;
    _nm.getNormalMatrix(m);
    const k0 = this.count;
    for (let k = 0; k < pos.count; k++) {
      _a.fromBufferAttribute(pos, k).applyMatrix4(m);
      _n.fromBufferAttribute(nor, k).applyMatrix3(_nm).normalize();
      this.p.push(_a.x, _a.y, _a.z); this.n.push(_n.x, _n.y, _n.z);
      if (colA) this.c.push(colA.getX(k) * col.r, colA.getY(k) * col.g, colA.getZ(k) * col.b); else this.c.push(col.r, col.g, col.b);
      if (uv) this.uv.push(uv.getX(k) * (uvScale ? uvScale[0] : 1), uv.getY(k) * (uvScale ? uvScale[1] : 1)); else this.uv.push(0, 0);
    }
    const flip = m.determinant() < 0;
    const n3 = geo.index ? geo.index.count : pos.count, gi = (k) => (geo.index ? geo.index.getX(k) : k);
    for (let k = 0; k < n3; k += 3) { if (flip) this.i.push(k0 + gi(k), k0 + gi(k + 2), k0 + gi(k + 1)); else this.i.push(k0 + gi(k), k0 + gi(k + 1), k0 + gi(k + 2)); }
    this.count += pos.count;
  }
  get triangles() { return this.i.length / 3; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// 行列の合成: 位置・回転(クォータニオン or オイラー)・拡縮
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
export function M(px, py, pz, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, order = 'YXZ') {
  _e.set(rx, ry, rz, order); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), _q, new THREE.Vector3(sx, sy, sz));
}
export function Mq(pos, quat, sx = 1, sy = 1, sz = 1) { return new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(sx, sy, sz)); }

// 添字つき正二十面体球（単位球）。sub=2 → 320面, 3 → 1280面
export function icoSphere(sub) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map(), F2 = [];
    const mid = (a, b) => {
      const key = a < b ? a * 100000 + b : b * 100000 + a;
      let m = cache.get(key);
      if (m === undefined) { const x = V[a][0] + V[b][0], y = V[a][1] + V[b][1], z = V[a][2] + V[b][2], l = Math.hypot(x, y, z); m = V.length; V.push([x / l, y / l, z / l]); cache.set(key, m); }
      return m;
    };
    for (const f of F) { const a = mid(f[0], f[1]), b = mid(f[1], f[2]), c = mid(f[2], f[0]); F2.push([f[0], a, c], [f[1], b, a], [f[2], c, b], [a, b, c]); }
    F = F2;
  }
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(V.length * 3); V.forEach((v, k) => { p[k * 3] = v[0]; p[k * 3 + 1] = v[1]; p[k * 3 + 2] = v[2]; });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.slice(), 3));
  const ix = new Uint16Array(F.length * 3); F.forEach((f, k) => { ix[k * 3] = f[0]; ix[k * 3 + 1] = f[1]; ix[k * 3 + 2] = f[2]; });
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  return g;
}

// 曲線に沿った管（平行移動フレーム）。pts: Vector3[], radius(k/(n-1), angle)→r, radial: 分割, capEnd: 先端を丸く閉じる
// uv = (角度0..1, 長さm)。色は colFn(t) → Color
export function tube(geoB, pts, radiusFn, radial, colFn, { capEnd = true, capStart = false } = {}) {
  const n = pts.length;
  const T = [], Nn = [], Bn = [];
  for (let k = 0; k < n; k++) {
    const t = new THREE.Vector3().subVectors(pts[Math.min(k + 1, n - 1)], pts[Math.max(k - 1, 0)]).normalize(); T.push(t);
  }
  let nrm = new THREE.Vector3(0, 1, 0);
  if (Math.abs(T[0].y) > 0.9) nrm.set(1, 0, 0);
  nrm.addScaledVector(T[0], -nrm.dot(T[0])).normalize();
  for (let k = 0; k < n; k++) {
    if (k > 0) { nrm.addScaledVector(T[k], -nrm.dot(T[k])).normalize(); }
    Nn.push(nrm.clone()); Bn.push(new THREE.Vector3().crossVectors(T[k], nrm).normalize());
  }
  const k0 = geoB.count;
  let len = 0;
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    if (k > 0) len += pts[k].distanceTo(pts[k - 1]);
    const t = k / (n - 1), col = colFn(t);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2, r = radiusFn(t, a);
      nn.copy(Nn[k]).multiplyScalar(Math.cos(a)).addScaledVector(Bn[k], Math.sin(a));
      v.copy(pts[k]).addScaledVector(nn, r);
      geoB.p.push(v.x, v.y, v.z); geoB.n.push(nn.x, nn.y, nn.z); geoB.c.push(col.r, col.g, col.b); geoB.uv.push(j / radial, len);
    }
  }
  const W = radial + 1;
  for (let k = 0; k < n - 1; k++) for (let j = 0; j < radial; j++) {
    const a = k0 + k * W + j, b = a + 1, c = a + W, d = c + 1;
    geoB.i.push(a, b, c, b, d, c);
  }
  geoB.count += n * W;
  const cap = (k, sign) => {
    const t = k / (n - 1), col = colFn(t), r = radiusFn(t, 0);
    const tip = v.copy(pts[k]).addScaledVector(T[k], sign * r * 0.7);
    const ci = geoB.count;
    geoB.p.push(tip.x, tip.y, tip.z); geoB.n.push(T[k].x * sign, T[k].y * sign, T[k].z * sign); geoB.c.push(col.r, col.g, col.b); geoB.uv.push(0.5, len);
    geoB.count++;
    for (let j = 0; j < radial; j++) { const a = k0 + k * W + j, b = a + 1; if (sign > 0) geoB.i.push(a, b, ci); else geoB.i.push(a, ci, b); }
  };
  if (capEnd) cap(n - 1, 1);
  if (capStart) cap(0, -1);
}
