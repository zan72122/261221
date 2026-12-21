// Princess head sculpt as an implicit function (millimetres in head space; +X her left, +Y up, +Z forward).
// The face is a frontal height field (profile curve x outline x cross-section, plus features),
// smooth-unioned with a cranium ellipsoid and the neck.
import { clamp, mix, sstep, smin, smax, g1, g2, spline } from './lib/util.mjs';
import { EYE, DEG, lidUpper, lidLower } from '../js/pr/params.js';

// ---------------- base mask ----------------
// landmarks (mm): eye line -18, nose tip -48, subnasale -55.5, mouth -71, chin -97, chin bottom -107
// midline profile of the mask (without nose / lips), z(y)
const P = spline([[-124, 26], [-115, 48], [-110, 66], [-106, 79], [-102, 86.3], [-97, 89.3], [-92, 89.2], [-84, 88.3], [-78, 90.2], [-71, 92], [-63, 91.8], [-55.5, 90], [-46, 87.5], [-32, 83.5], [-18, 78.2], [-4, 81.5], [6, 85.5], [22, 89.5], [42, 92], [60, 88], [80, 76], [95, 55], [108, 20], [114, -30]]);
// half width of the mask seen from the front, w(y)
const W = spline([[-116, 0.6], [-111, 6], [-107, 12.5], [-101, 21.5], [-93, 31.5], [-84, 41.5], [-72, 51.5], [-58, 61], [-44, 68.5], [-30, 74], [-18, 76.5], [0, 78], [20, 79], [45, 76], [70, 64], [90, 46], [105, 22], [112, 2], [116, 0.5]]);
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
const DORS = spline([[12, 85.6], [2, 85.4], [-8, 83.6], [-18, 82.6], [-28, 84.8], [-37, 89.4], [-44, 95.0], [-48, 98.6]]);
function noseZ(ax, y) {
  let z = -1e3;
  if (y < 14 && y > -49.5) {
    // dorsum ridge: rounded top, sloping side walls that flare towards the base
    const t = clamp((-y + 2) / 48, 0, 1);
    const r0 = mix(3.2, 4.2, t), slope = mix(1.2, 1.0, t);
    let zr = DORS(y) - slope * (Math.sqrt(ax * ax + r0 * r0) - r0);
    zr -= sstep(4, 14, y) * 6;            // fade into the forehead
    if (ax > 12) zr -= (ax - 12) * (ax - 12) * 0.35;
    z = zr;
  }
  // tip ball, infratip, alae
  const sph = (cx, cy, cz, r) => { const q = r * r - (ax - cx) * (ax - cx) - (y - cy) * (y - cy); return q > 0 ? cz + Math.sqrt(q) : -1e3; };
  z = smax(z, sph(0, -48.0, 94.6, 5.5), 2.8);
  z = smax(z, sph(0, -51.6, 92.8, 4.2), 2.5);
  z = smax(z, sph(7.4, -51.2, 90.2, 4.5), 3.0);
  return z;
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
  dz -= 2.2 * inside * g1(y - yl, 0.6);
  dz -= 1.4 * g2(ax - (MOUTH.hw + 0.6), y - (lipLine(MOUTH.hw) + 0.2), 2.3, 2.1);
  m *= inside;
  return [dz, m];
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
  z -= 5.2 * g2(ax - EX + 1, y - EY - 1, 23, 16);
  z -= 2.0 * g2(ax - 15.5, y - EY - 3, 6.5, 10);          // inner canthus hollow beside the nose bridge
  z += 2.4 * g2(ax - EX + 3, y - EY - 27, 26, 7);
  z += 1.0 * g2(ax, y - EY - 25, 9, 7);                 // glabella
  // chin
  z += 1.7 * g2(ax, y + 97.5, 11.5, 8);
  z -= 0.8 * g2(ax - 14.5, y + 89, 7, 6);
  // nose
  z = smax(z, noseZ(ax, y), 3.6);
  // alar crease (where the wing meets the cheek)
  z -= 0.8 * g2(ax - 12.2, y + 49.5, 1.9, 3.8);
  // nostrils (small soft dimples on the underside)
  z -= 1.9 * g2(ax - 4.1, y + 54.9, 2.3, 1.25);
  // philtrum
  if (y < -54 && y > -67.5) { const f = sstep(-67.5, -64.5, y) * (1 - sstep(-57.5, -54.5, y)); z -= 0.8 * f * g1(ax, 2.5); z += 0.3 * f * g1(ax - 4.1, 1.8); }
  // lips
  const L = lips(ax, y); z += L[0];
  // closed lid shell (sphere cap) - the eye opening itself is carved at runtime in the vertex shader
  const q = RL * RL - (ax - EX) * (ax - EX) - (y - EY) * (y - EY);
  let lid = 0;
  if (q > 0) {
    const zl = EZ + Math.sqrt(q);
    const dx = ax - EX, dy = y - EY, dzz = zl - EZ;
    const a = Math.atan2(dx, dzz) / DEG, b = Math.asin(clamp(dy / RL, -1, 1)) / DEG;
    const u = (a - EYE.aIn) / (EYE.aOut - EYE.aIn);
    // orbital hollow: around the (slightly enlarged) almond the skin must sit behind the lid sphere
    const uc = clamp(u, 0.0, 1.0);
    const eU = b - lidUpper(uc), eL = lidLower(uc) - b;
    const eS = Math.max(-u, u - 1) * (EYE.aOut - EYE.aIn);
    const e = Math.max(eU, eL, eS);
    const wgt = 1 - sstep(1.5, 10, e);
    if (wgt > 0) z -= wgt * Math.max(0, z - (zl - 1.6));
    z = smax(z, zl, 3.0);
    lid = (1 - sstep(4, 9, e));
    // upper lid crease
    if (u > -0.05 && u < 1.12) {
      const bc = lidUpper(uc) + 6.0 + 3.5 * uc;
      const env = sstep(-0.05, 0.12, u) * (1 - sstep(1.0, 1.12, u));
      z -= 0.7 * env * g1(b - bc, 1.6);
    }
  }
  if (info) { info.lip = L[1]; info.lid = lid; }
  return z;
}

// ---------------- implicit head ----------------
const CR = { c: [0, 20, -7], r: [84, 98, 100] };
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
  dF = smax(Math.max(dF, y - 110), (ZBACK(y) - z) * 0.9, 9);
  let d = smin(dCr, dF, 9);
  d = smin(d, neckDist(x, y, z), 15);
  // soften the back corner of the jaw into the neck
  return d;
}
export { P, W, D, lipLine, lipUpperH, lipLowerH, CR };
