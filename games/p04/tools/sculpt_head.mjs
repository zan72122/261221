// Analytic sculpt of the princess head (units: cm).
// Origin: midpoint of the eye line. +y up, +z face-forward, +x = her left.
import { clamp, mix, sstep, gauss, smin, smax, ssub, sdSphere, sdEllipsoid, sdEllipsoidR, sdCapsule, sdCone, sdTube, sdTorus, rotXYZ, vnoise } from './sdflib.mjs';

const rad = (d) => (d * Math.PI) / 180;

// ------------------------------------------------------------------ eye rig
export const EYE = {
  x: 3.42, y: 0.0, z: 5.55, R: 2.62, lid: 0.3,
  a0: rad(4), awIn: rad(38), awOut: rad(40),
  EU: rad(24.5), EL: rad(21.5), tilt: rad(5.0),
  irisR: 1.3, pupilR: 0.5,
};
// lid curves in eye angular coordinates. a = azimuth (rad, + = temporal)
export function lidCurves(a, out) {
  const s = (a - EYE.a0) / (a < EYE.a0 ? EYE.awIn : EYE.awOut);
  const sc = clamp(s, -1, 1);
  const su = sc + 0.12 * (1 - sc * sc);
  const sl = sc - 0.10 * (1 - sc * sc);
  const up = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(su), 2.3)), 0.62);
  const lo = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(sl), 2.0)), 0.85);
  out.s = s;
  out.eu = EYE.EU * up + EYE.tilt * sc;
  out.el = -EYE.EL * lo + EYE.tilt * sc;
  return out;
}
const _lc = { s: 0, eu: 0, el: 0 };

// ------------------------------------------------------------------ mouth curves
// Lip curves are snapped onto the lip-less face surface so they wrap around the muzzle.
export const MW = 1.95; // half width of mouth
const lipU = [], lipL = [], lipM = [];
let lipsBuilt = false;
const mouthCorner = [0, 0, 0];
function snapSurfZ(f, x, y, z) {
  for (let i = 0; i < 14; i++) {
    const d = f(x, y, z);
    const g = (f(x, y, z + 0.02) - f(x, y, z - 0.02)) / 0.04;
    if (Math.abs(g) < 0.05) break;
    z -= clamp(d / g, -0.4, 0.4);
  }
  return z;
}
function buildLips() {
  lipsBuilt = true;
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const u = -1 + (2 * i) / N, au = Math.abs(u);
    // mouth line: gentle smile, corners lifted
    const xm = u * (MW + 0.1), ym = -6.3 + 0.5 * u * u;
    const zm = snapSurfZ(sdFaceNoLips, xm, ym, 10);
    lipM.push([xm, ym, zm + 0.12 - 0.06 * au, 0.085 + 0.02 * au]);
    // upper lip: cupid's bow (two lobes) tapering to the corners
    const x = u * MW;
    const ru = 0.35 * Math.pow(Math.max(0, 1 - Math.pow(au, 2.2)), 0.8) * (1 - 0.15 * gauss(u, 0.15)) + 0.012;
    const yu = -5.98 + 0.42 * u * u + 0.05 * gauss(au - 0.22, 0.18);
    lipU.push([x, yu, snapSurfZ(sdFaceNoLips, x, yu, 10) + 0.02 + 0.06 * gauss(u, 0.5) - ru * 0.25, ru]);
    // lower lip: fuller
    const rl = 0.46 * Math.pow(Math.max(0, 1 - Math.pow(au, 2.0)), 0.85) + 0.012;
    const yl = -6.68 + 0.76 * u * u;
    lipL.push([x, yl, snapSurfZ(sdFaceNoLips, x, yl, 10) - 0.02 - rl * 0.3, rl]);
  }
  const c = lipM[N];
  mouthCorner[0] = c[0] + 0.2; mouthCorner[1] = c[1] + 0.06; mouthCorner[2] = c[2] - 0.12;
}
export function dLips(x, y, z) { return Math.min(sdTube(x, y, z, lipU), sdTube(x, y, z, lipL)); }
export function dLipUpper(x, y, z) { return sdTube(x, y, z, lipU); }
export function dMouthLine(x, y, z) { return sdTube(x, y, z, lipM); }

