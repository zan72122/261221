// Sculpt of the princess: head, neck, shoulders and torso (bodice is relief on the torso).
// Units: millimetres.  Body space: feet on y=0, +Z front, +X = her left.
// Head-local space = body space - HEAD (origin roughly at the centre of the skull, ear height).
import { clamp, mix, sstep, gauss, smin, smax, sdSphere, sdEllipsoid, sdEllipsoidR, sdCone, rot, curve1 } from './sdf.mjs';

export const HEAD = [0, 1438, 10];
export const DEG = Math.PI / 180;

// ---------------------------------------------------------------- eye description (shared with runtime)
export const EYE = {
  x: 30.0, y: -13.0, z: 55.5,      // centre of the eyeball, head-local (for the +X eye)
  R: 22.0,                         // eyeball radius
  lid: 2.1,                        // lid thickness above the globe
  yaw: 6.0,                        // eye axis turns outward (deg)
  iris: 12.7, pupil: 4.8,
  xin: -18.0, xout: 18.0,          // opening extent along the eye's lateral axis (negative = nasal)
};
// lid margins in eye-orthographic coords (qx lateral, qy up)
const KSX = 18 / 17, KSY = 1.09;   // the opening was enlarged once; knots are kept in the original units
const upKn = [[-17, -2.8], [-13.5, 3.0], [-8, 7.9], [-2, 10.0], [4, 10.1], [10, 8.0], [14.5, 4.6], [17, 1.4]].map(([x, y]) => [x * KSX, y * KSY]);
const loKn = [[-17, -2.8], [-12.5, -6.2], [-6, -9.2], [0.5, -10.0], [7, -9.1], [12.5, -5.8], [15.5, -1.9], [17, 1.4]].map(([x, y]) => [x * KSX, y * KSY]);
export const lidUp = curve1(upKn);
export const lidLo = curve1(loKn);
const cy = Math.cos(EYE.yaw * DEG), syw = Math.sin(EYE.yaw * DEG);
// eye frame for +X eye: r (lateral, outward), u (up), f (forward)
export const EYE_R = [cy, 0, -syw], EYE_U = [0, 1, 0], EYE_F = [syw, 0, cy];
export function eyeCoords(ax, y, z) { // ax = |x| (mirrored), head-local
  const px = ax - EYE.x, py = y - EYE.y, pz = z - EYE.z;
  return [px * EYE_R[0] + pz * EYE_R[2], py, px * EYE_F[0] + pz * EYE_F[2]];
}

// ---------------------------------------------------------------- mouth description
export const MOUTH = { y: -63.5, hw: 15.5, z: 0 /* filled by probe */ };
export const mouthLine = (x) => MOUTH.y + 1.7 * Math.pow(Math.min(Math.abs(x) / MOUTH.hw, 1.3), 2.2);
const hUp = curve1([[0, 4.7], [2.2, 5.3], [5.0, 6.0], [8.5, 4.7], [12, 2.5], [MOUTH.hw, 0]]);
const hLo = curve1([[0, 7.6], [4.5, 7.2], [8.5, 5.4], [12.5, 2.6], [MOUTH.hw, 0]]);
export const lipUp = (x) => hUp(Math.abs(x));   // height of upper lip above mouth line
export const lipLo = (x) => hLo(Math.abs(x));   // height of lower lip below mouth line
// lip mask 0..1 (soft edge) and normalised coordinate
export function lipMask(x, y) {
  const ax = Math.abs(x); if (ax > MOUTH.hw + 1) return 0;
  const ym = mouthLine(x); const e = 0.7;
  const edge = sstep(MOUTH.hw + 0.6, MOUTH.hw - 2.2, ax);
  if (y >= ym) { const h = lipUp(x); return edge * sstep(h + e, h - e, y - ym); }
  const h = lipLo(x); return edge * sstep(h + e, h - e, ym - y);
}

// brow curve (head-local): centre line y(x) and half-thickness
export const BROW = { x0: 12.5, x1: 50.5 };
export const browY = curve1([[12.5, 3.6], [20, 6.8], [30, 9.0], [38, 9.3], [45, 7.9], [50.5, 5.8]]);
export const browHalf = curve1([[12.5, 2.5], [18, 3.0], [30, 2.7], [42, 1.7], [50.5, 0.6]]);

