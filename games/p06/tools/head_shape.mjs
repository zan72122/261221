// Princess head sculpt as an implicit function (millimetres in head space; +X her left, +Y up, +Z forward).
// The face is a frontal height field (profile curve x outline x cross-section, plus features),
// smooth-unioned with a cranium ellipsoid and the neck.
import { clamp, mix, sstep, smin, smax, g1, g2, spline } from './lib/util.mjs';
import { EYE, DEG, lidUpper, lidLower } from '../js/pr/params.js';

// ---------------- base mask ----------------
// landmarks (mm): eye line -18, nose tip -48, subnasale -55.5, mouth -71, chin -97, chin bottom -107
// midline profile of the mask (without nose / lips), z(y)
const P = spline([[-124, 26], [-115, 48], [-110, 66], [-106, 79], [-102, 86.3], [-97, 89.3], [-92, 89.2], [-84, 88.3], [-78, 90.2], [-71, 92], [-63, 91.8], [-55.5, 90], [-46, 87.5], [-32, 83.5], [-18, 78.2], [-4, 81.5], [6, 85.5], [22, 89.5], [42, 92], [60, 87], [78, 72], [90, 50], [100, 18], [106, -30]]);
// half width of the mask seen from the front, w(y)
const W = spline([[-116, 0.6], [-112, 6], [-108, 14], [-102, 25], [-94, 36.5], [-85, 46], [-73, 55], [-58, 63.5], [-44, 70], [-30, 74.5], [-18, 76.5], [0, 78], [20, 79], [45, 76], [68, 62], [86, 42], [98, 20], [104, 2], [108, 0.5]]);
// depth from the front of the mask to the plane where it reaches full width
const D = spline([[-111, 8], [-105, 15], [-98, 24], [-90, 34], [-81, 43], [-70, 50], [-56, 55], [-42, 57.5], [-28, 59], [-16, 61], [5, 67], [40, 73], [80, 80]]);
const PE = spline([[-108, 2.0], [-92, 2.15], [-72, 2.3], [-48, 2.5], [-25, 2.55], [0, 2.45], [40, 2.3]]);

export function mask(x, y) {
  const w = Math.max(W(y), 0.5), ax = Math.abs(x), s = ax / w;
  const p = P(y), d = D(y);
  if (s >= 1) return p - d - (ax - w) * 7.0;
  const pe = PE(y);
  return p - d * (1 - Math.pow(1 - Math.pow(s, pe), 1 / pe));
}

// ---------------- nose ----------------
// soft stylised nose as smooth height bumps over the mask (no hard edges anywhere)
const NH = spline([[14, 0], [6, 1.2], [-4, 3.6], [-18, 4.9], [-30, 4.3], [-40, 6.0], [-47, 7.2], [-53, 5.4], [-60, 2.0]]);
const NW = spline([[6, 8.5], [-6, 6.6], [-18, 5.9], [-30, 7.2], [-41, 9.6], [-50, 10.8], [-58, 10.5]]);
function noseH(ax, y) {
  if (y > 16 || y < -64 || ax > 30) return 0;
  const w = NW(y);
  let h = Math.max(NH(y), 0) * Math.exp(-(ax * ax) / (w * w));
  // button tip, wings
  h += 5.6 * Math.exp(-(ax * ax) / 37 - (y + 47.4) * (y + 47.4) / 27);
  h += 2.9 * Math.exp(-(ax - 8.0) * (ax - 8.0) / 19 - (y + 50.6) * (y + 50.6) / 17);
  // the underside turns back to the lip at the subnasale
  h *= 1 - sstep(-49.5, -57.5, y) * 0.94;
  return h;
}