// ------------------------------------------------------------------ ear
const EAR_C = [6.95, -1.0, -0.4];
const EAR_S = 0.84;
const EAR_M = rotXYZ(rad(-12), rad(-20), rad(-4)); // world->ear local (lx out, ly up, lz front)
function earLocal(ax, y, z, o) {
  const px = ax - EAR_C[0], py = y - EAR_C[1], pz = z - EAR_C[2];
  o[0] = EAR_M[0] * px + EAR_M[1] * py + EAR_M[2] * pz;
  o[1] = EAR_M[3] * px + EAR_M[4] * py + EAR_M[5] * pz;
  o[2] = EAR_M[6] * px + EAR_M[7] * py + EAR_M[8] * pz;
}
const _e = [0, 0, 0];
const antihelix = [[0.32, 1.7, -0.75, 0.2], [0.36, 0.9, -1.1, 0.24], [0.36, -0.1, -1.15, 0.25], [0.32, -1.0, -0.8, 0.22], [0.28, -1.5, -0.3, 0.18]];
export function sdEar(ax, y, z) {
  earLocal(ax, y, z, _e);
  const lx = _e[0] / EAR_S, ly = _e[1] / EAR_S, lz = _e[2] / EAR_S;
  // thin plate
  let d = sdEllipsoid(lx, ly, lz, 0.05, 0.1, -0.75, 0.4, 2.75, 1.65);
  // helix rim (ellipse scaled to circle)
  const sy = ly * 0.6 - 0.06, szz = lz + 0.75;
  const q = Math.hypot(sy, szz) - 1.5;
  let helix = Math.hypot(q, lx - 0.22) - 0.3;
  // rim only on top/back, fading toward the front-bottom where the ear joins the face
  helix += sstep(0.2, 1.2, lz + 0.2) * sstep(0.5, -0.8, ly) * 0.5;
  d = smin(d, helix, 0.3);
  d = smin(d, sdTube(lx, ly, lz, antihelix), 0.3);
  // concha hollow
  d = ssub(d, sdEllipsoid(lx, ly, lz, 0.5, -0.35, -0.25, 0.42, 1.0, 0.72), 0.35);
  // scapha groove between helix and antihelix
  d = ssub(d, sdEllipsoid(lx, ly, lz, 0.55, 1.1, -1.55, 0.25, 1.1, 0.28), 0.25);
  // lobe + tragus
  d = smin(d, sdEllipsoid(lx, ly, lz, 0.12, -2.45, -0.25, 0.42, 0.78, 0.7), 0.5);
  d = smin(d, sdSphere(lx, ly, lz, 0.28, -0.55, 0.62, 0.36), 0.35);
  return d * EAR_S;
}

// ------------------------------------------------------------------ head
const noseDorsum = [[0, 0.8, 7.5, 0.5], [0, -1.0, 8.42, 0.46], [0, -2.5, 9.3, 0.6]];

export function sdHeadBase(x, y, z) {
  const ax = Math.abs(x);
  // cranium + forehead
  let d = sdEllipsoid(x, y, z, 0, 2.5, -1.4, 7.95, 8.45, 9.3);
  d = smin(d, sdEllipsoid(x, y, z, 0, 3.6, 2.9, 6.5, 5.6, 5.75), 2.6);
  // face mass: egg-shaped, narrowing toward the chin (heart-shaped face)
  const tp = mix(0.66, 1.05, sstep(-9.6, -0.5, y));
  const ys = y - 0.5 * Math.max(0, 6.0 - z);
  d = smin(d, sdEllipsoid(x / tp, ys, z, 0, -3.0, 2.75, 6.2, 6.05, 5.95) * 0.8, 3.0);
  // cheeks (explicit pair so the midline stays smooth)
  const ch = smin(sdEllipsoid(x, y, z, 3.6, -2.45, 5.65, 2.75, 2.45, 2.7), sdEllipsoid(x, y, z, -3.6, -2.45, 5.65, 2.75, 2.45, 2.7), 1.5);
  d = smin(d, ch, 2.8);
  // chin
  d = smin(d, sdEllipsoid(x, y, z, 0, -7.8, 6.05, 1.55, 1.3, 1.6), 2.2);
  // jaw angle under the ear
  d = smin(d, sdSphere(ax, y, z, 3.9, -3.8, 0.6, 1.5), 3.0);
  return d;
}