const earM = rot(0, -12, 6);
const earM2 = earM;

// ---------------------------------------------------------------- head
function headBase0(x, y, z) {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, 26, -12, 74, 86, 93);                    // cranium
  // the lower face tapers: squeeze x below the cheekbones
  const nar = 1 - 0.12 * sstep(-22, -92, y);
  d = smin(d, sdEllipsoid(x / nar, y, z, 0, -22, 16, 58.5, 66, 60) * nar, 24);          // face mass
  d = smin(d, sdEllipsoid(ax / nar, y, z, 33.5, -35.5, 45.5, 21.5, 22.5, 22.5) * nar, 22); // cheeks
  d = smin(d, sdEllipsoid(x, y, z, 0, -76, 52, 17.5, 17, 24.5), 20);        // chin
  d = smin(d, sdEllipsoid(x, y, z, 0, 16, 60, 42, 26, 20), 26);             // forehead / brow fullness
  return d;
}
// target mid-line profile (head-local z as a function of y) of the face without nose and lips
const profileT = curve1([[-104, 44], [-99, 55], [-94, 66.5], [-89, 74.6], [-84, 77.6], [-78, 76.8], [-72, 77.6], [-63, 79.6], [-54, 79.6], [-44, 79.0], [-30, 78.0], [-12, 77.0], [2, 80.3], [18, 83.4], [36, 83.3], [54, 78.5], [70, 69.0], [84, 55]]);
let PCORR = null;
function profileCorr(y) {
  if (!PCORR) return 0;
  const n = PCORR.length;
  const f = (clamp(y, -104, 84) + 104) / 2; const i = Math.min(Math.floor(f), n - 2); const t = f - i;
  const p0 = PCORR[Math.max(i - 1, 0)], p1 = PCORR[i], p2 = PCORR[i + 1], p3 = PCORR[Math.min(i + 2, n - 1)];
  const t2 = t * t, t3 = t2 * t;
  const v = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  return v * sstep(-92, -80, y) * sstep(96, 80, y);
}
const jawW = curve1([[24, 100], [4, 80], [-18, 68.5], [-34, 62], [-49, 55], [-62, 46], [-72, 36.5], [-80, 26], [-86, 18.5], [-92, 15], [-100, 14], [-112, 14]]);
// underside of the jaw in profile: head-local y as a function of z (chin at the front, angle of the jaw near the ear)
const jawLine = curve1([[-60, -52], [-28, -56], [-6, -65], [14, -78], [30, -91], [44, -101], [56, -104], [90, -105]]);
function headBase(x, y, z) {
  let d = headBase0(x, y, z);
  if (PCORR && z > 15) d -= profileCorr(y) * gauss(x, mix(20, 30, sstep(-98, -62, y))) * sstep(18, 46, z);
  // front outline of the lower face: a smooth egg from the cheekbones to a small round chin
  if (y < 22 && z > -60) {
    // seen from above the lower face is an arc, not a box: the outline width is reached ~45 mm behind the
    // front of the face and the front itself is narrower (only below the cheekbones)
    const low = sstep(-38, -68, y);
    const u = clamp((profileT(clamp(y, -104, 84)) - z) / 46, 0, 1);
    const arc = mix(1, 0.52 + 0.48 * Math.sqrt(u), low);
    const W = jawW(y) * arc + Math.max(0, 24 - z) * 0.55;
    // the jaw line climbs from the chin towards the ear instead of sagging under the cheeks; side and underside
    // meet in one generous round (a soft, slightly pointed chin rather than a flat-bottomed box)
    const side = (Math.abs(x) - W) * 0.85, under = (jawLine(z) - y) * 0.9;
    d = smax(d, smax(side, under, 30), 12);
  }
  return d;
}

