// p06 stage: the night palace apse (curved shadow screen), half-dome, moon window, parquet floor,
// proscenium wings with velvet curtains, candles, and the secret display cabinet.
// Everything is real geometry generated procedurally; all materials come from core.makeMat / makeGlow.
import { THREE, G, makeMat, makeGlow, mk, setCast, lin } from './core.js';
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
const M = { PLASTER: 0, GOLD: 1, MARBLE: 2, BLUE: 3, DEEP: 4, WAX: 5, WOOD: 6, LACQ: 7, VBLUE: 8, VBLUSH: 9, GLOWTRIM: 10, STONE: 11, CRYSTAL: 12 };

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
  if (o.caps && !closed) {
    for (let e = 0; e < 2; e++) {
      const vi = e ? n - 1 : 0, t = e ? T[segN - 1] : T[0], up = upAt(vi);
      const E2 = up.clone().addScaledVector(t, -up.dot(t)).normalize(), E1 = new V3().crossVectors(t, E2);
      nn.copy(t).multiplyScalar(e ? 1 : -1);
      let ca = 0, cb = 0; for (const pp of prof) { ca += pp[0]; cb += pp[1]; } ca /= np; cb /= np;
      const ic = g.v(q.copy(pts[vi]).addScaledVector(E1, ca).addScaledVector(E2, cb), nn, 0, 0, mid);
      const ids = prof.map((pp) => g.v(q.copy(pts[vi]).addScaledVector(E1, pp[0]).addScaledVector(E2, pp[1]), nn, 0, 0, mid));
      for (let j = 0; j < np; j++) g.tri(ic, ids[j], ids[(j + 1) % np]);
    }
  }
  return g;
}
// straight bar with a rectangular section (w across, d along `up`)
function bar(g, a, b, up, w, d, mid = 0) {
  return sweep(g, [a, b], up, [[w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2]], { mid, caps: true, smoothProf: 0 });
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
  }, ribs * (o.per || 6), o.nv || 6, { mid: o.mid || 0, face: new V3(0, rad * 0.5, 10), mat: o.mat, back: o.back });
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
    s.albedo = vec3(0.84, 0.80, 0.73) * (0.92 + 0.16 * n);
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
    s.albedo = vec3(0.05, 0.07, 0.25); s.rough = 0.95; s.sheen = vec3(0.25, 0.32, 0.7); s.wrap = 0.4; s.spec = 0.2;
  } else if (m < 10.0) {         // blush velvet
    s.albedo = vec3(0.80, 0.36, 0.42); s.rough = 0.95; s.sheen = vec3(1.0, 0.7, 0.72) * 0.6; s.wrap = 0.45; s.spec = 0.2;
  } else if (m < 11.0) {         // glowing trim (emissive set by the caller)
    s.albedo = vec3(1.0, 0.8, 0.45); s.metal = 0.6; s.rough = 0.35;
  } else if (m < 12.0) {         // cool grey stone
    float n = fbm3(p * 2.2);
    s.albedo = vec3(0.56, 0.55, 0.56) * (0.85 + 0.3 * n); s.rough = 0.8; s.spec = 0.5;
  } else {                       // cut crystal
    s.albedo = vec3(0.92, 0.96, 1.0); s.metal = 1.0; s.rough = 0.07; s.spec = 1.6;
    s.emissive = vec3(0.05, 0.06, 0.09);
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
  const NF = 20, fd = 0.023, hwA = 0.8 * PI / NF;
  const rAt = (y) => { const k = (y - y0) / (y1 - y0); return r0 - (r0 - r1) * k * k; };
  const fAt = (y) => { const e = Math.min(clamp((y - (y0 + 0.07)) / 0.09, 0, 1), clamp(((y1 - 0.05) - y) / 0.09, 0, 1)); return Math.sqrt(1 - (1 - e) * (1 - e)); };
  const ys = [y0, y0 + 0.07, y0 + 0.085, y0 + 0.11, y0 + 0.135, y0 + 0.16];
  for (let i = 1; i <= 3; i++) ys.push(mix(y0 + 0.16, y1 - 0.14, i / 4));
  ys.push(y1 - 0.14, y1 - 0.115, y1 - 0.09, y1 - 0.065, y1 - 0.05, y1);
  const phisF = [-1, -0.72, -0.32, 0.32, 0.72, 1], phisB = [-1, 1];
  const pos = (thc, phi, y, out) => { const th = thc + phi * hwA, r = rAt(y) - fd * fAt(y) * Math.pow(Math.cos(phi * PI / 2), 0.75); return out.set(r * Math.sin(th), y, r * Math.cos(th)); };
  const P = new V3(), A = new V3(), B = new V3(), N = new V3();
  for (let f = 0; f < NF; f++) {
    const thc = (f + 0.5) / NF * PI * 2;
    const back = Math.abs(thc - PI) < 40 * D2R, phis = back ? phisB : phisF;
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
    const wv = w * (1 - 0.22 * v) * Math.sqrt(Math.max(0, 1 - Math.pow(v, 6)));
    let out, y;
    const vk = 0.58;
    if (v <= vk) { out = 0.008 + 0.026 * v / vk; y = y0 + h * 0.8 * v / vk; }
    else { const th = (v - vk) / (1 - vk) * 2.3; out = 0.034 + curl * (1 - Math.cos(th)); y = y0 + h * 0.8 + curl * Math.sin(th); }
    out += 0.016 * (1 - s * s) * Math.sin(PI * Math.min(1, v * 1.15)) - 0.007 * Math.pow(1 - Math.abs(s), 4);
    const rad = rb(y) + out, a = ang + s * wv / Math.max(rad, 0.2);
    P.set(rad * Math.sin(a), y, rad * Math.cos(a));
  }, 4, 9, { mid: M.GOLD, back: curl > 0.05 ? 0.005 : 0 });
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
  lathe(t, bp, { segs: 28, mid: M.MARBLE, mids: bp.map((p, i) => (i >= 17 && i <= 22 ? M.GOLD : M.MARBLE)) });
  flutedShaft(t, y0, y1, 0.272, 0.232);
  // astragal + bell
  const ap = [[0.232, y1]]; profArc(ap, 0.238, y1 + 0.022, 0.02, -PI / 2, PI / 2, 5); ap.push([0.23, y1 + 0.044]);
  lathe(t, ap, { segs: 28, mid: M.GOLD });
  const bell = []; for (let i = 0; i <= 8; i++) { const k = i / 8; bell.push([0.228 + 0.075 * k * k, 4.44 + 0.48 * k]); }
  bell.push([0.325, 4.925]);
  lathe(t, bell, { segs: 28, mid: M.MARBLE });
  for (let k = 0; k < 8; k++) { capitalLeaf(t, k * PI / 4, 4.45, 0.23, 0.088, 0.045); capitalLeaf(t, (k + 0.5) * PI / 4, 4.46, 0.39, 0.08, 0.06); }
  // corner volutes
  for (let k = 0; k < 4; k++) {
    const ps = PI / 4 + k * PI / 2, e = new V3(Math.sin(ps), 0, Math.cos(ps));
    const pts = [[0.2, 4.62], [0.27, 4.75], [0.365, 4.865], [0.44, 4.905]].map(([r, y]) => e.clone().multiplyScalar(r).setY(y));
    const c = e.clone().multiplyScalar(0.44).setY(4.832), tm = PI * 2 * 1.3;
    for (let i = 1; i <= 16; i++) { const tt = i / 16 * tm, rho = 0.073 * (1 - 0.8 * i / 16); pts.push(c.clone().addScaledVector(e, Math.sin(tt) * rho).addScaledVector(UP, Math.cos(tt) * rho)); }
    tube(t, pts, (k2) => 0.024 - 0.012 * k2, { n: 26, rs: 5, mid: M.GOLD });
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
    lathe(g, bp, { segs: 28, mid: M.GOLD, mat: new M4().makeTranslation(DOME_C.x, DOME_C.y + R + 0.06, DOME_C.z) });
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
// Openings: moon window and the shell niche behind the dancer
// ---------------------------------------------------------------------------------------------
const PROF_ARCHI = [[0.062, 0], [0.062, 0.02], [0.046, 0.035], [0.022, 0.035], [0.013, 0.024], [-0.02, 0.024], [-0.03, 0.041], [-0.05, 0.041], [-0.058, 0.02], [-0.064, 0]];
function archPath(o, off, n = 28, drop = 0) {
  const fr = openFrame(o), pts = [], ups = [], hw = o.hw + off, ys = o.y0 + o.yr;
  const add = (u, y) => { const q = onWallU(fr, u, y); pts.push(q.P); ups.push(q.N); };
  add(-hw, o.y0 - drop);
  for (let i = 0; i <= n; i++) { const a = PI - PI * i / n; add(Math.cos(a) * hw, ys + Math.sin(a) * hw); }
  add(hw, o.y0 - drop);
  return { pts, ups };
}
function buildWindow(g) {
  const o = WIN, fr = openFrame(o), hw = o.hw, ys = o.y0 + o.yr, wOut = R + o.depth, wG = R + o.glass;
  const Nin = fr.D.clone().negate();
  // reveal (parallel to the window axis)
  const strip = (list) => { let pa = -1, pb = -1; const N = new V3();
    for (const [u, y, nu, ny] of list) { N.copy(fr.U).multiplyScalar(nu).addScaledVector(UP, ny);
      const ia = g.v(fr.at(u, y, fr.wOn(u) - 0.002), N, u, y, M.STONE), ib = g.v(fr.at(u, y, wOut), N, u, y, M.STONE);
      if (pa >= 0) g.quad(pa, ia, ib, pb); pa = ia; pb = ib; } };
  const sill = []; for (let i = 0; i <= 8; i++) sill.push([-hw + 2 * hw * i / 8, o.y0, 0, 1]); strip(sill);
  strip([[hw, o.y0, -1, 0], [hw, ys, -1, 0]]); strip([[-hw, ys, 1, 0], [-hw, o.y0, 1, 0]]);
  const arch = []; for (let i = 0; i <= 28; i++) { const a = PI * i / 28; arch.push([Math.cos(a) * hw, ys + Math.sin(a) * hw, -Math.cos(a), -Math.sin(a)]); } strip(arch);
  // architrave on the wall face + keystone
  const ap = archPath(o, 0.052, 28, 0.0);
  sweep(g, ap.pts, ap.ups, PROF_ARCHI, { mids: [0, 0, 1, 0, 0, 0, 0, 0, 0] });
  rocaille(g, wallMatrix(o.ac, ys + hw + 0.1, 0.04), 0.9);
  // projecting sill
  const sp = [], su = []; for (let i = 0; i <= 8; i++) { const q = onWallU(fr, -(hw + 0.17) + 2 * (hw + 0.17) * i / 8, o.y0); sp.push(q.P); su.push(UP); }
  sweep(g, sp, UP, [[0, -0.12], [0.03, -0.115], [0.045, -0.085], [0.07, -0.07], [0.1, -0.062], [0.1, -0.012], [0.09, 0.0], [-0.06, 0.0]], { mid: M.STONE, caps: true });
  // mullions at the glazing plane (they match the moon gobo of core.js)
  const at = (u, y) => fr.at(u, y, wG);
  const bw = 0.07, bdp = 0.06;
  bar(g, at(0, o.y0), at(0, ys + hw), Nin, bw, bdp, M.STONE);
  for (let k = 1; k <= 4; k++) { const y = o.y0 + o.yr * k / 4; bar(g, at(-hw, y), at(hw, y), Nin, bw, bdp, M.STONE); }
  for (const a of [PI / 4, PI * 3 / 4]) bar(g, at(0, ys), at(Math.cos(a) * hw, ys + Math.sin(a) * hw), Nin, bw, bdp, M.STONE);
  const rp = []; for (let i = 0; i <= 16; i++) { const a = PI * i / 16; rp.push(at(Math.cos(a) * hw * 0.45, ys + Math.sin(a) * hw * 0.45)); }
  sweep(g, rp, Nin, [[bw / 2, -bdp / 2], [bw / 2, bdp / 2], [-bw / 2, bdp / 2], [-bw / 2, -bdp / 2], [bw / 2, -bdp / 2]], { mid: M.STONE, smoothProf: 0 });
}
function buildNiche(g) {
  const o = NICHE, fr = openFrame(o), hw = o.hw, ys = o.y0 + o.yr, nd = o.depth;
  const room = new V3(AX, 2.5, AZ);
  // curved back
  surf(g, (u, v, P) => { const ph = PI * u, uu = hw * Math.cos(ph); fr.at(uu, mix(o.y0, ys, v), fr.wOn(uu) + nd * Math.sin(ph) + 0.003, P); }, 28, 1, { mid: M.PLASTER, face: room });
  // scallop shell semi-dome (hinge at the back, lobes fanning to the arch)
  const lobes = 11;
  surf(g, (u, v, P) => {
    const al = PI * u, be = PI / 2 * v;
    const k = Math.abs(Math.sin(lobes * al));
    const rho = 1 + 0.085 * Math.cos(be) * (1 - k);
    const uu = hw * Math.cos(al) * Math.cos(be) * rho, yy = ys + hw * Math.sin(al) * Math.cos(be) * rho;
    fr.at(uu, yy, fr.wOn(clamp(uu, -hw, hw)) + nd * Math.sin(be) * (1 + 0.5 * (rho - 1)) + 0.003, P);
  }, lobes * 8, 14, { mid: (u, v) => (Math.abs(Math.sin(lobes * PI * u)) < 0.2 && v < 0.86 ? M.GOLD : M.PLASTER), face: new V3(AX, ys - 0.4, AZ - R + 1.5) });
  // floor of the niche
  { const N = UP, ic = g.v(fr.at(0, o.y0, fr.wOn(0)), N, 0, 0, M.PLASTER); let prev = -1;
    for (let i = 0; i <= 28; i++) { const ph = PI * i / 28, uu = hw * Math.cos(ph); const id = g.v(fr.at(uu, o.y0, fr.wOn(uu) + nd * Math.sin(ph) + 0.003), N, 0, 0, M.PLASTER); if (prev >= 0) g.tri(ic, prev, id); prev = id; }
    const a = g.v(fr.at(hw, o.y0, fr.wOn(hw)), N, 0, 0, M.PLASTER), b = g.v(fr.at(-hw, o.y0, fr.wOn(hw)), N, 0, 0, M.PLASTER); g.tri(ic, a, b); }
  // hinge boss of the shell
  g.add(new THREE.SphereGeometry(0.075, 14, 10).scale(1, 0.8, 0.6), basisMatrix(fr.U, UP, fr.D.clone().negate(), fr.at(0, ys + 0.02, R + nd - 0.02)), M.GOLD);
  // architrave + keystone cartouche, little sill
  const ap = archPath(o, 0.05, 32, 0.0);
  sweep(g, ap.pts, ap.ups, PROF_ARCHI, { mids: [0, 0, 1, 0, 0, 0, 0, 0, 0] });
  rocaille(g, wallMatrix(o.ac, ys + hw + 0.12, 0.04), 1.15);
  const sp = []; for (let i = 0; i <= 10; i++) sp.push(onWallU(fr, -(hw + 0.14) + 2 * (hw + 0.14) * i / 10, o.y0).P);
  sweep(g, sp, UP, [[0, -0.035], [0.05, -0.03], [0.062, -0.018], [0.062, -0.004], [0.055, 0.0], [-0.03, 0.0]], { mid: M.PLASTER, caps: true });
}

// ---------------------------------------------------------------------------------------------
// Night sky behind the window: sky shell, moon, stars, drifting clouds, far hills and a tower
// ---------------------------------------------------------------------------------------------
function buildSky(ctx) {
  const { group } = ctx;
  const fr = openFrame(WIN);
  const C = fr.at(0, WIN.y0 + WIN.yr / 2, R + WIN.glass);
  // the visible moon sits on the main camera's line of sight through the upper window
  const cam = new V3(0, 1.7, 8.6), aim = C.clone().add(new V3(0, 0.6, 0)).addScaledVector(fr.U, 0.33);
  const moonP = cam.clone().addScaledVector(aim.clone().sub(cam), 3.5);
  const uni = { uC: { value: C }, uMoonP: { value: moonP } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(56, 32, 20), makeGlow({
    name: 'sky', side: THREE.BackSide, uniforms: uni, fragPars: `uniform vec3 uC; uniform vec3 uMoonP;`,
    surface: /* glsl */`
      vec3 d = normalize(vWP - uC);
      col = mix(vec3(0.026, 0.042, 0.115), vec3(0.006, 0.010, 0.04), smoothstep(-0.05, 0.55, d.y));
      col += vec3(0.022, 0.034, 0.08) * exp(-max(d.y, 0.0) * 8.0);
      float md = max(dot(-V, normalize(uMoonP - cameraPosition)), 0.0);
      col += vec3(0.30, 0.38, 0.62) * (pow(md, 900.0) * 0.5 + pow(md, 90.0) * 0.16 + pow(md, 12.0) * 0.05);`,
  }));
  sky.position.copy(C); sky.name = 'sky'; group.add(sky);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1.18, 40, 28), makeGlow({
    name: 'moon',
    surface: /* glsl */`
      float n = fbm3(vOP * 1.1 + 4.0); float n2 = fbm3(vOP * 3.3);
      float maria = smoothstep(0.42, 0.62, n);
      col = mix(vec3(1.0, 0.97, 0.86), vec3(0.72, 0.76, 0.86), maria * 0.55) * (0.92 + 0.16 * n2);
      col *= 2.4 * mix(0.7, 1.0, pow(max(dot(N, V), 0.0), 0.45));`,
  }));
  moon.position.copy(moonP); moon.name = 'moon'; group.add(moon);
  // stars: tiny emissive octahedra on the far shell, twinkling
  const NS = 340, stars = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), makeGlow({
    name: 'stars', vertPars: `varying float vS;`, vertMain: `vS = fract(instanceMatrix[3].x * 0.731 + instanceMatrix[3].y * 1.337 + instanceMatrix[3].z * 0.419);`,
    fragPars: `varying float vS;`,
    surface: /* glsl */`
      float tw = 0.55 + 0.9 * pow(0.5 + 0.5 * sin(uTime * (1.2 + 3.5 * vS) + vS * 50.0), 3.0);
      col = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.7), step(0.7, vS)) * tw * (1.5 + 3.5 * fract(vS * 7.7));`,
  }), NS);
  { let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out = fr.D, m = new M4(), q = new THREE.Quaternion(), sc = new V3(), p = new V3();
    const dir0 = moonP.clone().sub(C).normalize();
    for (let i = 0; i < NS; i++) {
      // most stars inside a cone around the usual line of sight, the rest anywhere outside
      let d;
      for (let k = 0; k < 50; k++) {
        d = new V3(rnd() * 2 - 1, rnd() * 1.2 - 0.12, rnd() * 2 - 1).normalize();
        if (d.dot(out) > 0.1 && (i > NS * 0.6 || d.dot(dir0) > 0.8) && d.dot(dir0) < 0.9988) break;
      }
      p.copy(C).addScaledVector(d, 50 + rnd() * 4);
      const s = 0.05 + 0.11 * Math.pow(rnd(), 3.0);
      q.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6)); sc.set(s, s, s);
      stars.setMatrixAt(i, m.compose(p, q, sc));
    }
  }
  stars.frustumCulled = false; stars.name = 'stars'; group.add(stars);
  // clouds: clusters of soft blobs sliding slowly past the window (uv.x = phase, uv.y = speed)
  const gc = new GB();
  { let seed = 99; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const side = new V3().crossVectors(UP, moonP.clone().sub(cam).normalize()).normalize();   // screen-left..right axis seen from the camera
    const fwd = moonP.clone().sub(cam).normalize();
    const defs = [[30, 1.5, 0.02, 1.0], [35, 3.1, 0.36, 0.7], [27, 0.5, 0.64, 1.25], [38, 9.6, 0.83, 0.55], [33, 2.3, 0.5, 0.9], [29, 7.6, 0.2, 0.8], [36, 1.0, 0.9, 0.65]];
    for (const [dist, hgt, ph, spd] of defs) {
      const base = cam.clone().addScaledVector(fwd, dist); base.y = 1.7 + hgt;
      const t = new GB(), nb = 7;
      for (let b = 0; b < nb; b++) {
        const k = b / (nb - 1) - 0.5, rr = (1.1 + rnd() * 0.9) * (1 - 1.3 * k * k) * (dist / 30);
        const geo = new THREE.IcosahedronGeometry(1, 2).scale(rr * 1.7, rr * 0.62, rr);
        geo.translate(k * 6.5 * (dist / 30) + rnd() * 0.5, (rnd() - 0.5) * 0.5 - 0.25 * rr, (rnd() - 0.5) * 1.2);
        t.add(geo, null, 0);
      }
      for (let k = 0; k < t.nv; k++) { t.uv[k * 2] = ph; t.uv[k * 2 + 1] = spd; }
      gc.merge(t, basisMatrix(side, UP, fwd, base));
    }
    uni.uDrift = { value: side.clone() }; uni.uToMoon = { value: fwd.clone() };
  }
  const clouds = new THREE.Mesh(gc.build(), makeGlow({
    name: 'clouds', uniforms: uni, vertPars: `uniform vec3 uDrift;`,
    vertWorld: `wp4.xyz += uDrift * (mod(uTime * 0.11 * uv.y + uv.x * 44.0, 44.0) - 22.0);`,
    fragPars: `uniform vec3 uToMoon;`,
    surface: /* glsl */`
      float l = dot(N, uToMoon) * 0.5 + 0.5;
      float up = N.y * 0.5 + 0.5;
      col = mix(vec3(0.018, 0.028, 0.07), vec3(0.16, 0.21, 0.36), pow(l, 2.0) * 0.8 + up * 0.25);
      col += vec3(0.5, 0.56, 0.75) * pow(1.0 - max(dot(N, V), 0.0), 2.5) * 0.35 * (0.4 + 0.6 * up);`,
  }));
  clouds.frustumCulled = false; clouds.name = 'clouds'; group.add(clouds);
  // far hills + a slender tower with a lit window
  const gh = new GB();
  { const out = fr.D, sideW = fr.U, n = 80;
    const hN = (x) => 0.5 + 0.5 * Math.sin(x * 1.7 + 1.0) * Math.sin(x * 0.63 + 2.0) + 0.25 * Math.sin(x * 4.1);
    surf(gh, (u, v, P) => { const a = (u - 0.5) * 2.6, top = 1.2 + 4.2 * hN(a * 6.0);
      P.copy(C).addScaledVector(out, Math.cos(a) * 52).addScaledVector(sideW, Math.sin(a) * 52); P.y = mix(-12, top, v); }, n, 1, { mid: 0, face: C });
    const tp = cam.clone().addScaledVector(C.clone().addScaledVector(fr.U, 0.02).sub(cam).setY(0).normalize(), 62); tp.y = -9.2;
    lathe(gh, [[1.5, 0], [1.3, 13.2], [1.75, 13.5], [1.75, 14.4], [1.45, 14.5], [0.0, 19.5]], { segs: 10, mid: 1, mat: new M4().makeTranslation(tp.x, tp.y, tp.z) });
    lathe(gh, [[0.9, 0], [0.8, 9.5], [1.1, 9.7], [1.1, 10.2], [0, 13.2]], { segs: 8, mid: 1, mat: new M4().makeTranslation(tp.x + 3.0, tp.y, tp.z - 2.0) });
    const wq = new THREE.SphereGeometry(0.34, 8, 6).scale(1, 1.6, 1);
    gh.add(wq, new M4().makeTranslation(tp.x + 0.55, tp.y + 11.4, tp.z + 1.25), 2);
  }
  const hills = new THREE.Mesh(gh.build(), makeGlow({
    name: 'hills', vertPars: ARCH_VPARS, vertMain: ARCH_VMAIN, fragPars: `varying float vM;`,
    surface: /* glsl */`
      col = vec3(0.012, 0.019, 0.05) + vec3(0.02, 0.03, 0.06) * smoothstep(0.0, 6.0, vWP.y) * step(vM, 0.5);
      if (vM > 0.5) col = vec3(0.016, 0.022, 0.055) + vec3(0.08, 0.1, 0.17) * pow(max(dot(N, normalize(vec3(-0.4, 0.3, 0.86))), 0.0), 2.0);
      if (vM > 1.5) col = vec3(2.6, 1.5, 0.5) * (0.85 + 0.15 * sin(uTime * 2.3));`,
  }));
  hills.frustumCulled = false; hills.name = 'hills'; group.add(hills);
  // faint glass sheen in the window
  { const sh = new THREE.Shape(); const hw = WIN.hw, hh = WIN.yr / 2;
    sh.moveTo(-hw, -hh); sh.lineTo(hw, -hh); sh.lineTo(hw, hh); sh.absarc(0, hh, hw, 0, PI, false); sh.lineTo(-hw, -hh);
    const glass = new THREE.Mesh(new THREE.ShapeGeometry(sh, 16), makeGlow({
      name: 'glass', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      surface: /* glsl */`
        float f = pow(1.0 - abs(dot(N, V)), 2.0);
        float streak = smoothstep(0.55, 0.9, vnoise2(vec2((vOP.x + vOP.y) * 2.2, (vOP.x - vOP.y) * 0.4)));
        col = vec3(0.07, 0.11, 0.22) * (0.12 + 0.9 * f + 0.22 * streak);`,
    }));
    glass.applyMatrix4(basisMatrix(fr.U, UP, fr.D.clone().negate(), C)); glass.name = 'glass'; glass.renderOrder = 2; group.add(glass);
  }
  // ---- moonlight uniforms (must match the geometry above) ----
  G.uMoonWinC.value.copy(C); G.uMoonWinN.value.copy(fr.D).negate(); G.uMoonWinU.value.copy(fr.U);
  G.uMoonWinS.value.set(WIN.hw, WIN.yr / 2, 0, 0);
  const target = new V3(-0.6, 0, -0.2);
  G.uMoonDir.value.copy(C).sub(target).normalize();
  G.uMoonCol.value.copy(lin(0x9db8ff, 1.3));
  // ---- visible moonbeam: an extruded shaft of the window outline (additive, very faint) ----
  const L = G.uMoonDir.value.clone().negate(), len = 10.2;
  const gs = new GB();
  { const outl = []; const hw = WIN.hw, hh = WIN.yr / 2;
    outl.push([-hw, -hh], [hw, -hh]); for (let i = 0; i <= 14; i++) { const a = PI * i / 14; outl.push([Math.cos(a) * hw, hh + Math.sin(a) * hw]); }
    const N = new V3(), e = new V3();
    for (let i = 0; i < outl.length; i++) {
      const a = outl[i], b = outl[(i + 1) % outl.length];
      const pa = C.clone().addScaledVector(fr.U, a[0]).addScaledVector(UP, a[1]), pb = C.clone().addScaledVector(fr.U, b[0]).addScaledVector(UP, b[1]);
      N.crossVectors(e.subVectors(pb, pa), L).normalize();
      const ctr = C.clone().addScaledVector(UP, 0.2); if (N.dot(new V3().subVectors(pa, ctr)) < 0) N.negate();
      const i0 = gs.v(pa, N, 0, 0), i1 = gs.v(pb, N, 0, 0), i2 = gs.v(pb.clone().addScaledVector(L, len), N, 1, 0), i3 = gs.v(pa.clone().addScaledVector(L, len), N, 1, 0);
      gs.quad(i0, i1, i2, i3);
    }
  }
  const beamU = { uC: { value: C }, uWU: { value: fr.U }, uML: { value: G.uMoonDir.value }, uWN: { value: G.uMoonWinN.value }, uWS: { value: new THREE.Vector2(WIN.hw, WIN.yr / 2) }, uBeam: { value: 1 } };
  const beam = new THREE.Mesh(gs.build(), makeGlow({
    name: 'moonbeam', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: beamU,
    fragPars: `uniform vec3 uC; uniform vec3 uWU; uniform vec3 uML; uniform vec3 uWN; uniform vec2 uWS; uniform float uBeam;`,
    surface: /* glsl */`
      if (vWP.y < 0.0) discard;
      float dn = dot(uML, uWN); float tt = dot(uC - vWP, uWN) / dn;
      vec3 hp = vWP + uML * tt - uC; float u = dot(hp, uWU), v = hp.y;
      float bw = 0.05 + tt * 0.012;
      float bars = smoothstep(bw * 0.4, bw * 1.6, abs(u));
      float fb = abs(fract((v + uWS.y) / (2.0 * uWS.y) * 4.0 + 0.5) - 0.5) * (2.0 * uWS.y) / 4.0;
      if (v < uWS.y) bars *= smoothstep(bw * 0.4, bw * 1.6, fb);
      float nv = abs(dot(N, V));
      float fade = smoothstep(0.0, 0.5, tt) * (1.0 - smoothstep(4.0, 10.0, tt) * 0.7);
      float dust = 0.7 + 0.5 * vnoise3(vec3(u * 5.0, v * 5.0, tt * 0.7 - uTime * 0.05));
      col = vec3(0.34, 0.46, 0.9) * 0.085 * uBeam * (0.25 + 0.75 * bars) * pow(nv, 1.2) * fade * dust;`,
  }));
  beam.name = 'moonbeam'; beam.frustumCulled = false; beam.renderOrder = 3; group.add(beam);
  // ---- dust motes drifting down the beam ----
  const NM = 150, motes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.0048, 0), makeGlow({
    name: 'motes', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: beamU,
    vertPars: `uniform vec3 uC; uniform vec3 uWU; uniform vec3 uML; uniform vec2 uWS; varying float vS;`,
    vertWorld: /* glsl */`
      vec3 sd = instanceMatrix[3].xyz; vec3 loc = wp4.xyz - sd;
      float al = fract(sd.z + uTime * 0.012 * (0.4 + sd.x));
      vec2 q = sd.xy * 2.0 - 1.0 + 0.07 * vec2(sin(uTime * 0.31 + sd.z * 31.0), cos(uTime * 0.23 + sd.x * 43.0));
      vec3 w0 = uC + uWU * q.x * uWS.x * 0.92 + vec3(0.0, q.y * uWS.y * 0.95 + 0.25, 0.0);
      float tmax = (w0.y - 0.04) / uML.y;
      vec3 mp = w0 - uML * tmax * al;
      wp4.xyz = mp + loc * (0.7 + 0.9 * fract(sd.y * 9.0)) * clamp(length(cameraPosition - mp) * 0.2, 0.3, 2.0);
      vS = sin(3.14159 * al) * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.8 + 2.0 * sd.y) + sd.x * 60.0), 2.0));`,
    fragPars: `varying float vS; uniform float uBeam;`,
    surface: `col = vec3(0.55, 0.68, 1.0) * 1.5 * vS * uBeam;`,
  }), NM);
  { let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; const m = new M4();
    for (let i = 0; i < NM; i++) motes.setMatrixAt(i, m.makeTranslation(rnd(), rnd(), rnd())); }
  motes.frustumCulled = false; motes.name = 'motes'; motes.renderOrder = 4; group.add(motes);
  return { C, moonP, beamU };
}

