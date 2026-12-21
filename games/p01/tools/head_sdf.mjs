// Stylised princess head / neck / shoulders as an implicit surface.
// Units: decimetres. +X = her left, +Y up, +Z = face forward. Origin = centre of the skull at eye-ish level.
import { smin, smax, sdEllipsoid, sdCapsule, sdRoundCone, sdSphere, makeSpline, sdPolyTube, clamp, smoothstep, mix, v3 } from './sdf.mjs';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- parameters (shared with runtime through params.json)
export const P = {
  yTop: 1.08, yBot: -1.14,
  A0: 0.78,
  eye: { x: 0.345, y: -0.10, z: 0.612, R: 0.295, yawOut: 9 * DEG, tilt: 5 * DEG, thW: 0.78, ph0: -0.10, Hu: 0.445, Hl: 0.335, lid: 0.020, gap: 0.004 },
  irisR: 0.134,
  nose: { tip: [0, -0.500, 1.108], rTip: 0.058 },
  mouth: { y: -0.79, z: 0.915, halfW: 0.19 },
  ear: { O: [0.735, -0.165, -0.14], yaw: 30 * DEG, back: 14 * DEG, scale: 0.92 },
  neckPivotA: [0, -1.60, -0.40], neckPivotB: [0, -1.18, -0.31], headPivot: [0, -0.76, -0.22],
};

// ---------------------------------------------------------------- base skull + face (modulated super-ellipsoid)
// rows: y, half-width W, front z, back z, centre z, front exponent
const PROFILE = [
  [1.00, 0.36, 0.37, -0.52, -0.07, 2.1],
  [0.85, 0.56, 0.65, -0.76, -0.07, 2.1],
  [0.65, 0.70, 0.86, -0.93, -0.07, 2.12],
  [0.45, 0.765, 0.932, -1.02, -0.07, 2.15],
  [0.25, 0.785, 0.945, -1.06, -0.07, 2.2],
  [0.08, 0.775, 0.930, -1.05, -0.07, 2.3],
  [-0.10, 0.755, 0.892, -1.02, -0.07, 2.4],
  [-0.30, 0.735, 0.915, -0.95, -0.05, 2.4],
  [-0.50, 0.685, 0.930, -0.82, 0.00, 2.3],
  [-0.65, 0.605, 0.928, -0.55, 0.10, 2.2],
  [-0.80, 0.495, 0.905, -0.20, 0.24, 2.05],
  [-0.93, 0.375, 0.870, 0.06, 0.36, 2.0],
  [-1.03, 0.265, 0.855, 0.26, 0.47, 2.0],
  [-1.10, 0.165, 0.775, 0.40, 0.54, 2.0],
];
const kOf = (y) => { const vy = y > 0 ? y / P.yTop : y / -P.yBot; return Math.sqrt(Math.max(1 - vy * vy, 1e-4)); };
const rows = PROFILE.slice().reverse();
const ext = (arr) => [[P.yBot - 0.05, arr[0][1]], ...arr, [P.yTop + 0.05, arr[arr.length - 1][1]]];
const wa = makeSpline(ext(rows.map(r => [r[0], r[1] / (P.A0 * kOf(r[0]))])));
const zcS = makeSpline(ext(rows.map(r => [r[0], r[4]])));
const cfS = makeSpline(ext(rows.map(r => [r[0], (r[2] - r[4]) / kOf(r[0])])));
const cbS = makeSpline(ext(rows.map(r => [r[0], (r[4] - r[3]) / kOf(r[0])])));
const nfS = makeSpline(ext(rows.map(r => [r[0], r[5]])));

export function sdBase(x, y, z) {
  const vy = y > 0 ? y / P.yTop : y / -P.yBot;
  const yc = clamp(y, P.yBot, P.yTop);
  const zc = zcS(yc);
  const dz = z - zc;
  const front = dz > 0;
  const C = front ? cfS(yc) : cbS(yc);
  const n = front ? nfS(yc) : 2.05;
  const sx = Math.abs(x) / (P.A0 * wa(yc)), sz = Math.abs(dz) / C;
  const r2 = Math.pow(Math.pow(sx, n) + Math.pow(sz, n), 2 / n);
  const F1 = Math.sqrt(r2 + vy * vy);           // 1 on the surface, ~homogeneous of degree 1
  const len = Math.hypot(x, y, dz);
  return (F1 - 1) / Math.max(F1, 0.25) * len * 0.92;   // radial distance estimate
}

