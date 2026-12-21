// p06 crowns / headwear: makeHeadwear(kind) -> THREE.Group (2 meshes: opaque parts + translucent gems).
// Also exports the small geometry toolkit (GB, tubeGeo, latheGeo, ...) and the shared "multi" material that king.js reuses.
// Everything is real geometry; all materials come from core.makeMat (custom lighting / shadow pipeline).
import { THREE, makeMat, mk } from './core.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4;
const TAU = Math.PI * 2;
const _col = new THREE.Color();
/** sRGB hex -> linear [r,g,b] */
export function C(hex, mul = 1) { _col.set(hex); return [_col.r * mul, _col.g * mul, _col.b * mul]; }

// ---------------------------------------------------------------------------------------------
// tiny value noise (JS side, for lumpy fur / cloth geometry)
// ---------------------------------------------------------------------------------------------
function h3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
export function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h3(ix, iy, iz), h3(ix + 1, iy, iz), fx), l(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), fx), fy),
    l(l(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), fx), l(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), fx), fy), fz);
}

// ---------------------------------------------------------------------------------------------
// Geometry builder: merges many primitives into ONE BufferGeometry with per-vertex material attributes
//   aCol (linear rgb), aPar (type, rough, metal, ao), aLoc (pattern coordinates), optional skinIndex/skinWeight
// ---------------------------------------------------------------------------------------------
export class GB {
  constructor(skinned = false) { this.pos = []; this.nor = []; this.col = []; this.par = []; this.loc = []; this.idx = []; this.si = []; this.sw = []; this.skinned = skinned; this.n = 0; }
  get tris() { return this.idx.length / 3; }
  /**
   * o.m     Matrix4 applied to positions/normals
   * o.col   [r,g,b] | fn(x,y,z,nx,ny,nz) -> [r,g,b]            (local, pre-matrix coordinates)
   * o.par   [type, rough, metal, ao] | fn(...)
   * o.loc   [a,b,c] | fn(...) ; default = local position
   * o.bone  index | [i0,w0,i1,w1,...] | fn(X,Y,Z) (transformed coordinates) -> same
   * o.flat  recompute flat normals
   */
  add(geo, o = {}) {
    let g = geo;
    if (o.flat) { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); }
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal;
    const m = o.m || null, nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;
    const flip = !!(m && m.determinant() < 0) !== !!o.flip;
    const base = this.n, v = new V3(), nn = new V3();
    const col = o.col || [1, 1, 1], par = o.par || [0, 0.5, 0, 1], loc = o.loc;
    const fc = typeof col === 'function', fp = typeof par === 'function', fl = typeof loc === 'function';
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      const c = fc ? col(x, y, z, nx, ny, nz) : col;
      const p = fp ? par(x, y, z, nx, ny, nz) : par;
      const l = fl ? loc(x, y, z, nx, ny, nz) : (loc || [x, y, z]);
      v.set(x, y, z); nn.set(nx, ny, nz);
      if (m) { v.applyMatrix4(m); nn.applyMatrix3(nm).normalize(); }
      this.pos.push(v.x, v.y, v.z); this.nor.push(nn.x, nn.y, nn.z);
      this.col.push(c[0], c[1], c[2]); this.par.push(p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]); this.loc.push(l[0], l[1], l[2]);
      if (this.skinned) {
        let b = o.bone === undefined ? 0 : o.bone;
        if (typeof b === 'function') b = b(v.x, v.y, v.z);
        if (typeof b === 'number') { this.si.push(b, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
        else {
          let s = 0; for (let k = 1; k < b.length; k += 2) s += b[k];
          for (let k = 0; k < 4; k++) { this.si.push(k * 2 < b.length ? b[k * 2] : 0); this.sw.push(k * 2 < b.length ? b[k * 2 + 1] / s : 0); }
        }
      }
    }
    const I = g.index;
    const cnt = I ? I.count : P.count;
    for (let i = 0; i < cnt; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      if (flip) this.idx.push(base + a, base + c, base + b); else this.idx.push(base + a, base + b, base + c);
    }
    this.n += P.count;
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(this.n * 2), 2));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPar', new THREE.Float32BufferAttribute(this.par, 4));
    g.setAttribute('aLoc', new THREE.Float32BufferAttribute(this.loc, 3));
    if (this.skinned) {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    }
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// matrix helpers -------------------------------------------------------------------------------
export function TRS(px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new M4().compose(new V3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));
}
/** frame on a ring: object's +Y points outwards (gems, studs). slope = dR/dy of the surface it sits on */
export function mOut(theta, y, r, slope = 0, s = 1, sy = s, sz = s) {
  const k = 1 / Math.hypot(1, slope);
  const o = new V3(Math.sin(theta) * k, -slope * k, Math.cos(theta) * k);
  const up = new V3(Math.sin(theta) * slope * k, k, Math.cos(theta) * slope * k);
  const X = new V3().crossVectors(o, up);
  return new M4().makeBasis(X, o, up).scale(new V3(s, sy, sz)).setPosition(Math.sin(theta) * r, y, Math.cos(theta) * r);
}
/** frame on a ring: object's +Z points outwards, +Y up along the surface (extruded ornaments) */
export function mFace(theta, y, r, slope = 0, s = 1, sy = s, sz = s) {
  const k = 1 / Math.hypot(1, slope);
  const o = new V3(Math.sin(theta) * k, -slope * k, Math.cos(theta) * k);
  const up = new V3(Math.sin(theta) * slope * k, k, Math.cos(theta) * slope * k);
  const X = new V3().crossVectors(up, o);
  return new M4().makeBasis(X, up, o).scale(new V3(s, sy, sz)).setPosition(Math.sin(theta) * r, y, Math.cos(theta) * r);
}

