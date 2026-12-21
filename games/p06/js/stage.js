// p06 stage: the night palace apse (curved shadow screen), half-dome, moon window, parquet floor,
// proscenium wings with velvet curtains, candles, and the secret display cabinet.
// Everything is real geometry generated procedurally; all materials come from core.makeMat / makeGlow.
import { THREE, G, makeMat, makeGlow, mk, lin } from './core.js';
import { LAYOUT } from './layout.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4;
const PI = Math.PI, D2R = PI / 180;
const AX = LAYOUT.apseX, AZ = LAYOUT.apseZ, R = LAYOUT.apseR, WH = LAYOUT.wallH, HA = LAYOUT.apseHalfAngle;
const SX = LAYOUT.sideX, FZ = LAYOUT.frontZ;
const ZR = AZ - Math.cos(HA) * R, XR = Math.sin(HA) * R;   // where the apse ends (plane of the big arch)
const PZ = FZ - 0.6;                                        // back face of the proscenium wall
const COL_R = R - 0.25;                                     // radius of the column axes
const ENT_Y = 5.0;                                          // underside of the entablature

// material ids of the shared "architecture" shader (per-vertex attribute aM)
const M = { PLASTER: 0, GOLD: 1, MARBLE: 2, BLUE: 3, DEEP: 4, WAX: 5, WOOD: 6, LACQ: 7, VBLUE: 8, VBLUSH: 9, GLOWTRIM: 10, STONE: 11 };

const pol = (a, r, y = 0) => new V3(AX + Math.sin(a) * r, y, AZ - Math.cos(a) * r);
const inward = (a) => new V3(-Math.sin(a), 0, Math.cos(a));
const tang = (a) => new V3(Math.cos(a), 0, Math.sin(a));
const UP = new V3(0, 1, 0);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// local frame on the apse wall: X = tangent (screen right when seen from the room), Y = up, Z = into the room
function wallMatrix(a, y = 0, depth = 0) {
  const o = pol(a, R - depth, y);
  return new M4().makeBasis(tang(a), UP, inward(a)).setPosition(o);
}
function basisMatrix(X, Y, Z, O) { return new M4().makeBasis(X, Y, Z).setPosition(O); }

// ---------------------------------------------------------------------------------------------
// Geometry builder (position / normal / uv / material id, indexed)
// ---------------------------------------------------------------------------------------------
const _a = new V3(), _b = new V3(), _c = new V3(), _n = new V3();
class GB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.m = []; this.i = []; }
  get nv() { return this.p.length / 3; }
  v(P, N, u = 0, v = 0, mid = 0) { this.p.push(P.x, P.y, P.z); this.n.push(N.x, N.y, N.z); this.uv.push(u, v); this.m.push(mid); return this.p.length / 3 - 1; }
  // triangle with winding chosen to agree with the vertex normals
  tri(a, b, c) {
    const p = this.p, n = this.n;
    _a.set(p[a * 3], p[a * 3 + 1], p[a * 3 + 2]); _b.set(p[b * 3], p[b * 3 + 1], p[b * 3 + 2]); _c.set(p[c * 3], p[c * 3 + 1], p[c * 3 + 2]);
    _b.sub(_a); _c.sub(_a); _n.crossVectors(_b, _c);
    if (_n.lengthSq() < 1e-16) return;
    const d = _n.x * (n[a * 3] + n[b * 3] + n[c * 3]) + _n.y * (n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1]) + _n.z * (n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]);
    if (d >= 0) this.i.push(a, b, c); else this.i.push(a, c, b);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // add a THREE.BufferGeometry (optionally transformed)
  add(geo, mat = null, mid = 0) {
    const pos = geo.attributes.position; if (!geo.attributes.normal) geo.computeVertexNormals();
    const nor = geo.attributes.normal, uv = geo.attributes.uv;
    const base = this.nv; const P = new V3(), N = new V3();
    const nm = mat ? new THREE.Matrix3().getNormalMatrix(mat) : null;
    const flip = mat ? mat.determinant() < 0 : false;
    for (let k = 0; k < pos.count; k++) {
      P.fromBufferAttribute(pos, k); if (mat) P.applyMatrix4(mat);
      N.fromBufferAttribute(nor, k); if (nm) N.applyMatrix3(nm).normalize();
      this.p.push(P.x, P.y, P.z); this.n.push(N.x, N.y, N.z);
      this.uv.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0); this.m.push(mid);
    }
    const idx = geo.index, n = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k += 3) {
      const a = base + (idx ? idx.getX(k) : k), b = base + (idx ? idx.getX(k + 1) : k + 1), c = base + (idx ? idx.getX(k + 2) : k + 2);
      if (flip) this.i.push(a, c, b); else this.i.push(a, b, c);
    }
    geo.dispose();
    return this;
  }
  // merge another builder (optionally transformed; mid < 0 keeps the ids)
  merge(o, mat = null, mid = -1) {
    const base = this.nv; const P = new V3(), N = new V3();
    const nm = mat ? new THREE.Matrix3().getNormalMatrix(mat) : null;
    const flip = mat ? mat.determinant() < 0 : false;
    for (let k = 0; k < o.nv; k++) {
      P.set(o.p[k * 3], o.p[k * 3 + 1], o.p[k * 3 + 2]); if (mat) P.applyMatrix4(mat);
      N.set(o.n[k * 3], o.n[k * 3 + 1], o.n[k * 3 + 2]); if (nm) N.applyMatrix3(nm).normalize();
      this.p.push(P.x, P.y, P.z); this.n.push(N.x, N.y, N.z); this.uv.push(o.uv[k * 2], o.uv[k * 2 + 1]); this.m.push(mid < 0 ? o.m[k] : mid);
    }
    for (let k = 0; k < o.i.length; k += 3) {
      if (flip) this.i.push(base + o.i[k], base + o.i[k + 2], base + o.i[k + 1]); else this.i.push(base + o.i[k], base + o.i[k + 1], base + o.i[k + 2]);
    }
    return this;
  }
  get tris() { return this.i.length / 3; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aM', new THREE.BufferAttribute(new Float32Array(this.m), 1));
    g.setIndex(this.nv > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/**
 * Mitred sweep of a 2D profile along a 3D polyline.
 * pts: V3[]; ups: V3 or V3[] (per vertex) = the profile "b" axis; the "a" axis is t x b.
 * prof: [[a, b], ...]; the outside of the profile is on the RIGHT of its direction of travel (o.left flips).
 * o: { closed, mid, mids (per profile segment), smoothPath (deg), smoothProf (deg), left }
 */
function sweep(g, pts, ups, prof, o = {}) {
  const n = pts.length, closed = !!o.closed, segN = closed ? n : n - 1;
  const mid = o.mid || 0, mids = o.mids;
  const cPath = Math.cos((o.smoothPath === undefined ? 30 : o.smoothPath) * D2R), cProf = Math.cos((o.smoothProf === undefined ? 35 : o.smoothProf) * D2R);
  const upAt = (i) => (Array.isArray(ups) ? ups[i] : ups);
  const T = [];
  for (let k = 0; k < segN; k++) T.push(new V3().subVectors(pts[(k + 1) % n], pts[k]).normalize());
  const MI = [], SM = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? T[(i - 1 + segN) % segN] : (i > 0 ? T[i - 1] : null);
    const next = closed ? T[i % segN] : (i < segN ? T[i] : null);
    if (prev && next) { MI.push(new V3().addVectors(prev, next).normalize()); SM.push(prev.dot(next) > cPath); }
    else { MI.push((prev || next).clone()); SM.push(true); }
  }
  const np = prof.length, PN = [], VL = [0];
  for (let j = 0; j < np - 1; j++) {
    const da = prof[j + 1][0] - prof[j][0], db = prof[j + 1][1] - prof[j][1], l = Math.hypot(da, db) || 1;
    PN.push(o.left ? [-db / l, da / l] : [db / l, -da / l]); VL.push(VL[j] + l);
  }
  const pnAt = (j, end) => {
    const k = end ? j + 1 : j - 1;
    if (k < 0 || k >= np - 1) return PN[j];
    const a = PN[j], b = PN[k];
    if (a[0] * b[0] + a[1] * b[1] > cProf) { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; }
    return a;
  };
  const q = new V3(), nn = new V3();
  let ulen = 0;
  for (let k = 0; k < segN; k++) {
    const i0 = k, i1 = (k + 1) % n, t = T[k];
    const segLen = pts[i0].distanceTo(pts[i1]);
    const fr = [];
    for (let e = 0; e < 2; e++) {
      const vi = e ? i1 : i0, up = upAt(vi), m = MI[vi];
      const E2 = up.clone().addScaledVector(t, -up.dot(t)).normalize(), E1 = new V3().crossVectors(t, E2);
      let N1 = E1, N2 = E2;
      if (SM[vi]) { N2 = up.clone().addScaledVector(m, -up.dot(m)).normalize(); N1 = new V3().crossVectors(m, N2); }
      fr.push({ P: pts[vi], E1, E2, N1, N2, m1: E1.dot(m), m2: E2.dot(m), tm: t.dot(m) });
    }
    for (let j = 0; j < np - 1; j++) {
      const ids = [];
      for (let e = 0; e < 2; e++) {
        const f = fr[e];
        for (let w = 0; w < 2; w++) {
          const pp = prof[j + w], pn = pnAt(j, w);
          q.copy(f.P).addScaledVector(f.E1, pp[0]).addScaledVector(f.E2, pp[1]);
          q.addScaledVector(t, -(f.m1 * pp[0] + f.m2 * pp[1]) / f.tm);
          nn.copy(f.N1).multiplyScalar(pn[0]).addScaledVector(f.N2, pn[1]).normalize();
          ids.push(g.v(q, nn, ulen + (e ? segLen : 0), VL[j + w], mids ? mids[j] : mid));
        }
      }
      g.quad(ids[0], ids[1], ids[3], ids[2]);
    }
    ulen += segLen;
  }
  return g;
}

/** Lathe around +Y. prof: [[r, y], ...] listed so that the outside is on the right of travel (bottom-to-top for a vase). */
function lathe(g, prof, o = {}) {
  const segs = o.segs || 24, a0 = o.a0 || 0, a1 = o.a1 === undefined ? PI * 2 : o.a1, mid = o.mid || 0, mids = o.mids;
  const cProf = Math.cos((o.smoothProf === undefined ? 50 : o.smoothProf) * D2R);
  const tgt = o.mat ? new GB() : g;
  const np = prof.length, PN = [];
  for (let j = 0; j < np - 1; j++) { const dr = prof[j + 1][0] - prof[j][0], dy = prof[j + 1][1] - prof[j][1], l = Math.hypot(dr, dy) || 1; PN.push(o.left ? [-dy / l, dr / l] : [dy / l, -dr / l]); }
  const pnAt = (j, end) => {
    const k = end ? j + 1 : j - 1;
    if (k < 0 || k >= np - 1) return PN[j];
    const a = PN[j], b = PN[k];
    if (a[0] * b[0] + a[1] * b[1] > cProf) { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; }
    return a;
  };
  const P = new V3(), N = new V3();
  for (let j = 0; j < np - 1; j++) {
    const n0 = pnAt(j, 0), n1 = pnAt(j, 1);
    let prevA = -1, prevB = -1;
    for (let k = 0; k <= segs; k++) {
      const th = a0 + (a1 - a0) * k / segs, s = Math.sin(th), c = Math.cos(th);
      P.set(prof[j][0] * s, prof[j][1], prof[j][0] * c); N.set(n0[0] * s, n0[1], n0[0] * c);
      const ia = tgt.v(P, N, k / segs, j / (np - 1), mids ? mids[j] : mid);
      P.set(prof[j + 1][0] * s, prof[j + 1][1], prof[j + 1][0] * c); N.set(n1[0] * s, n1[1], n1[0] * c);
      const ib = tgt.v(P, N, k / segs, (j + 1) / (np - 1), mids ? mids[j] : mid);
      if (k > 0) tgt.quad(prevA, ia, ib, prevB);
      prevA = ia; prevB = ib;
    }
  }
  if (o.mat) g.merge(tgt, o.mat);
  return g;
}
function profArc(out, cx, cy, rad, a0, a1, n) { for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); } return out; }