function nose(x, y, z, zt) {
  const ax = Math.abs(x);
  let d = sdCone(x, y, z, 0, -27, zt - 18.2, 0, -37.5, zt - 6.8, 3.0, 5.0);       // bridge
  d = smin(d, sdEllipsoid(x, y, z, 0, -42.3, zt - 7.0, 6.9, 6.2, 7.0), 6.0);      // tip
  d = smin(d, sdEllipsoid(ax, y, z, 6.9, -46.2, zt - 13.2, 4.6, 4.2, 5.5), 4.4);  // alae
  d = smin(d, sdCone(x, y, z, 0, -47.6, zt - 8.4, 0, -50.0, zt - 15.5, 2.8, 3.3), 3.2); // columella
  return d;
}
const nostrilM = rot(-30, 12, 22);
function nostril(x, y, z, zt) {
  const ax = Math.abs(x);
  return sdEllipsoidR(ax, y, z, 4.2, -50.0, zt - 12.4, 2.1, 1.45, 3.2, nostrilM);
}

function ear(ax, y, z) {
  // main flap
  const cx = 70.0, cyy = -13, cz = -10;
  let d = sdEllipsoidR(ax, y, z, cx, cyy, cz, 4.6, 23.5, 14, earM);
  // lobe
  d = smin(d, sdEllipsoidR(ax, y, z, cx - 2.2, cyy - 21, cz + 4.5, 3.9, 7.5, 6.2, earM), 5);
  // carve concha / scapha leaving helix rim
  const c1 = sdEllipsoidR(ax, y, z, cx + 4.0, cyy + 3, cz + 1.2, 4.3, 16.5, 9.0, earM2);
  d = smax(d, -c1, 3.0);
  // antihelix ridge
  const px = ax - cx, py = y - cyy, pz = z - cz;
  const lx = earM[0] * px + earM[1] * py + earM[2] * pz, ly = earM[3] * px + earM[4] * py + earM[5] * pz, lz = earM[6] * px + earM[7] * py + earM[8] * pz;
  const ah = sdCone(lx, ly, lz, 1.4, 10.5, -1.8, 1.1, -7, 2.2, 2.1, 2.5);
  d = smin(d, ah, 2.5);
  // tragus
  d = smin(d, sdEllipsoidR(ax, y, z, cx - 3.2, cyy - 4, cz + 11.2, 2.9, 3.8, 2.9, earM), 3.2);
  // deep concha hole
  d = smax(d, -sdEllipsoidR(ax, y, z, cx + 1.8, cyy - 4, cz + 4.0, 4.8, 5.8, 4.6, earM), 2.5);
  return d;
}

let PROBE = null; // { zNose, zMouth, zEyeBase }
export function setProbe(p) { PROBE = p; MOUTH.z = p.zMouth; }

// eye-opening pseudo distance in eye-orthographic coords (negative inside the opening)
export function eyeOpening2D(qx, qy) {
  const cx = clamp(qx, EYE.xin, EYE.xout);
  const e = 0.25;
  const yu = lidUp(cx), yl = lidLo(cx);
  const su = (lidUp(cx + e) - lidUp(cx - e)) / (2 * e), sl = (lidLo(cx + e) - lidLo(cx - e)) / (2 * e);
  let d = Math.max((qy - yu) / Math.sqrt(1 + su * su), (yl - qy) / Math.sqrt(1 + sl * sl));
  if (qx < EYE.xin) d = Math.max(d, Math.hypot(qx - EYE.xin, qy - yu));
  else if (qx > EYE.xout) d = Math.max(d, Math.hypot(qx - EYE.xout, qy - yu));
  return d;
}