function sdFaceNoLips(x, y, z) {
  const ax = Math.abs(x);
  let d = sdHeadBase(x, y, z);
  // eye socket depression
  d = ssub(d, sdEllipsoid(ax, y, z, 3.5, 0.15, 9.25, 2.7, 2.1, 2.2), 1.5);
  // brow ridge (very soft)
  d = smin(d, sdEllipsoid(ax, y, z, 3.6, 2.45, 6.9, 2.6, 0.9, 1.25), 1.3);
  // lid ball
  d = smin(d, sdSphere(ax, y, z, EYE.x, EYE.y, EYE.z, EYE.R + EYE.lid), 0.75);
  // lower lid pouch (soft)
  d = smin(d, sdEllipsoid(ax, y, z, 3.5, -1.75, 7.35, 1.7, 0.7, 0.9), 0.9);

  // nose: slim bridge, small upturned tip
  d = smin(d, sdTube(x, y, z, noseDorsum), 1.0);
  d = smin(d, sdEllipsoid(x, y, z, 0, -3.02, 9.72, 0.8, 0.74, 0.8), 0.5);
  const al = smin(sdEllipsoid(x, y, z, 0.9, -3.5, 8.95, 0.52, 0.48, 0.66), sdEllipsoid(x, y, z, -0.9, -3.5, 8.95, 0.52, 0.48, 0.66), 0.4);
  d = smin(d, al, 0.45);
  d = smin(d, sdSphere(x, y, z, 0, -3.72, 9.28, 0.4), 0.45);
  // nostrils
  d = ssub(d, sdEllipsoid(ax, y, z, 0.46, -3.98, 9.3, 0.22, 0.16, 0.22), 0.16);

  // muzzle
  d = smin(d, sdEllipsoid(x, y, z, 0, -6.0, 6.45, 3.4, 2.5, 2.55), 1.8);
  return d;
}

function sdFace(x, y, z) {
  if (!lipsBuilt) buildLips();
  const ax = Math.abs(x);
  let d = sdFaceNoLips(x, y, z);
  // lips only matter near the mouth
  if (sdSphere(x, y, z, 0, -6.3, 8.2, 3.6) < 0.8) {
    d = smin(d, sdTube(x, y, z, lipU), 0.24);
    d = smin(d, sdTube(x, y, z, lipL), 0.3);
    d = ssub(d, sdTube(x, y, z, lipM), 0.15);
    // mouth corner dimples
    d = ssub(d, sdSphere(ax, y, z, mouthCorner[0], mouthCorner[1], mouthCorner[2], 0.2), 0.38);
    // philtrum
    d = ssub(d, sdCapsule(x, y, z, 0, -4.4, 9.5, 0, -5.5, 9.72, 0.18), 0.42);
    // fold under the lower lip
    d = ssub(d, sdEllipsoid(x, y, z, 0, -7.5, 9.3, 1.3, 0.42, 0.6), 0.8);
  }
  return d;
}

function carveEyes(d, ax, y, z) {
  const vx = ax - EYE.x, vy = y - EYE.y, vz = z - EYE.z;
  const r = Math.hypot(vx, vy, vz);
  if (r > EYE.R + 2.2 || vz < -0.2) return d;
  const a = Math.atan2(vx, vz), e = Math.asin(clamp(vy / r, -1, 1));
  lidCurves(a, _lc);
  // opening
  const g = (Math.min(_lc.eu - e, e - _lc.el) - Math.max(0, Math.abs(_lc.s) - 0.985) * 3.0) * r;
  let dd = smax(d, Math.min(g, vz + 0.2), 0.1);
  // upper lid crease
  const ws = Math.max(0, 1 - Math.pow(Math.abs(_lc.s), 3));
  if (ws > 0) {
    const de = (e - (_lc.eu + rad(9.5) * (0.55 + 0.45 * ws))) * r;
    const dr = r - (EYE.R + EYE.lid + 0.22);
    const crease = Math.hypot(de, dr) - 0.17 * ws;
    dd = ssub(dd, crease, 0.28);
  }
  return dd;
}