/**
 * Parametric surface fn(u, v, outV3), u,v in 0..1, normals by finite differences.
 * o: { mid (number | fn(u,v)), flip, face: V3 (normals turned towards this point), away: V3, mat, eps }
 */
function surf(g, fn, nu, nv, o = {}) {
  const eps = o.eps || 1e-3, own = !!(o.mat || o.back), tgt = own ? new GB() : g;
  const P = new V3(), A = new V3(), B = new V3(), C = new V3(), D = new V3(), N = new V3(), W = new V3();
  const ids = [];
  const nrm = (u, v) => {
    fn(Math.min(u + eps, 1), v, A); fn(Math.max(u - eps, 0), v, B); fn(u, Math.min(v + eps, 1), C); fn(u, Math.max(v - eps, 0), D);
    A.sub(B); C.sub(D); N.crossVectors(A, C);
    return N.lengthSq();
  };
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    if (nrm(u, v) < 1e-18) { if (nrm(clamp(u, 4 * eps, 1 - 4 * eps), clamp(v, 4 * eps, 1 - 4 * eps)) < 1e-18) N.set(0, 1, 0); }
    N.normalize();
    fn(u, v, P);
    if (o.flip) N.negate();
    if (o.face) { if (N.dot(W.subVectors(o.face, P)) < 0) N.negate(); }
    if (o.away) { if (N.dot(W.subVectors(o.away, P)) > 0) N.negate(); }
    ids.push(tgt.v(P, N, u, v, typeof o.mid === 'function' ? o.mid(u, v) : (o.mid || 0)));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = ids[j * (nu + 1) + i];
    tgt.quad(a, a + 1, a + nu + 2, a + nu + 1);
  }
  if (o.back) { // second, flipped copy (thin double sided ornament)
    const cp = new GB(); cp.merge(tgt);
    for (let k = 0; k < cp.n.length; k++) cp.n[k] = -cp.n[k];
    for (let k = 0; k < cp.i.length; k += 3) { const x = cp.i[k + 1]; cp.i[k + 1] = cp.i[k + 2]; cp.i[k + 2] = x; }
    for (let k = 0; k < cp.nv; k++) { cp.p[k * 3] += cp.n[k * 3] * o.back; cp.p[k * 3 + 1] += cp.n[k * 3 + 1] * o.back; cp.p[k * 3 + 2] += cp.n[k * 3 + 2] * o.back; }
    tgt.merge(cp);
  }
  if (own) g.merge(tgt, o.mat || null);
  return g;
}
/** Tube along a list of points (Catmull-Rom). rad may be a function of t in 0..1. */
function tube(g, points, rad, o = {}) {
  const curve = new THREE.CatmullRomCurve3(points, !!o.closed, 'centripetal');
  const n = o.n || 24, rs = o.rs || 6;
  const fr = curve.computeFrenetFrames(n, !!o.closed);
  const P = new V3(), N = new V3(), C = new V3();
  const tgt = o.mat ? new GB() : g; const ids = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; curve.getPointAt(t, C);
    const r = typeof rad === 'function' ? rad(t) : rad;
    for (let k = 0; k <= rs; k++) {
      const a = k / rs * PI * 2;
      N.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a)).normalize();
      P.copy(C).addScaledVector(N, r);
      ids.push(tgt.v(P, N, t, k / rs, o.mid || 0));
    }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < rs; k++) { const a = ids[i * (rs + 1) + k]; tgt.quad(a, a + 1, a + rs + 2, a + rs + 1); }
  if (o.mat) g.merge(tgt, o.mat);
  return g;
}
/** Ribbed scallop shell fan (in the XY plane, hinge at the origin, opening towards +Y, relief towards +Z). */
function shellFan(g, o = {}) {
  const ribs = o.ribs || 9, spread = (o.spread || 80) * D2R, rad = o.rad || 0.2, cup = o.cup === undefined ? 0.25 : o.cup, amp = o.amp === undefined ? 0.06 : o.amp;
  surf(g, (u, v, P) => {
    const th = (u * 2 - 1) * spread, k = Math.abs(Math.sin(th / spread * ribs * PI / 2));
    const rr = (0.1 + 0.9 * v) * (1 - 0.07 * (1 - k) * v);
    const z = (amp * (0.35 + 0.65 * k) * v + cup * v * v) * rad;
    P.set(Math.sin(th) * rr * rad, Math.cos(th) * rr * rad, z);
  }, ribs * 6, o.nv || 6, { mid: o.mid || 0, face: new V3(0, rad * 0.5, 10), mat: o.mat, back: o.back });
  return g;
}

