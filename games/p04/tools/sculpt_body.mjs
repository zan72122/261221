// Analytic sculpt of the princess body parts (cm). Rest space = head space
// (origin at the eye line, +y up, +z forward). Floor is at y = FLOOR_Y.
import { clamp, mix, sstep, gauss, smin, smax, ssub, sdSphere, sdEllipsoid, sdCapsule, sdCone, sdTube, sdTorus, rotXYZ } from './sdflib.mjs';
import { sdHead } from './sculpt_head.mjs';

export const RIG = {
  floorY: -141,
  hips: [0, -58, -2], waist: [0, -47.5, -1.8], chest: [0, -36, -2],
  shoulder: [12.2, -23.8, -2.4], elbowY: -20.5, wristY: -39.6,
  waistRing: { y: -48.2, rx: 8.5, rz: 6.6, cz: -1.7 },
};
const rad = (d) => (d * Math.PI) / 180;

// ------------------------------------------------------------------ torso
export function sdTorso(x, y, z) {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, -32, -1.4, 10.4, 11.5, 7.3);                       // ribcage
  d = smin(d, sdCapsule(ax, y, z, 0, -23.9, -2.4, 11.4, -23.7, -2.4, 2.8), 3.0);      // shoulder girdle
  d = smin(d, sdSphere(ax, y, z, 12.2, -23.8, -2.4, 2.9), 1.5);                        // deltoid cap
  d = smin(d, sdCone(ax, y, z, 0.5, -18.2, -2.8, 9.2, -22.8, -2.6, 2.6, 2.2), 2.6);    // trapezius
  d = smin(d, sdEllipsoid(x, y, z, 0, -46.5, -1.6, 7.7, 8, 5.8), 5.0);                // waist
  d = smin(d, sdEllipsoid(x, y, z, 0, -58, -2, 11.0, 9, 8.2), 5.0);                   // hips
  const b = smin(sdEllipsoid(x, y, z, 4.2, -33.4, 3.7, 3.8, 3.5, 3.0), sdEllipsoid(x, y, z, -4.2, -33.4, 3.7, 3.8, 3.5, 3.0), 2.2);
  d = smin(d, b, 3.2);                                                                // chest (modest)
  d = smin(d, sdCapsule(ax, y, z, 1.3, -23.0, 3.05, 10.0, -22.0, 0.5, 0.42), 1.3);     // collarbones
  d = ssub(d, sdSphere(x, y, z, 0, -21.9, 4.5, 1.0), 1.2);                             // sternal notch
  return d;
}
// head + neck + torso as one continuous skin
export function sdSkin(x, y, z) {
  const h = sdHead(x, y, z);
  if (y > -11) return h;
  return smin(h, sdTorso(x, y, z), 2.4);
}

// ------------------------------------------------------------------ bodice
export const neckY = (ax) => -27.4 + 9.5 * sstep(7.4, 9.8, ax);
export const basqueY = (x, z) => -49.6 - 3.4 * gauss(x, 3.2) * sstep(-1, 3, z);
export function sdBodice(x, y, z) {
  const ax = Math.abs(x);
  let d = sdTorso(x, y, z) - 0.42;
  d = smax(d, (y - neckY(ax)) * 0.8, 0.45);
  d = smax(d, basqueY(x, z) - y, 0.4);
  d = smax(d, ax - 13.2, 0.6);
  return d;
}