// primitive geometry helpers -----------------------------------------------------------------------
/** Tube along sampled points with varying (elliptic) radius. rad(t,i) -> r | [rN, rB]. Parallel transport frames. */
export function tubeGeo(pts, rad, radial = 10, o = {}) {
  const n = pts.length, pos = [], idx = [];
  const T = new V3(), B = new V3(), Nn = new V3(), prevT = new V3(), q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    T.subVectors(b, a).normalize();
    if (i === 0) {
      if (o.binormal) B.copy(o.binormal); else { B.set(0, 1, 0); if (Math.abs(T.y) > 0.9) B.set(1, 0, 0); }
      Nn.crossVectors(B, T).normalize(); B.crossVectors(T, Nn).normalize();
    } else { q.setFromUnitVectors(prevT, T); Nn.applyQuaternion(q); B.applyQuaternion(q); }
    prevT.copy(T);
    const t = i / (n - 1);
    let r = typeof rad === 'function' ? rad(t, i) : rad; if (typeof r === 'number') r = [r, r];
    const tw = o.twist ? o.twist * t : 0;
    for (let j = 0; j < radial; j++) {
      const an = j / radial * TAU + tw, c = Math.cos(an) * r[0], s = Math.sin(an) * r[1];
      pos.push(pts[i].x + Nn.x * c + B.x * s, pts[i].y + Nn.y * c + B.y * s, pts[i].z + Nn.z * c + B.z * s);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial, c = a + radial, d = b + radial;
    idx.push(a, b, c, b, d, c);
  }
  if (o.cap) {
    const s0 = pos.length / 3; pos.push(pts[0].x, pts[0].y, pts[0].z);
    const s1 = s0 + 1; pos.push(pts[n - 1].x, pts[n - 1].y, pts[n - 1].z);
    for (let j = 0; j < radial; j++) { idx.push(s0, (j + 1) % radial, j); idx.push(s1, (n - 1) * radial + j, (n - 1) * radial + (j + 1) % radial); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export function crv(points, n, closed = false) {
  return new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new V3(p[0], p[1], p[2]))), closed, 'centripetal').getPoints(n);
}
/** Seamless lathe. profile: [[r, y, sharp?], ...] bottom->top (or any order), mod(theta, r, y) -> radius multiplier */
export function latheGeo(profile, seg = 32, mod = null) {
  const pos = [], idx = [], rings = [], conn = [];
  for (let k = 0; k < profile.length; k++) {
    const [r, y, sharp] = profile[k];
    const reps = sharp ? 2 : 1;
    for (let q = 0; q < reps; q++) {
      rings.push(pos.length / 3); conn.push(!(sharp && q === 0));
      for (let j = 0; j < seg; j++) {
        const th = j / seg * TAU; const rr = mod ? r * mod(th, r, y) : r;
        pos.push(Math.sin(th) * rr, y, Math.cos(th) * rr);
      }
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    if (!conn[k]) continue;
    const a0 = rings[k], b0 = rings[k + 1];
    for (let j = 0; j < seg; j++) {
      const a = a0 + j, b = a0 + (j + 1) % seg, c = b0 + j, d = b0 + (j + 1) % seg;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Faceted (flat shaded) lathe with staggered rings: brilliant cuts, drops, kites. profile [[r,y],...] */
export function facetLathe(profile, n = 8) {
  const P = [];
  const vtx = (k, j) => { const [r, y] = profile[k]; const th = (j + 0.5 * (k % 2)) / n * TAU; return [Math.sin(th) * r, y, Math.cos(th) * r]; };
  const tri = (a, b, c) => { P.push(...a, ...b, ...c); };
  for (let k = 0; k < profile.length - 1; k++) for (let j = 0; j < n; j++) {
    const r0 = profile[k][0], r1 = profile[k + 1][0];
    if (k % 2 === 0) {
      if (r0 > 1e-6) tri(vtx(k, j), vtx(k, j + 1), vtx(k + 1, j));
      if (r1 > 1e-6) tri(vtx(k, j + 1), vtx(k + 1, j + 1), vtx(k + 1, j));
    } else {
      if (r1 > 1e-6) tri(vtx(k, j), vtx(k + 1, j + 1), vtx(k + 1, j));
      if (r0 > 1e-6) tri(vtx(k, j), vtx(k, j + 1), vtx(k + 1, j + 1));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
  return g;
}
// unit brilliant: table towards +Y, girdle radius 1 at y=0
const GEM_BRILLIANT = () => facetLathe([[0, -0.75], [1, 0], [0.62, 0.36], [0, 0.36]], 8);
const GEM_DROP = () => facetLathe([[0, -0.5], [0.72, -0.12], [1, 0.0], [0.6, 0.3], [0, 0.42]], 6);
/** torus with noisy lumpy tube (fur rolls). returns geo with attribute positions; (u = angle 0..1, v = tube angle 0..1) via cb */
export function lumpyTorus(R, rr, ry, nu, nv, amp, freq, seed = 0) {
  const pos = [], idx = [], uv = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const th = i / nu * TAU, ph = j / nv * TAU;
    const cx = Math.sin(th), cz = Math.cos(th);
    const k = 1 + amp * (noise3(cx * freq + seed, Math.sin(ph) * freq * 0.5 + 3.1, cz * freq + Math.cos(ph) * freq * 0.5) - 0.5) * 2;
    const ro = R + Math.cos(ph) * rr * k, y = Math.sin(ph) * ry * k;
    pos.push(cx * ro, y, cz * ro); uv.push(i / nu, j / nv);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * nv + j, b = ((i + 1) % nu) * nv + j, c = i * nv + (j + 1) % nv, d = ((i + 1) % nu) * nv + (j + 1) % nv;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** sphere displaced by noise (pom-poms, fluffy balls) */
export function lumpySphere(r, w, h, amp, freq, seed = 0) {
  const g = new THREE.SphereGeometry(r, w, h); const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
    const k = 1 + amp * (noise3(nx * freq + seed, ny * freq, nz * freq) - 0.5) * 2;
    P.setXYZ(i, nx * r * k, ny * r * k, nz * r * k);
  }
  return g; // keep analytic normals (soft look)
}

// ---------------------------------------------------------------------------------------------
// "sheet" = an unrolled 2D outline (band + points, with holes) extruded, bevelled, tessellated and wrapped onto a flared cone.
// ---------------------------------------------------------------------------------------------
function tessellate(src, maxU, maxY) {
  const out = []; const st = [];
  for (let i = 0; i < src.length; i += 9) st.push([src[i], src[i + 1], src[i + 2], src[i + 3], src[i + 4], src[i + 5], src[i + 6], src[i + 7], src[i + 8]]);
  const met = (t, a, b) => Math.max(Math.abs(t[a] - t[b]) / maxU, Math.abs(t[a + 1] - t[b + 1]) / maxY);
  let guard = 0;
  while (st.length && guard++ < 400000) {
    const t = st.pop();
    const m0 = met(t, 0, 3), m1 = met(t, 3, 6), m2 = met(t, 6, 0);
    const mm = Math.max(m0, m1, m2);
    if (mm <= 1) { out.push(t); continue; }
    // rotate so that the longest edge is a->b
    let a, b, c;
    if (mm === m0) { a = 0; b = 3; c = 6; } else if (mm === m1) { a = 3; b = 6; c = 0; } else { a = 6; b = 0; c = 3; }
    const mx = (t[a] + t[b]) / 2, my = (t[a + 1] + t[b + 1]) / 2, mz = (t[a + 2] + t[b + 2]) / 2;
    st.push([t[a], t[a + 1], t[a + 2], mx, my, mz, t[c], t[c + 1], t[c + 2]]);
    st.push([mx, my, mz, t[b], t[b + 1], t[b + 2], t[c], t[c + 1], t[c + 2]]);
  }
  return out;
}
const spl2 = (pts, n) => new THREE.SplineCurve(pts.map((p) => new THREE.Vector2(p[0], p[1]))).getPoints(n).map((p) => [p.x, p.y]);

/**
 * Crown points: o = { n, R0, yb, thick, flare(y)->dR, dflare(y)->slope, point(i) -> { half: [[s,y]...] base(right)->tip, holes: [[[s,y]...]] } | null, maxU, maxY }
 * Each point outline is extruded, tessellated and wrapped around +Y on a flared cone. Point floor(n/2) faces +Z.
 */
function sheetGeo(o) {
  const yb = o.yb, th = o.thick || 0.006, sink = o.sink === undefined ? 0.004 : o.sink;
  const fl = o.flare || (() => 0), dfl = o.dflare || (() => 0);
  const P_ = [], N_ = [];
  for (let i = 0; i < o.n; i++) {
    const P = o.point(i);
    if (!P) continue;
    const h = P.half, pts = [];
    const push = (u, y) => { const q = pts[pts.length - 1]; if (!q || Math.abs(q[0] - u) + Math.abs(q[1] - y) > 1e-5) pts.push([u, y]); };
    push(h[0][0], -sink);
    for (let k = 0; k < h.length; k++) push(h[k][0], h[k][1]);
    for (let k = h.length - 1; k >= 0; k--) if (h[k][0] > 1e-6) push(-h[k][0], h[k][1]);
    push(-h[0][0], -sink);
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
    if (P.holes) for (const H of P.holes) shape.holes.push(new THREE.Path(H.map((p) => new THREE.Vector2(p[0], p[1]))));
    const eg = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 4, steps: 1 });
    const tris = tessellate(eg.attributes.position.array, o.maxU || 0.017, o.maxY || 0.045);
    eg.dispose();
    const thc = (i - Math.floor(o.n / 2)) * TAU / o.n;
    for (let q = 0; q < tris.length; q++) {
      const t = tris[q];
      const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2], vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz); if (nl > 1e-14) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 0; nz = 1; }
      for (let k = 0; k < 3; k++) {
        const u = t[k * 3], y = yb + t[k * 3 + 1], z = t[k * 3 + 2] - th / 2;
        const thA = thc + u / o.R0, sn = Math.sin(thA), cs = Math.cos(thA);
        const R = o.R0 + fl(y) + z, s = dfl(y), kk = 1 / Math.hypot(1, s);
        P_.push(sn * R, y, cs * R);
        // tangent (cs,0,-sn), up' = (s*sn, 1, s*cs)*kk, out' = (sn, -s, cs)*kk
        N_.push(nx * cs + ny * s * sn * kk + nz * sn * kk, ny * kk - nz * s * kk, -nx * sn + ny * s * cs * kk + nz * cs * kk);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P_, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N_, 3));
  return g;
}
/** plain band (ring wall) from y0 to y1 */
function bandGeo(R0, y0, y1, th = 0.006, seg = 56) {
  const a = R0 - th / 2, b = R0 + th / 2, e = 0.0012;
  return latheGeo([[a, y0 + e, 1], [a + e, y0, 1], [b - e, y0, 1], [b, y0 + e, 1], [b, y1 - e, 1], [b - e, y1, 1], [a + e, y1, 1], [a, y1 - e, 1], [a, y0 + e, 1]], seg);
}
/** extruded + bevelled flat ornament from a polyline (XY plane, thickness along Z centred on 0) */
function plateGeo(poly, thick, bev = 0.0012, holes = null) {
  const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p[0], p[1])));
  if (holes) for (const H of holes) shape.holes.push(new THREE.Path(H.map((p) => new THREE.Vector2(p[0], p[1]))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 1, curveSegments: 4, steps: 1 });
  g.translate(0, 0, -thick / 2 + bev);
  return g;
}
// heart curve (full outline), unit: width 1, bottom tip at y=0
function heartPoly(n = 40, w = 1) {
  const p = [];
  for (let i = 0; i < n; i++) { const t = i / n * TAU; p.push([16 * Math.sin(t) ** 3 / 32 * w, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 17) / 32 * w]); }
  return p;
}
function starPoly(n, ro, ri) { const p = []; for (let i = 0; i < n * 2; i++) { const a = i / (n * 2) * TAU, r = i % 2 ? ri : ro; p.push([Math.sin(a) * r, Math.cos(a) * r]); } return p; }

