// Left arm + hand sculpt (her left = +X), bind pose: hanging in a 15 degree A-pose.  Body space, millimetres.
// Local frame: u along the arm (shoulder -> fingertips), v dorsal (back of the hand, lateral), w towards the thumb (front).
import { smin, smax, sdSphere, sdEllipsoid, sdCone, sstep, gauss } from './sdf.mjs';

export const A = 15 * Math.PI / 180;
export const SH = [140, 1262, -10];
export const DIR = [Math.sin(A), -Math.cos(A), 0];
export const YL = [Math.cos(A), Math.sin(A), 0];
export const L1 = 243, L2 = 222, U0 = L1 + L2;          // wrist at u = U0

export function toLocal(x, y, z) {
  const qx = x - SH[0], qy = y - SH[1], qz = z - SH[2];
  return [qx * DIR[0] + qy * DIR[1], qx * YL[0] + qy * YL[1], qz];
}
export function toBody(u, v, w) { return [SH[0] + DIR[0] * u + YL[0] * v, SH[1] + DIR[1] * u + YL[1] * v, SH[2] + w]; }

const D2R = Math.PI / 180;
// finger chains: [knuckle u,v,w], segment lengths, radii (4), spread deg (towards +w), curl deg per joint
const FINGERS = [
  { k: [87, 1.0, 25], len: [30, 20, 17], r: [8.0, 7.2, 6.5, 5.7], spread: 5, curl: [9, 13, 9] },
  { k: [91, 2.0, 8], len: [33, 22, 18], r: [8.2, 7.4, 6.6, 5.8], spread: 1, curl: [10, 14, 10] },
  { k: [87, 1.0, -9], len: [31, 21, 17], r: [7.8, 7.0, 6.3, 5.5], spread: -4, curl: [11, 15, 10] },
  { k: [79, -1.0, -25], len: [24, 16, 15], r: [6.9, 6.2, 5.6, 5.0], spread: -10, curl: [12, 16, 11] },
];
const CHAINS = [];
for (const f of FINGERS) {
  const pts = [[U0 + f.k[0], f.k[1], f.k[2]]]; let curl = 0;
  const sp = f.spread * D2R;
  for (let i = 0; i < 3; i++) {
    curl += f.curl[i] * D2R;
    const p = pts[i];
    pts.push([p[0] + Math.cos(curl) * Math.cos(sp) * f.len[i], p[1] - Math.sin(curl) * f.len[i], p[2] + Math.cos(curl) * Math.sin(sp) * f.len[i]]);
  }
  CHAINS.push({ pts, r: f.r });
}
// thumb
{
  const p0 = [U0 + 20, -5, 27];
  const d0 = [Math.cos(50 * D2R) * Math.cos(22 * D2R), -Math.sin(22 * D2R), Math.sin(50 * D2R) * Math.cos(22 * D2R)];
  const p1 = [p0[0] + d0[0] * 40, p0[1] + d0[1] * 40, p0[2] + d0[2] * 40];
  const d1 = [Math.cos(36 * D2R) * Math.cos(24 * D2R), -Math.sin(24 * D2R), Math.sin(36 * D2R) * Math.cos(24 * D2R)];
  const p2 = [p1[0] + d1[0] * 30, p1[1] + d1[1] * 30, p1[2] + d1[2] * 30];
  const d2 = [Math.cos(26 * D2R) * Math.cos(20 * D2R), -Math.sin(20 * D2R), Math.sin(26 * D2R) * Math.cos(20 * D2R)];
  const p3 = [p2[0] + d2[0] * 25, p2[1] + d2[1] * 25, p2[2] + d2[2] * 25];
  CHAINS.push({ pts: [p0, p1, p2, p3], r: [11.5, 9.4, 7.8, 6.3], thumb: true });
}
export const PALM = [U0 + 50, -11, 0];        // centre of the palm surface (local), used by the IK

function handSDF(u, v, w) {
  const uu = u - U0;
  // palm: flat ellipsoid, slightly thicker towards the wrist
  let d = sdEllipsoid(uu, v, w, 46, 0.5, 0, 50, 11.5, 37);
  d = smin(d, sdEllipsoid(uu, v, w, 30, -5, 21, 27, 10, 15), 9);       // thenar
  d = smin(d, sdEllipsoid(uu, v, w, 34, -3.5, -24, 28, 9.5, 11.5), 8); // hypothenar
  d = smin(d, sdEllipsoid(uu, v, w, 84, 2.5, 0, 12, 8.5, 34), 8);      // knuckle row
  d = smax(d, -sdSphere(uu, v, w, 50, -48, 2, 39.5), 8);               // hollow of the palm
  let f = 1e3;
  for (const c of CHAINS) {
    let fc = 1e3;
    for (let i = 0; i < 3; i++) {
      const a = c.pts[i], b = c.pts[i + 1];
      fc = smin(fc, sdCone(u, v, w, a[0], a[1], a[2], b[0], b[1], b[2], c.r[i], c.r[i + 1]), 1.0);
    }
    // soft joint pads
    f = Math.min(f, fc);
    d = smin(d, fc, c.thumb ? 9 : 6.5);
  }
  void f;
  return d;
}

export function armSDF(x, y, z) {
  const [u, v, w] = toLocal(x, y, z);
  let d = 1e3;
  if (u < U0 + 30) {
    d = sdSphere(u, v, w, 6, 0, 0, 30.5);                                         // deltoid cap (under the sleeve)
    d = smin(d, sdCone(u, v, w, 14, 0, 0, L1, 0, -1.5, 27.5, 20.5), 14);          // upper arm
    d = smin(d, sdEllipsoid(u, v, w, 112, 0, 3.5, 78, 23.5, 25), 16);             // biceps / triceps mass
    d = smin(d, sdSphere(u, v, w, L1, 0.5, -3.0, 20.3), 9);                       // elbow
    d = smin(d, sdCone(u, v, w, L1, 0, -1.5, U0 - 14, 0, 0, 20.5, 13.6), 10);     // forearm
    d = smin(d, sdEllipsoid(u, v, w, L1 + 62, 0.5, 1.5, 70, 21.8, 23.4), 14);     // forearm muscle
    d = smin(d, sdEllipsoid(u, v, w, U0 - 6, 0, 0, 34, 12.3, 16.8), 9);           // wrist (flattened)
    d = smin(d, sdSphere(u, v, w, U0 - 8, 8.2, -13.2, 3.6), 7);                   // ulnar styloid
  }
  if (u > U0 - 40) d = smin(d, handSDF(u, v, w), 9);
  return d;
}

// masks: [blush, thin]
export function armMasks(x, y, z) {
  const [u, v, w] = toLocal(x, y, z);
  let tip = 0;
  for (const c of CHAINS) { const p = c.pts[3]; tip = Math.max(tip, gauss(Math.hypot(u - p[0], v - p[1], w - p[2]), 13)); }
  const knuck = gauss(u - (U0 + 88), 9) * sstep(0, 5, v) * 0.6;
  const palm = sstep(-2, -8, v) * sstep(U0 + 5, U0 + 30, u) * sstep(U0 + 100, U0 + 80, u) * 0.45;
  const elbow = gauss(Math.hypot(u - L1, v, w + 14), 18) * 0.5;
  const blush = Math.min(1, tip * 0.75 + knuck + palm + elbow);
  const thin = sstep(U0 + 80, U0 + 110, u) * 0.6;
  return [blush, thin];
}
