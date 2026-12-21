// node build_hair.mjs [out]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeAxis, surfaceNets, filterMesh, removeSmallComponents, packBin } from './mesher.mjs';
import { capSDF, hairRegion, hairCoords, hairDir, capRadius, hairFlow, HC, BUN } from './hair_sdf.mjs';
import { skinSDF, sdBase } from './head_sdf.mjs';
import { smoothstep, clamp, mix, v3 } from './sdf.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(__dirname, '../assets/hair.bin');
const sp = parseFloat(process.argv[3] || '0.02');
function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const R = rnd(7);
const t0 = Date.now();

// ---------------------------------------------------------------- cap
const xs = makeAxis(-1.2, 1.2, () => sp), ys = makeAxis(-1.05, 1.4, () => sp), zs = makeAxis(-1.5, 1.15, () => sp);
let cap = surfaceNets(capSDF, xs, ys, zs, { lipschitz: 2.2, block: 6, gradEps: 0.004, maxMove: sp * 0.6 });
{ // winding
  const P_ = cap.position, N = cap.normal, I = cap.index;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P_[b] - P_[a], uy = P_[b + 1] - P_[a + 1], uz = P_[b + 2] - P_[a + 2];
    const vx = P_[c] - P_[a], vy = P_[c + 1] - P_[a + 1], vz = P_[c + 2] - P_[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * N[a] + ny * N[a + 1] + nz * N[a + 2] < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
cap = filterMesh(cap, (cx, cy, cz) => sdBase(Math.abs(cx), cy, cz) > -0.012);
cap = removeSmallComponents(cap, 200);
{
  const nv = cap.position.length / 3;
  const tan = new Float32Array(nv * 3), hc = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const x = cap.position[v * 3], y = cap.position[v * 3 + 1], z = cap.position[v * 3 + 2];
    const f = hairFlow(x, y, z, cap.normal[v * 3], cap.normal[v * 3 + 1], cap.normal[v * 3 + 2]);
    tan[v * 3] = f[0]; tan[v * 3 + 1] = f[1]; tan[v * 3 + 2] = f[2];
    const c = hairCoords(x, y, z);
    // hcoord: lam, mu, kind(0=cap), edge fade (hairline softness)
    hc[v * 4] = c.lam; hc[v * 4 + 1] = c.mu; hc[v * 4 + 2] = 0; hc[v * 4 + 3] = smoothstep(0.0, 0.22, hairRegion(x, y, z));
  }
  cap.tangent = tan; cap.hcoord = hc;
}
console.log('cap verts', cap.position.length / 3, 'tris', cap.index.length / 3, 'ms', Date.now() - t0);

// ---------------------------------------------------------------- tube helper
function tube(pts, radii, sides, ids, target, flat = 0.55, upVecs = null) {
  // pts: [[x,y,z],...]; radii: [[w, t],...] (width across, thickness along the "up" vector)
  const base = target.pos.length / 3, n = pts.length;
  let prevN = null;
  for (let i = 0; i < n; i++) {
    const p = pts[i], pn = pts[Math.min(i + 1, n - 1)], pp = pts[Math.max(i - 1, 0)];
    const T = v3.norm(v3.sub(pn, pp));
    let up = upVecs ? upVecs[i] : (prevN || [0, 1, 0]);
    up = v3.sub(up, v3.scale(T, v3.dot(up, T)));
    if (Math.hypot(...up) < 1e-4) up = v3.cross(T, [1, 0, 0]);
    up = v3.norm(up); prevN = up;
    const side = v3.norm(v3.cross(T, up));
    const [w, th] = radii[i];
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      target.pos.push(p[0] + side[0] * ca * w + up[0] * sa * th, p[1] + side[1] * ca * w + up[1] * sa * th, p[2] + side[2] * ca * w + up[2] * sa * th);
      // normal of an ellipse cross-section
      const nx = side[0] * ca * th + up[0] * sa * w, ny = side[1] * ca * th + up[1] * sa * w, nz = side[2] * ca * th + up[2] * sa * w;
      const nl = Math.hypot(nx, ny, nz) || 1;
      target.nrm.push(nx / nl, ny / nl, nz / nl);
      target.tan.push(T[0], T[1], T[2]);
      target.hc.push(ids[0] + a * 0.35, i / (n - 1), ids[1], ids[2] ?? 1);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const a0 = base + i * sides + k, a1 = base + i * sides + (k + 1) % sides, b0 = a0 + sides, b1 = a1 + sides;
    target.idx.push(a0, a1, b0, a1, b1, b0);
  }
  return base;
}
const grad = (f, x, y, z, h = 0.004) => v3.norm([f(x + h, y, z) - f(x - h, y, z), f(x, y + h, z) - f(x, y - h, z), f(x, y, z + h) - f(x, y, z - h)]);

// ---------------------------------------------------------------- locks along meridians
const locks = { pos: [], nrm: [], tan: [], hc: [], idx: [] };
function addLock(lam0, muA, muB, w0, lift, wav, seedId) {
  const SEG = 30, pts = [], rad = [], ups = [];
  const ph = R() * 6.28, k = 2.5 + R() * 3;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const mu = mix(muA, muB, t);
    const lam = lam0 + wav * Math.sin(k * mu + ph) * smoothstep(0, 0.2, t);
    const d = hairDir(lam, mu);
    const r = capRadius(d);
    if (r < 0) { if (pts.length < 2) { pts.length = 0; rad.length = 0; ups.length = 0; continue; } else break; }
    const endTaper = smoothstep(0, 0.10, t) * (0.25 + 0.75 * smoothstep(1.0, 0.82, t));
    const rr = r + lift * endTaper * (0.6 + 0.4 * Math.sin(mu * 1.3 + ph)) - 0.012 * (1 - endTaper);
    const p = [HC[0] + d[0] * rr, HC[1] + d[1] * rr, HC[2] + d[2] * rr];
    pts.push(p);
    const w = w0 * (0.30 + 0.70 * Math.pow(Math.sin(clamp(mu, 0.05, 3.09)), 0.8)) * (0.35 + 0.65 * endTaper);
    rad.push([w, w * 0.50]);
    ups.push(grad(capSDF, p[0], p[1], p[2]));
  }
  if (pts.length < 6) return;
  tube(pts, rad, 6, [seedId, 1], locks, 0.5, ups);
}
// hairline start: smallest mu where the cap exists
function hairlineMu(lam) {
  for (let mu = 0.02; mu < 2.6; mu += 0.01) { const d = hairDir(lam, mu); const r = capRadius(d); if (r > 0) { const p = [HC[0] + d[0] * r, HC[1] + d[1] * r, HC[2] + d[2] * r]; if (hairRegion(p[0], p[1], p[2]) > 0.004) return mu; } }
  return -1;
}
const LAM_MAX = Math.PI * 0.97;
const NL = 120;
for (let i = 0; i < NL; i++) {
  const lam = -LAM_MAX + 2 * LAM_MAX * (i + 0.5) / NL + (R() - 0.5) * 0.02;
  const m0 = hairlineMu(lam); if (m0 < 0) continue;
  addLock(lam, m0 + 0.07, Math.PI - 0.10, 0.056 + 0.024 * R(), 0.014 + 0.024 * R(), 0.012 + 0.02 * R(), R() * 100);
}
// second, shorter layer for irregularity
for (let i = 0; i < 90; i++) {
  const lam = -LAM_MAX + 2 * LAM_MAX * R();
  const m0 = hairlineMu(lam); if (m0 < 0) continue;
  const a = m0 + 0.12 + R() * 0.9;
  addLock(lam, a, Math.min(a + 0.9 + R() * 1.2, Math.PI - 0.12), 0.030 + 0.02 * R(), 0.022 + 0.022 * R(), 0.02 + 0.03 * R(), R() * 100);
}
console.log('lock verts', locks.pos.length / 3);