export function sdNeck(x, y, z) {
  return sdCone(x, y, z, 0, -6.5, -0.9, 0, -20.5, -2.3, 2.62, 2.9);
}

// Full head skin (head + ears + neck)
export function sdHead(x, y, z) {
  const ax = Math.abs(x);
  let d = sdFace(x, y, z);
  d = smin(d, sdNeck(x, y, z), 1.9);
  if (sdSphere(ax, y, z, EAR_C[0], EAR_C[1], EAR_C[2], 4.2) < 1.0) d = smin(d, sdEar(ax, y, z), 0.45);
  d = carveEyes(d, ax, y, z);
  return d;
}

// ------------------------------------------------------------------ hair cap (scalp shell)
export function sdHairCap(x, y, z) {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, 2.6, -1.5, 8.55, 9.0, 9.85);
  d = smin(d, sdEllipsoid(x, y, z, 0, 0.5, -4.5, 7.6, 8.6, 7.3), 2.0);
  // hairline: keep only above/behind the cutting surface
  const top = (y - 1.3 * z + 4.7 + 0.03 * ax * ax) * 0.6; // >0 = hair (forehead hairline)
  const sideb = (2.9 - z - 0.22 * (y + 1.0)) * 0.9 + sstep(-0.5, -3.5, y) * -3.0; // sideburn in front of the ear
  const cut = -smin(-top, -sideb, 1.2);
  d = smax(d, -cut, 0.5);
  // nape
  d = smax(d, -(y + 9.5) , 0.8);
  // stay off the ears
  d = smax(d, -(sdEar(ax, y, z) - 0.35), 0.4);
  return d;
}

// ------------------------------------------------------------------ colour
const SKIN = [0.985, 0.845, 0.765];
const BLUSH = [0.97, 0.58, 0.56];
const LIP = [0.88, 0.45, 0.48];
const LIPDARK = [0.62, 0.22, 0.27];
const LASH = [0.2, 0.11, 0.08];
const BROW = [0.62, 0.43, 0.24];
export const browCurve = [[1.3, 2.28, 0.3], [2.2, 2.66, 0.36], [3.4, 2.98, 0.33], [4.6, 2.95, 0.24], [5.5, 2.6, 0.15], [6.05, 2.15, 0.06]];
export function browDist(ax, y) {
  // distance in the front (x,y) plane to the brow polyline minus thickness
  let best = 1e9;
  for (let i = 0; i < browCurve.length - 1; i++) {
    const a = browCurve[i], b = browCurve[i + 1];
    const bx = b[0] - a[0], by = b[1] - a[1];
    const h = clamp(((ax - a[0]) * bx + (y - a[1]) * by) / (bx * bx + by * by), 0, 1);
    const d = Math.hypot(ax - a[0] - bx * h, y - a[1] - by * h) - mix(a[2], b[2], h);
    if (d < best) best = d;
  }
  return best;
}
function lerp3(a, b, t, o) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; }