// ---------------------------------------------------------------------------------------------
// Shared "multi" material: the look is selected per vertex by aPar.x
//   0 plain   1 polished metal   2 velvet   3 fur (ermine, black tail spots where aLoc.z > 0.5)   4 skin   5 white hair
//   6 eye     7 striped cloth    8 glaze with dots   9 marble   10 robe (velvet with ermine where aLoc.z > 0)   11 pearl   12 leather
// ---------------------------------------------------------------------------------------------
export const GOLD_COL = [1.0, 0.69, 0.22];
export const T_CARPET = 13;
export const T_PLAIN = 0, T_METAL = 1, T_VELVET = 2, T_FUR = 3, T_SKIN = 4, T_HAIR = 5, T_EYE = 6, T_STRIPE = 7, T_GLAZE = 8, T_MARBLE = 9, T_ROBE = 10, T_PEARL = 11, T_LEATHER = 12;
const MULTI_VERT = {
  vertPars: /* glsl */`attribute vec3 aCol; attribute vec4 aPar; attribute vec3 aLoc; varying vec3 vCol; varying vec4 vPar; varying vec3 vLoc;`,
  vertMain: /* glsl */`vCol = aCol; vPar = aPar; vLoc = aLoc;`,
};
const MULTI_FRAG_PARS = /* glsl */`
varying vec3 vCol; varying vec4 vPar; varying vec3 vLoc;
float ermineSpot(vec2 c){
  float row = floor(c.y + 0.5); c.x += 0.5 * mod(row, 2.0);
  vec2 f = vec2(fract(c.x) - 0.5, c.y - row);
  float d = length(vec2(f.x * 2.7 * (1.0 + 1.1 * (f.y + 0.2)), f.y * 1.35));
  return 1.0 - smoothstep(0.25, 0.33, d);
}
#ifndef SHADOW_PASS
void furSurf(inout Surf s, vec3 op, vec3 base, vec3 loc, float spots){
  vec3 q = op * 170.0;
  vec3 dn = vec3(vnoise3(q), vnoise3(q + 19.0), vnoise3(q + 47.0)) - 0.5;
  s.N = normalize(s.N + dn * 0.6);
  float n1 = vnoise3(op * 260.0);
  s.albedo = base * (0.74 + 0.26 * n1);
  if (spots > 0.5) s.albedo = mix(s.albedo, vec3(0.012, 0.01, 0.012), ermineSpot(loc.xy));
  s.rough = 0.95; s.wrap = 0.5; s.sheen = vec3(0.10) * base; s.spec = 0.2; s.metal = 0.0;
}
void velvetSurf(inout Surf s, vec3 op, vec3 base){
  float n1 = vnoise3(op * 420.0);
  s.albedo = base * (0.82 + 0.3 * n1);
  s.rough = 0.9; s.wrap = 0.22; s.spec = 0.25; s.metal = 0.0;
  s.sheen = (base * 2.2 + 0.035) * (0.75 + 0.5 * n1);
}
#endif
`;
const MULTI_SURF = /* glsl */`
  int ty = int(vPar.x + 0.5);
  s.albedo = vCol; s.rough = vPar.y; s.metal = vPar.z; s.ao = vPar.w;
  if (ty == 1) {
    // polished jewellery metal: keeps a little diffuse body colour so that it reads as gold/silver even in the dark hall
    vec3 q = vOP * 140.0;
    vec3 dn = vec3(vnoise3(q), vnoise3(q + 31.7), vnoise3(q + 73.1)) - 0.5;
    s.N = normalize(s.N + dn * 0.035);
    s.metal = 0.62; s.albedo = vCol; s.spec = 1.25;
    s.sheen = vCol * 0.35;
  } else if (ty == 2) {
    velvetSurf(s, vOP, vCol);
  } else if (ty == 3) {
    furSurf(s, vOP, vCol, vLoc, vLoc.z);
  } else if (ty == 4) {
    s.rough = 0.5; s.wrap = 0.36; s.spec = 0.55;
    s.sheen = vec3(0.10, 0.065, 0.05);
    s.trans = vCol * vec3(0.55, 0.14, 0.09) * 0.55;
  } else if (ty == 5) {
    vec3 q = vLoc * vec3(300.0, 26.0, 300.0);
    float st = vnoise3(q) * 0.6 + vnoise3(q * vec3(2.3, 1.0, 2.3) + 11.0) * 0.4;
    vec3 dn = vec3(vnoise3(q + 5.0), 0.5, vnoise3(q + 23.0)) - 0.5;
    s.N = normalize(s.N + dn * 0.32);
    s.albedo = vCol * (0.80 + 0.26 * st);
    s.rough = 0.62; s.wrap = 0.5; s.spec = 0.5; s.sheen = vec3(0.16);
    s.trans = vCol * 0.12;
  } else if (ty == 6) {
    // eye: vLoc = unit direction in eye space (+Z = gaze). vCol = iris colour
    vec3 d = normalize(vLoc);
    float a = acos(clamp(d.z, -1.0, 1.0));
    float irisR = 0.53, pupR = 0.23;
    float ang = atan(d.y, d.x);
    float fib = vnoise2(vec2(ang * 9.0, a * 12.0)) * 0.6 + vnoise2(vec2(ang * 23.0, a * 5.0)) * 0.4;
    vec3 iris = vCol * (0.55 + 0.75 * fib) * mix(1.25, 0.55, smoothstep(pupR, irisR, a));
    iris = mix(iris, vCol * 0.12, smoothstep(irisR - 0.10, irisR, a));          // limbal ring
    vec3 scl = vec3(0.95, 0.93, 0.90) * (1.0 - 0.2 * smoothstep(1.0, 1.6, a));
    vec3 c = mix(iris, scl, smoothstep(irisR - 0.02, irisR + 0.02, a));
    c = mix(vec3(0.012, 0.008, 0.008), c, smoothstep(pupR - 0.02, pupR + 0.02, a));
    s.albedo = c; s.rough = 0.07; s.spec = 1.4; s.metal = 0.0; s.wrap = 0.25;
    // painted catch light so the eyes always look alive (fixed relative to the viewer)
    vec3 hd = normalize(V + vec3(-0.28, 0.55, 0.10));
    float hl = smoothstep(0.985, 0.994, dot(s.N, hd));
    s.emissive = vec3(1.0, 0.97, 0.9) * hl * 0.7;
  } else if (ty == 7) {
    float st = step(0.5, fract(vLoc.x));
    vec3 base = mix(vCol, vec3(0.9, 0.88, 0.84), st);
    float weave = vnoise3(vOP * 500.0);
    s.albedo = base * (0.85 + 0.25 * weave);
    s.rough = 0.88; s.wrap = 0.35; s.spec = 0.25; s.sheen = base * 0.35;
  } else if (ty == 8) {
    vec2 c = vLoc.xy; float row = floor(c.y + 0.5); c.x += 0.5 * mod(row, 2.0);
    vec2 f = vec2(fract(c.x) - 0.5, c.y - row);
    float dot_ = 1.0 - smoothstep(0.20, 0.23, length(f));
    s.albedo = mix(vCol, vec3(0.92, 0.9, 0.86), dot_ * step(0.5, vLoc.z));
    s.rough = 0.10; s.spec = 1.3;
  } else if (ty == 9) {
    float v = fbm3(vOP * vec3(2.2, 5.0, 2.2) + 3.0);
    float vein = smoothstep(0.03, 0.0, abs(fbm3(vOP * 3.1 + v * 1.7) - 0.5));
    s.albedo = vCol * (0.86 + 0.22 * v) * (1.0 - 0.3 * vein);
    s.rough = 0.22 + 0.2 * vein; s.spec = 0.9;
  } else if (ty == 10) {
    if (vLoc.z > 0.0) { furSurf(s, vOP, vec3(0.9, 0.88, 0.84), vLoc, 1.0); s.ao = vPar.w; }
    else { velvetSurf(s, vOP, vCol); s.ao *= smoothstep(-0.012, -0.002, vLoc.z) * -0.35 + 1.0; }
  } else if (ty == 11) {
    s.rough = 0.22; s.spec = 1.1; s.wrap = 0.3;
    float nv_ = max(dot(s.N, V), 0.0);
    s.sheen = mix(vec3(0.55, 0.35, 0.5), vec3(0.3, 0.5, 0.6), nv_) * 0.5;
  } else if (ty == 12) {
    float g = vnoise3(vOP * 160.0);
    s.albedo = vCol * (0.85 + 0.25 * g); s.rough = 0.38 + 0.15 * g; s.spec = 0.8;
  } else if (ty == 13) {
    // carpet runner: vLoc.x = across (m), vLoc.y = along (m). gold borders + a row of diamonds
    float ax_ = abs(vLoc.x);
    float band = smoothstep(0.215, 0.22, ax_) * (1.0 - smoothstep(0.25, 0.255, ax_)) + smoothstep(0.268, 0.272, ax_) * (1.0 - smoothstep(0.282, 0.286, ax_));
    vec2 dq = vec2(vLoc.x / 0.075, fract(vLoc.y / 0.15) * 2.0 - 1.0);
    float dia = 1.0 - smoothstep(0.62, 0.68, abs(dq.x) + abs(dq.y));
    dia *= smoothstep(0.34, 0.4, abs(dq.x) + abs(dq.y));
    vec3 base = mix(vCol, vec3(0.85, 0.52, 0.13), clamp(band + dia, 0.0, 1.0));
    velvetSurf(s, vOP, base);
    s.sheen *= 0.5;
  }
`;
const GEM_SURF = /* glsl */`
  vec3 gc = vCol;
  vec3 fid = floor(s.N * 2.99 + 0.5);
  float h = hash31(fid + vLoc * 13.7 + 2.0);
  float h2 = hash31(fid.zxy + vLoc.yzx * 7.3 + 9.0);
  s.albedo = gc * 0.22; s.rough = 0.05; s.spec = 2.2; s.metal = 0.0;
  vec3 Rr = refract(-V, s.N, 0.58);
  float inner = pow(max(dot(Rr, normalize(vec3(sin(h * 40.0), 0.5 + h2, cos(h * 40.0)))), 0.0), 2.5);
  float tw = 0.5 + 0.5 * sin(uTime * (1.3 + 2.6 * h) + h2 * 60.0);
  vec3 env = envRefl(Rr, 0.15);
  s.emissive = gc * (0.10 + 0.55 * inner + 0.5 * dot(env, vec3(0.33)) + 0.55 * pow(tw, 10.0) * step(0.45, h));
  s.emissive += vec3(1.0, 0.97, 0.92) * pow(tw, 40.0) * step(0.72, h2) * 1.6;
  s.trans = gc * 1.1; s.wrap = 0.4;
`;
/** multi-look opaque material. o: { shq, side } */
export function multiMat(o = {}) {
  return makeMat({
    name: o.name || 'p06multi', ...MULTI_VERT, fragPars: MULTI_FRAG_PARS, surface: MULTI_SURF,
    shq: o.shq === undefined ? 1 : o.shq, side: o.side === undefined ? THREE.FrontSide : o.side,
  });
}
export function gemMat(o = {}) {
  return makeMat({
    name: 'p06gem', ...MULTI_VERT, fragPars: /* glsl */`varying vec3 vCol; varying vec4 vPar; varying vec3 vLoc;`, surface: GEM_SURF,
    shq: 1, side: THREE.DoubleSide, cast: 'trans',
    // both faces of a closed gem are drawn (multiplied) in the transmittance pass -> sqrt
    transmit: /* glsl */`T = sqrt(clamp(vCol * 1.25 + 0.02, 0.0, 1.0));`,
  });
}
let _mats = null;
function mats() { return _mats || (_mats = { solid: multiMat({ name: 'p06headwear', side: THREE.DoubleSide }), gem: gemMat() }); }