// ---------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------
const ARCH_VPARS = /* glsl */`attribute float aM; varying float vM;`;
const ARCH_VMAIN = /* glsl */`vM = aM;`;
const ARCH_FPARS = /* glsl */`
varying float vM;
#ifndef SHADOW_PASS
void archSurf(float mId, vec3 p, inout Surf s){
  float m = mId + 0.5;
  if (m < 1.0) {                 // ivory plaster
    float n = fbm3(p * vec3(1.1, 0.7, 1.1));
    s.albedo = vec3(0.80, 0.745, 0.65) * (0.92 + 0.16 * n);
    s.rough = 0.82; s.spec = 0.5;
  } else if (m < 2.0) {          // gilding
    float n = vnoise3(p * 46.0);
    s.albedo = vec3(1.0, 0.74, 0.32); s.metal = 0.88; s.rough = 0.30 + 0.16 * n;
  } else if (m < 3.0) {          // pale veined marble (columns)
    vec3 q = p * vec3(1.7, 0.5, 1.7);
    float w = fbm3(q + 3.7);
    float vein = 1.0 - smoothstep(0.0, 0.16, abs(sin(q.y * 2.3 + q.x * 1.3 + w * 7.0)));
    s.albedo = mix(vec3(0.84, 0.80, 0.75), vec3(0.60, 0.55, 0.58), vein * 0.5) * (0.92 + 0.14 * w);
    s.rough = 0.34;
  } else if (m < 4.0) {          // dome blue
    float n = vnoise3(p * 3.0);
    s.albedo = vec3(0.16, 0.25, 0.52) * (0.9 + 0.2 * n); s.rough = 0.75; s.spec = 0.5;
  } else if (m < 5.0) {          // deep dome blue
    float n = vnoise3(p * 3.0);
    s.albedo = vec3(0.085, 0.14, 0.36) * (0.9 + 0.2 * n); s.rough = 0.7; s.spec = 0.5;
  } else if (m < 6.0) {          // candle wax
    s.albedo = vec3(0.93, 0.86, 0.70); s.rough = 0.45; s.wrap = 0.5; s.emissive = vec3(0.10, 0.045, 0.012);
  } else if (m < 7.0) {          // dark polished wood
    float g = vnoise3(p * vec3(3.0, 40.0, 3.0));
    s.albedo = vec3(0.16, 0.075, 0.04) * (0.8 + 0.4 * g); s.rough = 0.35;
  } else if (m < 8.0) {          // ivory lacquer
    s.albedo = vec3(0.86, 0.80, 0.69); s.rough = 0.28;
  } else if (m < 9.0) {          // midnight velvet
    s.albedo = vec3(0.045, 0.06, 0.20); s.rough = 0.95; s.sheen = vec3(0.25, 0.32, 0.7); s.wrap = 0.4; s.spec = 0.2;
  } else if (m < 10.0) {         // blush velvet
    s.albedo = vec3(0.80, 0.36, 0.42); s.rough = 0.95; s.sheen = vec3(1.0, 0.7, 0.72) * 0.6; s.wrap = 0.45; s.spec = 0.2;
  } else if (m < 11.0) {         // glowing trim (emissive set by the caller)
    s.albedo = vec3(1.0, 0.8, 0.45); s.metal = 0.6; s.rough = 0.35;
  } else {                       // cool grey stone
    float n = fbm3(p * 2.2);
    s.albedo = vec3(0.56, 0.55, 0.56) * (0.85 + 0.3 * n); s.rough = 0.8; s.spec = 0.5;
  }
}
#endif
`;
function archMat(o = {}) {
  return makeMat({
    name: o.name || 'arch', vertPars: ARCH_VPARS + (o.vertPars || ''), vertMain: ARCH_VMAIN + (o.vertMain || ''),
    fragPars: ARCH_FPARS + (o.fragPars || ''), surface: (o.pre || '') + `archSurf(vM, vWP, s);` + (o.post || ''),
    shq: o.shq === undefined ? 2 : o.shq, side: o.side, uniforms: o.uniforms, defines: o.defines, depthTest: o.depthTest,
  });
}

// ---------------------------------------------------------------------------------------------
// Apse wall
// ---------------------------------------------------------------------------------------------
const WIN = { ac: LAYOUT.windowAngle, hw: LAYOUT.windowHalfW, y0: LAYOUT.windowSillY, yr: LAYOUT.windowRectH, depth: 0.5, glass: 0.3 };
const NICHE = { ac: 0, hw: 0.84, y0: 1.07, yr: 2.46, depth: 0.5 };
// opening frame: point at lateral offset u, height y and distance w from the apse axis
function openFrame(o) {
  const D = new V3(Math.sin(o.ac), 0, -Math.cos(o.ac)), U = tang(o.ac);
  return { D, U, at: (u, y, w, out = new V3()) => out.set(AX + D.x * w + U.x * u, y, AZ + D.z * w + U.z * u), wOn: (u) => Math.sqrt(R * R - u * u) };
}
// point on the wall surface at lateral offset u from an opening axis + its inward normal
function onWallU(fr, u, y) { const w = fr.wOn(u); const P = fr.at(u, y, w); const N = new V3(AX - P.x, 0, AZ - P.z).normalize(); return { P, N }; }