// ---------------------------------------------------------------- eye frame helpers
export function eyeFrame(side) { // side = +1 (her left, +x) or -1
  const e = P.eye;
  const cy = Math.cos(e.yawOut), sy = Math.sin(e.yawOut);
  const f = [side * sy, 0, cy];           // forward (slightly outward)
  let r = [side * cy, 0, -side * side * sy * 1]; // lateral (toward the temple)
  r = [side * cy, 0, -sy];
  // tilt: outer corner higher -> rotate r,u about f
  const ct = Math.cos(e.tilt), st = Math.sin(e.tilt);
  const u0 = [0, 1, 0];
  const rr = [r[0] * ct + u0[0] * st, r[1] * ct + u0[1] * st, r[2] * ct + u0[2] * st];
  const uu = [u0[0] * ct - r[0] * st, u0[1] * ct - r[1] * st, u0[2] * ct - r[2] * st];
  return { c: [side * e.x, e.y, e.z], f, r: rr, u: uu };
}
const EF = eyeFrame(1);
// lid curves in angular coordinates; s in [-1,1] : -1 = inner corner, +1 = outer corner
export function lidUpper(s) { const a = Math.max(1 - s * s, 0); return P.eye.ph0 + P.eye.Hu * Math.pow(a, 0.62) * (1 - 0.10 * s); }
export function lidLower(s) { const a = Math.max(1 - s * s, 0); return P.eye.ph0 - P.eye.Hl * Math.pow(a, 0.80) * (1 + 0.16 * s); }

// angular coords of a point relative to the (left) eye; x must already be mirrored to +x side
function eyeAng(x, y, z, out) {
  const qx = x - EF.c[0], qy = y - EF.c[1], qz = z - EF.c[2];
  const rho = Math.hypot(qx, qy, qz);
  const a = qx * EF.f[0] + qy * EF.f[1] + qz * EF.f[2];
  const b = qx * EF.r[0] + qy * EF.r[1] + qz * EF.r[2];
  const c = qx * EF.u[0] + qy * EF.u[1] + qz * EF.u[2];
  out.rho = rho; out.th = Math.atan2(b, a); out.ph = Math.asin(clamp(c / (rho || 1), -1, 1)); out.fwd = a;
  return out;
}
const _ea = { rho: 0, th: 0, ph: 0, fwd: 0 };

// ---------------------------------------------------------------- ear
function earBasis() {
  const e = P.ear;
  const n = [Math.cos(e.yaw), 0, Math.sin(e.yaw)];
  let u = [Math.sin(e.yaw), 0, -Math.cos(e.yaw)]; // toward the back of the ear
  let v = [0, Math.cos(e.back), -Math.sin(e.back)];
  // orthonormalise v against n, then u = v x n
  const d = v3.dot(v, n); v = v3.norm(v3.sub(v, v3.scale(n, d)));
  u = v3.norm(v3.cross(v, n));
  if (u[2] > 0) u = v3.scale(u, -1);
  return { n, u, v };
}
const EB = earBasis();
// piercing point on the lobe (model space, her left ear) and the ear's outward normal
export function earAnchor() {
  const e = P.ear, sc = e.scale;
  const a = 0.012 * sc, b = -0.262 * sc, c = 0.004 * sc;
  return { p: [e.O[0] + EB.u[0] * a + EB.v[0] * b + EB.n[0] * c, e.O[1] + EB.u[1] * a + EB.v[1] * b + EB.n[1] * c, e.O[2] + EB.u[2] * a + EB.v[2] * b + EB.n[2] * c], n: EB.n, u: EB.u, v: EB.v };
}
function arc(cx, cy, rx, ry, t0, t1, n, fn) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = (t0 + (t1 - t0) * i / n) * DEG; const q = fn(i / n, cx + rx * Math.cos(t), cy + ry * Math.sin(t)); pts.push(...q); }
  return pts;
}
// curves in ear-local (a = back, b = up, c = outward), with radius
const HELIX = arc(0.045, 0.03, 0.150, 0.262, -78, 236, 40, (s, a, b) => {
  const curl = smoothstep(0.80, 1.0, s);        // crus of helix curls into the concha
  const tail = smoothstep(0.16, 0.0, s);        // lower end melts toward the lobe
  const aa = mix(a, 0.005, curl * 0.75), bb = mix(b, -0.005, curl * 0.6);
  return [aa, bb, 0.020 - 0.022 * curl - 0.006 * tail, 0.0235 * (1 - 0.45 * curl) * (1 - 0.35 * tail)];
});
const ANTIHELIX = arc(0.052, 0.0, 0.082, 0.165, -95, 118, 24, (s, a, b) => [a, b, 0.024 + 0.006 * Math.sin(s * Math.PI), 0.0215 * (0.75 + 0.25 * Math.sin(s * Math.PI))]);
const ANTIHELIX2 = [0.035, 0.150, 0.026, 0.017, -0.02, 0.185, 0.02, 0.014, -0.065, 0.19, 0.012, 0.011]; // upper crus fork
const SCAPHA = arc(0.047, 0.02, 0.117, 0.212, -35, 150, 22, (s, a, b) => [a, b, 0.047, 0.017]);