// colour / look presets -----------------------------------------------------------------------------
const GOLD = [1.0, 0.69, 0.22], SILVER = [0.76, 0.85, 1.0], ROSEGOLD = [1.0, 0.58, 0.47], LEMON = [1.0, 0.88, 0.52], CHAMP = [1.0, 0.86, 0.66];
const P_METAL = [T_METAL, 0.2, 1, 1], P_VELVET = [T_VELVET, 0.9, 0, 1], P_FUR = [T_FUR, 0.95, 0, 1], P_PEARL = [T_PEARL, 0.22, 0, 1];
const PEARL = [0.9, 0.86, 0.8];
const RUBY = C(0xff1432), SAPPH = C(0x1f5cff), EMER = C(0x0fd060), AMETH = C(0xa63cff), PINK = C(0xff4f9e), DIAM = [0.82, 0.9, 1.0], TOPAZ = C(0xffb020);

let _gemSeed = 1;
function gem(gg, geo, m, col) { const s = _gemSeed++; gg.add(geo, { m, col, par: [0, 0.05, 0, 1], loc: [s * 0.37, s * 0.73, s * 0.11], flat: false }); }
const _geoCache = {};
const unit = (name, fn) => _geoCache[name] || (_geoCache[name] = fn());
const gBrill = () => unit('brill', GEM_BRILLIANT), gDrop = () => unit('drop', GEM_DROP);
const gBall = () => unit('gball', () => { const g = new THREE.IcosahedronGeometry(1, 1); g.computeVertexNormals(); return g; });
const sph = (w, h) => unit('sph' + w + '_' + h, () => new THREE.SphereGeometry(1, w, h));
const tor = (R, r, rs, ts) => new THREE.TorusGeometry(R, r, rs, ts).rotateX(Math.PI / 2);   // ring around +Y