// ---------------- lips ----------------
export const MOUTH = { y: -71.0, hw: 18.8 };
function lipLine(ax) { const s = ax / MOUTH.hw; return MOUTH.y + 1.5 * s * s - 0.65 * Math.exp(-(ax * ax) / 18) + 0.25; }
function lipUpperH(ax) { const s = clamp(ax / MOUTH.hw, 0, 1); return 6.5 * Math.pow(1 - Math.pow(s, 1.9), 0.95) - 1.4 * Math.exp(-(ax * ax) / 8.5); }
function lipLowerH(ax) { const s = clamp(ax / (MOUTH.hw - 0.8), 0, 1); return 7.9 * Math.pow(1 - Math.pow(s, 2.3), 0.85); }
// returns [dz, lipMask]
function lips(ax, y) {
  if (ax > MOUTH.hw + 6 || y > MOUTH.y + 12 || y < MOUTH.y - 13) return [0, 0];
  const yl = lipLine(ax), hu = lipUpperH(ax), hl = lipLowerH(ax);
  const sx = clamp(ax / MOUTH.hw, 0, 1);
  const taper = Math.pow(1 - sx * sx, 0.55);
  let dz = 0, m = 0;
  if (y >= yl) {
    const t = (y - yl) / Math.max(hu, 0.01);
    if (t < 1.25) {
      const tt = clamp(t, 0, 1);
      dz += 3.1 * taper * Math.pow(Math.sin(Math.PI * Math.pow(tt, 0.62)), 0.85) * (1 - 0.18 * Math.exp(-(ax * ax) / 14));
      dz += 0.45 * taper * g1(t - 1.0, 0.22);               // white roll
      m = 1 - sstep(0.9, 1.06, t);
    }
  } else {
    const t = (yl - y) / Math.max(hl, 0.01);
    if (t < 1.25) {
      const tt = clamp(t, 0, 1);
      dz += 4.1 * taper * Math.pow(Math.sin(Math.PI * Math.pow(tt, 0.78)), 0.8);
      m = 1 - sstep(0.88, 1.05, t);
    }
  }
  // the slit and the corners
  const inside = 1 - sstep(MOUTH.hw - 1.5, MOUTH.hw + 1.0, ax);
  dz -= 1.35 * inside * g1(y - yl, 1.15);
  dz -= 1.4 * g2(ax - (MOUTH.hw + 0.6), y - (lipLine(MOUTH.hw) + 0.2), 2.3, 2.1);
  m *= inside;
  return [dz, m];
}

// planar outline of the eye opening (projection of the lid curves on the face plane), as a convex polygon
const ALM_FADE = 11.5, ALM_LH = 2.0;
const ALM = (() => {
  const N = 72, pts = [];
  const P2 = (u, up) => { const a = (EYE.aIn + u * (EYE.aOut - EYE.aIn)) * DEG, b = (up ? lidUpper(u) : lidLower(u)) * DEG; return [EYE.rLid * 1000 * Math.sin(a) * Math.cos(b), EYE.rLid * 1000 * Math.sin(b)]; };
  for (let i = 0; i < N; i++) pts.push(P2(i / N, false));          // lower lid, inner -> outer
  for (let i = N; i > 0; i--) pts.push(P2(i / N, true));           // upper lid, outer -> inner
  return pts;
})();
// nearest point on the outline: { d (0 inside), cx, cy }
function almond(px, py) {
  let best = 1e9, cx = px, cy = py, inside = true;
  const n = ALM.length;
  for (let i = 0; i < n; i++) {
    const A = ALM[i], B = ALM[(i + 1) % n];
    const ex = B[0] - A[0], ey = B[1] - A[1], wx = px - A[0], wy = py - A[1];
    if (ex * wy - ey * wx < 0) inside = false;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const qx = A[0] + ex * t, qy = A[1] + ey * t, dd = (px - qx) * (px - qx) + (py - qy) * (py - qy);
    if (dd < best) { best = dd; cx = qx; cy = qy; }
  }
  return inside ? { d: 0, cx: px, cy: py } : { d: Math.sqrt(best), cx, cy };
}