function sdEar(x, y, z) {
  const e = P.ear;
  const px = x - e.O[0], py = y - e.O[1], pz = z - e.O[2];
  const bound = Math.hypot(px, py, pz) - 0.42;
  if (bound > 0.12) return bound;
  const sc = e.scale;
  const a = (px * EB.u[0] + py * EB.u[1] + pz * EB.u[2]) / sc;
  const b = (px * EB.v[0] + py * EB.v[1] + pz * EB.v[2]) / sc;
  const c = (px * EB.n[0] + py * EB.n[1] + pz * EB.n[2]) / sc;
  // plate: slightly cupped shell
  const cup = 0.035 * ((a - 0.04) * (a - 0.04) / 0.03 + (b - 0.03) * (b - 0.03) / 0.08);   // rim lifts outward
  let d = sdEllipsoid(a - 0.045, b - 0.03, c - cup * 0.6, 0.168, 0.272, 0.036);
  // lobe
  d = smin(d, sdEllipsoid(a - 0.012, b + 0.235, c - 0.004, 0.082, 0.105, 0.040), 0.07);
  // rim / ridges
  d = smin(d, sdPolyTube(a, b, c, HELIX), 0.022);
  let ah = Math.min(sdPolyTube(a, b, c, ANTIHELIX), sdPolyTube(a, b, c, ANTIHELIX2));
  d = smin(d, ah, 0.03);
  // scapha groove between helix and antihelix
  d = smax(d, -sdPolyTube(a, b, c, SCAPHA), 0.022);
  // concha bowl
  d = smax(d, -sdEllipsoid(a + 0.002, b + 0.045, c - 0.050, 0.062, 0.082, 0.046), 0.03);
  d = smax(d, -sdEllipsoid(a - 0.01, b - 0.075, c - 0.050, 0.045, 0.045, 0.034), 0.03);   // cymba
  // tragus & antitragus
  d = smin(d, sdEllipsoid(a + 0.098, b + 0.05, c - 0.028, 0.034, 0.052, 0.028), 0.03);
  d = smin(d, sdEllipsoid(a - 0.03, b + 0.150, c - 0.026, 0.034, 0.028, 0.022), 0.03);
  // ear canal hint
  d = smax(d, -sdSphere(a, b, c, -0.045, -0.045, 0.02, 0.028), 0.02);
  return d * sc;
}

// ---------------------------------------------------------------- nose
function sdNoseBridge(x, y, z) {
  const T = P.nose.tip;
  return sdRoundCone(Math.abs(x), y, z, 0, -0.12, 0.775, 0, -0.415, T[2] - 0.135, 0.098, 0.050);
}
function sdNose(x, y, z) {
  const ax = Math.abs(x);
  const T = P.nose.tip;
  // tip (slightly upturned)
  let d = sdSphere(ax, y, z, 0, T[1], T[2] - P.nose.rTip, P.nose.rTip);
  // alae (wings)
  d = smin(d, sdEllipsoid(ax - 0.060, y + 0.550, z - 0.985, 0.036, 0.034, 0.054), 0.05);
  // columella
  d = smin(d, sdRoundCone(ax, y, z, 0, -0.558, T[2] - 0.05, 0, -0.60, 0.955, 0.030, 0.034), 0.03);
  return d;
}