// ---------------------------------------------------------------- wisps (face-framing tendrils)
function pushOut(p, minD) {
  for (let it = 0; it < 4; it++) {
    const d = skinSDF(p[0], p[1], p[2]);
    if (d >= minD) break;
    const g = grad(skinSDF, p[0], p[1], p[2]);
    p[0] += g[0] * (minD - d); p[1] += g[1] * (minD - d); p[2] += g[2] * (minD - d);
  }
  return p;
}
function addWisp(start, L, fwd, outw, curl, rad0, id) {
  const SEG = 22, pts = [], rr = [];
  const g0 = grad(skinSDF, start[0], start[1], start[2]);
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const p = [start[0] + g0[0] * (0.012 + outw * Math.sin(t * Math.PI * 0.9)) + Math.sign(start[0]) * curl * Math.sin(t * 5.0) * 0.03 * t,
    start[1] - L * t * (0.75 + 0.25 * t),
    start[2] + fwd * Math.sin(t * Math.PI * 0.75) + curl * Math.cos(t * 5.0) * 0.03 * t];
    pushOut(p, 0.014);
    pts.push(p);
    const r = rad0 * (0.5 + 0.5 * smoothstep(0, 0.15, t)) * Math.pow(1 - t, 0.55) + 0.0012;
    rr.push([r, r * 0.8]);
  }
  tube(pts, rr, 5, [id, 2, 1], locks);
}
for (const sd of [1, -1]) {
  // nape tendrils
  for (let i = 0; i < 3; i++) {
    const lam = sd * (2.35 + 0.25 * R());
    const mu = 2.35 + 0.2 * R();
    const d = hairDir(lam, mu); const r = capRadius(d); if (r < 0) continue;
    const st = [HC[0] + d[0] * r, HC[1] + d[1] * r, HC[2] + d[2] * r];
    addWisp(st, 0.22 + 0.25 * R(), -0.02, 0.012, 0.6 + R(), 0.012 + 0.006 * R(), R() * 100);
  }
}
// ---------------------------------------------------------------- side-swept fringe locks
function pushOutAll(p, minD) {
  for (let it = 0; it < 4; it++) {
    const d = Math.min(skinSDF(p[0], p[1], p[2]), capSDF(p[0], p[1], p[2]) + 0.02);
    if (d >= minD) break;
    const f = (x, y, z) => Math.min(skinSDF(x, y, z), capSDF(x, y, z) + 0.02);
    const g = grad(f, p[0], p[1], p[2]);
    p[0] += g[0] * (minD - d); p[1] += g[1] * (minD - d); p[2] += g[2] * (minD - d);
  }
  return p;
}
function addFringe(cps, w0, id, lift) {
  const SEG = 34, pts = [], rr = [], ups = [];
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const p = catmullF(cps, t);
    const w = w0 * (0.45 + 0.55 * Math.sin(Math.PI * Math.pow(t, 0.7))) * (0.3 + 0.7 * smoothstep(1.0, 0.75, t));
    pushOutAll(p, w * 0.30 - 0.012 + lift * (0.6 + 0.4 * Math.sin(t * Math.PI)));
    pts.push(p);
    rr.push([w, w * 0.34]);
    const f = (x, y, z) => Math.min(skinSDF(x, y, z), capSDF(x, y, z));
    ups.push(grad(f, p[0], p[1], p[2], 0.01));
  }
  // relax the path so the ribbon edges read as combed hair instead of following every bump of the cap
  for (let it = 0; it < 6; it++) { const q = pts.map((p) => p.slice()); for (let i = 1; i < pts.length - 1; i++) for (let c = 0; c < 3; c++) pts[i][c] = q[i][c] * 0.5 + (q[i - 1][c] + q[i + 1][c]) * 0.25; }
  for (let it = 0; it < 3; it++) { const q = ups.map((p) => p.slice()); for (let i = 1; i < ups.length - 1; i++) for (let c = 0; c < 3; c++) ups[i][c] = q[i][c] * 0.5 + (q[i - 1][c] + q[i + 1][c]) * 0.25; }
  tube(pts, rr, 6, [id, 1, 1], locks, 0.5, ups);
}
function catmullF(P_, t) {
  const n = P_.length - 1; const f = clamp(t, 0, 1) * n; const i = Math.min(Math.floor(f), n - 1); const u = f - i;
  const p0 = P_[Math.max(i - 1, 0)], p1 = P_[i], p2 = P_[i + 1], p3 = P_[Math.min(i + 2, n)];
  const o = [0, 0, 0];
  for (let c = 0; c < 3; c++) o[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u * u * u);
  return o;
}
{
  // main swoop toward the earring side (+X), from a part on her right
  const baseL = [[-0.16, 0.86, 0.60], [0.06, 0.70, 0.88], [0.40, 0.50, 0.84], [0.66, 0.24, 0.50], [0.80, 0.06, 0.08], [0.80, -0.02, -0.32], [0.60, -0.25, -0.75]];
  for (let i = 0; i < 9; i++) {
    const u = i / 8, j = () => (R() - 0.5) * 0.03;
    const cps = baseL.map((p, k) => [p[0] + (k < 2 ? -0.22 * u : -0.05 * u) + j(), p[1] + (k === 0 ? -0.03 * u : k < 4 ? 0.13 * u : 0.10 * u) + j(), p[2] + (k < 3 ? -0.10 * u : -0.02 * u) + j()]);
    addFringe(cps, 0.082 + 0.025 * R(), R() * 100, 0.020 + 0.022 * R());
  }
  // shorter sweep to her right (-X)
  const baseR = [[-0.20, 0.86, 0.58], [-0.36, 0.68, 0.82], [-0.60, 0.42, 0.66], [-0.77, 0.14, 0.26], [-0.82, 0.0, -0.12], [-0.74, -0.12, -0.50]];
  for (let i = 0; i < 6; i++) {
    const u = i / 5, j = () => (R() - 0.5) * 0.03;
    const cps = baseR.map((p, k) => [p[0] + (k < 2 ? -0.10 * u : -0.02 * u) + j(), p[1] + (k < 3 ? 0.12 * u : 0.08 * u) + j(), p[2] + (k < 3 ? -0.14 * u : -0.04 * u) + j()]);
    addFringe(cps, 0.078 + 0.025 * R(), R() * 100, 0.018 + 0.020 * R());
  }
}
console.log('lock+wisp verts', locks.pos.length / 3);