// ---------------------------------------------------------------------------------------------
// Candles: two standing candelabra, two wall sconces, flames, flicker
// ---------------------------------------------------------------------------------------------
function candleCup(t, x, z, y) {
  lathe(t, [[0.012, y - 0.012], [0.05, y - 0.004], [0.064, y + 0.006], [0.066, y + 0.014], [0.06, y + 0.016], [0.03, y + 0.012], [0.028, y + 0.04], [0.034, y + 0.044], [0.034, y + 0.058], [0.0, y + 0.058]],
    { segs: 14, mid: M.GOLD, mat: new M4().makeTranslation(x, 0, z) });
}
function candleStick(t, x, z, y0, h, flames) {
  lathe(t, [[0.021, y0], [0.021, y0 + h - 0.004], [0.016, y0 + h], [0.006, y0 + h - 0.005], [0.0, y0 + h - 0.006]], { segs: 12, mid: M.WAX, mat: new M4().makeTranslation(x, 0, z) });
  flames.push(new V3(x, y0 + h + 0.002, z));
}
function buildCandelabrum(g, mat, flamesOut) {
  const t = new GB(), fl = [];
  const stem = [[0.25, 0], [0.27, 0.012], [0.27, 0.03], [0.23, 0.05], [0.15, 0.062], [0.1, 0.1], [0.07, 0.17], [0.088, 0.2], [0.088, 0.215], [0.065, 0.25], [0.04, 0.31], [0.033, 0.5], [0.052, 0.55], [0.052, 0.57], [0.033, 0.62],
    [0.027, 1.0], [0.052, 1.06], [0.066, 1.1], [0.066, 1.13], [0.04, 1.18], [0.027, 1.3], [0.027, 1.5], [0.06, 1.545], [0.078, 1.58], [0.078, 1.6], [0.05, 1.64], [0.03, 1.69], [0.03, 1.74]];
  lathe(t, stem, { segs: 20, mid: M.GOLD });
  for (let k = 0; k < 3; k++) { // tripod scroll feet
    const a = k * PI * 2 / 3 + 0.5, e = new V3(Math.sin(a), 0, Math.cos(a)), Pt = (r, y) => e.clone().multiplyScalar(r).setY(y);
    tube(t, [Pt(0.08, 0.2), Pt(0.2, 0.13), Pt(0.31, 0.05), Pt(0.36, 0.03), Pt(0.375, 0.07), Pt(0.345, 0.095), Pt(0.325, 0.07)], (k2) => 0.026 - 0.012 * k2, { n: 16, rs: 6, mid: M.GOLD });
  }
  candleCup(t, 0, 0, 1.74); candleStick(t, 0, 0, 1.79, 0.3, fl);
  for (let k = 0; k < 4; k++) {
    const a = k * PI / 2 + PI / 4, e = new V3(Math.sin(a), 0, Math.cos(a)), Pt = (r, y) => e.clone().multiplyScalar(r).setY(y);
    tube(t, [Pt(0.03, 1.48), Pt(0.13, 1.4), Pt(0.26, 1.4), Pt(0.345, 1.48), Pt(0.36, 1.58), Pt(0.36, 1.63)], 0.013, { n: 20, rs: 6, mid: M.GOLD });
    tube(t, [Pt(0.04, 1.3), Pt(0.14, 1.27), Pt(0.19, 1.33), Pt(0.15, 1.385), Pt(0.11, 1.35)], (k2) => 0.011 - 0.006 * k2, { n: 12, rs: 5, mid: M.GOLD });
    candleCup(t, e.x * 0.36, e.z * 0.36, 1.63); candleStick(t, e.x * 0.36, e.z * 0.36, 1.68, 0.19 + 0.03 * ((k * 7) % 3), fl);
  }
  g.merge(t, mat);
  for (const f of fl) flamesOut.push(f.applyMatrix4(mat));
}
function buildSconce(g, mat, flamesOut) {
  const t = new GB(), fl = [];
  shellFan(t, { ribs: 7, spread: 82, rad: 0.19, cup: 0.18, amp: 0.15, mid: M.GOLD, mat: new M4().makeTranslation(0, -0.08, 0.0) });
  t.add(new THREE.SphereGeometry(0.05, 12, 8).scale(1, 1, 0.6).translate(0, -0.07, 0.03), null, M.GOLD);
  lathe(t, [[0.0, -0.24], [0.016, -0.225], [0.028, -0.19], [0.014, -0.155], [0.022, -0.13], [0.0, -0.12]], { segs: 10, mid: M.GOLD, mat: new M4().makeTranslation(0, 0, 0.035) });
  for (const sg of [-1, 1]) {
    tube(t, [new V3(0, -0.07, 0.03), new V3(sg * 0.07, -0.15, 0.12), new V3(sg * 0.16, -0.14, 0.22), new V3(sg * 0.2, -0.05, 0.25), new V3(sg * 0.2, 0.0, 0.25)], 0.012, { n: 18, rs: 6, mid: M.GOLD });
    candleCup(t, sg * 0.2, 0.25, 0.0); candleStick(t, sg * 0.2, 0.25, 0.05, sg > 0 ? 0.15 : 0.17, fl);
  }
  g.merge(t, mat);
  for (const f of fl) flamesOut.push(f.applyMatrix4(mat));
}
function buildCandles(ctx) {
  const { group, gCast, updaters } = ctx;
  const flames = [], lights = [];
  const addGroup = (n0, col, mul) => { const c = new V3(); for (let k = n0; k < flames.length; k++) c.add(flames[k]); c.multiplyScalar(1 / (flames.length - n0)); c.y += 0.05; lights.push({ pos: c, col: lin(col, mul), ph: lights.length * 2.1 }); };
  for (const sg of [-1, 1]) { // standing candelabra near the ends of the apse
    const a = sg * 88 * D2R, o = pol(a, 4.55);
    const n0 = flames.length;
    buildCandelabrum(gCast, new M4().makeRotationY(sg * 0.6).setPosition(o), flames);
    addGroup(n0, 0xffa050, 0.6);
  }
  for (const sg of [-1, 1]) { // sconces on the outermost visible columns
    const a = sg * 75 * D2R, n0 = flames.length;
    buildSconce(gCast, wallMatrix(a, 2.62, R - COL_R + 0.252), flames);
    addGroup(n0, 0xffa050, 0.34);
  }
  // flames (instanced teardrops) + soft halos
  const fg = new GB(), prof = [];
  for (let i = 0; i <= 10; i++) { const y = i / 10; prof.push([0.0165 * Math.pow(Math.sin(PI * Math.pow(y, 0.62)), 0.9) + (i === 0 || i === 10 ? 0 : 0.0005), y * 0.085]); }
  lathe(fg, prof, { segs: 10, smoothProf: 80 });
  const flameMat = makeGlow({
    name: 'flame', vertPars: `varying float vH; varying float vSd;`,
    vertMain: /* glsl */`
      float sd = fract(instanceMatrix[3].x * 3.17 + instanceMatrix[3].z * 5.31 + instanceMatrix[3].y * 1.7);
      float h = position.y / 0.085; vH = h; vSd = sd;
      float fl = sin(uTime * 8.3 + sd * 40.0) * 0.5 + sin(uTime * 13.1 + sd * 17.0) * 0.3 + sin(uTime * 4.7 + sd * 9.0) * 0.4;
      transformed.x += h * h * 0.0065 * fl; transformed.z += h * h * 0.005 * sin(uTime * 6.9 + sd * 23.0);
      transformed.y *= 1.0 + 0.11 * sin(uTime * 10.3 + sd * 31.0) + 0.06 * sin(uTime * 3.3 + sd * 11.0);`,
    fragPars: `varying float vH; varying float vSd;`,
    surface: /* glsl */`
      float core = pow(max(dot(N, V), 0.0), 1.5);
      col = mix(vec3(0.25, 0.4, 1.3), vec3(1.0, 0.5, 0.12) * 3.2, smoothstep(0.02, 0.24, vH));
      col = mix(col, vec3(1.0, 0.86, 0.55) * 7.5, core * smoothstep(0.08, 0.3, vH) * (1.0 - smoothstep(0.62, 1.0, vH)));
      col *= 0.9 + 0.12 * sin(uTime * 9.0 + vSd * 50.0);`,
  });
  const flameGeo = fg.build();
  const fm = new THREE.InstancedMesh(flameGeo, flameMat, flames.length);
  const haloMat = makeGlow({
    name: 'flameHalo', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertPars: `varying float vSd;`, vertMain: `vSd = fract(instanceMatrix[3].x * 3.17 + instanceMatrix[3].z * 5.31 + instanceMatrix[3].y * 1.7);`,
    fragPars: `varying float vSd;`,
    surface: `float k = pow(max(dot(N, V), 0.0), 3.0); col = vec3(1.0, 0.55, 0.2) * 0.26 * k * (0.9 + 0.1 * sin(uTime * 7.0 + vSd * 50.0));`,
  });
  const hm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 14, 10), haloMat, flames.length);
  const m = new M4();
  flames.forEach((f, k) => { fm.setMatrixAt(k, m.makeTranslation(f.x, f.y, f.z)); hm.setMatrixAt(k, m.makeTranslation(f.x, f.y + 0.04, f.z)); });
  fm.name = 'flames'; hm.name = 'flameHalos'; fm.frustumCulled = false; hm.frustumCulled = false; hm.renderOrder = 5;
  group.add(fm, hm);
  // light uniforms 0..3 with a slow, soft flicker
  updaters.push((dt, t) => {
    for (let k = 0; k < lights.length; k++) {
      const l = lights[k], ph = l.ph;
      const f = 1 + 0.07 * Math.sin(t * 6.1 + ph) + 0.05 * Math.sin(t * 9.7 + ph * 1.7) + 0.06 * Math.sin(t * 2.3 + ph * 0.6) + 0.03 * Math.sin(t * 15.1 + ph * 2.9);
      G.uCandleCol.value[k].copy(l.col).multiplyScalar(f);
      G.uCandlePos.value[k].set(l.pos.x + 0.012 * Math.sin(t * 5.3 + ph), l.pos.y + 0.01 * Math.sin(t * 7.1 + ph), l.pos.z + 0.012 * Math.cos(t * 4.4 + ph));
    }
  });
  buildChandelier(ctx, flameGeo, flameMat);
  return lights.map((l, k) => ({ x: l.pos.x, y: l.pos.y, z: l.pos.z, index: k }));
}