function buildShell(g) {
  const col = (a, y0, y1) => { const N = inward(a); return [g.v(pol(a, R, y0), N, a * R, y0, M.PLASTER), g.v(pol(a, R, y1), N, a * R, y1, M.PLASTER)]; };
  const plain = (a0, a1) => {
    const n = Math.max(1, Math.ceil((a1 - a0) / (2 * D2R)));
    let prev = col(a0, 0, WH);
    for (let i = 1; i <= n; i++) { const c = col(a0 + (a1 - a0) * i / n, 0, WH); g.quad(prev[0], c[0], c[1], prev[1]); prev = c; }
  };
  const opening = (o) => {
    const n = 30; let pl = null, pu = null;
    for (let i = 0; i <= n; i++) {
      const u = -o.hw * Math.cos(PI * i / n), a = o.ac + Math.asin(u / R);
      const yt = o.y0 + o.yr + Math.sqrt(Math.max(0, o.hw * o.hw - u * u));
      const lo = col(a, 0, o.y0), up = col(a, yt, WH);
      if (pl) { g.quad(pl[0], lo[0], lo[1], pl[1]); g.quad(pu[0], up[0], up[1], pu[1]); }
      pl = lo; pu = up;
    }
  };
  const dW = Math.asin(WIN.hw / R), dN = Math.asin(NICHE.hw / R);
  plain(-HA, WIN.ac - dW); opening(WIN); plain(WIN.ac + dW, NICHE.ac - dN); opening(NICHE); plain(NICHE.ac + dN, HA);
}

// plan path of the wall face (y = 0) from the left proscenium to the right one; ress > 0 adds projections over the columns
function planPath(ress = 0, ressW = 0.39) {
  const pts = [new V3(-SX, 0, PZ), new V3(-SX, 0, ZR)];
  const arc = (a0, a1) => { const n = Math.max(1, Math.ceil((a1 - a0) / (2 * D2R))); for (let i = 0; i <= n; i++) pts.push(pol(a0 + (a1 - a0) * i / n, R)); };
  if (ress > 0) {
    const d = Math.asin(ressW / R); let a = -HA;
    for (const ac of LAYOUT.columnAngles) {
      arc(a, ac - d);
      const c = pol(ac, R - ress), t = tang(ac);
      pts.push(c.clone().addScaledVector(t, -ressW), c.clone().addScaledVector(t, ressW));
      a = ac + d;
    }
    arc(a, HA);
  } else arc(-HA, HA);
  pts.push(new V3(SX, 0, ZR), new V3(SX, 0, PZ));
  return pts;
}

const PROF_FRAME = [[0.048, 0], [0.044, 0.012], [0.034, 0.021], [0.022, 0.017], [0.01, 0.027], [-0.012, 0.038], [-0.03, 0.038], [-0.038, 0.023], [-0.05, 0.017], [-0.056, 0]];
const PROF_BEAD = [[0.011, 0], [0.008, 0.008], [0, 0.0115], [-0.008, 0.008], [-0.011, 0]];
function onWall(ac, p2) { const pts = [], ups = []; for (const p of p2) { const a = ac + p[0] / R; pts.push(pol(a, R, p[1])); ups.push(inward(a)); } return { pts, ups }; }
// closed panel outline (clockwise seen from the room): concave corners, gently arched top
function panelPath(W, y0, y1, rc, rise, step = 0.13) {
  const pts = [];
  const arc = (cx, cy, r, a0, a1, n) => { for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  arc(-W, y0, rc, 0, PI / 2, 6);
  arc(-W, y1, rc, -PI / 2, 0, 6);
  const w = W - rc, n = Math.ceil(2 * w / step);
  for (let i = 1; i < n; i++) { const x = -w + 2 * w * i / n, k = x / w; pts.push([x, y1 + rise * (1 - k * k)]); }
  arc(W, y1, rc, PI, PI * 1.5, 6);
  arc(W, y0, rc, PI / 2, PI, 6);
  for (let i = 1; i < n; i++) pts.push([w - 2 * w * i / n, y0]);
  return pts;
}
// rocaille cartouche (shell + two C scrolls), local XY on the wall, Z out
function rocaille(g, mat, s = 1) {
  const t = new GB();
  shellFan(t, { ribs: 7, spread: 78, rad: 0.2 * s, cup: 0.3, amp: 0.16, mid: M.GOLD });
  for (const sg of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 14; i++) { const k = i / 14, a = -0.5 + k * 4.6, rr = (0.11 - 0.085 * k) * s; pts.push(new V3(sg * (0.235 * s + Math.cos(a) * rr - 0.06 * s * k), -0.02 * s + Math.sin(a) * rr + 0.05 * s * k, 0.02 * s)); }
    tube(t, pts, (k) => (0.02 - 0.013 * k) * s, { n: 22, rs: 5, mid: M.GOLD });
  }
  t.add(new THREE.SphereGeometry(0.034 * s, 10, 8).translate(0, 0.005 * s, 0.03 * s), null, M.GOLD);
  g.merge(t, mat);
}

function buildWallRelief(g) {
  // skirting + dado rail + entablature follow the whole room perimeter
  const base = planPath(0);
  sweep(g, base, UP, [[0.055, 0], [0.055, 0.13], [0.045, 0.15], [0.04, 0.17], [0.022, 0.19], [0.012, 0.215], [0, 0.22]], { mid: M.PLASTER });
  sweep(g, base, UP, [[0, 0.925], [0.014, 0.93], [0.022, 0.95], [0.04, 0.962], [0.047, 0.975], [0.047, 0.995], [0.034, 1.006], [0.03, 1.02], [0.012, 1.03], [0, 1.04]],
    { mids: [0, 0, 0, 0, 1, 0, 0, 0, 0] });
  const ent = planPath(0.5);
  const E = ENT_Y;
  const entProf = [[0, E], [0.06, E], [0.06, E + 0.085], [0.08, E + 0.09], [0.08, E + 0.17], [0.092, E + 0.178], [0.108, E + 0.195], [0.108, E + 0.215], [0.07, E + 0.222], [0.07, E + 0.4],
    [0.085, E + 0.408], [0.1, E + 0.425], [0.1, E + 0.485], [0.13, E + 0.49], [0.27, E + 0.495], [0.27, E + 0.55], [0.285, E + 0.556], [0.305, E + 0.575], [0.312, E + 0.6], [0, E + 0.6]];
  sweep(g, ent, UP, entProf, { mids: [0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0] });
  // solid cores of the projections over the columns
  for (const ac of LAYOUT.columnAngles) g.add(new THREE.BoxGeometry(0.76, 0.6, 0.6), wallMatrix(ac, E + 0.3, 0.2), M.PLASTER);
  // dentils under the corona
  {
    const box = new THREE.BoxGeometry(0.052, 0.06, 0.04);
    let run = 0, next = 0.05;
    for (let k = 0; k < ent.length - 1; k++) {
      const a = ent[k], b = ent[k + 1], len = a.distanceTo(b), t = new V3().subVectors(b, a).normalize(), e1 = new V3().crossVectors(t, UP);
      const corner = k > 0 && new V3().subVectors(a, ent[k - 1]).normalize().dot(t) < 0.9;
      if (corner) { run = 0; next = 0.06; }
      while (next < run + len - (k < ent.length - 2 && new V3().subVectors(ent[k + 2], b).normalize().dot(t) < 0.9 ? 0.04 : 0)) {
        const o = a.clone().addScaledVector(t, next - run).addScaledVector(e1, 0.118); o.y = E + 0.455;
        g.add(box.clone(), basisMatrix(t, UP, e1, o), M.PLASTER);
        next += 0.105;
      }
      run += len;
    }
  }
  // tall panels in the plain bays
  const bays = [[-30, 0.87], [30, 0.87], [60, 0.87], [-88.2, 0.6], [88.2, 0.6]];
  for (const [deg, W] of bays) {
    const ac = deg * D2R;
    const fr = onWall(ac, panelPath(W, 1.25, 4.66, 0.15, 0.13));
    sweep(g, fr.pts, fr.ups, PROF_FRAME, { closed: true, mid: M.PLASTER });
    const bd = onWall(ac, panelPath(W - 0.105, 1.355, 4.555, 0.15, 0.115));
    sweep(g, bd.pts, bd.ups, PROF_BEAD, { closed: true, mid: M.GOLD });
    rocaille(g, wallMatrix(ac, 4.66 + 0.13 - 0.035, 0.03), 0.92);
  }
  // small dado panels under every bay
  for (const [deg, W] of [[-30, 0.87], [30, 0.87], [60, 0.87], [-60, 0.87], [0, 0.87], [-88.2, 0.6], [88.2, 0.6]]) {
    const fr = onWall(deg * D2R, panelPath(W, 0.33, 0.83, 0.06, 0.0));
    sweep(g, fr.pts, fr.ups, [[0.026, 0], [0.02, 0.012], [0.006, 0.016], [-0.008, 0.016], [-0.022, 0.01], [-0.028, 0]], { closed: true, mid: M.PLASTER });
  }
}