// ------------------------------------------------------------------ arm (arm space: shoulder joint at origin, arm along -y, left arm => outward = +x, palm faces -x)
function fingerChain(base, lens, r0, r1, curls, spread) {
  const pts = [[base[0], base[1], base[2], r0]];
  let phi = 0, p = base.slice();
  const n = lens.length;
  for (let i = 0; i < n; i++) {
    phi += rad(curls[i]);
    const sp = rad(spread);
    const dx = -Math.sin(phi), dy = -Math.cos(phi) * Math.cos(sp), dz = Math.cos(phi) * Math.sin(sp);
    p = [p[0] + dx * lens[i], p[1] + dy * lens[i], p[2] + dz * lens[i]];
    pts.push([p[0], p[1], p[2], mix(r0, r1, (i + 1) / n)]);
  }
  return pts;
}
const FINGERS = [
  fingerChain([-0.05, -46.9, 1.78], [2.5, 1.7, 1.35], 0.52, 0.4, [10, 16, 12], 6),
  fingerChain([-0.05, -47.4, 0.58], [2.8, 1.9, 1.45], 0.54, 0.41, [17, 21, 15], 1.5),
  fingerChain([-0.05, -47.1, -0.62], [2.6, 1.8, 1.4], 0.5, 0.39, [24, 25, 17], -4),
  fingerChain([-0.05, -46.4, -1.72], [2.0, 1.4, 1.15], 0.44, 0.34, [12, 15, 11], -13),
];
const THUMB = [[-0.25, -42.0, 2.0, 0.78], [-0.75, -43.9, 3.25, 0.62], [-1.15, -45.6, 3.85, 0.52], [-1.35, -47.0, 4.0, 0.42]];
export function sdArm(x, y, z) {
  let d = sdCone(x, y, z, 0, 1.5, 0, 0, -20.5, 0, 2.75, 2.15);
  d = smin(d, sdCone(x, y, z, 0, -20.5, 0, 0, -27, 0.15, 2.15, 2.2), 0.8);
  d = smin(d, sdCone(x, y, z, 0, -27, 0.15, 0, -39.8, 0.25, 2.2, 1.42), 1.0);
  if (y < -36) {
    // wrist is slightly flattened; palm
    let h = sdEllipsoid(x, y, z, -0.1, -43.9, 0.15, 0.9, 3.75, 2.7);
    h = smin(h, sdEllipsoid(x, y, z, -0.55, -43.0, 1.5, 0.8, 1.7, 1.15), 0.6);   // thenar
    h = smin(h, sdTube(x, y, z, THUMB), 0.45);
    let f = 1e9;
    for (const fc of FINGERS) f = Math.min(f, sdTube(x, y, z, fc));
    h = smin(h, f, 0.42);
    d = smin(d, h, 1.1);
  }
  return d;
}
export function sdPuff(x, y, z) {
  const cx = 1.0, cy = -2.4, cz = 0;
  const px = x - cx, py = y - cy, pz = z - cz;
  let d = sdEllipsoid(x, y, z, cx, cy, cz, 5.5, 5.0, 5.4);
  const th = Math.atan2(pz, px);
  const lat = clamp(py / 5.0, -1, 1);
  d += 0.24 * Math.cos(th * 11) * (1 - lat * lat) * (0.6 + 0.4 * Math.cos(th * 2 + 1));
  const q = Math.hypot(x - 0.15, z) - 3.15;
  const cuff = Math.hypot(q, (y + 7.1) * 0.8) - 0.72;
  d = smin(d, cuff, 0.9);
  // little ruffle under the cuff
  const rq = Math.hypot(x - 0.15, z);
  const ruffle = Math.hypot(rq - (3.5 + 0.3 * Math.cos(th * 14)), (y + 8.3) * 1.6) - 0.34;
  d = smin(d, ruffle, 0.5);
  return d * 0.8;
}

// ------------------------------------------------------------------ legs / shoes
export function sdLegs(x, y, z) {
  const ax = Math.abs(x);
  let d = sdCone(ax, y, z, 5.4, -60, -2, 4.7, -101, -1.4, 5.7, 3.4);
  d = smin(d, sdCone(ax, y, z, 4.7, -101, -1.4, 4.4, -116, -2.5, 3.4, 3.3), 1.5);
  d = smin(d, sdCone(ax, y, z, 4.4, -116, -2.5, 4.3, -134.6, -2.0, 3.3, 1.9), 1.5);
  d = smin(d, sdEllipsoid(ax, y, z, 4.3, -137.6, 0.6, 2.2, 2.2, 4.6), 1.6);   // foot inside the shoe
  // bloomers
  let bl = sdEllipsoid(x, y, z, 0, -58, -2, 11.3, 9.2, 8.5);
  bl = smin(bl, sdCone(ax, y, z, 5.4, -60, -2, 5.2, -71, -1.9, 6.4, 5.6), 2.0);
  const th = Math.atan2(z + 1.9, ax - 5.2);
  bl = smin(bl, Math.hypot(Math.hypot(ax - 5.2, z + 1.9) - (5.6 + 0.35 * Math.cos(th * 9)), (y + 72) * 1.4) - 0.6, 0.8);
  d = smin(d, smax(bl, y + 44, 0.5), 1.2);
  return d;
}
export function sdShoes(x, y, z) {
  const ax = Math.abs(x);
  let d = sdEllipsoid(ax, y, z, 4.35, -138.4, 1.6, 2.75, 2.5, 6.6);
  d = smin(d, sdEllipsoid(ax, y, z, 4.3, -137.8, -3.6, 2.4, 2.6, 2.4), 1.2);       // heel cup
  d = smax(d, RIG.floorY - y + 0.05, 0.25);                                          // flat sole
  // opening on top
  d = ssub(d, sdEllipsoid(ax, y, z, 4.3, -135.6, -0.8, 2.0, 1.6, 3.3), 0.3);
  // little bow on the toe
  const bow = Math.min(sdEllipsoid(ax, y, z, 3.5, -136.7, 5.0, 0.9, 0.5, 0.45), sdEllipsoid(ax, y, z, 5.2, -136.7, 5.0, 0.9, 0.5, 0.45));
  d = smin(d, smin(bow, sdSphere(ax, y, z, 4.35, -136.7, 5.1, 0.38), 0.2), 0.25);
  return d;
}