// returns {rgb(sRGB 0..1), gloss, redness}
export function skinColor(x, y, z, nx, ny, nz, o) {
  if (!lipsBuilt) buildLips();
  const ax = Math.abs(x);
  const c = [SKIN[0], SKIN[1], SKIN[2]];
  let gloss = 0.25;
  // large-scale tone variation: forehead/chin slightly cooler, mid-face warmer
  const warm = gauss(y + 2.5, 5.0) * sstep(4, 9, z);
  c[1] -= 0.012 * warm; c[2] -= 0.02 * warm;
  // blush
  const bl = gauss(Math.hypot(ax - 4.1, (y + 2.9) * 1.25, (z - 7.6) * 0.6), 2.2) * 0.3;
  lerp3(c, BLUSH, bl, c);
  // nose tip + chin + ear + knuckle warmth
  const nt = gauss(Math.hypot(x, y + 3.3, z - 10.2), 1.0) * 0.22 + gauss(Math.hypot(x, y + 8.6, z - 8.0), 1.4) * 0.1;
  lerp3(c, BLUSH, nt, c);
  const er = sstep(0.6, -0.1, sdEar(ax, y, z)) * 0.3;
  lerp3(c, [0.96, 0.6, 0.55], er, c);
  // eye area: soft warm shadow on the upper lid, lash line
  const vx = ax - EYE.x, vy = y - EYE.y, vz = z - EYE.z;
  const r = Math.hypot(vx, vy, vz);
  let lashline = 0;
  if (r < EYE.R + 1.6 && vz > 0) {
    const a = Math.atan2(vx, vz), e = Math.asin(clamp(vy / r, -1, 1));
    lidCurves(a, _lc);
    const ws = Math.max(0, 1 - Math.pow(Math.abs(_lc.s), 6));
    const above = (e - _lc.eu) * r, below = (_lc.el - e) * r;
    const lidShadow = sstep(1.25, 0.0, above) * sstep(-0.2, 0.05, above) * ws * sstep(EYE.R + 1.3, EYE.R + 0.5, r);
    lerp3(c, [0.9, 0.62, 0.6], lidShadow * 0.34, c);
    // upper lash line (thicker to the outside) + thin lower waterline tint
    const th = 0.11 + 0.1 * sstep(-0.3, 1.0, _lc.s);
    lashline = sstep(th, th * 0.3, Math.abs(above + 0.02)) * sstep(1.12, 0.9, Math.abs(_lc.s)) * sstep(EYE.R - 0.25, EYE.R + 0.1, r);
    const lower = sstep(0.1, 0.0, Math.abs(below + 0.03)) * ws * 0.22 * sstep(-0.2, 0.8, _lc.s);
    lerp3(c, [0.75, 0.45, 0.42], lower, c);
    // inner lid margin (wet, pink) = cavity wall
    const wall = sstep(EYE.R + 0.24, EYE.R + 0.05, r) * sstep(0.12, 0.0, Math.min(Math.abs(above), Math.abs(below)));
    lerp3(c, [0.93, 0.62, 0.6], wall * 0.5, c);
    lerp3(c, LASH, lashline, c);
    gloss = mix(gloss, 0.5, wall);
  }
  // soft shadow under the jaw and down the front of the neck, so the chin reads against the neck
  const uj = sstep(-8.3, -10.2, y) * sstep(8.0, 3.5, z) * sstep(-21, -13.5, y);
  lerp3(c, [0.82, 0.56, 0.5], uj * 0.34, c);
  // eyebrows underpaint
  if (z > 5.5 && y > 1.2) {
    const bd = browDist(ax, y);
    const bm = sstep(0.1, -0.12, bd) * 0.62;
    lerp3(c, BROW, bm, c);
  }
  // lips
  const dl = dLips(x, y, z);
  const lm = sstep(0.115, 0.0, dl) * sstep(MW + 0.05, MW - 0.3, ax);
  if (lm > 0) {
    lerp3(c, LIP, lm * 0.92, c);
    const inner = sstep(0.2, 0.02, dMouthLine(x, y, z));
    lerp3(c, LIPDARK, inner * lm * 0.75, c);
    gloss = mix(gloss, 0.95, lm);
  }
  // nostril darkening
  const no = sstep(0.32, 0.0, sdEllipsoid(ax, y, z, 0.46, -3.98, 9.2, 0.23, 0.17, 0.33) + 0.05);
  lerp3(c, [0.55, 0.25, 0.22], no * 0.55, c);
  o.r = c[0]; o.g = c[1]; o.b = c[2]; o.gloss = gloss; o.lash = lashline;
  return o;
}