// ---------------------------------------------------------------- braid
const braid = { pos: [], nrm: [], tan: [], hc: [], idx: [] };
const CP = [[0.0, -0.50, -0.98], [-0.20, -0.84, -1.02], [-0.52, -1.13, -0.90], [-0.80, -1.26, -0.52], [-0.90, -1.50, -0.10], [-0.82, -1.98, 0.16], [-0.74, -2.55, 0.48], [-0.66, -3.15, 0.66], [-0.62, -3.80, 0.60]];
function catmull(P_, t) {
  const n = P_.length - 1; const f = clamp(t, 0, 1) * n; const i = Math.min(Math.floor(f), n - 1); const u = f - i;
  const p0 = P_[Math.max(i - 1, 0)], p1 = P_[i], p2 = P_[i + 1], p3 = P_[Math.min(i + 2, n)];
  const o = [0, 0, 0];
  for (let c = 0; c < 3; c++) o[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u * u * u);
  return o;
}
const NB = 150;
const cen = [];
for (let i = 0; i <= NB; i++) { const p = catmull(CP, i / NB); cen.push(p); }
// relax the centre line so the braid rests on the body (keep it >= braid radius from the skin)
const braidR = (t) => mix(0.175, 0.12, smoothstep(0.1, 1.0, t)) * (0.55 + 0.45 * smoothstep(0.0, 0.07, t));
for (let it = 0; it < 6; it++) {
  for (let i = 6; i <= NB; i++) { const t = i / NB; pushOut(cen[i], braidR(t) * 0.82 + 0.02); }
  for (let i = 1; i < NB; i++) for (let c = 0; c < 3; c++) cen[i][c] = 0.25 * cen[i - 1][c] + 0.5 * cen[i][c] + 0.25 * cen[i + 1][c];
}
// frames
const frames = [];
{
  let prev = [1, 0, 0];
  for (let i = 0; i <= NB; i++) {
    const T = v3.norm(v3.sub(cen[Math.min(i + 1, NB)], cen[Math.max(i - 1, 0)]));
    // "out" = away from the body
    let o = grad(skinSDF, cen[i][0], cen[i][1], cen[i][2], 0.02);
    o = v3.sub(o, v3.scale(T, v3.dot(o, T)));
    if (Math.hypot(...o) < 0.05) o = prev;
    o = v3.norm(o); prev = o;
    frames.push({ T, O: o, S: v3.norm(v3.cross(T, o)) });
  }
}
const TURNS = 15.5;
for (let s = 0; s < 3; s++) {
  const SUB = 4;                  // sub-samples per centre segment for smooth weaving
  const pts = [], rr = [], ups = [], ts = [];
  for (let i = 0; i <= NB * SUB; i++) {
    const t = i / (NB * SUB);
    const fi = t * NB, i0 = Math.min(Math.floor(fi), NB - 1), u = fi - i0;
    const c = [0, 1, 2].map(k => mix(cen[i0][k], cen[i0 + 1][k], u));
    const F0 = frames[i0], F1 = frames[i0 + 1];
    const S = v3.norm([0, 1, 2].map(k => mix(F0.S[k], F1.S[k], u))), O = v3.norm([0, 1, 2].map(k => mix(F0.O[k], F1.O[k], u)));
    const Rb = braidR(t);
    const phase = t * TURNS * Math.PI * 2 / 2 + s * Math.PI * 2 / 3;
    const start = smoothstep(0.0, 0.06, t);
    const a = Math.sin(phase) * Rb * 0.62 * start, b = Math.sin(2 * phase) * Rb * 0.30 * start;
    const p = [c[0] + S[0] * a + O[0] * b, c[1] + S[1] * a + O[1] * b, c[2] + S[2] * a + O[2] * b];
    pts.push(p); ups.push(O); ts.push(t);
    const tail = smoothstep(1.0, 0.93, t);
    const w = Rb * 0.50 * (0.6 + 0.4 * start) * (0.25 + 0.75 * tail);
    rr.push([w, w * 0.86]);
  }
  const base = tube(pts, rr, 10, [s * 7.3 + 1.1, 3], braid, 0.8, ups);
  // overwrite hc.y with the braid parameter t (already i/(n-1) = t) – fine
}
console.log('braid verts', braid.pos.length / 3, 'ms', Date.now() - t0);
// flower anchor points along the braid (position + outward normal), for runtime decoration
const flowers = [];
for (let i = 0; i < 16; i++) {
  const t = 0.10 + 0.86 * (i + R() * 0.6) / 16; const fi = Math.min(Math.floor(t * NB), NB - 1);
  const F = frames[fi]; const ang = (R() - 0.5) * 2.0;
  const o = v3.norm([0, 1, 2].map(k => F.O[k] * Math.cos(ang) + F.S[k] * Math.sin(ang)));
  const Rb = braidR(t) * 0.92;
  flowers.push(cen[fi][0] + o[0] * Rb, cen[fi][1] + o[1] * Rb, cen[fi][2] + o[2] * Rb, o[0], o[1], o[2], t, R());
}
// a few flowers tucked in the swept-back hair
for (let i = 0; i < 7; i++) {
  const lam = (R() - 0.5) * 3.6, mu = 1.0 + R() * 1.5;
  const d = hairDir(lam, mu); const r = capRadius(d); if (r < 0) continue;
  const p = [HC[0] + d[0] * (r + 0.02), HC[1] + d[1] * (r + 0.02), HC[2] + d[2] * (r + 0.02)];
  const g = grad(capSDF, p[0], p[1], p[2]);
  flowers.push(p[0], p[1], p[2], g[0], g[1], g[2], -1, R());
}

