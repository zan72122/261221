// 小さなメッシュ組み立て器（位置・色 vec4・面内座標 vec2 を貯めて BufferGeometry にする）
import * as THREE from '../lib/three.module.js';

export class Builder {
  constructor() { this.p = []; this.c = []; this.st = []; this.f = []; this.i = []; this.n = 0; this.en = []; }
  // f(u,v) → { p:[x,y,z], c:[r,g,b,a], st:[s,t] }。us, vs は 0..1 の分割位置の配列
  grid(us, vs, f, flip = false) {
    const base = this.n; const nu = us.length, nv = vs.length;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const r = f(us[i], vs[j]);
      this.p.push(r.p[0], r.p[1], r.p[2]);
      const c = r.c || [1, 1, 1, 1]; this.c.push(c[0], c[1], c[2], c[3]);
      const s = r.st || [0, 0]; this.st.push(s[0], s[1]); this.f.push(r.f || 0);
    }
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
      const a = base + j * nu + i, b = a + 1, c = a + nu, d = c + 1;
      if (flip) this.i.push(a, b, c, b, d, c); else this.i.push(a, c, b, b, c, d);
    }
    this.n += nu * nv;
    return this;
  }
  // 既存ジオメトリを行列つきで取り込む（色は一定）
  add(geo, matrix, color = [1, 1, 1, 1], stScale = 1, flutter = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo; const pos = g.attributes.position, nor = g.attributes.normal; const v = new THREE.Vector3();
    const base = this.n; const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k); if (matrix) v.applyMatrix4(matrix);
      this.p.push(v.x, v.y, v.z); this.c.push(color[0], color[1], color[2], color[3]); this.st.push((v.x + v.z) * stScale, v.y * stScale); this.f.push(flutter);
      if (nor) { v.fromBufferAttribute(nor, k); if (nm) v.applyMatrix3(nm).normalize(); this.en.push(base + k, v.x, v.y, v.z); }
    }
    for (let k = 0; k < pos.count; k++) this.i.push(base + k);
    this.n += pos.count;
    return this;
  }
  build(smoothAcrossSeams = false) {
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geo.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 4));
    geo.setAttribute('aST', new THREE.Float32BufferAttribute(this.st, 2));
    geo.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 1));
    geo.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    geo.computeVertexNormals();
    if (smoothAcrossSeams) weldNormals(geo);
    const na = geo.attributes.normal; for (let k = 0; k < this.en.length; k += 4) na.setXYZ(this.en[k], this.en[k + 1], this.en[k + 2], this.en[k + 3]);
    return geo;
  }
}
// 同じ位置の頂点の法線を平均する（回転体の継ぎ目など）
export function weldNormals(geo, eps = 1e-4) {
  const pos = geo.attributes.position, nor = geo.attributes.normal; const map = new Map();
  const key = (i) => `${Math.round(pos.getX(i) / eps)},${Math.round(pos.getY(i) / eps)},${Math.round(pos.getZ(i) / eps)}`;
  for (let i = 0; i < pos.count; i++) { const k = key(i); let a = map.get(k); if (!a) { a = [0, 0, 0, []]; map.set(k, a); } a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i); a[3].push(i); }
  for (const a of map.values()) { const l = Math.hypot(a[0], a[1], a[2]) || 1; for (const i of a[3]) nor.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
  nor.needsUpdate = true;
}
export function lin(n, a = 0, b = 1) { const o = []; for (let i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1)); return o; }
// ふちで細かくなる分割（面取りのため）: 0, e, 2e.. | 中央 | ..1
export function edged(nMid, e = 0.03, nEdge = 3) {
  const o = []; for (let i = 0; i < nEdge; i++) o.push(e * i / nEdge);
  for (let i = 0; i < nMid; i++) o.push(e + (1 - 2 * e) * i / (nMid - 1));
  for (let i = 1; i <= nEdge; i++) o.push(1 - e + e * i / nEdge);
  return o;
}