// A small crystal chandelier hanging from the boss of the dome, swinging very slowly
function buildChandelier(ctx, flameGeo, flameMat) {
  const { group, updaters } = ctx;
  const top = new V3(DOME_C.x, DOME_C.y + R - 0.1, DOME_C.z), L = 2.35;
  const piv = new THREE.Group(); piv.position.copy(top); piv.name = 'chandelier'; group.add(piv);
  const g = new GB(), fl = [];
  tube(g, [new V3(0, 0, 0), new V3(0, -L * 0.5, 0), new V3(0, -L + 0.5, 0)], 0.012, { n: 6, rs: 5, mid: M.GOLD });
  const yb = -L;
  lathe(g, [[0.0, yb - 0.32], [0.035, yb - 0.3], [0.05, yb - 0.25], [0.03, yb - 0.2], [0.07, yb - 0.12], [0.11, yb - 0.04], [0.075, yb + 0.04], [0.04, yb + 0.1], [0.055, yb + 0.2], [0.1, yb + 0.28], [0.05, yb + 0.36], [0.025, yb + 0.44], [0.02, yb + 0.52]], { segs: 16, mid: M.GOLD });
  const oct = (x, y, z, s, sy = 1.6) => g.add(new THREE.OctahedronGeometry(s, 0).scale(1, sy, 1), new M4().makeTranslation(x, y, z), M.CRYSTAL);
  const NA = 8;
  for (let k = 0; k < NA; k++) {
    const a = k / NA * PI * 2, e = new V3(Math.sin(a), 0, Math.cos(a)), Pt = (r, y) => e.clone().multiplyScalar(r).setY(yb + y);
    const rr = k % 2 ? 0.46 : 0.62, yy = k % 2 ? 0.2 : 0.02;
    tube(g, [Pt(0.06, -0.02), Pt(rr * 0.4, -0.14 + yy), Pt(rr * 0.8, -0.1 + yy), Pt(rr, 0.02 + yy), Pt(rr, 0.08 + yy)], 0.012, { n: 14, rs: 5, mid: M.GOLD });
    candleCup(g, e.x * rr, e.z * rr, yb + 0.08 + yy); candleStick(g, e.x * rr, e.z * rr, yb + 0.13 + yy, 0.12, fl);
    for (let j = 0; j < 3; j++) oct(e.x * rr, yb + yy - 0.02 - j * 0.085, e.z * rr, 0.026 - j * 0.003);            // drops under each cup
    const e2 = new V3(Math.sin(a + PI / NA), 0, Math.cos(a + PI / NA));                                              // swag of beads to the next arm
    for (let j = 1; j < 6; j++) { const t = j / 6, r2 = mix(rr, k % 2 ? 0.62 : 0.46, t), y2 = yb + mix(yy, k % 2 ? 0.02 : 0.2, t) + 0.05 - 0.12 * Math.sin(PI * t); const d = e.clone().lerp(new V3(Math.sin(a + PI * 2 / NA), 0, Math.cos(a + PI * 2 / NA)), t).normalize(); oct(d.x * r2, y2, d.z * r2, 0.016, 1.2); }
    oct(e2.x * 0.16, yb + 0.3, e2.z * 0.16, 0.022);
  }
  oct(0, yb - 0.4, 0, 0.05, 1.8);
  const body = mk(g.build(), ctx.matArch, { orb: false }); body.name = 'chandelierBody'; piv.add(body);
  const fm = new THREE.InstancedMesh(flameGeo, flameMat, fl.length), m = new M4();
  fl.forEach((f, k) => fm.setMatrixAt(k, m.makeTranslation(f.x, f.y, f.z)));
  fm.frustumCulled = false; fm.name = 'chandelierFlames'; piv.add(fm);
  updaters.push((dt, t) => {
    piv.rotation.z = 0.03 * Math.sin(t * 1.25) + 0.008 * Math.sin(t * 2.9 + 1.0);
    piv.rotation.x = 0.022 * Math.sin(t * 1.07 + 1.3);
    piv.rotation.y = 0.35 * Math.sin(t * 0.19);
  });
}