// ---------------------------------------------------------------------------------------------
// Columns (fluted shaft, attic base, leafy capital)
// ---------------------------------------------------------------------------------------------
function flutedShaft(t, y0, y1, r0, r1) {
  const NF = 20, fd = 0.024, hwA = 0.78 * PI / NF;
  const rAt = (y) => { const k = (y - y0) / (y1 - y0); return r0 - (r0 - r1) * k * k; };
  const fAt = (y) => { const e = Math.min(clamp((y - (y0 + 0.07)) / 0.09, 0, 1), clamp(((y1 - 0.05) - y) / 0.09, 0, 1)); return Math.sqrt(1 - (1 - e) * (1 - e)); };
  const ys = [y0, y0 + 0.07, y0 + 0.085, y0 + 0.11, y0 + 0.135, y0 + 0.16];
  for (let i = 1; i <= 5; i++) ys.push(mix(y0 + 0.16, y1 - 0.14, i / 6));
  ys.push(y1 - 0.14, y1 - 0.115, y1 - 0.09, y1 - 0.065, y1 - 0.05, y1);
  const phis = [-1, -0.82, -0.48, 0, 0.48, 0.82, 1];
  const pos = (thc, phi, y, out) => { const th = thc + phi * hwA, r = rAt(y) - fd * fAt(y) * Math.sqrt(Math.max(0, 1 - phi * phi)); return out.set(r * Math.sin(th), y, r * Math.cos(th)); };
  const P = new V3(), A = new V3(), B = new V3(), N = new V3();
  for (let f = 0; f < NF; f++) {
    const thc = (f + 0.5) / NF * PI * 2;
    const back = Math.abs(thc - PI) < 40 * D2R;
    // channel
    const ids = [];
    for (let j = 0; j < ys.length; j++) for (let i = 0; i < phis.length; i++) {
      const y = ys[j]; let phi = phis[i];
      if (back) { const th = thc + phi * hwA, r = rAt(y); P.set(r * Math.sin(th), y, r * Math.cos(th)); N.set(Math.sin(th), 0, Math.cos(th)); }
      else {
        pos(thc, phi, y, P);
        const e = 0.02, pa = clamp(phi + e, -1, 1), pb = clamp(phi - e, -1, 1);
        // keep away from the infinite slope at the arris for a stable normal
        pos(thc, clamp(pa, -0.985, 0.985), y, A); pos(thc, clamp(pb, -0.985, 0.985), y, B); A.sub(B);
        const yy = clamp(y, y0 + 0.004, y1 - 0.004);
        const C2 = pos(thc, clamp(phi, -0.985, 0.985), yy + 0.004, new V3()), D2 = pos(thc, clamp(phi, -0.985, 0.985), yy - 0.004, new V3()); C2.sub(D2);
        N.crossVectors(C2, A).normalize();
        if (N.x * P.x + N.z * P.z < 0) N.negate();
      }
      ids.push(t.v(P, N, f / NF, (y - y0) / (y1 - y0), M.MARBLE));
    }
    const w = phis.length;
    for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < w - 1; i++) { const a = ids[j * w + i]; t.quad(a, a + 1, a + w + 1, a + w); }
    // fillet between this flute and the next
    const th0 = thc + hwA, th1 = thc + PI * 2 / NF - hwA; let pa = -1, pb = -1;
    for (let j = 0; j < ys.length; j++) {
      const y = ys[j], r = rAt(y);
      N.set(Math.sin(th0), 0, Math.cos(th0)); P.set(r * N.x, y, r * N.z); const ia = t.v(P, N, 0, 0, M.MARBLE);
      N.set(Math.sin(th1), 0, Math.cos(th1)); P.set(r * N.x, y, r * N.z); const ib = t.v(P, N, 0, 0, M.MARBLE);
      if (j > 0) t.quad(pa, pb, ib, ia);
      pa = ia; pb = ib;
    }
  }
}
function capitalLeaf(t, ang, y0, h, w, curl) {
  const rb = (y) => 0.228 + 0.075 * Math.pow(clamp((y - 4.44) / 0.48, 0, 1), 2);
  surf(t, (u, v, P) => {
    const s = u * 2 - 1;
    const wv = w * (0.5 + 0.75 * v - 1.2 * v * v * v) * (1 + 0.09 * Math.sin(v * 15.0));
    let out, y;
    const vk = 0.62;
    if (v <= vk) { out = 0.006 + 0.03 * v / vk; y = y0 + h * 0.8 * v / vk; }
    else { const th = (v - vk) / (1 - vk) * 2.7; out = 0.036 + curl * (1 - Math.cos(th)); y = y0 + h * 0.8 + curl * Math.sin(th); }
    out += 0.035 * s * s * (0.3 + v) - 0.008 * (1 - Math.abs(s)) * (1 - v);
    const rad = rb(y) + out, a = ang + s * wv / Math.max(rad, 0.2);
    P.set(rad * Math.sin(a), y, rad * Math.cos(a));
  }, 6, 10, { mid: M.GOLD, away: new V3(0, y0 + h * 0.5, 0), back: 0.004 });
}
function buildColumn(g, ac) {
  const t = new GB();
  const y0 = 0.4, y1 = 4.4;
  t.add(new THREE.BoxGeometry(0.8, 0.13, 0.8).translate(0, 0.065, 0), null, M.MARBLE);
  const bp = [[0.37, 0.13]];
  profArc(bp, 0.362, 0.172, 0.042, -PI / 2, PI / 2, 6);
  bp.push([0.345, 0.214], [0.345, 0.226], [0.328, 0.234], [0.318, 0.25], [0.32, 0.266], [0.333, 0.276], [0.343, 0.278], [0.343, 0.288]);
  profArc(bp, 0.334, 0.314, 0.026, -PI / 2, PI / 2, 5);
  bp.push([0.308, 0.34], [0.308, 0.352], [0.292, 0.36], [0.279, 0.378], [0.272, y0]);
  lathe(t, bp, { segs: 36, mid: M.MARBLE, mids: bp.map((p, i) => (i >= 17 && i <= 22 ? M.GOLD : M.MARBLE)) });
  flutedShaft(t, y0, y1, 0.272, 0.232);
  // astragal + bell
  const ap = [[0.232, y1]]; profArc(ap, 0.238, y1 + 0.022, 0.02, -PI / 2, PI / 2, 5); ap.push([0.23, y1 + 0.044]);
  lathe(t, ap, { segs: 32, mid: M.GOLD });
  const bell = []; for (let i = 0; i <= 8; i++) { const k = i / 8; bell.push([0.228 + 0.075 * k * k, 4.44 + 0.48 * k]); }
  bell.push([0.325, 4.925]);
  lathe(t, bell, { segs: 32, mid: M.MARBLE });
  for (let k = 0; k < 8; k++) { capitalLeaf(t, k * PI / 4, 4.45, 0.22, 0.2, 0.05); capitalLeaf(t, (k + 0.5) * PI / 4, 4.47, 0.37, 0.19, 0.062); }
  // corner volutes
  for (let k = 0; k < 4; k++) {
    const ps = PI / 4 + k * PI / 2, e = new V3(Math.sin(ps), 0, Math.cos(ps));
    const pts = [[0.2, 4.62], [0.27, 4.75], [0.365, 4.865], [0.44, 4.905]].map(([r, y]) => e.clone().multiplyScalar(r).setY(y));
    const c = e.clone().multiplyScalar(0.44).setY(4.832), tm = PI * 2 * 1.3;
    for (let i = 1; i <= 16; i++) { const tt = i / 16 * tm, rho = 0.073 * (1 - 0.8 * i / 16); pts.push(c.clone().addScaledVector(e, Math.sin(tt) * rho).addScaledVector(UP, Math.cos(tt) * rho)); }
    tube(t, pts, (k2) => 0.024 - 0.012 * k2, { n: 34, rs: 5, mid: M.GOLD });
  }
  // abacus with concave sides
  {
    const h = 0.39, cut = 0.05, dip = 0.07, sh = new THREE.Shape();
    const cs = [[h - cut, -h], [h, -h + cut], [h, h - cut], [h - cut, h], [-h + cut, h], [-h, h - cut], [-h, -h + cut], [-h + cut, -h]];
    sh.moveTo(cs[7][0], cs[7][1]);
    sh.quadraticCurveTo(0, -h + dip * 2, cs[0][0], cs[0][1]); sh.lineTo(cs[1][0], cs[1][1]);
    sh.quadraticCurveTo(h - dip * 2, 0, cs[2][0], cs[2][1]); sh.lineTo(cs[3][0], cs[3][1]);
    sh.quadraticCurveTo(0, h - dip * 2, cs[4][0], cs[4][1]); sh.lineTo(cs[5][0], cs[5][1]);
    sh.quadraticCurveTo(-h + dip * 2, 0, cs[6][0], cs[6][1]); sh.lineTo(cs[7][0], cs[7][1]);
    const ge = new THREE.ExtrudeGeometry(sh, { depth: 0.075, bevelEnabled: false, curveSegments: 8 });
    ge.rotateX(-PI / 2); ge.translate(0, 4.925, 0);
    t.add(ge, null, M.MARBLE);
    for (let k = 0; k < 4; k++) t.add(new THREE.SphereGeometry(0.04, 8, 6).scale(1, 1, 0.5).translate(0, 4.962, h - dip + 0.005).rotateY(k * PI / 2), null, M.GOLD);
  }
  g.merge(t, wallMatrix(ac, 0, R - COL_R));
}