export function headSDF(x, y, z, noEar = false) {
  const ax = Math.abs(x);
  let d = headBase(x, y, z);
  if (!PROBE) return d;
  const zt = PROBE.zNose;
  // ---- orbit hollow + lid dome
  const q = eyeCoords(ax, y, z);
  const rq = Math.hypot(q[0], q[1], q[2]);
  if (rq < 60) {
    // gentle socket hollow (keeps the brow and cheek proud of the eye)
    const hol = sdEllipsoid(ax, y, z, EYE.x + 1.0, EYE.y + 0.5, PROBE.zEyeBase + 10.2, 25, 18, 12);
    d = smax(d, -hol, 12);
    // closed-eye dome
    d = smin(d, rq - (EYE.R + EYE.lid), 6.5);
    // upper-lid crease: shallow groove following the margin
    if (q[2] > 0 && rq < EYE.R + EYE.lid + 4) {
      const cx = clamp(q[0], EYE.xin, EYE.xout);
      const yc = lidUp(cx) + 3.9 + 1.8 * sstep(-14, 6, cx) - 0.7 * sstep(7, 16, cx);
      const w = sstep(EYE.xin - 1, EYE.xin + 5, q[0]) * sstep(EYE.xout + 3, EYE.xout - 2, q[0]);
      d += 0.55 * w * gauss(q[1] - yc, 0.85);
      // slight fullness of the lid just under the crease, and under-eye softness
      d -= 0.25 * w * gauss(q[1] - (yc - 2.2), 1.6);
    }
  }
  // ---- nose
  d = smin(d, nose(x, y, z, zt), 9.0);
  d = smax(d, -nostril(x, y, z, zt), 1.6);
  // ---- mouth: muzzle, lips as displacement, slit
  const zm = PROBE.zMouth;
  if (z > zm - 30 && y < -38 && y > -108 && ax < 56) {
    const ym = mouthLine(x);
    const front = sstep(zm - 22, zm - 8, z);
    // muzzle fullness
    d -= 1.3 * front * gauss(x, 17) * gauss(y - (MOUTH.y + 1), 9);
    const hu = lipUp(x), hl = lipLo(x);
    const xfall = sstep(MOUTH.hw + 0.5, MOUTH.hw - 5, ax);
    if (y >= ym && hu > 0.05) {
      const s = (y - ym) / hu;
      if (s < 1.6) {
        const prof = s < 1 ? Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.9) : 0;
        const amp = 2.35 + 0.55 * gauss(x, 3.2) - 0.25 * gauss(ax - 5.5, 2.0);
        d -= front * xfall * amp * prof;
        // crisp vermilion border ridge
        d -= front * xfall * 0.35 * gauss(s - 1.0, 0.16);
      }
    } else if (y < ym && hl > 0.05) {
      const s = (ym - y) / hl;
      if (s < 1.6) {
        const prof = s < 1 ? Math.pow(Math.sin(Math.PI * Math.pow(s, 0.78)), 0.85) : 0;
        const amp = 3.3 - 0.35 * gauss(x, 2.4);
        d -= front * xfall * amp * prof;
      }
    }
    // philtrum
    d += 0.75 * front * gauss(x, 2.3) * sstep(-49.5, -53, y) * sstep(ym + hu + 0.3, ym + hu + 2.5, y);
    // groove under lower lip, dimples at the corners
    d += 1.25 * front * gauss(x, 12) * gauss(y - (ym - hl - 3.2), 2.6);
    d += 0.32 * front * gauss(ax - (MOUTH.hw + 1.6), 2.8) * gauss(y - (mouthLine(MOUTH.hw) + 0.4), 3.0);
    // the slit (kept ~1.6 mm open in the sculpt; runtime closes it with the jaw)
    const half = Math.max(0.82 * Math.sqrt(Math.max(0, 1 - Math.pow(ax / (MOUTH.hw + 0.4), 2))), 0.42);
    const sl = Math.max(Math.abs(y - ym) - half, ax - (MOUTH.hw + 0.4), (zm - 15) - z);
    d = smax(d, -sl, 0.9);
  }
  // ---- ears
  if (!noEar && ax > 55 && z < 25 && z > -40 && y < 25 && y > -55) d = smin(d, ear(ax, y, z), 4);
  // ---- eye opening (after everything so the margin stays crisp)
  if (rq < EYE.R + EYE.lid + 12 && q[2] > 0) {
    const d2 = eyeOpening2D(q[0], q[1]);
    const reg = Math.max(d2, (EYE.R - 3.2) - rq);
    d = smax(d, -reg, 0.75);
  }
  return d;
}

// ---------------------------------------------------------------- neck + torso (body space, mm)
export const NECKLINE = {
  // front neckline height as a function of |x| (sweetheart), back neckline
  front: curve1([[0, 1196], [18, 1202], [42, 1213], [66, 1224], [88, 1238], [104, 1262]]),
  back: curve1([[0, 1218], [50, 1224], [88, 1238], [104, 1262]]),
};
export function necklineY(x, z) {
  const ax = Math.abs(x);
  const f = NECKLINE.front(ax), b = NECKLINE.back(ax);
  return mix(b, f, sstep(-25, 15, z));
}
export const WAIST_Y = 1000;
export const TORSO_CUT_Y = 968;