// ------------------------------------------------------------------ expression warps
// Each warp maps a rest position to a deformed one. `amt` in [0,1].
export function warpBlink(x, y, z, amt, o) {
  const side = x < 0 ? -1 : 1, ax = Math.abs(x);
  const vx = ax - EYE.x, vy = y - EYE.y, vz = z - EYE.z;
  const r = Math.hypot(vx, vy, vz);
  o[0] = x; o[1] = y; o[2] = z;
  if (r > EYE.R + 2.0 || vz < 0.3) return o;
  const a = Math.atan2(vx, vz), e = Math.asin(clamp(vy / r, -1, 1));
  lidCurves(a, _lc);
  if (Math.abs(_lc.s) >= 1.0) return o;
  const eu = _lc.eu, el = _lc.el;
  // only the upper lid side
  if (eu - e > e - el) {
    // lower lid: rises a little
    const t = clamp((el - e) / 0.5, -0.2, 1);
    const w = (1 - sstep(0, 1, t)) * sstep(EYE.R + 1.3, EYE.R + 0.5, r) * amt;
    const e2 = e + (eu - el) * 0.1 * w;
    return fromEye(side, r, a, e2, o);
  }
  const eTop = eu + 0.62;
  const t = clamp((e - eu) / (eTop - eu), 0, 1);
  const eClose = el + (eu - el) * 0.1 - 0.012;
  const target = mix(eClose, eTop, Math.pow(t, 0.85));
  const wr = sstep(EYE.R + 1.9, EYE.R + 0.75, r);
  const w = amt * wr;
  const e2 = mix(e, Math.min(e, target), w);
  // closed lid hugs the ball; tiny outward push so mid-blink chords never dip into the eye
  const r2 = r + 0.05 * Math.sin(Math.PI * clamp(amt, 0, 1)) * wr;
  return fromEye(side, r2, a, e2, o);
}
function fromEye(side, r, a, e, o) {
  const ce = Math.cos(e);
  o[0] = side * (EYE.x + r * ce * Math.sin(a));
  o[1] = EYE.y + r * Math.sin(e);
  o[2] = EYE.z + r * ce * Math.cos(a);
  return o;
}
export function warpSmile(x, y, z, amt, o) {
  const side = x < 0 ? -1 : 1, ax = Math.abs(x);
  let dx = 0, dy = 0, dz = 0;
  // mouth corners up/out/back
  const wc = gauss(Math.hypot(ax - 2.35, y + 6.0, (z - 8.2) * 0.7), 1.7);
  dx += 0.5 * wc; dy += 0.52 * wc; dz -= 0.3 * wc;
  // lips thin slightly and flatten against the teeth
  const wl = gauss(Math.hypot(x * 0.55, y + 6.3, (z - 9.2) * 0.8), 1.3);
  dz -= 0.12 * wl; dy += 0.06 * wl;
  // cheeks bunch up and forward
  const wk = gauss(Math.hypot(ax - 4.0, y + 2.9, (z - 7.6) * 0.7), 2.4);
  dy += 0.4 * wk; dz += 0.24 * wk; dx += 0.12 * wk;
  // lower lids push up (smiling eyes)
  const we = gauss(Math.hypot(ax - 3.5, y + 1.45, (z - 8.0) * 0.6), 1.05);
  dy += 0.24 * we;
  o[0] = x + side * dx * amt; o[1] = y + dy * amt; o[2] = z + dz * amt;
  return o;
}
export function warpBrowUp(x, y, z, amt, o) {
  const ax = Math.abs(x);
  const w = gauss(Math.hypot((ax - 3.6) * 0.6, y - 3.0, (z - 8.0) * 0.5), 1.9) * sstep(0.2, 1.4, y);
  o[0] = x; o[1] = y + 0.5 * w * amt; o[2] = z + 0.06 * w * amt;
  return o;
}
// "ooh" - tiny parted, rounded lips for surprise/delight
export function warpOoh(x, y, z, amt, o) {
  const side = x < 0 ? -1 : 1, ax = Math.abs(x);
  const wc = gauss(Math.hypot(ax - 2.2, y + 6.1, (z - 8.3) * 0.7), 1.5);
  const wu = gauss(Math.hypot(x * 0.7, y + 5.9, (z - 9.3)), 0.9);
  const wl = gauss(Math.hypot(x * 0.7, y + 6.9, (z - 9.2)), 1.0);
  o[0] = x - side * 0.4 * wc * amt;
  o[1] = y + (0.1 * wu - 0.3 * wl - 0.1 * wc) * amt;
  o[2] = z + (0.16 * wu + 0.14 * wl) * amt;
  return o;
}
