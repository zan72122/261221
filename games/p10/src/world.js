// 世界側（塔・バルコニー・王国）の共通: 形の組み立て器と、石・漆喰・瓦の陰影の式
import * as THREE from '../lib/three.module.js';
import { U, GLSL_LIGHT_DECL, LIGHT_UNIFORM_NAMES, sharedUniforms } from './shared.js';
import { SKY, GLSL_SKY } from './env.js';

// ---- 組み立て器: position / normal / aC(色 rgb + 陰 a) / aM(素材番号, 模様用 2 値, 発光)
export class Builder {
  constructor() { this.pos = []; this.nor = []; this.c = []; this.m = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  add(geom, mat4, c = [1, 1, 1, 1], m = [0, 0, 0, 0]) {
    const g = geom;
    const base = this.n, p = g.attributes.position, nn = g.attributes.normal;
    const nm = mat4 ? new THREE.Matrix3().getNormalMatrix(mat4) : null, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); if (mat4) v.applyMatrix4(mat4); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nn, i); if (nm) v.applyMatrix3(nm); v.normalize(); this.nor.push(v.x, v.y, v.z);
      const cc = typeof c === 'function' ? c(this.pos[this.pos.length - 3], this.pos[this.pos.length - 2], this.pos[this.pos.length - 1]) : c;
      this.c.push(cc[0], cc[1], cc[2], cc[3]); this.m.push(m[0], m[1], m[2], m[3]);
    }
    if (g.index) { const ix = g.index.array; for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]); }
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    if (g !== geom) g.dispose();
    geom.dispose();
    return this;
  }
  // 格子状の面 f(u, v) → [x,y,z]、法線は差分から
  grid(nu, nv, f, c = [1, 1, 1, 1], m = [0, 0, 0, 0], flip = false) {
    const base = this.n, e = 1e-3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = f(u, v);
      const pu = f(Math.min(u + e, 1), v), pu0 = f(Math.max(u - e, 0), v), pv = f(u, Math.min(v + e, 1)), pv0 = f(u, Math.max(v - e, 0));
      const ax = pu[0] - pu0[0], ay = pu[1] - pu0[1], az = pu[2] - pu0[2], bx = pv[0] - pv0[0], by = pv[1] - pv0[1], bz = pv[2] - pv0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1;
      if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      this.pos.push(p[0], p[1], p[2]); this.nor.push(nx / l, ny / l, nz / l);
      const cc = typeof c === 'function' ? c(u, v, p) : c; this.c.push(cc[0], cc[1], cc[2], cc[3]);
      const mm = typeof m === 'function' ? m(u, v, p) : m; this.m.push(mm[0], mm[1], mm[2], mm[3]);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, cc = a + nu + 1, d = cc + 1;
      if (flip) this.idx.push(a, b, cc, b, d, cc); else this.idx.push(a, cc, b, b, cc, d);
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 4));
    g.setAttribute('aM', new THREE.Float32BufferAttribute(this.m, 4));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
export const TRS = (px, py, pz, sx = 1, sy = sx, sz = sx, q = null) => new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q || new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
export const QY = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
export const QX = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
export const QZ = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);

// ---- 陰影の式
export const GLSL_WORLD = GLSL_LIGHT_DECL + GLSL_SKY + /* glsl */`
float wsat(float x){ return clamp(x, 0.0, 1.0); }
float wh3(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
float wn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(wh3(i), wh3(i + vec3(1,0,0)), f.x), mix(wh3(i + vec3(0,1,0)), wh3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wh3(i + vec3(0,0,1)), wh3(i + vec3(1,0,1)), f.x), mix(wh3(i + vec3(0,1,1)), wh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float wf3(vec3 p){ return 0.55 * wn3(p) + 0.28 * wn3(p * 2.07 + 3.1) + 0.17 * wn3(p * 4.3 + 7.3); }
float wggx(float nh, float a){ float a2 = a*a; float d = nh*nh*(a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
// 近景の陰影（太陽・ランタン・空の回り込み・環境・近くの玉）
vec3 wShade(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float spec, float ao, float sunVis){
  vec3 Lk; vec3 key = lensIrr(P, Lk);
  vec3 sunPart = uSunCol * sunVis; vec3 lampPart = key - uSunCol;
  float ndl = dot(N, Lk);
  float nds = dot(N, uSunDir);
  vec3 dl = sunPart * wsat(nds) + lampPart * wsat((ndl + 0.15) / 1.15);
  vec3 light = dl;
  light += uMoonCol * wsat((dot(N, uMoonDir) + 0.3) / 1.3) * 0.55 * ao;
  light += ambientIrr(N) * ao * 1.4;
  light += bubbleIrr(P, N) * ao;
  light += uFlashCol * uFlash * wsat((dot(N, uFlashDir) + 0.4) / 1.4) * 1.2;
  vec3 col = alb * light;
  vec3 H = normalize(uSunDir + V);
  col += sunPart * wggx(max(dot(N, H), 0.0), rough * rough) * spec * wsat(nds);
  return col;
}
// 遠景の霞（空の地平の色へ）
vec3 aerial(vec3 col, vec3 P){
  vec3 v = P - cameraPosition; float d = length(v); vec3 dir = v / max(d, 1e-3);
  vec3 dd = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
  vec3 fc = skyColor(dd, 0.0, 0.0) * 0.82;
  float f = 1.0 - exp(-d * 0.0042);
  return mix(col, fc, f * 0.88);
}
`;

export const WORLD_UNIFORM_NAMES = LIGHT_UNIFORM_NAMES;
export function worldUniforms(extra = {}) {
  return Object.assign({ ...sharedUniforms(LIGHT_UNIFORM_NAMES), ...SKY }, extra);
}