// ------------------------------------------------------------------ tiara (head space)
export const TIARA = { c: [0, 8.9, -0.4], tilt: rad(-24), rx: 6.35, rz: 6.9 };
const TM = rotXYZ(TIARA.tilt, 0, 0);
const PEAKS = [[0, 3.1, 0.62], [22, 2.3, 0.46], [-22, 2.3, 0.46], [43, 1.6, 0.38], [-43, 1.6, 0.38], [62, 1.0, 0.3], [-62, 1.0, 0.3]];
function tiaraLocal(x, y, z, o) {
  const px = x - TIARA.c[0], py = y - TIARA.c[1], pz = z - TIARA.c[2];
  o[0] = TM[0] * px + TM[1] * py + TM[2] * pz; o[1] = TM[3] * px + TM[4] * py + TM[5] * pz; o[2] = TM[6] * px + TM[7] * py + TM[8] * pz;
}
const _t = [0, 0, 0];
const bandPt = (deg, h, inset) => { const a = rad(deg); return [(TIARA.rx - inset) * Math.sin(a), h, (TIARA.rz - inset) * Math.cos(a)]; };
export function sdTiara(x, y, z) {
  tiaraLocal(x, y, z, _t);
  const lx = _t[0], ly = _t[1], lz = _t[2];
  // elliptical band (front arc only)
  const k = TIARA.rx / TIARA.rz;
  const q = Math.hypot(lx, lz * k) - TIARA.rx;
  let d = Math.hypot(q * 1.6, ly) - 0.3;
  d = smin(d, Math.hypot(q * 1.6, ly - 0.62) - 0.17, 0.2);
  for (const [deg, h, r] of PEAKS) {
    const a = bandPt(deg, 0.3, 0), b = bandPt(deg, h, 0.25 + h * 0.1);
    d = smin(d, sdCone(lx, ly, lz, a[0], a[1], a[2], b[0], b[1], b[2], r, 0.09), 0.28);
    d = smin(d, sdSphere(lx, ly, lz, b[0], b[1] + 0.1, b[2], 0.2), 0.1);
  }
  // scroll rings between peaks
  for (const deg of [11, -11, 32.5, -32.5, 52.5, -52.5]) {
    const c = bandPt(deg, 0.95, 0.1);
    const dx = lx - c[0], dy = ly - c[1], dz = lz - c[2];
    const a = rad(deg), tx = Math.cos(a), tz = -Math.sin(a);
    const u = dx * tx + dz * tz, n = dx * Math.sin(a) + dz * Math.cos(a);
    d = smin(d, Math.hypot(Math.hypot(u, dy) - 0.52, n) - 0.11, 0.15);
  }
  d = smax(d, -(lz + 1.2), 0.4);
  return d;
}
export function tiaraGems() {
  // [x,y,z,r,colourIndex] in head space
  const out = [];
  const inv = (p) => { // local -> head (TM is world->local, so use transpose)
    return [TM[0] * p[0] + TM[3] * p[1] + TM[6] * p[2] + TIARA.c[0], TM[1] * p[0] + TM[4] * p[1] + TM[7] * p[2] + TIARA.c[1], TM[2] * p[0] + TM[5] * p[1] + TM[8] * p[2] + TIARA.c[2]];
  };
  PEAKS.forEach(([deg, h, r], i) => {
    const p = bandPt(deg, h * 0.42 + 0.2, -0.18 - r * 0.35);
    const w = inv(p);
    out.push([w[0], w[1], w[2], i === 0 ? 0.58 : 0.2 + r * 0.42, i === 0 ? 0 : i < 3 ? 1 : 2]);
  });
  for (const deg of [11, -11, 32.5, -32.5]) { const w = inv(bandPt(deg, 0.0, -0.2)); out.push([w[0], w[1], w[2], 0.2, 2]); }
  return out;
}