// ---------------------------------------------------------------------------------------------
// Proscenium, stage front, footlights, velvet curtains and swagged valance
// ---------------------------------------------------------------------------------------------
const PRO_X = 5.2, PRO_Y = 7.4;
function buildProscenium(ctx) {
  const { group, gWall, gCast } = ctx;
  // picture-frame moulding + reveal around the opening
  const pts = [new V3(-PRO_X, -1.3, FZ), new V3(-PRO_X, PRO_Y, FZ), new V3(PRO_X, PRO_Y, FZ), new V3(PRO_X, -1.3, FZ)];
  sweep(gWall, pts, new V3(0, 0, 1), [[0, -0.6], [0, 0], [-0.02, 0.06], [-0.1, 0.085], [-0.16, 0.05], [-0.36, 0.05], [-0.4, 0.09], [-0.5, 0.09], [-0.52, 0]],
    { mids: [M.PLASTER, M.GOLD, M.PLASTER, M.PLASTER, M.PLASTER, M.PLASTER, M.GOLD, M.PLASTER] });
  // plain front wall around it (auditorium side)
  const fq = (x0, y0, x1, y1) => { const N = new V3(0, 0, 1); gWall.quad(gWall.v(new V3(x0, y0, FZ), N, 0, 0, M.PLASTER), gWall.v(new V3(x1, y0, FZ), N, 0, 0, M.PLASTER), gWall.v(new V3(x1, y1, FZ), N, 0, 0, M.PLASTER), gWall.v(new V3(x0, y1, FZ), N, 0, 0, M.PLASTER)); };
  fq(-20, -9, -PRO_X - 0.52, 20); fq(PRO_X + 0.52, -9, 20, 20); fq(-PRO_X - 0.52, PRO_Y + 0.52, PRO_X + 0.52, 20); fq(-PRO_X - 0.52, -9, PRO_X + 0.52, -1.3);
  // stage front: brass-nosed lip and dark panelled face
  sweep(gWall, [new V3(-PRO_X, 0, FZ), new V3(PRO_X, 0, FZ)], UP,
    [[0, -1.3], [0, -0.11], [0.02, -0.09], [0.02, -0.04], [0, -0.02], [0, 0.035], [-0.02, 0.05], [-0.08, 0.05], [-0.1, 0.035], [-0.1, 0]],
    { mids: [M.WOOD, M.GOLD, M.GOLD, M.GOLD, M.WOOD, M.GOLD, M.GOLD, M.GOLD, M.WOOD] });
  for (let k = -4; k <= 4; k++) { // gilded panels on the stage front
    const c = k * 1.12, w = 0.46, y0 = -0.95, y1 = -0.3;
    const pp = [new V3(c - w, y0, FZ), new V3(c - w, y1, FZ), new V3(c + w, y1, FZ), new V3(c + w, y0, FZ)];
    sweep(gWall, pp, new V3(0, 0, 1), PROF_BEAD.map(([a, b]) => [a * 1.6, b * 1.6]), { closed: true, mid: M.GOLD });
  }
  // footlights: brass scallop shells with a little glowing lamp on the stage side
  const sh = new GB();
  shellFan(sh, { ribs: 7, per: 4, nv: 4, spread: 76, rad: 0.2, cup: 0.42, amp: 0.13, mid: M.GOLD, back: 0.006, mat: new M4().makeRotationX(0.2).multiply(new M4().makeRotationY(PI)) });
  lathe(sh, [[0.07, 0], [0.075, 0.012], [0.05, 0.022], [0.03, 0.03], [0.026, 0.05], [0.0, 0.052]], { segs: 12, mid: M.GOLD });
  const nF = 13, foot = new THREE.InstancedMesh(sh.build(), ctx.matArch, nF);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.024, 10, 8), makeGlow({
    name: 'footlamp', vertPars: `varying float vSd;`, vertMain: `vSd = fract(instanceMatrix[3].x * 0.37);`, fragPars: `varying float vSd;`,
    surface: `col = vec3(1.0, 0.62, 0.28) * (2.2 + 0.35 * sin(uTime * 3.1 + vSd * 40.0));`,
  }), nF);
  const m = new M4();
  for (let k = 0; k < nF; k++) { const x = (k - (nF - 1) / 2) * 0.75; foot.setMatrixAt(k, m.makeTranslation(x, 0.0, FZ - 0.3)); bulbs.setMatrixAt(k, m.makeTranslation(x, 0.075, FZ - 0.37)); }
  foot.name = 'footlights'; bulbs.name = 'footlamps'; foot.frustumCulled = false; bulbs.frustumCulled = false;
  setCast(foot, {}); group.add(foot, bulbs);
}