// tiara arc across the top-front of the hair
const tiara = [];
for (let i = 0; i <= 28; i++) {
  const lam = -1.30 + 2.60 * i / 28; const mu = 0.80 + 0.10 * Math.cos(lam * 1.2);
  const d = hairDir(lam, mu); const r = capRadius(d);
  const p = [HC[0] + d[0] * (r + 0.022), HC[1] + d[1] * (r + 0.022), HC[2] + d[2] * (r + 0.022)];
  const g = grad(capSDF, p[0], p[1], p[2], 0.02);
  tiara.push(p[0], p[1], p[2], g[0], g[1], g[2]);
}
const buffers = {
  tiara: Float32Array.from(tiara),
  cap_position: cap.position, cap_normal: cap.normal, cap_tangent: cap.tangent, cap_hcoord: cap.hcoord, cap_index: cap.index,
  lock_position: Float32Array.from(locks.pos), lock_normal: Float32Array.from(locks.nrm), lock_tangent: Float32Array.from(locks.tan), lock_hcoord: Float32Array.from(locks.hc), lock_index: Uint32Array.from(locks.idx),
  braid_position: Float32Array.from(braid.pos), braid_normal: Float32Array.from(braid.nrm), braid_tangent: Float32Array.from(braid.tan), braid_hcoord: Float32Array.from(braid.hc), braid_index: Uint32Array.from(braid.idx),
  flowers: Float32Array.from(flowers),
};
fs.mkdirSync(path.dirname(out), { recursive: true });
const enc = {}; for (const k of Object.keys(buffers)) { if (k.endsWith('_position')) enc[k] = 'q16'; if (k.endsWith('_normal') || k.endsWith('_tangent')) enc[k] = 'n8'; if (k.endsWith('_index')) enc[k] = 'vd'; }
const bin = packBin({ meta: { HC, BUN }, buffers, enc });
fs.writeFileSync(out, bin);
console.log('wrote', out, (bin.length / 1e6).toFixed(2), 'MB');