/** gem in a metal bezel on a ring surface. s = [sx (tangent), sy (out), sz (up)] */
function bezelGem(gb, gg, metal, col, theta, y, r, slope, sx, sz, geo = gBrill()) {
  gem(gg, geo, mOut(theta, y, r, slope, sx, sx * 0.8, sz), col);
  gb.add(unit('bezel', () => new THREE.TorusGeometry(1.04, 0.2, 4, 10).rotateX(Math.PI / 2)), { m: mOut(theta, y, r - sx * 0.05, slope, sx, sx, sz), col: metal, par: P_METAL });
}

// ---------------------------------------------------------------------------------------------
// The headwear kinds
// ---------------------------------------------------------------------------------------------
function k0_grandGold() {
  const gb = new GB(), gg = new GB();
  // ermine roll
  const erm = lumpyTorus(0.139, 0.0245, 0.0285, 48, 10, 0.14, 9.0, 1.0);
  gb.add(erm, { m: TRS(0, 0.028, 0), col: [0.9, 0.88, 0.84], par: P_FUR, loc: (x, y, z) => [Math.atan2(x, z) / TAU * 11, y / 0.05 - 0.06, Math.hypot(x, z) > 0.139 ? 1 : 0] });
  // gold band + 8 points
  const R0 = 0.127, y0 = 0.04, yb = 0.09;
  const fl = (y) => { const d = Math.max(0, y - yb); return 0.20 * d + 0.9 * d * d; }, dfl = (y) => { const d = Math.max(0, y - yb); return d > 0 ? 0.20 + 1.8 * d : 0; };
  const tall = spl2([[0.049, 0], [0.03, 0.012], [0.017, 0.034], [0.0135, 0.052], [0.021, 0.07], [0.017, 0.085], [0.0055, 0.098]], 14); tall.push([0, 0.1]);
  const low = spl2([[0.049, 0], [0.034, 0.008], [0.022, 0.024], [0.013, 0.04], [0.005, 0.05]], 9); low.push([0, 0.052]);
  const sg = sheetGeo({ n: 8, R0, y0, yb, thick: 0.0065, flare: fl, dflare: dfl, point: (i) => ({ half: i % 2 === 0 ? tall : low }) });
  gb.add(sg, { col: GOLD, par: P_METAL });
  gb.add(bandGeo(R0, y0, yb, 0.0065), { col: GOLD, par: P_METAL });
  const Rat = (y) => R0 + fl(y);
  gb.add(tor(R0 + 0.0045, 0.0042, 5, 48), { m: TRS(0, yb, 0), col: GOLD, par: P_METAL });
  gb.add(tor(R0 + 0.0045, 0.0042, 5, 48), { m: TRS(0, 0.058, 0), col: GOLD, par: P_METAL });
  for (let i = 0; i < 8; i++) {
    const th = (i - 4) / 8 * TAU;
    if (i % 2 === 0) {
      const y = yb + 0.108; gb.add(sph(12, 8), { m: TRS(Math.sin(th) * Rat(y), y, Math.cos(th) * Rat(y), 0, 0, 0, 0.0145), col: GOLD, par: P_METAL });
      // small gem on the bulge of the tall point
      bezelGem(gb, gg, GOLD, i === 4 ? SAPPH : EMER, th, yb + 0.066, Rat(yb + 0.066) + 0.004, dfl(yb + 0.066), 0.0085, 0.0085);
    } else {
      const y = yb + 0.06; gb.add(sph(10, 8), { m: TRS(Math.sin(th) * Rat(y), y, Math.cos(th) * Rat(y), 0, 0, 0, 0.0115), col: PEARL, par: P_PEARL });
    }
    // band gems
    const big = i === 4;
    bezelGem(gb, gg, GOLD, big ? RUBY : (i % 2 ? SAPPH : RUBY), th, 0.074, R0 + 0.0045, 0, big ? 0.017 : 0.0095, big ? 0.013 : 0.0095);
  }
  // crimson velvet cap, pinched under the four arches
  const cap = latheGeo([[0.110, 0.07], [0.116, 0.1], [0.118, 0.125], [0.113, 0.152], [0.097, 0.18], [0.07, 0.199], [0.036, 0.209], [0.0, 0.212]], 40, (th, r, y) => 1 - 0.05 * Math.cos(4 * th) * Math.min(1, Math.max(0, (y - 0.09) / 0.05)));
  gb.add(cap, { col: C(0xb0101c), par: P_VELVET });
  // four arches with pearls, rising to the monde
  for (let a = 0; a < 4; a++) {
    const th = a / 4 * TAU, sn = Math.sin(th), cs = Math.cos(th);
    const prof = [[Rat(yb + 0.1) - 0.004, yb + 0.094], [0.146, 0.212], [0.118, 0.236], [0.07, 0.246], [0.028, 0.238], [0.004, 0.231]];
    const p2 = spl2(prof, 22);
    const pts = p2.map((p) => new V3(sn * p[0], p[1], cs * p[0]));
    gb.add(tubeGeo(pts, [0.0055, 0.0095], 8, { binormal: new V3(cs, 0, -sn) }), { col: GOLD, par: P_METAL });
    for (let k = 3; k < 21; k += 3) {
      const p = p2[k], pn = p2[k + 1], dx = pn[0] - p[0], dy = pn[1] - p[1], dl = Math.hypot(dx, dy);
      const ox = -dy / dl, oy = dx / dl; // outward normal in the (r, y) half plane (flip if pointing inward/down)
      const sgn = (ox * p[0] + oy * (p[1] - 0.15)) > 0 ? 1 : -1;
      const pr = p[0] + ox * sgn * 0.006, py = p[1] + oy * sgn * 0.006;
      gb.add(sph(7, 5), { m: TRS(sn * pr, py, cs * pr, 0, 0, 0, 0.0062), col: PEARL, par: P_PEARL });
    }
  }
  // monde (big ruby ball) + cross
  gem(gg, gBall(), TRS(0, 0.252, 0, 0, 0, 0, 0.0235), RUBY);
  gb.add(tor(0.0125, 0.0045, 6, 16), { m: TRS(0, 0.233, 0), col: GOLD, par: P_METAL });
  gb.add(tor(0.0085, 0.0035, 6, 12), { m: TRS(0, 0.2745, 0), col: GOLD, par: P_METAL });
  const cross = [[0.004, 0], [0.004, 0.012], [0.014, 0.009], [0.014, 0.023], [0.004, 0.02], [0.006, 0.036], [-0.006, 0.036], [-0.004, 0.02], [-0.014, 0.023], [-0.014, 0.009], [-0.004, 0.012], [-0.004, 0]];
  gb.add(plateGeo(cross, 0.007, 0.0015), { m: TRS(0, 0.275, 0), col: GOLD, par: P_METAL });
  return { gb, gg, height: 0.311, radius: 0.172, stack: 0.2 };
}