// velvet drapery: aM = kind (0 curtain, 1 swag, 2 tail) + sway weight (fraction)
function velvetMat() {
  return makeMat({
    name: 'velvet', side: THREE.DoubleSide, shq: 1,
    vertPars: `attribute float aM; varying float vK;`,
    vertMain: /* glsl */`vK = aM; float swy = fract(aM);
      transformed.z += (sin(uTime * 0.7 + position.y * 1.3 + position.x * 2.1) * 0.02 + sin(uTime * 1.13 + position.y * 2.9) * 0.008) * swy;
      transformed.x += sin(uTime * 0.52 + position.y * 2.2 + 1.0) * 0.01 * swy;`,
    fragPars: `varying float vK;`,
    surface: /* glsl */`
      float kind = floor(vK + 0.001);
      float nap = vnoise2(vUv * vec2(260.0, 90.0));
      s.albedo = vec3(0.42, 0.035, 0.09) * (0.85 + 0.3 * nap);
      s.rough = 0.92; s.spec = 0.25; s.wrap = 0.35; s.sheen = vec3(0.95, 0.30, 0.38) * 0.55;
      float trim = kind < 0.5 ? max(step(0.972, vUv.x), step(0.988, vUv.y)) : step(kind < 1.5 ? 0.93 : 0.9, vUv.y);
      if (trim > 0.5) { float st = step(0.3, fract(vUv.x * (kind < 0.5 ? 140.0 : 46.0)));
        s.albedo = vec3(1.0, 0.72, 0.3) * (0.55 + 0.45 * st); s.metal = 0.7; s.rough = 0.42; s.sheen = vec3(0.0); s.wrap = 0.0; s.spec = 1.0; }`,
  });
}
function buildDrapes(ctx) {
  const { group, gWall } = ctx;
  const gv = new GB(), gold = new GB();
  const CZ = PZ - 0.2, TOP = 7.3, TIE = 2.55, vt = (TOP - TIE) / TOP;
  // one side curtain (built for +x, mirrored for -x)
  const side = new GB();
  const W0 = 2.9, NP = 9;
  surf(side, (u, v, P) => {
    const k = v < vt ? Math.pow(v / vt, 1.7) : 1;
    let xi = v < vt ? mix(3.75, 4.86, k) : mix(4.86, 4.62, sstep(vt, 1, v));
    const xo = mix(5.52, 5.46, sstep(0, vt, v));
    xi -= 0.16 * Math.exp(-Math.pow((v - (vt - 0.075)) / 0.055, 2));         // billow above the tie-back
    const w = xo - xi, rho = W0 / w;
    const amp = clamp(1.5 * Math.sqrt(2 * (rho * rho - 1)) * w / (PI * 2 * NP), 0.05, 0.17) * (1 - 0.55 * Math.exp(-Math.pow((v - vt) / 0.03, 2)));
    const ph = u * NP * PI * 2 + 0.6;
    const x = xo - u * w;
    const z = CZ + amp * Math.sin(ph) + 0.3 * amp * Math.sin(ph * 2.0 + v * 9.0) * v + 0.1 * Math.sin(PI * u) * Math.exp(-Math.pow((v - (vt - 0.09)) / 0.08, 2));
    P.set(x, TOP * (1 - v) + 0.012 * (1 - Math.cos(ph)) * v, z);
  }, 80, 56, { mid: (u, v) => 0 + 0.98 * clamp(u * 0.5 + (v > vt ? 0.5 + 0.5 * (v - vt) / (1 - vt) : 0.5 * v / vt) * 0.7, 0, 1) * (1 - Math.exp(-Math.pow((v - vt) / 0.06, 2))) * sstep(0.0, 0.1, v), face: new V3(4.6, 3.5, 30) });
  gv.merge(side); gv.merge(side, new M4().makeScale(-1, 1, 1));
  // valance: five swags hanging behind the top of the opening, tails between them
  const VY = PRO_Y - 0.02, VZ = PZ - 0.06, nS = 5, sw = 2 * PRO_X / nS;
  for (let k = 0; k < nS; k++) {
    const x0 = -PRO_X + k * sw;
    surf(gv, (u, v, P) => {
      const sp = Math.pow(Math.sin(PI * u), 0.8), dep = 0.1 + 1.02 * v;
      P.set(x0 + sw * u, VY - dep * sp - 0.1 * v, VZ + 0.12 * Math.sin(PI * u) * v + 0.045 * Math.sin(v * PI * 5.5) * Math.sin(PI * u));
    }, 18, 16, { mid: (u, v) => 1 + 0.6 * v * Math.sin(PI * u), face: new V3(x0 + sw / 2, VY - 0.5, 30) });
  }
  for (let k = 0; k <= nS; k++) {
    const xc = -PRO_X + k * sw, wj = 0.56, lenC = 1.75;
    surf(gv, (u, v, P) => {
      const tri = Math.abs(((u * 5) % 2) - 1) - 0.5, L = lenC - 1.05 * Math.abs(u - 0.5) * 2;
      P.set(xc + (u - 0.5) * wj * (1 - 0.25 * v), VY - v * L, VZ + 0.1 + 0.085 * tri * (0.5 + 0.5 * v));
    }, 20, 6, { mid: (u, v) => 2 + 0.5 * v, face: new V3(xc, VY - 0.6, 30) });
    // rosette above each tail + tassel at its tip
    gold.add(new THREE.SphereGeometry(0.1, 14, 10).scale(1, 1, 0.55), new M4().makeTranslation(xc, VY - 0.12, VZ + 0.2), M.GOLD);
    lathe(gold, [[0.0, -0.3], [0.05, -0.28], [0.06, -0.12], [0.036, -0.08], [0.044, -0.04], [0.03, -0.01], [0.012, 0.0]], { segs: 12, mid: M.GOLD, mat: new M4().makeTranslation(xc, VY - lenC + 0.02, VZ + 0.1) });
  }
  const drapes = mk(gv.build(), velvetMat(), { orb: false }); drapes.name = 'drapes'; group.add(drapes);
  // gilded tie-backs: rope ring around the gathered cloth, cord to a hook on the pier, tassel
  for (const sg of [-1, 1]) {
    const cx = sg * 5.13, ring = [];
    for (let i = 0; i < 20; i++) { const a = i / 20 * PI * 2; ring.push(new V3(cx + Math.cos(a) * 0.36, TIE + 0.04 * Math.cos(a) * sg + 0.02 * Math.sin(a * 6), CZ + Math.sin(a) * 0.19)); }
    tube(gold, ring, 0.024, { n: 44, rs: 6, closed: true, mid: M.GOLD });
    tube(gold, [new V3(cx + sg * 0.34, TIE + 0.04, CZ), new V3(sg * 5.52, TIE + 0.16, CZ - 0.05), new V3(sg * 5.6, TIE + 0.26, CZ - 0.08)], 0.016, { n: 8, rs: 5, mid: M.GOLD });
    gold.add(new THREE.SphereGeometry(0.06, 12, 8), new M4().makeTranslation(sg * 5.585, TIE + 0.26, CZ - 0.08), M.GOLD);
    lathe(gold, [[0.0, -0.42], [0.06, -0.4], [0.075, -0.2], [0.045, -0.15], [0.058, -0.1], [0.04, -0.05], [0.015, -0.03], [0.012, 0.06]], { segs: 12, mid: M.GOLD, mat: new M4().makeTranslation(cx - sg * 0.18, TIE - 0.06, CZ + 0.2) });
  }
  gWall.merge(gold);
}