// ---------------- frontal height field ----------------
const EX = EYE.cx * 1000, EY = EYE.cy * 1000, EZ = EYE.cz * 1000, RL = EYE.rLid * 1000;
export function Zf(x, y, info) {
  const ax = Math.abs(x);
  let z = mask(x, y);
  // cheeks: soft youthful fullness
  z += 2.8 * g2(ax - 37, y + 47, 21, 16);
  z += 1.2 * g2(ax - 47, y + 33, 14, 12);        // cheekbone
  // eye socket + brow ridge
  z -= 5.6 * g2(ax - EX + 1, y - EY - 1, 25, 18);
  z -= 1.0 * g2(ax - 15.5, y - EY - 3, 6.5, 10);          // inner canthus hollow beside the nose bridge
  z += 2.4 * g2(ax - EX + 3, y - EY - 27, 26, 7);
  z += 1.0 * g2(ax, y - EY - 25, 9, 7);                 // glabella
  // chin
  z += 1.7 * g2(ax, y + 97.5, 11.5, 8);
  z -= 0.8 * g2(ax - 14.5, y + 89, 7, 6);
  // nose
  z += noseH(ax, y);
  // alar crease (where the wing meets the cheek) and small soft nostrils on the underside
  z -= 0.7 * g2(ax - 12.6, y + 50.5, 2.2, 4.0);
  z -= 1.7 * g2(ax - 4.4, y + 54.6, 2.4, 1.5);
  // philtrum
  if (y < -54 && y > -67.5) { const f = sstep(-67.5, -64.5, y) * (1 - sstep(-57.5, -54.5, y)); z -= 0.8 * f * g1(ax, 2.5); z += 0.3 * f * g1(ax - 4.1, 1.8); }
  // lips
  const L = lips(ax, y); z += L[0];
  // closed lid shell: inside the almond the skin IS the lid sphere; outside it the sphere is continued along its
  // tangent (saturating after a couple of mm) and cross-faded into the face over ALM_FADE mm measured on the face
  // plane, so the eye never reads as a dome stuck onto the face and no wall forms beside the nose bridge.
  // (the eye opening itself is carved at runtime in the vertex shader)
  const dx = ax - EX, dy = y - EY;
  let lid = 0;
  if (Math.abs(dx) < 36 && Math.abs(dy) < 32) {
    const al = almond(dx, dy);
    if (al.d < ALM_FADE) {
      const zz = Math.sqrt(Math.max(1, RL * RL - al.cx * al.cx - al.cy * al.cy));
      let ze = EZ + zz;
      if (al.d > 0) {
        const nx = (dx - al.cx) / al.d, ny = (dy - al.cy) / al.d;
        const sl = -(al.cx * nx + al.cy * ny) / zz;
        ze += sl * ALM_LH * (1 - Math.exp(-al.d / ALM_LH));
      }
      const w = 1 - sstep(0, ALM_FADE, al.d);
      z += (ze - z) * w;
      lid = 1 - sstep(1.8, 4.1, al.d);
    }
    // upper lid crease
    const q = RL * RL - dx * dx - dy * dy;
    if (q > 0) {
      const a = Math.atan2(dx, Math.sqrt(q)) / DEG, b = Math.asin(clamp(dy / RL, -1, 1)) / DEG;
      const u = (a - EYE.aIn) / (EYE.aOut - EYE.aIn);
      if (u > 0.1 && u < 1.1) {
        const uc = clamp(u, 0, 1);
        const bc = lidUpper(uc) + 6.0 + 3.5 * uc;
        const env = sstep(0.1, 0.32, u) * (1 - sstep(0.94, 1.1, u));
        z -= 0.6 * env * g1(b - bc, 1.7);
      }
    }
  }
  if (info) { info.lip = L[1]; info.lid = lid; info.line = (1 - sstep(MOUTH.hw - 2.5, MOUTH.hw + 0.5, ax)) * g1(y - lipLine(ax), 0.55); }
  return z;
}

// ---------------- implicit head ----------------
const CR = { c: [0, 16, -7], r: [84, 92, 100] };
const NA = [0, -55, -12], NB = [0, -250, -36], NR = 36.5, NSX = 0.95;
export function neckDist(x, y, z) {
  const px = x / NSX - NA[0], py = y - NA[1], pz = z - NA[2];
  const bx = NB[0] - NA[0], by = NB[1] - NA[1], bz = NB[2] - NA[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h;
  // slightly slimmer in the middle of the neck
  const rr = NR - 2.2 * Math.sin(Math.PI * clamp((h - 0.1) / 0.7, 0, 1));
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - rr) * 0.97;
}
const ZBACK = spline([[-112, 30], [-100, 24], [-85, 11], [-70, 1], [-50, -8], [-30, -14], [0, -24], [60, -24]]);
export function headDist(x, y, z, info) {
  // cranium ellipsoid (approximate distance)
  const ex = (x - CR.c[0]) / CR.r[0], ey = (y - CR.c[1]) / CR.r[1], ez = (z - CR.c[2]) / CR.r[2];
  const k0 = Math.sqrt(ex * ex + ey * ey + ez * ez);
  const k1 = Math.sqrt(ex * ex / (CR.r[0] * CR.r[0]) + ey * ey / (CR.r[1] * CR.r[1]) + ez * ez / (CR.r[2] * CR.r[2]));
  const dCr = k0 < 1e-6 ? -78 : k0 * (k0 - 1) / k1;
  // face slab
  const e = 0.35;
  const zf = Zf(x, y, info);
  const gx = (Zf(x + e, y) - Zf(x - e, y)) / (2 * e), gy = (Zf(x, y + e) - Zf(x, y - e)) / (2 * e);
  let dF = (z - zf) / Math.sqrt(1 + gx * gx + gy * gy);
  dF = smax(Math.max(dF, y - 102), (ZBACK(y) - z) * 0.9, 9);
  let d = smin(dCr, dF, 9);
  d = smin(d, neckDist(x, y, z), 15);
  // soften the back corner of the jaw into the neck
  return d;
}
export { P, W, D, lipLine, lipUpperH, lipLowerH, CR };