// ---------------------------------------------------------------------------------------------
// Half dome with coffers, forestage vault and the big arch between them
// ---------------------------------------------------------------------------------------------
const DOME_C = new V3(AX, WH, AZ);
const sph = (az, el, rad, out = new V3()) => out.set(DOME_C.x + rad * Math.cos(el) * Math.sin(az), DOME_C.y + rad * Math.sin(el), DOME_C.z - rad * Math.cos(el) * Math.cos(az));
function star3D(g, mat, rad, pts = 5, mid = M.GOLD) {
  const t = new GB(), c = new V3(0, 0, rad * 0.3), P = new V3(), N = new V3();
  const ring = [];
  for (let i = 0; i < pts * 2; i++) { const a = i / (pts * 2) * PI * 2, r = i % 2 ? rad * 0.42 : rad; ring.push(new V3(Math.sin(a) * r, Math.cos(a) * r, 0)); }
  for (let i = 0; i < pts * 2; i++) {
    const a = ring[i], b = ring[(i + 1) % (pts * 2)];
    N.crossVectors(P.subVectors(b, a), new V3().subVectors(c, a)).normalize(); if (N.z < 0) N.negate();
    const ia = t.v(a, N, 0, 0, mid), ib = t.v(b, N, 0, 0, mid), ic = t.v(c, N, 0, 0, mid);
    t.tri(ia, ib, ic);
  }
  g.merge(t, mat);
}
function buildDome(g) {
  const rows = [6, 20.6, 33.95, 45.5, 55.0, 62.7].map((d) => d * D2R);
  const cellAz = 15 * D2R, nCells = 15, az0 = -112.5 * D2R;
  const P = new V3(), N = new V3();
  const smoothN = (p, out) => out.subVectors(DOME_C, p).normalize();
  // drum band between the cornice and the first coffer row
  { const n = 90; let pa = -1, pb = -1;
    for (let i = 0; i <= n; i++) { const az = az0 + (nCells * cellAz) * i / n;
      sph(az, 0, R, P); const ia = g.v(P, smoothN(P, N), 0, 0, M.PLASTER); sph(az, rows[0], R, P); const ib = g.v(P, smoothN(P, N), 0, 0, M.PLASTER);
      if (i > 0) g.quad(pa, ia, ib, pb); pa = ia; pb = ib; } }
  const bd = [0, 0.085, 0.13, 0.2, 0.235], bh = [0, 0, -0.09, -0.09, -0.14];
  const hAt = (d) => { for (let i = 1; i < bd.length; i++) if (d <= bd[i] + 1e-6) return bh[i - 1] + (bh[i] - bh[i - 1]) * (d - bd[i - 1]) / (bd[i] - bd[i - 1]); return bh[bh.length - 1]; };
  const breaks = (W) => { const fw = W - 2 * bd[4], k = Math.max(1, Math.round(fw / 0.24)); const out = bd.slice(); for (let i = 1; i < k; i++) out.push(bd[4] + fw * i / k); for (let i = bd.length - 1; i >= 0; i--) out.push(W - bd[i]); return out; };
  const Q = [new V3(), new V3(), new V3(), new V3()], FN = new V3(), e1 = new V3(), e2 = new V3();
  for (let r = 0; r < rows.length - 1; r++) {
    const el0 = rows[r], el1 = rows[r + 1], em = (el0 + el1) / 2, cw = cellAz * R * Math.cos(em), ch = (el1 - el0) * R;
    const ts = breaks(cw), ss = breaks(ch);
    for (let c = 0; c < nCells; c++) {
      const a0 = az0 + c * cellAz;
      for (let j = 0; j < ss.length - 1; j++) for (let i = 0; i < ts.length - 1; i++) {
        const cu = [ts[i], ts[i + 1], ts[i + 1], ts[i]], cv = [ss[j], ss[j], ss[j + 1], ss[j + 1]], hs = [];
        for (let k = 0; k < 4; k++) { const h = Math.max(hAt(Math.min(cu[k], cw - cu[k])), hAt(Math.min(cv[k], ch - cv[k]))); hs.push(h); sph(a0 + cu[k] / cw * cellAz, el0 + cv[k] / ch * (el1 - el0), R - h, Q[k]); }
        const hmin = Math.min(...hs), hmax = Math.max(...hs), flat = hmax - hmin < 1e-5;
        const mid = flat ? (hmax > -0.01 ? M.PLASTER : hmax > -0.1 ? M.BLUE : M.DEEP) : (hmax > -0.01 ? M.GOLD : M.BLUE);
        let order = [0, 1, 2, 3];
        if (!flat) { // split along the diagonal that contains the odd corner (mitre)
          const odd = hs.findIndex((h, k) => hs.filter((x) => Math.abs(x - h) < 1e-5).length === 1);
          if (odd === 1 || odd === 3) order = [1, 2, 3, 0];
        }
        const tri = (ia, ib, ic) => {
          if (flat) { const ids = [ia, ib, ic].map((k) => g.v(Q[k], smoothN(Q[k], N), 0, 0, mid)); g.tri(ids[0], ids[1], ids[2]); }
          else { FN.crossVectors(e1.subVectors(Q[ib], Q[ia]), e2.subVectors(Q[ic], Q[ia])).normalize(); if (FN.dot(smoothN(Q[ia], N)) < 0) FN.negate();
            const ids = [ia, ib, ic].map((k) => g.v(Q[k], FN, 0, 0, mid)); g.tri(ids[0], ids[1], ids[2]); }
        };
        tri(order[0], order[1], order[2]); tri(order[0], order[2], order[3]);
      }
      // gold star in the coffer
      const azc = a0 + cellAz / 2, pc = sph(azc, em, R + 0.135);
      const Z = new V3().subVectors(DOME_C, pc).normalize(), X = new V3(Math.cos(azc), 0, Math.sin(azc)), Y = new V3().crossVectors(Z, X);
      star3D(g, basisMatrix(X, Y, Z, pc), Math.min(cw, ch) * 0.2, (r + c) % 2 ? 4 : 5);
    }
  }
  // cap: closing rib, gilded bevel, deep blue field with a sunburst around the pole
  const capE = [rows[5], rows[5] + 0.085 / R, rows[5] + 0.13 / R], capH = [0, 0, -0.06], capM = [M.PLASTER, M.GOLD];
  const nA = 96;
  for (let k = 0; k < 2; k++) { let pa = -1, pb = -1;
    for (let i = 0; i <= nA; i++) { const az = i / nA * PI * 2;
      sph(az, capE[k], R - capH[k], P); const ia = g.v(P, smoothN(P, N), 0, 0, capM[k]); sph(az, capE[k + 1], R - capH[k + 1], P); const ib = g.v(P, smoothN(P, N), 0, 0, capM[k]);
      if (i > 0) g.quad(pa, ia, ib, pb); pa = ia; pb = ib; } }
  surf(g, (u, v, out) => sph(u * PI * 2, mix(capE[2], PI / 2, v), R + 0.06, out), nA, 8, { mid: M.DEEP, face: DOME_C });
  const rayP = (az, el, lift) => sph(az, el, R + 0.058 - lift);
  for (let k = 0; k < 32; k++) {
    const az = k / 32 * PI * 2, long = k % 2 === 0, eb = 86.6 * D2R, emid = 84.2 * D2R, et = (long ? 67.5 : 75.5) * D2R;
    const wA = (w, el) => w / (R * Math.cos(el));
    const bl = rayP(az - wA(0.055, eb), eb, 0), br = rayP(az + wA(0.055, eb), eb, 0), ml = rayP(az - wA(long ? 0.085 : 0.06, emid), emid, 0), mr = rayP(az + wA(long ? 0.085 : 0.06, emid), emid, 0);
    const tip = rayP(az, et, 0), rb = rayP(az, eb, 0.03), rm = rayP(az, emid, 0.035);
    const face = (a, b, c) => { FN.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize(); if (FN.dot(smoothN(a, N)) < 0) FN.negate(); g.tri(g.v(a, FN, 0, 0, M.GOLD), g.v(b, FN, 0, 0, M.GOLD), g.v(c, FN, 0, 0, M.GOLD)); };
    face(bl, ml, rm); face(bl, rm, rb); face(br, rm, mr); face(br, rb, rm); face(ml, tip, rm); face(mr, rm, tip);
  }
  { // boss at the pole
    const bp = [[0.0, -0.16], [0.07, -0.15], [0.12, -0.11], [0.15, -0.075], [0.2, -0.07], [0.22, -0.04], [0.3, -0.035], [0.34, 0.0]];
    lathe(g, bp, { segs: 28, mid: M.GOLD, left: true, mat: new M4().makeTranslation(DOME_C.x, DOME_C.y + R + 0.06, DOME_C.z) });
  }
}
function buildVault(g) {
  // forestage barrel vault (radius SX) between the big arch and the proscenium
  surf(g, (u, v, out) => out.set(Math.cos(u * PI) * SX, WH + Math.sin(u * PI) * SX, mix(ZR, PZ, v)), 48, 1, { mid: M.DEEP, face: new V3(0, WH, 2) });
  // arch face between dome edge and vault
  surf(g, (u, v, out) => { const r = mix(XR, SX, v); return out.set(Math.cos(u * PI) * r, WH + Math.sin(u * PI) * r, ZR); }, 64, 1, { mid: M.PLASTER, face: new V3(0, WH, 30) });
  const pts = []; for (let i = 0; i <= 64; i++) { const a = i / 64 * PI; pts.push(new V3(Math.cos(a) * XR, WH + Math.sin(a) * XR, ZR)); }
  sweep(g, pts, new V3(0, 0, 1), [[0.48, 0], [0.46, 0.04], [0.4, 0.045], [0.38, 0.03], [0.14, 0.03], [0.12, 0.05], [0.1, 0.065], [0.03, 0.065], [0.0, 0.05], [-0.03, 0.035], [-0.035, -0.06]],
    { mids: [0, 0, 0, 0, 0, 1, 0, 0, 1, 0] });
  // gilded transverse rib on the vault
  const rp = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * PI; rp.push(new V3(Math.cos(a) * SX, WH + Math.sin(a) * SX, (ZR + PZ) / 2)); }
  const rups = rp.map((p) => new V3(-p.x, WH - p.y, 0).normalize());
  sweep(g, rp, rups, [[0.16, 0], [0.14, 0.03], [0.05, 0.035], [0.04, 0.05], [-0.04, 0.05], [-0.05, 0.035], [-0.14, 0.03], [-0.16, 0]], { mids: [0, 0, 1, 1, 1, 0, 0] });
}