function torsoBase(x, y, z) {
  const ax = Math.abs(x);
  // neck
  let d = sdCone(x, y, z, 0, 1372, -6, 0, 1272, -20, 23.5, 27.5);
  // ribcage (elliptical section)
  const zs = (z + 6) / 0.70;
  let rib = sdCone(x, y, zs - 6, 0, 1205, -6, 0, 1085, -6, 100, 96) ;
  rib = smin(rib, sdCone(x, y, zs - 6, 0, 1085, -6, 0, 1002, -6, 96, 79), 40);
  rib = smin(rib, sdCone(x, y, zs - 6, 0, 1002, -6, 0, 900, -6, 79, 118), 50);
  d = smin(d, rib * 0.82, 30);
  // trapezius / shoulders
  d = smin(d, sdCone(ax, y, z, 22, 1286, -22, 128, 1259, -12, 23, 27), 24);
  d = smin(d, sdSphere(ax, y, z, 140, 1252, -9, 31), 20);
  // soft chest
  d = smin(d, sdEllipsoid(ax, y, z, 46, 1152, 46, 37, 36, 27), 34);
  // collarbones
  d = smin(d, sdCone(ax, y, z, 17, 1281, 34, 118, 1273, 2, 4.6, 5.2), 11);
  // sternal notch
  d = smax(d, -sdSphere(x, y, z, 0, 1284, 42, 9), 14);
  return d;
}

export function fabricMask(x, y, z) { // 1 on the bodice, 0 on skin (soft 0.6mm edge)
  const ny = necklineY(x, z);
  return sstep(ny + 0.6, ny - 0.6, y);
}
export function trimMask(x, y, z) { // gold trim along the neckline and at the waist
  const ny = necklineY(x, z);
  const a = gauss(y - (ny - 3.4), 2.3);
  return a;
}

export function bodySDF(x, y, z) {
  let d = torsoBase(x, y, z);
  if (y < 1275) {
    const ny = necklineY(x, z);
    const fm = sstep(ny + 1.0, ny - 1.0, y);
    d -= 1.3 * fm;                                // cloth thickness
    d -= 1.5 * Math.exp(-Math.pow((y - (ny - 3.6)) / 2.6, 4)) ; // trim ridge
  }
  return d;
}

// ---------------------------------------------------------------- whole skin
export function skinSDF(x, y, z) {
  const hx = x - HEAD[0], hy = y - HEAD[1], hz = z - HEAD[2];
  let d;
  if (y > 1300) {
    d = headSDF(hx, hy, hz);
    if (y < 1400) d = smin(d, bodySDF(x, y, z), 13);
  } else {
    d = bodySDF(x, y, z);
    if (y > 1250) d = smin(d, headSDF(hx, hy, hz), 13);
  }
  return d;
}

// sphere-trace helper from the front: returns z where the surface is hit for a ray going -Z
export function probeZ(f, x, y, z0 = 200, zmin = -50) {
  let z = z0;
  for (let i = 0; i < 200; i++) { const d = f(x, y, z); if (d < 0.01) break; z -= Math.max(d * 0.6, 0.02); if (z < zmin) break; }
  return z;
}
export function initProbes() {
  PROBE = null; PCORR = null;
  const tab = [];
  for (let y = -104; y <= 84; y += 2) { const zb = probeZ(headBase0, 0, y); tab.push(zb > 40 ? profileT(y) - zb : NaN); }
  // below the chin the probe misses the face: carry the first valid correction down
  let first = tab.findIndex((v) => v === v); for (let i = 0; i < first; i++) tab[i] = tab[first];
  for (let i = 1; i < tab.length; i++) if (tab[i] !== tab[i]) tab[i] = tab[i - 1];
  PCORR = tab;
  const zEyeBase = probeZ(headBase, EYE.x, EYE.y);
  const zNoseBase = probeZ(headBase, 0, -43);
  const p = { zEyeBase, zNose: zNoseBase + 15.0, zMouth: 0 };
  PROBE = p;
  p.zMouth = probeZ(headBase, 0, MOUTH.y) + 1.0;
  MOUTH.z = p.zMouth;
  return p;
}