function k1_silverFleur() {
  const gb = new GB(), gg = new GB();
  const R0 = 0.1195, yb = 0.056;
  const fl = (y) => { const d = Math.max(0, y - yb); return 0.17 * d + 0.8 * d * d; }, dfl = (y) => { const d = Math.max(0, y - yb); return d > 0 ? 0.17 + 1.6 * d : 0; };
  // fleur-de-lis half outline (right side, base -> tip)
  const fleur = [[0.018, 0], [0.0145, 0.014], [0.0135, 0.03], [0.024, 0.033], [0.024, 0.046], [0.014, 0.05]]
    .concat(spl2([[0.014, 0.05], [0.034, 0.046], [0.054, 0.058], [0.063, 0.082], [0.058, 0.104], [0.047, 0.108], [0.045, 0.094], [0.036, 0.08], [0.021, 0.083]], 16).slice(1))
    .concat(spl2([[0.021, 0.083], [0.031, 0.108], [0.033, 0.13], [0.024, 0.158], [0.011, 0.182], [0.0, 0.203]], 11).slice(1));
  const spike = spl2([[0.019, 0], [0.011, 0.008], [0.007, 0.03], [0.0035, 0.056]], 10); spike.push([0, 0.058]);
  const sg = sheetGeo({ n: 10, R0, y0: 0, yb, thick: 0.0062, flare: fl, dflare: dfl, point: (i) => ({ half: i % 2 === 1 ? fleur : spike }) });
  gb.add(sg, { col: SILVER, par: [T_METAL, 0.17, 1, 1] });
  gb.add(bandGeo(R0, 0, yb, 0.0062), { col: SILVER, par: [T_METAL, 0.17, 1, 1] });
  const Rat = (y) => R0 + fl(y);
  for (const y of [0.004, yb]) gb.add(tor(R0 + 0.0042, 0.0043, 5, 48), { m: TRS(0, y, 0), col: SILVER, par: P_METAL });
  for (let i = 0; i < 10; i++) {
    const th = (i - 5) / 10 * TAU;
    if (i % 2 === 1) {
      // fleur gems: drop on the central petal, round at the tie
      const y1 = yb + 0.128; bezelGem(gb, gg, SILVER, SAPPH, th, y1, Rat(y1) + 0.004, dfl(y1), 0.0115, 0.02, gDrop());
      const y2 = yb + 0.04; bezelGem(gb, gg, SILVER, DIAM, th, y2, Rat(y2) + 0.004, dfl(y2), 0.008, 0.008);
      bezelGem(gb, gg, SILVER, SAPPH, th, 0.03, R0 + 0.0042, 0, i === 5 ? 0.019 : 0.012, i === 5 ? 0.015 : 0.012);
    } else {
      const y = yb + 0.066; gem(gg, gBall(), TRS(Math.sin(th) * Rat(y), y, Math.cos(th) * Rat(y), 0, 0, 0, 0.0115), SAPPH);
      bezelGem(gb, gg, SILVER, DIAM, th, 0.03, R0 + 0.0042, 0, 0.0075, 0.0075);
    }
  }
  return { gb, gg, height: 0.262, radius: 0.175, stack: 0.12 };
}

function k2_roseHearts() {
  const gb = new GB(), gg = new GB();
  const R0 = 0.1195, yb = 0.05;
  const fl = (y) => { const d = Math.max(0, y - yb); return 0.16 * d + 0.7 * d * d; }, dfl = (y) => { const d = Math.max(0, y - yb); return d > 0 ? 0.16 + 1.4 * d : 0; };
  const HW = 0.102;                       // heart width
  const hp = heartPoly(32, HW);           // bottom tip at y = 0, top lobes at ~0.9*HW
  const hc = 0.5 * HW;                    // scaling centre height
  const mk2 = (stem) => {
    const base = stem - 0.012;            // heart bottom tip height (sunk into the stem)
    const half = spl2([[0.05, 0], [0.03, 0.006], [0.0135, 0.02], [0.0105, 0.04]], 8); half.push([0.0105, stem - 0.004]);
    // right half of heart: t from PI (bottom tip) down to 0 (cleft); heartPoly index i -> t = i/n*TAU; right half = i in [0..n/2]
    for (let i = 16; i >= 0; i--) { const p = hp[i]; if (p[0] > 0.011 || i < 8) half.push([Math.max(p[0], 0), base + p[1]]); }
    half[half.length - 1][0] = 0;
    const hole = heartPoly(20, HW).map((p) => [p[0] * 0.66, base + hc + (p[1] - hc) * 0.66]);
    return { half, holes: [hole], base };
  };
  const tallP = mk2(0.108), lowP = mk2(0.05);
  const sg = sheetGeo({ n: 6, R0, y0: 0, yb, thick: 0.0068, flare: fl, dflare: dfl, point: (i) => (i % 2 === 1 ? tallP : lowP) });
  gb.add(sg, { col: ROSEGOLD, par: [T_METAL, 0.2, 1, 1] });
  gb.add(bandGeo(R0, 0, yb, 0.0068), { col: ROSEGOLD, par: [T_METAL, 0.2, 1, 1] });
  const Rat = (y) => R0 + fl(y);
  for (const y of [0.004, yb]) gb.add(tor(R0 + 0.0043, 0.0045, 5, 48), { m: TRS(0, y, 0), col: ROSEGOLD, par: P_METAL });
  const heartGem = unit('heartGem', () => plateGeo(heartPoly(18, HW).map((p) => [p[0] * 0.73, hc + (p[1] - hc) * 0.73]), 0.0052, 0.0022));
  for (let i = 0; i < 6; i++) {
    const th = (i - 3) / 6 * TAU, P = i % 2 === 1 ? tallP : lowP;
    const yc = yb + P.base + hc;
    const s = dfl(yc);
    // heart-shaped pink gem filling the pierced heart (placed so that local (0, hc) maps to the ring point)
    const m = mFace(th, yc, Rat(yc), s).multiply(new M4().makeTranslation(0, -hc, 0));
    gem(gg, heartGem, m, PINK);
    // pearls between the hearts and round gems on the band
    const th2 = th + TAU / 12;
    gb.add(sph(10, 8), { m: TRS(Math.sin(th2) * (R0 + 0.002), yb + 0.014, Math.cos(th2) * (R0 + 0.002), 0, 0, 0, 0.0125), col: PEARL, par: P_PEARL });
    bezelGem(gb, gg, ROSEGOLD, PINK, th, 0.027, R0 + 0.0043, 0, i === 3 ? 0.015 : 0.011, i === 3 ? 0.015 : 0.011);
    bezelGem(gb, gg, ROSEGOLD, DIAM, th2, 0.027, R0 + 0.0043, 0, 0.007, 0.007);
  }
  return { gb, gg, height: 0.05 + tallP.base + 0.9 * HW, radius: 0.175, stack: 0.11 };
}