// ---------------------------------------------------------------------------------------------
// Floor
// ---------------------------------------------------------------------------------------------
function floorMat() {
  return makeMat({
    name: 'floor',
    fragPars: /* glsl */`
float starD(vec2 p, float n, float ro, float ri, float rot, out float hf){
  float a = atan(p.y, p.x) + rot, seg = 6.2831853 / n;
  float af = mod(a + 0.5 * seg, seg) - 0.5 * seg;
  hf = step(0.0, af);
  float r = length(p); vec2 q = r * vec2(cos(af), abs(sin(af)));
  vec2 T = vec2(ro, 0.0), Vv = ri * vec2(cos(0.5 * seg), sin(0.5 * seg));
  vec2 e = Vv - T; vec2 nn = normalize(vec2(-e.y, e.x)); if (dot(-T, nn) < 0.0) nn = -nn;
  return dot(q - T, nn);
}
vec3 wood(vec3 base, vec2 p, vec2 dir, float h){
  vec2 q = vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x)));
  float g = vnoise2(vec2(q.x * 2.2, q.y * 70.0) + h * 53.0);
  float g2 = vnoise2(vec2(q.x * 0.9, q.y * 9.0) + h * 17.0);
  return base * (0.78 + 0.3 * h) * (0.86 + 0.2 * g + 0.12 * g2);
}`,
    surface: /* glsl */`
vec2 p = vWP.xz;
float rr = length(p);
vec2 qa = p - vec2(${AX.toFixed(3)}, ${AZ.toFixed(3)});
float dWall = (qa.y < 0.0) ? ${R.toFixed(3)} - length(qa) : ${R.toFixed(3)} - abs(qa.x);
vec3 oak = vec3(0.47, 0.27, 0.12), walnut = vec3(0.15, 0.072, 0.036), maple = vec3(0.78, 0.56, 0.30), cherry = vec3(0.42, 0.15, 0.075);
vec3 col; float seam = 0.0; float h = 0.5;
if (rr < 1.66) {
  float ang = atan(p.y, p.x);
  if (rr < 1.47) {
    float hf1, hf2;
    float d1 = starD(p, 8.0, 1.40, 0.40, 0.0, hf1);
    float d2 = starD(p, 8.0, 1.02, 0.44, 0.3926991, hf2);
    vec2 rd = p / max(rr, 1e-3);
    if (rr < 0.17) { col = wood(walnut, p, vec2(1.0, 0.0), 0.5); seam = smoothstep(0.155, 0.17, rr); }
    else if (d1 > 0.0) { h = hf1; col = wood(mix(maple, walnut * 1.5, hf1), p, rd, 0.4 + 0.3 * hf1); seam = 1.0 - smoothstep(0.0, 0.007, d1); }
    else if (d2 > 0.0) { h = hf2; col = wood(mix(cherry, oak * 1.25, hf2), p, rd, 0.5); seam = 1.0 - smoothstep(0.0, 0.007, d2); }
    else { float k = floor(ang / 6.2831853 * 48.0); h = hash11(k + 3.0); col = wood(oak * 1.12, p, rd, h); seam = smoothstep(0.46, 0.5, abs(fract(ang / 6.2831853 * 48.0) - 0.5)) * 0.6; }
  } else {
    float k = (rr - 1.47) / 0.19;
    col = wood(walnut, p, vec2(-p.y, p.x) / rr, 0.5);
    float line = smoothstep(0.045, 0.03, abs(k - 0.16)) + smoothstep(0.045, 0.03, abs(k - 0.84));
    float bz = abs(fract(ang / 6.2831853 * 64.0) - 0.5) * 2.0 + abs(k - 0.5) * 3.4;
    col = mix(col, maple * 0.95, max(line, 1.0 - smoothstep(0.82, 0.9, bz)));
    h = 0.3;
  }
} else if (dWall < 0.92) {
  float tcoord = (qa.y < 0.0) ? atan(qa.x, -qa.y) * ${(R - 0.6).toFixed(3)} : (sign(qa.x) * (${(PI / 2 * (R - 0.6)).toFixed(3)} + qa.y));
  vec2 tdir = (qa.y < 0.0) ? normalize(vec2(-qa.y, qa.x)) * vec2(-1.0, -1.0) : vec2(0.0, 1.0);
  if (dWall > 0.56) {
    float k = (dWall - 0.56) / 0.36;
    col = wood(walnut, p, tdir, 0.5);
    float line = smoothstep(0.05, 0.03, abs(k - 0.12)) + smoothstep(0.05, 0.03, abs(k - 0.88));
    float bz = abs(fract(tcoord / 0.42) - 0.5) * 2.0 * 0.9 + abs(k - 0.5) * 3.2;
    col = mix(col, maple * 0.92, max(line, 1.0 - smoothstep(0.8, 0.88, bz)));
    h = 0.3;
  } else {
    float row = floor(dWall / 0.094); float al = tcoord / 0.75 + row * 0.37;
    h = hash21(vec2(row, floor(al)));
    col = wood(oak, p, tdir, h);
    seam = max(smoothstep(0.44, 0.5, abs(fract(dWall / 0.094) - 0.5)), smoothstep(0.492, 0.5, abs(fract(al) - 0.5)));
  }
} else {
  float cw = 0.5; float cx = p.x / cw; float ci = floor(cx); float fx = fract(cx) - 0.5;
  float sg = mod(ci, 2.0) < 0.5 ? 1.0 : -1.0;
  float al = (p.y + sg * fx * cw) / 0.088;
  h = hash21(vec2(ci, floor(al)));
  col = wood(oak, p, normalize(vec2(1.0, -sg)), h);
  seam = max(smoothstep(0.45, 0.5, abs(fract(al) - 0.5)), smoothstep(0.485, 0.5, abs(fx)));
}
col *= 1.0 - 0.45 * seam;
s.albedo = col;
s.rough = 0.2 + 0.1 * h + 0.3 * seam;
s.N = normalize(s.N + vec3(h - 0.5, 0.0, fract(h * 7.3) - 0.5) * 0.012);
s.ao = mix(0.55, 1.0, smoothstep(0.0, 0.55, dWall));
`,
  });
}