// ---------------------------------------------------------------- lips
// vermilion borders as functions of x (used for geometry + colour masks)
export function lipCurves(ax) {
  const m = P.mouth, t = clamp(ax / m.halfW, 0, 1);
  const line = m.y + 0.022 * t * t - 0.008 * Math.cos(clamp(ax / 0.07, 0, 1) * Math.PI) * (1 - t) - 0.004 ;   // parting line: gentle M, corners lifted
  const bow = 0.048 * Math.pow(1 - t * t, 0.75) + 0.016 * Math.exp(-((ax - 0.052) * (ax - 0.052)) / 0.0011) - 0.010 * Math.exp(-(ax * ax) / 0.0007);
  const low = 0.070 * Math.pow(Math.max(1 - Math.pow(t, 2.2), 0), 0.9);
  return { line, top: line + bow, bottom: line - low };
}
function sdLips(x, y, z) {
  const ax = Math.abs(x), m = P.mouth;
  if (ax > 0.45 || y > -0.58 || y < -1.03) return 1;
  // depth of the lip surface follows the face curvature
  const zs = m.z - 1.05 * ax * ax;
  const lc = lipCurves(ax);
  const t = clamp(ax / m.halfW, 0, 1);
  const fade = Math.pow(Math.max(1 - t * t * t, 0), 0.5);
  // upper lip: tube-like bulge between line and top border
  const hu = Math.max(lc.top - lc.line, 0.004), hl = Math.max(lc.line - lc.bottom, 0.004);
  const cu = lc.line + hu * 0.52, cl = lc.line - hl * 0.50;
  const du = Math.hypot((y - cu) / (hu * 0.62), (z - (zs - 0.030)) / (0.058 * fade + 0.004)) - 1;
  const dl = Math.hypot((y - cl) / (hl * 0.62), (z - (zs - 0.036)) / (0.068 * fade + 0.004)) - 1;
  const su = du * Math.min(hu * 0.62, 0.06), sl = dl * Math.min(hl * 0.62, 0.07);
  let d = smin(su, sl, 0.012);
  // corner fade so the lips taper into the cheeks
  const cornerCut = ax - (m.halfW + 0.012);
  d = smax(d, cornerCut, 0.03);
  return d;
}

// ---------------------------------------------------------------- body
const BODY_UP = 0.2;
export function sdBody(x, y0, z) {
  const ax = Math.abs(x);
  // neck (slender) – slight forward lean
  let d = sdRoundCone(ax, y0, z, 0, -0.70, -0.22, 0, -1.78, -0.40, 0.36, 0.40);
  if (y0 > -0.2) return d;
  const y = y0 - BODY_UP;
  // trapezius slope
  d = smin(d, sdRoundCone(ax, y, z, 0.12, -1.68, -0.50, 1.08, -2.12, -0.50, 0.24, 0.24), 0.24);
  // shoulders
  d = smin(d, sdSphere(ax, y, z, 1.20, -2.36, -0.46, 0.34), 0.25);
  // upper arm
  d = smin(d, sdRoundCone(ax, y, z, 1.26, -2.42, -0.46, 1.40, -3.9, -0.42, 0.31, 0.28), 0.12);
  // chest / ribcage
  d = smin(d, sdEllipsoid(ax, y + 3.05, z + 0.42, 0.98, 1.28, 0.68), 0.30);
  // bust (very soft, under the dress)
  d = smin(d, sdEllipsoid(ax - 0.42, y + 3.25, z - 0.08, 0.40, 0.42, 0.30), 0.30);
  // clavicles
  d = smin(d, sdCapsule(ax, y, z, 0.10, -2.035, 0.105, 1.02, -1.99, -0.20, 0.045), 0.10);
  // sternocleidomastoid hint
  d = smin(d, sdCapsule(ax, y, z, 0.42, -1.0, -0.40, 0.09, -1.98, 0.03, 0.06), 0.16);
  // suprasternal notch
  d = smax(d, -sdSphere(ax, y, z, 0, -1.99, 0.24, 0.12), 0.12);
  return d;
}