function k3_emeraldSpire() {
  const gb = new GB(), gg = new GB();
  const R0 = 0.1195, yb = 0.05, n = 8;
  const fl = (y) => 0.07 * Math.max(0, y - yb), dfl = (y) => (y > yb ? 0.07 : 0);
  const hOf = (i) => { const th = (i - 4) / n * TAU; return 0.105 + 0.155 * Math.pow((1 + Math.cos(th)) / 2, 1.3); };
  const pt = (i) => {
    const h = hOf(i);
    const half = spl2([[0.045, 0], [0.027, 0.012], [0.02, 0.1 * h + 0.012], [0.0265, 0.42 * h], [0.016, 0.72 * h], [0.0045, 0.97 * h]], 13); half.push([0, h]);
    const holes = [];
    if (h > 0.15) {
      const cy = 0.44 * h, hh = 0.17 * h, hw = 0.0125, H = [];
      for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; const sy = Math.cos(a), sx = Math.sin(a); H.push([sx * hw * (1 - 0.35 * sy), cy + sy * hh]); }
      holes.push(H);
    }
    return { half, holes, h };
  };
  const sg = sheetGeo({ n, R0, y0: 0, yb, thick: 0.0062, flare: fl, dflare: dfl, point: pt, maxY: 0.05 });
  gb.add(sg, { col: LEMON, par: [T_METAL, 0.18, 1, 1] });
  gb.add(bandGeo(R0, 0, yb, 0.0062), { col: LEMON, par: [T_METAL, 0.18, 1, 1] });
  const Rat = (y) => R0 + fl(y);
  // green enamel band + rims
  gb.add(latheGeo([[R0 + 0.0032, 0.009, 1], [R0 + 0.0052, 0.012], [R0 + 0.0052, 0.039], [R0 + 0.0032, 0.042, 1]], 56), { col: C(0x0a7a3c), par: [T_PLAIN, 0.12, 0, 1] });
  for (const y of [0.0045, yb]) gb.add(tor(R0 + 0.0045, 0.0046, 5, 48), { m: TRS(0, y, 0), col: LEMON, par: P_METAL });
  for (let i = 0; i < n; i++) {
    const th = (i - 4) / n * TAU, h = hOf(i);
    if (h > 0.15) {
      const y = yb + 0.44 * h, sc = 0.17 * h;
      gem(gg, gDrop(), mOut(th, y, Rat(y), dfl(y), 0.0145, 0.008, sc * 1.12), EMER);
    }
    const yt = yb + h + 0.004; gem(gg, gBall(), TRS(Math.sin(th) * Rat(yt), yt, Math.cos(th) * Rat(yt), 0, 0, 0, 0.0085), EMER);
    bezelGem(gb, gg, LEMON, EMER, th, 0.0255, R0 + 0.0055, 0, i === 4 ? 0.016 : 0.0105, i === 4 ? 0.012 : 0.0105);
    const th2 = th + TAU / 16;
    gb.add(sph(8, 6), { m: TRS(Math.sin(th2) * (R0 + 0.006), 0.0255, Math.cos(th2) * (R0 + 0.006), 0, 0, 0, 0.006), col: LEMON, par: P_METAL });
  }
  return { gb, gg, height: 0.318, radius: 0.15, stack: 0.11 };
}

function k4_pearlCoronet() {
  const gb = new GB(), gg = new GB();
  const R0 = 0.1195, yb = 0.044;
  const bump = spl2([[0.046, 0], [0.036, 0.004], [0.028, 0.016], [0.016, 0.026], [0.006, 0.03]], 10); bump.push([0, 0.0305]);
  const sg = sheetGeo({ n: 8, R0, y0: 0, yb, thick: 0.0064, point: () => ({ half: bump }) });
  gb.add(sg, { col: CHAMP, par: [T_METAL, 0.2, 1, 1] });
  gb.add(bandGeo(R0, 0, yb, 0.0064), { col: CHAMP, par: [T_METAL, 0.2, 1, 1] });
  for (const y of [0.004, yb]) gb.add(tor(R0 + 0.0043, 0.0044, 5, 48), { m: TRS(0, y, 0), col: CHAMP, par: P_METAL });
  for (let i = 0; i < 8; i++) {
    const th = i / 8 * TAU;
    gb.add(sph(12, 8), { m: TRS(Math.sin(th) * (R0 + 0.001), yb + 0.043, Math.cos(th) * (R0 + 0.001), 0, 0, 0, 0.0155), col: PEARL, par: P_PEARL });
    bezelGem(gb, gg, CHAMP, AMETH, th, 0.024, R0 + 0.0043, 0, i === 0 ? 0.018 : 0.0125, i === 0 ? 0.0135 : 0.0105);
    const th2 = th + TAU / 16;
    gb.add(sph(8, 6), { m: TRS(Math.sin(th2) * (R0 + 0.006), 0.024, Math.cos(th2) * (R0 + 0.006), 0, 0, 0, 0.0068), col: PEARL, par: P_PEARL });
  }
  // purple velvet cap (low)
  gb.add(latheGeo([[0.108, 0.035], [0.113, 0.07], [0.108, 0.1], [0.088, 0.128], [0.05, 0.146], [0.0, 0.152]], 32), { col: C(0x5a1c9a), par: P_VELVET });
  // four high arches strung with pearls
  const prof = spl2([[R0 + 0.006, yb + 0.012], [0.142, 0.092], [0.15, 0.135], [0.132, 0.18], [0.085, 0.218], [0.03, 0.236], [0.0, 0.239]], 44);
  for (let a = 0; a < 4; a++) {
    const th = a / 4 * TAU + TAU / 8, sn = Math.sin(th), cs = Math.cos(th);
    gb.add(tubeGeo(prof.map((p) => new V3(sn * p[0], p[1], cs * p[0])), 0.0042, 6), { col: CHAMP, par: P_METAL });
    // pearls at equal arc-length spacing
    let acc = 0, next = 0.03;
    for (let k = 1; k < prof.length - 3; k++) {
      acc += Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]);
      if (acc >= next) { next += 0.0215; gb.add(sph(7, 5), { m: TRS(sn * prof[k][0], prof[k][1], cs * prof[k][0], 0, 0, 0, 0.0102), col: PEARL, par: P_PEARL }); }
    }
  }
  // top: amethyst ball, gold collar, star
  gem(gg, gBall(), TRS(0, 0.25, 0, 0, 0, 0, 0.0185), AMETH);
  gb.add(tor(0.011, 0.004, 6, 14), { m: TRS(0, 0.236, 0), col: CHAMP, par: P_METAL });
  gb.add(plateGeo(starPoly(5, 0.036, 0.0155), 0.009, 0.003), { m: TRS(0, 0.292, 0), col: GOLD, par: P_METAL });
  return { gb, gg, height: 0.328, radius: 0.16, stack: 0.2 };
}