// ---------------------------------------------------------------------------------------------
// The secret display cabinet (local frame: X right, Y up, Z front)
// ---------------------------------------------------------------------------------------------
function cushion(g, x, y, z, w, h, d) {
  surf(g, (u, v, P) => {
    const th = u * PI * 2, ph = (v - 0.5) * PI;
    const sq = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);
    const cx = sq(Math.cos(th), 0.45), cz = sq(Math.sin(th), 0.45), ch = Math.cos(ph), sh = Math.sin(ph);
    const pinch = 1 - 0.3 * Math.pow(Math.abs(Math.cos(th) * Math.sin(th)) * 2, 2) * 0;
    P.set(x + cx * Math.pow(ch, 0.5) * w / 2 * pinch, y + h / 2 + sq(sh, 0.8) * h / 2 * (1 - 0.35 * Math.pow(Math.max(Math.abs(cx), Math.abs(cz)), 6)), z + cz * Math.pow(ch, 0.5) * d / 2 * pinch);
  }, 20, 8, { mid: M.VBLUSH, away: new V3(x, y + h / 2, z) });
}
function buildCabinet(ctx) {
  const { group, updaters } = ctx;
  const cab = new THREE.Group(); cab.name = 'cabinet';
  const o = pol(LAYOUT.cabinetAngle, LAYOUT.cabinetRadius);
  cab.position.copy(o); cab.rotation.y = 35.5 * D2R;
  group.add(cab);
  const HWd = 0.75, ZB = -0.23, ZF = 0.23, Y0 = 0.16, YB = 0.38, YT = 2.2, pitch = (YT - YB) / 5;
  const g = new GB();
  const box = (x0, y0, z0, x1, y1, z1, mid) => g.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), null, mid);
  // feet
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) lathe(g, [[0.03, 0], [0.052, 0.012], [0.066, 0.04], [0.05, 0.075], [0.036, 0.1], [0.045, 0.13], [0.07, 0.165]], { segs: 14, mid: M.GOLD, mat: new M4().makeTranslation(sx * 0.65, 0, sz * 0.15) });
  // carcass
  box(-HWd, Y0, ZB, HWd, YB, ZF, M.LACQ);                      // base
  box(-HWd, YB, ZB, -HWd + 0.05, YT, ZF, M.LACQ); box(HWd - 0.05, YB, ZB, HWd, YT, ZF, M.LACQ);   // sides
  box(-HWd, YB, ZB, HWd, YT, ZB + 0.02, M.LACQ);                // back
  box(-HWd, YT, ZB, HWd, YT + 0.1, ZF, M.LACQ);                 // top
  { const N = new V3(0, 0, 1), z = ZB + 0.022; g.quad(g.v(new V3(-HWd + 0.05, YB, z), N, 0, 0, M.VBLUE), g.v(new V3(HWd - 0.05, YB, z), N, 1, 0, M.VBLUE), g.v(new V3(HWd - 0.05, YT, z), N, 1, 1, M.VBLUE), g.v(new V3(-HWd + 0.05, YT, z), N, 0, 1, M.VBLUE)); }
  const inner = HWd - 0.05, dv = 0.022, bay = (2 * inner - 2 * dv) / 3;
  const bayX = [-(bay + dv), 0, bay + dv];
  for (const sx of [-1, 1]) { const xc = sx * (bay / 2 + dv / 2); box(xc - dv / 2, YB, ZB + 0.02, xc + dv / 2, YT, ZF - 0.012, M.VBLUE); box(xc - dv / 2 - 0.004, YB, ZF - 0.014, xc + dv / 2 + 0.004, YT, ZF + 0.004, M.GOLD); }
  for (let k = 1; k < 5; k++) { const y = YB + pitch * k; box(-inner, y - 0.024, ZB + 0.02, inner, y, ZF - 0.012, M.VBLUE); box(-inner, y - 0.028, ZF - 0.014, inner, y + 0.004, ZF + 0.004, M.GOLD); }
  // gilded beads on the front edges of the sides + glowing cove strips inside the opening
  for (const sx of [-1, 1]) {
    box(sx * inner - 0.006, YB, ZF - 0.004, sx * inner + 0.006, YT, ZF + 0.008, M.GOLD);
    box(sx * (inner - 0.002) - 0.002, YB, ZB + 0.02, sx * (inner - 0.002) + 0.002, YT, ZF - 0.012, M.VBLUE);           // velvet lining of the sides
    box(sx * (inner - 0.009) - 0.004, YB + 0.01, ZF - 0.046, sx * (inner - 0.009) + 0.004, YT - 0.01, ZF - 0.036, M.GLOWTRIM);
  }
  box(-inner, YT - 0.004, ZB + 0.02, inner, YT, ZF - 0.012, M.VBLUE); box(-inner, YB, ZB + 0.02, inner, YB + 0.004, ZF - 0.012, M.VBLUE);
  box(-inner, YT - 0.012, ZF - 0.046, inner, YT - 0.004, ZF - 0.036, M.GLOWTRIM);
  // scalloped gilded pelmet across the top of the opening
  surf(g, (u, v, P) => { const sc = Math.abs(Math.sin(u * PI * 9)); P.set(mix(-inner, inner, u), YT - v * (0.03 + 0.055 * sc), ZF - 0.004 + 0.012 * Math.sin(PI * v) * (0.4 + 0.6 * sc)); }, 90, 3, { mid: M.GOLD, face: new V3(0, YT, 10) });
  for (let k = 0; k <= 9; k++) g.add(new THREE.SphereGeometry(0.012, 8, 6), new M4().makeTranslation(mix(-inner, inner, k / 9), YT - 0.036, ZF + 0.004), M.GOLD);
  // base and cornice mouldings (front + sides)
  const plan = [new V3(-HWd, 0, ZB), new V3(-HWd, 0, ZF), new V3(HWd, 0, ZF), new V3(HWd, 0, ZB)];
  sweep(g, plan, UP, [[0, Y0], [0.03, Y0], [0.045, Y0 + 0.03], [0.03, Y0 + 0.06], [0.018, Y0 + 0.08], [0.018, YB - 0.05], [0.034, YB - 0.035], [0.034, YB - 0.012], [0, YB]], { mids: [M.LACQ, M.GOLD, M.GOLD, M.LACQ, M.LACQ, M.LACQ, M.GOLD, M.LACQ], caps: true });
  sweep(g, plan, UP, [[0, YT - 0.01], [0.012, YT - 0.01], [0.012, YT + 0.02], [0.03, YT + 0.036], [0.042, YT + 0.06], [0.042, YT + 0.078], [0.058, YT + 0.09], [0.066, YT + 0.108], [0.066, YT + 0.124], [0, YT + 0.124]],
    { mids: [M.LACQ, M.LACQ, M.GOLD, M.LACQ, M.LACQ, M.GOLD, M.GOLD, M.LACQ, M.LACQ], caps: true });
  // apron ornament and rococo crest
  rocaille(g, new M4().makeTranslation(0, Y0 + 0.07, ZF + 0.02).multiply(new M4().makeScale(1, -1, 1)), 0.62);
  { const sh = new THREE.Shape(), yb = YT + 0.12;
    sh.moveTo(-HWd + 0.02, yb); sh.bezierCurveTo(-0.62, yb + 0.02, -0.56, yb + 0.16, -0.42, yb + 0.17); sh.bezierCurveTo(-0.3, yb + 0.18, -0.24, yb + 0.33, 0, yb + 0.4);
    sh.bezierCurveTo(0.24, yb + 0.33, 0.3, yb + 0.18, 0.42, yb + 0.17); sh.bezierCurveTo(0.56, yb + 0.16, 0.62, yb + 0.02, HWd - 0.02, yb); sh.lineTo(-HWd + 0.02, yb);
    g.add(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, ZF - 0.11), null, M.LACQ);
    for (const sx of [-1, 1]) { // swan-neck scrolls along the crest
      const pts = [new V3(sx * 0.71, yb + 0.03, ZF - 0.05), new V3(sx * 0.6, yb + 0.1, ZF - 0.05), new V3(sx * 0.44, yb + 0.2, ZF - 0.05), new V3(sx * 0.3, yb + 0.27, ZF - 0.05), new V3(sx * 0.2, yb + 0.36, ZF - 0.05)];
      const c = new V3(sx * 0.2, yb + 0.29, ZF - 0.05);
      for (let i = 1; i <= 12; i++) { const a = i / 12 * PI * 2.2, rr = 0.07 * (1 - 0.75 * i / 12); pts.push(new V3(c.x - sx * Math.sin(a) * rr, c.y + Math.cos(a) * rr, c.z + 0.004 * i)); }
      tube(g, pts, (k) => 0.024 - 0.014 * k, { n: 30, rs: 6, mid: M.GOLD });
    }
    rocaille(g, new M4().makeTranslation(0, yb + 0.33, ZF - 0.05), 0.85);
  }
  // cushions + slot anchors (fill order: centre of the middle row first, spreading outwards)
  const slotPos = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
    const x = bayX[c], y = YB + pitch * r;
    cushion(g, x, y + 0.003, 0.01, 0.33, 0.062, 0.3);
    slotPos.push({ r, c, p: new V3(x, y + 0.059, 0.01) });
  }
  const order = [[2, 1], [3, 1], [1, 1], [2, 0], [2, 2], [3, 0], [3, 2], [1, 0], [1, 2], [4, 1], [0, 1], [4, 0], [4, 2], [0, 0], [0, 2]];
  const slots = order.map(([r, c], k) => { const s = new THREE.Object3D(); s.position.copy(slotPos.find((q) => q.r === r && q.c === c).p); s.name = 'slot' + k; s.userData = { row: r, col: c }; cab.add(s); return s; });
  // curtain rod, finials, brackets
  const RY = 2.39, RZ = 0.37, XO = 0.97;
  g.add(new THREE.CylinderGeometry(0.016, 0.016, 2.06, 12).rotateZ(PI / 2).translate(0, RY, RZ), null, M.GOLD);
  for (const sx of [-1, 1]) {
    lathe(g, [[0.016, 0], [0.03, 0.01], [0.03, 0.02], [0.02, 0.03], [0.042, 0.06], [0.046, 0.085], [0.03, 0.115], [0.012, 0.13], [0.0, 0.15]], { segs: 12, mid: M.GOLD, mat: new M4().makeTranslation(sx * 1.03, RY, RZ).multiply(new M4().makeRotationZ(-sx * PI / 2)) });
    tube(g, [new V3(sx * 0.7, YT + 0.05, ZF), new V3(sx * 0.72, YT + 0.1, ZF + 0.07), new V3(sx * 0.74, RY - 0.03, RZ - 0.02), new V3(sx * 0.74, RY, RZ)], 0.013, { n: 10, rs: 6, mid: M.GOLD });
  }
  const U = { uGlow: { value: 0 }, uOpen: { value: 0 }, uSwing: { value: 0 } };
  const matCab = archMat({
    name: 'cabinet', uniforms: U, fragPars: `uniform float uGlow;`,
    post: /* glsl */`
      if (vM > 9.5 && vM < 10.5) s.emissive = vec3(1.0, 0.56, 0.2) * (0.03 + 1.25 * uGlow);
      if (vM > 7.5 && vM < 8.5) {     // midnight velvet lining sprinkled with tiny gold stars on the back panel
        if (s.N.y * s.N.y + dot(s.N.xz, s.N.xz) > 0.0 && abs(vOP.z - ${(ZB + 0.022).toFixed(3)}) < 0.002) {
          vec2 q = vOP.xy / 0.075; vec2 ci = floor(q); vec2 f = fract(q) - 0.5;
          vec2 jit = hash22(ci) - 0.5; f -= jit * 0.5;
          float sz = 0.05 + 0.1 * hash21(ci + 7.0);
          float st = max(0.0, 1.0 - (abs(f.x) * abs(f.y) * 60.0 + dot(f, f) * 4.0) / sz);
          float tw = 0.6 + 0.4 * sin(uTime * (1.0 + 2.0 * hash21(ci)) + hash21(ci + 3.0) * 40.0);
          st = smoothstep(0.35, 0.8, st) * step(0.45, hash21(ci + 11.0));
          s.albedo = mix(s.albedo, vec3(1.0, 0.78, 0.4), st); s.metal = st * 0.8; s.rough = mix(s.rough, 0.35, st); s.sheen *= 1.0 - st;
          s.emissive += vec3(1.0, 0.7, 0.35) * st * (0.02 + 0.5 * uGlow) * tw;
        }
      }
      if (vM > 7.5 && vM < 9.5) s.emissive += s.albedo * vec3(1.0, 0.72, 0.45) * 0.16 * uGlow;`,
  });
  const body = mk(g.build(), matCab); body.name = 'cabinetBody'; cab.add(body);
  // rings
  const rg = new GB(); rg.add(new THREE.TorusGeometry(0.026, 0.005, 6, 14).rotateY(PI / 2), null, M.GOLD);
  const NR = 8, rings = new THREE.InstancedMesh(rg.build(), matCab, NR * 2); rings.name = 'cabinetRings'; rings.frustumCulled = false; setCast(rings, {}); cab.add(rings);
  // the two curtain panels (shape computed in the vertex shader from uOpen)
  const NPL = 8.5, CH = 2.08, GAP = 0.06, BUNCH = 0.16, FULL = 1.75;
  const cg = new GB();
  for (const sd of [-1, 1]) {
    const nu = 104, nv = 20, ids = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv; ids.push(cg.v(new V3(sd * (XO - u * (XO - GAP)), RY - 0.028 - v * CH, RZ), new V3(0, 0, 1), u, v, sd)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = ids[j * (nu + 1) + i]; cg.quad(a, a + 1, a + nu + 2, a + nu + 1); }
  }
  const curtainMat = makeMat({
    name: 'cabinetCurtain', side: THREE.DoubleSide, uniforms: U,
    vertPars: `attribute float aM; uniform float uOpen; uniform float uSwing; varying float vHem;`,
    vertMain: /* glsl */`
      float sd = aM, u = uv.x, v = uv.y;
      float xo = ${XO.toFixed(3)}, xi = mix(${GAP.toFixed(3)}, xo - ${BUNCH.toFixed(3)}, uOpen);
      float w = xo - xi, rho = ${FULL.toFixed(3)} / w, kk = 6.2831853 * ${NPL.toFixed(2)};
      float amp = min(sqrt(max(2.0 * (rho * rho - 1.0), 0.0)) * w / kk, 0.052);
      float ph = u * kk + 1.3;
      float hang = v * v;
      float lag = uSwing * hang * 0.5 * u;
      float flare = 1.0 + 0.1 * v * uOpen;
      float zz = amp * (sin(ph) + 0.22 * sin(ph * 2.0 + 0.6)) * (0.8 + 0.25 * v) + 0.010 * sin(ph * 0.5 + v * 3.0) * v
               + (sin(uTime * 0.9 + u * 4.0 + sd) * 0.006 + sin(uTime * 0.53 + u * 9.0) * 0.004) * hang;
      float xx = xo - u * w * flare - lag;
      transformed = vec3(sd * xx, ${(RY - 0.028).toFixed(3)} - v * ${CH.toFixed(3)} + 0.006 * (1.0 - cos(ph)), ${RZ.toFixed(3)} + zz);
      float dzdu = amp * (cos(ph) + 0.44 * cos(ph * 2.0 + 0.6)) * kk * (0.8 + 0.25 * v);
      objectNormal = normalize(vec3(sd * dzdu, 0.0, w * flare));
      vHem = v;`,
    fragPars: `uniform float uGlow; varying float vHem;`,
    surface: /* glsl */`
      float nap = vnoise2(vUv * vec2(300.0, 120.0));
      s.albedo = vec3(0.40, 0.045, 0.13) * (0.85 + 0.3 * nap);
      s.rough = 0.92; s.spec = 0.25; s.wrap = 0.18; s.sheen = vec3(1.0, 0.42, 0.6) * 0.5;
      s.trans = vec3(0.5, 0.08, 0.1) * 0.45;
      float band = smoothstep(0.012, 0.006, abs(vHem - 0.9)) + smoothstep(0.008, 0.004, abs(vHem - 0.925));
      float edge = step(0.975, vUv.x);
      float fr = step(0.962, vHem);
      if (band + edge + fr > 0.5) { float st = fr > 0.5 ? step(0.3, fract(vUv.x * 150.0)) : 1.0;
        s.albedo = vec3(1.0, 0.74, 0.32) * (0.5 + 0.5 * st); s.metal = 0.75; s.rough = 0.4; s.sheen = vec3(0.0); s.wrap = 0.0; s.spec = 1.0; s.trans = vec3(0.0); }
      s.emissive += s.albedo * vec3(1.0, 0.55, 0.3) * 0.05 * uGlow;`,
  });
  const curtain = mk(cg.build(), curtainMat); curtain.name = 'cabinetCurtain'; curtain.frustumCulled = false; cab.add(curtain);
  // state
  const st = { reveal: 0, revealT: 0, glow: 0, glowT: 0, vel: 0, swing: 0 };
  const lightLocal = new V3(0, 1.32, 0.2), lightW = new V3(), glowCol = lin(0xffc078, 1), m = new M4(), q = new THREE.Quaternion(), sc = new V3(1, 1, 1), pp = new V3();
  const placeRings = () => {
    const xi = mix(GAP, XO - BUNCH, st.reveal), w = XO - xi;
    for (let s2 = 0; s2 < 2; s2++) for (let k = 0; k < NR; k++) {
      const u = k < NR - 1 ? (k + 0.03) / NPL : 1.0;
      const sd = s2 ? 1 : -1;
      pp.set(sd * (XO - u * w), RY - 0.006, RZ);
      q.setFromAxisAngle(UP, sd * (0.5 - 0.9 * st.reveal) * (k % 2 ? 1 : -0.6));
      rings.setMatrixAt(s2 * NR + k, m.compose(pp, q, sc));
    }
    rings.instanceMatrix.needsUpdate = true;
  };
  placeRings();
  updaters.push((dt, t) => {
    const prev = st.reveal;
    st.vel += ((st.revealT - st.reveal) * 26 - st.vel * 9.5) * dt;            // slightly springy pull
    st.reveal = clamp(st.reveal + st.vel * dt, -0.02, 1.03);
    st.swing += ((st.reveal - prev) / Math.max(dt, 1e-3) * 0.22 - st.swing) * Math.min(1, dt * 5);
    st.glow += (st.glowT - st.glow) * (1 - Math.exp(-dt * 3));
    U.uOpen.value = clamp(st.reveal, 0, 1); U.uSwing.value = st.swing; U.uGlow.value = st.glow;
    if (Math.abs(st.reveal - prev) > 1e-5) placeRings();
    cab.updateMatrixWorld();
    lightW.copy(lightLocal).applyMatrix4(cab.matrixWorld);
    const f = 1 + 0.04 * Math.sin(t * 4.1) + 0.03 * Math.sin(t * 6.7);
    G.uCandlePos.value[4].copy(lightW);
    G.uCandleCol.value[4].copy(glowCol).multiplyScalar(0.46 * st.glow * f);
  });
  return {
    group: cab, slots,
    setReveal(v) { st.revealT = clamp(v, 0, 1); },
    setGlow(v) { st.glowT = clamp(v, 0, 1); },
    get reveal() { return st.reveal; }, get glow() { return st.glow; },
    lightIndex: 4, size: { w: 1.5, h: 2.72, d: 0.46 }, slotClear: { w: bay, h: pitch - 0.024 - 0.059, d: 0.4 },
  };
}
// ---------------------------------------------------------------------------------------------
// buildStage
// ---------------------------------------------------------------------------------------------
export function buildStage(engine) {
  const group = new THREE.Group(); group.name = 'stage';
  engine.scene.add(group);
  const updaters = [];
  const gWall = new GB(), gCast = new GB(), gDome = new GB();
  const ctx = { engine, group, updaters, gWall, gCast, gDome };

  const matArch = archMat({ name: 'arch' });
  const matDome = archMat({ name: 'dome', pre: `if (vWP.z > ${(ZR + 0.004).toFixed(4)}) discard;` });
  ctx.matArch = matArch;

  // --- static, non-casting architecture (wall shell, relief, vault) ---
  buildShell(gWall);
  sweep(gWall, [new V3(-SX, 0, PZ), new V3(-SX, 0, ZR), new V3(-XR, 0, ZR)], UP, [[0, 0], [0, WH]], { mid: M.PLASTER });
  sweep(gWall, [new V3(XR, 0, ZR), new V3(SX, 0, ZR), new V3(SX, 0, PZ)], UP, [[0, 0], [0, WH]], { mid: M.PLASTER });
  buildWallRelief(gWall);
  buildVault(gWall);
  buildWindow(gWall);
  buildNiche(gWall);
  buildDome(gDome);
  for (const ac of LAYOUT.columnAngles) buildColumn(gCast, ac);
  const sky = buildSky(ctx);
  const candles = buildCandles(ctx);
  buildProscenium(ctx);
  buildDrapes(ctx);
  const cabinet = buildCabinet(ctx);

  // --- floor ---
  const fgeo = new THREE.PlaneGeometry(15, 10.6).rotateX(-PI / 2).translate(0, 0, FZ - 5.3);
  const floor = mk(fgeo, floorMat(), { orb: false }); floor.name = 'floor'; group.add(floor);

  // --- merged meshes ---
  const wall = mk(gWall.build(), matArch, { orb: false }); wall.name = 'wall'; group.add(wall);
  const dome = mk(gDome.build(), matDome, { orb: false }); dome.name = 'dome'; group.add(dome);
  const cast = mk(gCast.build(), matArch); cast.name = 'columns'; group.add(cast);

  // --- ambient / fog ---
  G.uAmbSky.value.copy(lin(0x2a3866, 0.58));
  G.uAmbGround.value.copy(lin(0x35281f, 0.29));
  G.uFogCol.value.copy(lin(0x0a0d20, 1));
  G.uFogDen.value = 0.010;

  function update(dt, t) { for (const u of updaters) u(dt, t); }
  return { group, update, cabinet, candles, bounds: { apseR: R, wallH: WH, domeTop: WH + R, frontZ: FZ, moon: sky.moonP } };
}