// ---------------------------------------------------------------- full skin field
export function skinSDF(x, y, z) {
  const ax = Math.abs(x);
  const e = P.eye;
  let d = sdBase(ax, y, z);
  // cheeks ("apple")
  d = smin(d, sdEllipsoid(ax - 0.37, y + 0.41, z - 0.70, 0.215, 0.20, 0.215), 0.16);
  // chin
  d = smin(d, sdEllipsoid(ax, y + 1.0, z - 0.72, 0.17, 0.13, 0.16), 0.12);
  // brow ridge (soft)
  d = smin(d, sdEllipsoid(ax - 0.34, y - 0.15, z - 0.80, 0.27, 0.07, 0.10), 0.17);
  // temple / lateral orbital fill so the lid sphere blends
  d = smin(d, sdEllipsoid(ax - 0.50, y + 0.07, z - 0.54, 0.20, 0.30, 0.22), 0.16);
  // body
  d = smin(d, sdBody(x, y, z), 0.085);
  // eye region
  eyeAng(ax, y, z, _ea);
  const nearEye = _ea.rho < 0.55;
  if (nearEye) {
    // soft orbital hollow around the lid sphere (upper inner corner + under eye)
    d = smax(d, -(sdEllipsoid(ax - 0.175, y + 0.02, z - 0.975, 0.075, 0.08, 0.075)), 0.09);
    // lid bulge following the eyeball
    d = smin(d, _ea.rho - (e.R + e.lid), 0.045);
  }
  // nose
  if (ax < 0.4 && y > -0.9 && y < 0.25 && z > 0.5) { d = smin(d, sdNoseBridge(x, y, z), 0.13); d = smin(d, sdNose(x, y, z), 0.06); }
  // nostrils
  d = smax(d, -sdEllipsoid(ax - 0.034, y + 0.590, z - 1.005, 0.018, 0.016, 0.040), 0.018);
  // philtrum
  d = smax(d, -sdCapsule(ax, y, z, 0, -0.625, 0.985, 0, -0.715, 0.972, 0.018), 0.03);
  // lips
  const dl = sdLips(x, y, z);
  if (dl < 0.5) {
    d = smin(d, dl, 0.035);
    // parting line groove
    const lc = lipCurves(ax);
    const zs = P.mouth.z - 1.05 * ax * ax;
    const tcorner = clamp(ax / P.mouth.halfW, 0, 1);
    const groove = Math.hypot((y - lc.line) / 1.0, (z - (zs + 0.040 - 0.02 * tcorner)) / 2.4) - 0.0115;
    const gcut = smax(groove, ax - (P.mouth.halfW + 0.006), 0.02);
    d = smax(d, -gcut, 0.014);
    // mouth corner dimples
    d = smax(d, -sdSphere(ax, y, z, P.mouth.halfW + 0.022, P.mouth.y + 0.016, P.mouth.z - 0.040, 0.024), 0.04);
  }
  // ear
  d = smin(d, sdEar(ax, y, z), 0.035);
  // eye socket + opening
  if (nearEye) {
    d = smax(d, -(_ea.rho - (e.R + e.gap)), 0.004);
    const s = _ea.th / e.thW;
    if (Math.abs(s) < 1.0 && _ea.fwd > 0) {
      const up = lidUpper(s), lo = lidLower(s);
      // angular distance to the opening boundary, converted to length
      const inside = Math.min(up - _ea.ph, _ea.ph - lo);           // >0 inside the opening
      const dOpen = -inside * _ea.rho * 0.9;
      const radial = Math.max(dOpen, (e.R - 0.05) - _ea.rho, _ea.rho - (e.R + e.lid + 0.04));
      d = smax(d, -radial, 0.006);
    }
    // upper lid crease
    {
      const s2 = clamp(_ea.th / e.thW, -1.15, 1.15);
      const cr = lidUpper(clamp(s2, -1, 1)) + 0.155 - 0.03 * s2 * s2;
      const dd = Math.hypot((_ea.ph - cr) * _ea.rho, (_ea.rho - (e.R + e.lid + 0.012)) * 0.5) - 0.009;
      const lim = Math.abs(s2) - 0.92;
      if (_ea.fwd > 0) d = smax(d, -Math.max(dd, lim * 0.2), 0.02);
    }
  }
  return d;
}

// lower bound-friendly wrapper (the field is not exactly 1-Lipschitz; mesher uses a safety factor)
export default skinSDF;
