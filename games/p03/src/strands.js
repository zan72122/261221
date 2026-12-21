// 曲線に沿った「太さのある」房・糸・まつ毛をまとめて1つの立体メッシュにする
import * as THREE from '../lib/three.module.js';

export class TubeBatch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.a = []; this.tan = []; this.count = 0; }
  /**
   * pts: [[x,y,z],...]  rad: (t)=>[ra, rb]（横幅, 厚み）
   * opt.hint: (t,i)=>[nx,ny,nz] 厚み方向の目安（省略時は平行移動フレーム）
   * opt.attr: [a,b,c,d] 房ごとの追加属性
   */
  add(pts, rad, seg = 6, opt = {}) {
    const n = pts.length, base = this.pos.length / 3;
    let attr = opt.attr || [0, 0, 0, 0];
    let px = 0, py = 1, pz = 0; // 直前の法線
    const T = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i];
      T[0] = b[0] - a[0]; T[1] = b[1] - a[1]; T[2] = b[2] - a[2];
      const tl = Math.hypot(T[0], T[1], T[2]) || 1; T[0] /= tl; T[1] /= tl; T[2] /= tl;
      const t = i / (n - 1);
      let hx, hy, hz;
      if (opt.hint) { const h = opt.hint(t, i); hx = h[0]; hy = h[1]; hz = h[2]; }
      else if (i === 0) { hx = Math.abs(T[1]) < 0.9 ? 0 : 1; hy = Math.abs(T[1]) < 0.9 ? 1 : 0; hz = 0; }
      else { hx = px; hy = py; hz = pz; }
      // S = T × hint, N = S × T
      let sx = T[1] * hz - T[2] * hy, sy = T[2] * hx - T[0] * hz, sz = T[0] * hy - T[1] * hx;
      let sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-5) { sx = 1; sy = 0; sz = 0; sl = 1; }
      sx /= sl; sy /= sl; sz /= sl;
      const nx = sy * T[2] - sz * T[1], ny = sz * T[0] - sx * T[2], nz = sx * T[1] - sy * T[0];
      px = nx; py = ny; pz = nz;
      const r = rad(t), ra = r[0], rb = r[1];
      if (opt.attrFn) attr = opt.attrFn(t, i);
      for (let j = 0; j < seg; j++) {
        const th = j / seg * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        this.pos.push(p[0] + sx * ra * c + nx * rb * s, p[1] + sy * ra * c + ny * rb * s, p[2] + sz * ra * c + nz * rb * s);
        let ux = sx * rb * c + nx * ra * s, uy = sy * rb * c + ny * ra * s, uz = sz * rb * c + nz * ra * s;
        const ul = Math.hypot(ux, uy, uz) || 1;
        this.nor.push(ux / ul, uy / ul, uz / ul);
        this.uv.push(j / seg, t);
        this.a.push(attr[0], attr[1], attr[2], attr[3]);
        this.tan.push(T[0], T[1], T[2]);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * seg + j, b = base + i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
      this.idx.push(a, b, c, b, d, c);
    }
    this.count++;
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aStrand', new THREE.BufferAttribute(new Float32Array(this.a), 4));
    g.setAttribute('aTan', new THREE.BufferAttribute(new Float32Array(this.tan), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Catmull-Rom で制御点列をなめらかな点列に
export function spline(ctrl, n) {
  const out = [], m = ctrl.length;
  const P = (i) => ctrl[Math.max(0, Math.min(m - 1, i))];
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1) * (m - 1), i = Math.min(m - 2, Math.floor(u)), f = u - i;
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const f2 = f * f, f3 = f2 * f;
    const o = [0, 0, 0];
    for (let c = 0; c < 3; c++)
      o[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * f + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f3);
    out.push(o);
  }
  return out;
}