// ---------------------------------------------------------------------------------------------
// buildStage
// ---------------------------------------------------------------------------------------------
export function buildStage(engine) {
  const group = new THREE.Group(); group.name = 'stage';
  engine.scene.add(group);
  const updaters = [];

  const matArch = archMat({ name: 'arch' });
  const matDome = archMat({ name: 'dome', pre: `if (vWP.z > ${(ZR + 0.004).toFixed(4)}) discard;` });

  // --- static, non-casting architecture (wall shell, relief, vault) ---
  const gWall = new GB();
  buildShell(gWall);
  sweep(gWall, [new V3(-SX, 0, PZ), new V3(-SX, 0, ZR), new V3(-XR, 0, ZR)], UP, [[0, 0], [0, WH]], { mid: M.PLASTER });
  sweep(gWall, [new V3(XR, 0, ZR), new V3(SX, 0, ZR), new V3(SX, 0, PZ)], UP, [[0, 0], [0, WH]], { mid: M.PLASTER });
  buildWallRelief(gWall);
  buildVault(gWall);
  const wall = mk(gWall.build(), matArch, { orb: false }); wall.name = 'wall'; group.add(wall);

  const gDome = new GB(); buildDome(gDome);
  const dome = mk(gDome.build(), matDome, { orb: false }); dome.name = 'dome'; group.add(dome);

  // --- casting architecture (columns) ---
  const gCast = new GB();
  for (const ac of LAYOUT.columnAngles) buildColumn(gCast, ac);
  const cast = mk(gCast.build(), matArch); cast.name = 'columns'; group.add(cast);

  // --- floor ---
  const fgeo = new THREE.PlaneGeometry(15, 10.6).rotateX(-PI / 2).translate(0, 0, FZ - 5.3);
  const floor = mk(fgeo, floorMat(), { orb: false }); floor.name = 'floor'; group.add(floor);

  // --- ambient / fog ---
  G.uAmbSky.value.copy(lin(0x2a3360, 0.62));
  G.uAmbGround.value.copy(lin(0x3d2a22, 0.36));
  G.uFogCol.value.copy(lin(0x0a0d20, 1));
  G.uFogDen.value = 0.010;

  const cabinet = { group: new THREE.Group(), slots: [], setReveal() {}, setGlow() {} };
  group.add(cabinet.group);
  const candles = [];

  function update(dt, t) { for (const u of updaters) u(dt, t); }
  return { group, update, cabinet, candles, bounds: { apseR: R, wallH: WH, domeTop: WH + R, frontZ: FZ } };
}