function k5_nightcap() {
  const gb = new GB(), gg = null;
  // fluffy brim
  gb.add(lumpyTorus(0.143, 0.028, 0.03, 48, 12, 0.2, 8.0, 5.0), { m: TRS(0, 0.03, 0), col: [0.92, 0.9, 0.88], par: P_FUR, loc: [0, 0, 0] });
  // floppy striped cone: spine curve, radius falls off, a few soft folds
  const spine = crv([[0, 0.03, 0], [0, 0.11, 0], [0.012, 0.19, 0.004], [0.06, 0.258, 0.012], [0.128, 0.272, 0.018], [0.178, 0.228, 0.02], [0.192, 0.158, 0.02]], 44);
  const rad = (t) => {
    const r = 0.128 * Math.pow(1 - t, 1.25) * (1 - 0.2 * t) + 0.013;
    const fold = 1 + 0.07 * Math.sin(t * 34.0) * Math.min(1, t * 4) * (1 - t);
    return [r * fold, r * fold * (1 - 0.12 * Math.sin(Math.min(1, t * 1.6) * Math.PI))];
  };
  const tg = tubeGeo(spine, rad, 22, { cap: true });
  // stripe coordinate = normalised arc length; recover it from the ring index (22 verts per ring)
  let vi = 0;
  gb.add(tg, { col: C(0x3f86ee), par: [T_STRIPE, 0.9, 0, 1], loc: () => { const ring = Math.min(44, Math.floor(vi / 22)); vi++; return [ring / 44 * 7.5 + 0.25, 0, 0]; } });
  // pom-pom
  gb.add(lumpySphere(0.043, 18, 12, 0.16, 5.0, 2.0), { m: TRS(0.193, 0.118, 0.02), col: [0.94, 0.92, 0.9], par: P_FUR, loc: [0, 0, 0] });
  return { gb, gg, height: 0.3, radius: 0.24, stack: 0.1 };
}

function k6_teapot() {
  const gb = new GB(), gg = null;
  const MINT = C(0x74ddd0), par = [T_GLAZE, 0.1, 0, 1];
  // dots: spherical-ish coordinates
  const dotLoc = (x, y, z) => [Math.atan2(x, z) / TAU * 10, (y - 0.02) / 0.052, 1];
  // foot ring + body
  gb.add(latheGeo([[0.113, 0.0], [0.119, 0.002], [0.12, 0.012], [0.114, 0.018], [0.128, 0.04], [0.14, 0.075], [0.141, 0.1], [0.132, 0.135], [0.108, 0.166], [0.078, 0.182], [0.07, 0.185, 1], [0.066, 0.181], [0.0, 0.178]], 40), { col: MINT, par, loc: dotLoc });
  // lid
  gb.add(latheGeo([[0.079, 0.181], [0.081, 0.187], [0.07, 0.2], [0.045, 0.213], [0.018, 0.22], [0.012, 0.228], [0.0, 0.23]], 32), { col: MINT, par, loc: [0, 0, 0] });
  gb.add(tor(0.0795, 0.0038, 6, 40), { m: TRS(0, 0.185, 0), col: GOLD, par: P_METAL });
  gb.add(tor(0.118, 0.0036, 6, 48), { m: TRS(0, 0.012, 0), col: GOLD, par: P_METAL });
  gb.add(sph(16, 12), { m: TRS(0, 0.246, 0, 0, 0, 0, 0.021, 0.019, 0.021), col: GOLD, par: P_METAL });
  // spout (+X): tapered S curve, open-looking dark mouth
  const sp = crv([[0.105, 0.062, 0], [0.15, 0.066, 0], [0.178, 0.1, 0], [0.19, 0.145, 0], [0.214, 0.18, 0]], 20);
  gb.add(tubeGeo(sp, (t) => 0.036 - 0.021 * Math.pow(t, 0.8), 14, { cap: true }), { col: MINT, par, loc: [0, 0, 0] });
  gb.add(new THREE.CylinderGeometry(0.011, 0.011, 0.002, 12), { m: TRS(0.2155, 0.1818, 0, 0, 0, -0.6), col: [0.02, 0.05, 0.05], par: [T_PLAIN, 0.6, 0, 1] });
  // handle (-X)
  const hd = crv([[-0.122, 0.142, 0], [-0.165, 0.158, 0], [-0.205, 0.128, 0], [-0.2, 0.08, 0], [-0.162, 0.05, 0], [-0.128, 0.05, 0]], 24);
  gb.add(tubeGeo(hd, (t) => [0.0105 + 0.004 * Math.abs(t - 0.5), 0.014], 10, { cap: true }), { col: MINT, par, loc: [0, 0, 0] });
  return { gb, gg, height: 0.266, radius: 0.215, stack: 0.2 };
}

const KINDS = [k0_grandGold, k1_silverFleur, k2_roseHearts, k3_emeraldSpire, k4_pearlCoronet, k5_nightcap, k6_teapot];
export const HEADWEAR_COUNT = KINDS.length;
const _built = [];

/** kind: 0..HEADWEAR_COUNT-1 (wrapped). Origin = centre of the base ring, +Y up, +Z = front. King size. */
export function makeHeadwear(kind) {
  kind = ((kind | 0) % HEADWEAR_COUNT + HEADWEAR_COUNT) % HEADWEAR_COUNT;
  let b = _built[kind];
  if (!b) {
    const r = KINDS[kind]();
    b = _built[kind] = { solid: r.gb.build(), gems: r.gg && r.gg.n ? r.gg.build() : null, height: r.height, radius: r.radius, stack: r.stack, tris: r.gb.tris + (r.gg ? r.gg.tris : 0) };
  }
  const M = mats();
  const g = new THREE.Group();
  g.name = 'headwear' + kind;
  const a = mk(b.solid, M.solid); a.name = 'solid'; g.add(a);
  if (b.gems) { const m = mk(b.gems, M.gem); m.name = 'gems'; g.add(m); }
  g.userData = { kind, height: b.height, radius: b.radius, center: [0, b.height / 2, 0], stack: b.stack, tris: b.tris };
  return g;
}
