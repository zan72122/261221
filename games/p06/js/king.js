// p06 king: the storybook king on his throne (procedurally sculpted + rigged), dais, throne, footstool, spare-crown stand.
//   buildKing(engine) -> { group, update(dt,t), hasCrown, crown, crownKind, getCrownWorld(v), getHeadTopWorld(v), steal(), lookTarget, onCrowned, state, phase, spare, tris }
// Geometry: signed-distance sculpts meshed with surface nets (head, beard, moustache, hair, robe, collar, hands, boots)
// + lathe / tube primitives, merged into ONE skinned mesh (king) and ONE static mesh (dais + throne + stand).
import { THREE, mk } from './core.js';
import { LAYOUT, polar } from './layout.js';
import {
  makeHeadwear, GB, C, TRS, tubeGeo, latheGeo, crv, lumpyTorus, noise3, multiMat, GOLD_COL,
  T_PLAIN, T_METAL, T_VELVET, T_FUR, T_SKIN, T_HAIR, T_EYE, T_MARBLE, T_ROBE, T_LEATHER, T_CARPET,
} from './crowns.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4, Q4 = THREE.Quaternion;
const TAU = Math.PI * 2, PI = Math.PI, DEG = PI / 180;
const sq = Math.sqrt, ab = Math.abs, mn = Math.min, mx = Math.max;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const win = (x, a, b, c, d) => sstep(a, b, x) * (1 - sstep(c, d, x));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------
// layout of the character (king-local space: origin = centre of the dais on the floor, +Z = the way he faces)
// ---------------------------------------------------------------------------------------------
const DAIS_H = LAYOUT.daisH;                 // 0.42
const SEAT_Y = DAIS_H + 0.50;                // top of the seat cushion
const HC = [0, DAIS_H + 1.33, 0.03];         // head centre
const EYE = [0.07, 0.034, 0.136];            // +x eye, head-local
const R_EYE = 0.034;
const ANCHOR = [0, 0.150, -0.006];           // head-local point where the base ring of a crown rests
const SH = [0.31, DAIS_H + 1.02, 0.0];       // +x shoulder joint
const L1 = 0.28, L2 = 0.26;                  // upper arm, forearm
const HAND_S = 1.12;
const PALM = new V3(0, -0.062 * HAND_S, -0.022 * HAND_S);      // palm centre in hand space (hand hangs along -Y, palm faces -Z)
const STAND = [0.69, DAIS_H + 0.28, -0.04];  // top of the stand's cushion
const STACK_MAX_Y = 1.28;

// ---------------------------------------------------------------------------------------------
// signed distance helpers + surface nets mesher
// ---------------------------------------------------------------------------------------------
function smin(a, b, k) { const h = mx(k - ab(a - b), 0) / k; return mn(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { const h = mx(k - ab(a - b), 0) / k; return mx(a, b) + h * h * k * 0.25; }
function sph(x, y, z, cx, cy, cz, r) { x -= cx; y -= cy; z -= cz; return sq(x * x + y * y + z * z) - r; }
function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  x = (x - cx) / rx; y = (y - cy) / ry; z = (z - cz) / rz;
  const k0 = sq(x * x + y * y + z * z); if (k0 < 1e-6) return -mn(rx, ry, rz);
  const a = x / rx, b = y / ry, c = z / rz; return k0 * (k0 - 1) / sq(a * a + b * b + c * c);
}
function cap(x, y, z, ax, ay, az, bx, by, bz, r1, r2 = r1) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz); h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return sq(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h);
}

/** Mesh the zero set of f inside the box [b0,b1] with cubic cells (naive surface nets). Normals from the gradient of f. */
function sculpt(f, b0, b1, cell, lip = 0.5) {
  const nx = Math.ceil((b1[0] - b0[0]) / cell) + 2, ny = Math.ceil((b1[1] - b0[1]) / cell) + 2, nz = Math.ceil((b1[2] - b0[2]) / cell) + 2;
  const V = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    const z = b0[2] + k * cell;
    for (let j = 0; j < ny; j++) {
      const y = b0[1] + j * cell, row = (k * ny + j) * nx;
      let i = 0;
      while (i < nx) {
        const d = f(b0[0] + i * cell, y, z); V[row + i] = d;
        const s = Math.floor(ab(d) * lip / cell) - 1;
        if (s > 0) { const e = mn(nx, i + 1 + s); for (let q = i + 1; q < e; q++) V[row + q] = d; i = e; } else i++;
      }
    }
  }
  const cnx = nx - 1, cny = ny - 1, cnz = nz - 1, nxy = nx * ny;
  const cid = new Int32Array(cnx * cny * cnz).fill(-1);
  const P = [];
  const co = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1];
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
  const g = new Float64Array(8);
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
    const base = (k * ny + j) * nx + i;
    let mask = 0;
    for (let c = 0; c < 8; c++) { g[c] = V[base + co[c]]; if (g[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let e = 0; e < 24; e += 2) {
      const a = E[e], b = E[e + 1];
      if ((g[a] < 0) !== (g[b] < 0)) {
        const t = g[a] / (g[a] - g[b]);
        const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1, bx = b & 1, by = (b >> 1) & 1, bz = (b >> 2) & 1;
        sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t; cnt++;
      }
    }
    cid[(k * cny + j) * cnx + i] = P.length / 3;
    P.push(b0[0] + (i + sx / cnt) * cell, b0[1] + (j + sy / cnt) * cell, b0[2] + (k + sz / cnt) * cell);
  }
  const nv = P.length / 3, N = new Float32Array(nv * 3), e = cell * 0.5;
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = sq(gx * gx + gy * gy + gz * gz) || 1; N[i * 3] = gx / l; N[i * 3 + 1] = gy / l; N[i * 3 + 2] = gz / l;
  }
  const I = [];
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // orient with the gradient
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[d * 3] - P[a * 3], vy = P[d * 3 + 1] - P[a * 3 + 1], vz = P[d * 3 + 2] - P[a * 3 + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const sx = N[a * 3] + N[c * 3], sy = N[a * 3 + 1] + N[c * 3 + 1], sz = N[a * 3 + 2] + N[c * 3 + 2];
    if (fx * sx + fy * sy + fz * sz >= 0) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c);
  };
  const id = (i, j, k) => cid[(k * cny + j) * cnx + i];
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
    const base = (k * ny + j) * nx + i, s0 = V[base] < 0;
    if (j > 0 && k > 0 && (V[base + 1] < 0) !== s0) quad(id(i, j, k), id(i, j - 1, k), id(i, j - 1, k - 1), id(i, j, k - 1));
    if (i > 0 && k > 0 && (V[base + nx] < 0) !== s0) quad(id(i, j, k), id(i - 1, j, k), id(i - 1, j, k - 1), id(i, j, k - 1));
    if (i > 0 && j > 0 && (V[base + nxy] < 0) !== s0) quad(id(i, j, k), id(i - 1, j, k), id(i - 1, j - 1, k), id(i, j - 1, k));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setIndex(I);
  return geo;
}
/** cheap ambient occlusion from a distance field */
function aoOf(f, x, y, z, nx, ny, nz) {
  let a = 0;
  a += clamp((0.012 - f(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012)) / 0.012, 0, 1) * 0.5;
  a += clamp((0.03 - f(x + nx * 0.03, y + ny * 0.03, z + nz * 0.03)) / 0.03, 0, 1) * 0.3;
  a += clamp((0.07 - f(x + nx * 0.07, y + ny * 0.07, z + nz * 0.07)) / 0.07, 0, 1) * 0.2;
  return clamp(1 - a * 1.25, 0.2, 1);
}

// ---------------------------------------------------------------------------------------------
// the sculpts. Head-space: origin = head centre, +Z = face.
// ---------------------------------------------------------------------------------------------
const EX = EYE[0], EY = EYE[1], EZ = EYE[2];
function headBase(x, y, z) {
  const ax = ab(x);
  let d = ell(x, y, z, 0, 0.012, -0.008, 0.172, 0.188, 0.19);                 // cranium
  d = smin(d, ell(x, y, z, 0, -0.078, 0.02, 0.16, 0.118, 0.15), 0.06);        // jaw + jowls
  d = smin(d, sph(ax, y, z, 0.09, -0.042, 0.116, 0.064), 0.035);              // apple cheeks
  return d;
}
function headSDF(x, y, z) {
  const ax = ab(x);
  let d = headBase(x, y, z);
  d = smin(d, cap(ax, y, z, 0.0, 0.084, 0.158, 0.105, 0.074, 0.128, 0.026, 0.022), 0.03);   // brow ridge
  d = smin(d, cap(x, y, z, 0, 0.06, 0.168, 0, 0.0, 0.2, 0.02, 0.03), 0.02);                  // nose bridge
  d = smin(d, sph(x, y, z, 0, -0.016, 0.204, 0.05), 0.018);                                  // big round nose
  d = smin(d, sph(ax, y, z, 0.038, -0.038, 0.182, 0.024), 0.014);                            // nostril wings
  d = smax(d, -sph(ax, y, z, EX, EY, EZ, R_EYE + 0.0045), 0.012);                            // eye sockets
  let e = ell(ax, y, z, 0.186, -0.002, -0.018, 0.03, 0.062, 0.042);                          // ears
  e = smax(e, -ell(ax, y, z, 0.214, -0.004, -0.006, 0.02, 0.042, 0.025), 0.01);
  d = smin(d, e, 0.012);
  d = smin(d, cap(ax, y, z, 0, -0.101, 0.164, 0.032, -0.094, 0.152, 0.0145, 0.01), 0.012);   // lower lip, corners up
  d = smin(d, cap(x, y, z, 0, -0.1, -0.035, 0, -0.3, -0.03, 0.09), 0.04);                    // neck
  return d;
}
function beardSDF(x, y, z) {
  const ax = ab(x);
  const line = y - (-0.125 + 0.78 * ax);          // < 0 below the cheek line
  const shell = smax(headBase(x, y, z) - 0.03, mx(line, -(z + 0.045)), 0.025);
  let d = smin(shell, ell(x, y, z, 0, -0.215, 0.092, 0.135, 0.13, 0.1), 0.05);
  d = smin(d, sph(x, y, z, 0, -0.335, 0.097, 0.052), 0.03);
  d = smin(d, sph(ax, y, z, 0.068, -0.31, 0.087, 0.054), 0.03);
  d = smin(d, sph(ax, y, z, 0.122, -0.255, 0.062, 0.05), 0.03);
  d = smax(d, -ell(x, y, z, 0, -0.09, 0.2, 0.05, 0.028, 0.07), 0.02);          // notch for the mouth
  d += (noise3(x * 42 + 3, y * 42, z * 42) - 0.5) * 0.011;
  return d;
}
function stacheSDF(x, y, z) {   // +x half (mirrored for the other side)
  let d = cap(x, y, z, -0.004, -0.064, 0.214, 0.045, -0.074, 0.204, 0.024, 0.031);
  d = smin(d, cap(x, y, z, 0.045, -0.074, 0.204, 0.098, -0.092, 0.17, 0.031, 0.029), 0.012);
  d = smin(d, cap(x, y, z, 0.098, -0.092, 0.17, 0.142, -0.094, 0.128, 0.029, 0.021), 0.012);
  d = smin(d, cap(x, y, z, 0.142, -0.094, 0.128, 0.17, -0.07, 0.1, 0.021, 0.013), 0.012);
  d = smin(d, cap(x, y, z, 0.17, -0.07, 0.1, 0.176, -0.04, 0.09, 0.013, 0.007), 0.01);
  d += (noise3(x * 55, y * 55 + 7, z * 55) - 0.5) * 0.006;
  return d;
}
const HAIR_TUFTS = [[85, 0.08, 0.15, 0.04], [110, 0.052, 0.158, 0.056], [138, 0.035, 0.158, 0.062], [163, 0.025, 0.156, 0.064], [180, 0.02, 0.155, 0.06], [118, -0.045, 0.15, 0.054], [148, -0.07, 0.148, 0.06], [175, -0.085, 0.145, 0.062]]
  .map((t) => [Math.sin(t[0] * DEG) * t[2], t[1], Math.cos(t[0] * DEG) * t[2], t[3]]);
function hairSDF(x, y, z) {
  const ax = ab(x); let d = 1e9;
  for (const t of HAIR_TUFTS) d = smin(d, sph(ax, y, z, t[0], t[1], t[2], t[3]), 0.025);
  d += (noise3(x * 40 + 9, y * 40, z * 40) - 0.5) * 0.012;
  return d;
}
function browSDF(x, y, z) {     // +x brow
  let d = cap(x, y, z, 0.026, 0.096, 0.18, 0.066, 0.108, 0.172, 0.016, 0.021);
  d = smin(d, cap(x, y, z, 0.066, 0.108, 0.172, 0.104, 0.1, 0.15, 0.021, 0.017), 0.01);
  d = smin(d, cap(x, y, z, 0.104, 0.1, 0.15, 0.132, 0.082, 0.122, 0.017, 0.01), 0.01);
  d += (noise3(x * 70 + 1, y * 70, z * 70) - 0.5) * 0.007;
  return d;
}
// king-space sculpts
function robeSDF(x, y, z) {
  const ax = ab(x);
  let d = ell(x, y, z, 0, DAIS_H + 0.75, 0.05, 0.36, 0.29, 0.31);                               // belly
  d = smin(d, ell(x, y, z, 0, DAIS_H + 0.98, 0.0, 0.30, 0.2, 0.22), 0.08);                      // chest
  d = smin(d, ell(x, y, z, 0, DAIS_H + 0.58, 0.06, 0.385, 0.13, 0.33), 0.06);                   // hips spreading on the cushion
  d = smin(d, cap(ax, y, z, 0.16, DAIS_H + 0.58, 0.1, 0.175, DAIS_H + 0.565, 0.47, 0.118), 0.07);       // thighs
  d = smin(d, cap(ax, y, z, 0.175, DAIS_H + 0.54, 0.49, 0.17, DAIS_H + 0.32, 0.52, 0.108, 0.112), 0.06);  // shins under the robe
  d = smin(d, ell(ax, y, z, 0.17, DAIS_H + 0.305, 0.525, 0.128, 0.05, 0.128), 0.04);             // hem flare
  d = smin(d, ell(x, y, z, 0, DAIS_H + 0.47, 0.5, 0.2, 0.2, 0.085), 0.05);                      // cloth stretched between the legs
  // raised ermine front strip and hem band
  const strip = z > 0 ? sstep(0.078, 0.05, ax) : 0;
  const hem = sstep(DAIS_H + 0.36, DAIS_H + 0.34, y);
  d -= 0.011 * mx(strip, hem);
  return d;
}
function collarSDF(x, y, z) {
  const q = sq(x * x + z * z / 0.64);
  const front = z > 0 ? mn(z / 0.2, 1.3) : 0;
  const yc = DAIS_H + 1.075 - 0.055 * front - 0.35 * x * x;
  const a = q - 0.235, b = (y - yc) * 1.45;
  let d = sq(a * a + b * b) - 0.078;
  d += (noise3(x * 30, y * 30 + 5, z * 30) - 0.5) * 0.014;
  return d * 0.8;
}
function handSDF(x, y, z) {     // +x (left) hand in hand space: wrist at origin, fingers along -Y, palm faces -Z, thumb towards -X
  let d = ell(x, y, z, 0, -0.05, 0, 0.047, 0.05, 0.025);
  d = smin(d, cap(x, y, z, 0, 0.035, 0, 0, -0.02, 0, 0.032, 0.036), 0.02);
  d = smin(d, cap(x, y, z, -0.034, -0.078, 0, -0.0355, -0.142, -0.012, 0.014, 0.013), 0.007);
  d = smin(d, cap(x, y, z, -0.0115, -0.078, 0, -0.012, -0.15, -0.012, 0.0145, 0.0135), 0.007);
  d = smin(d, cap(x, y, z, 0.0115, -0.078, 0, 0.012, -0.143, -0.012, 0.014, 0.013), 0.007);
  d = smin(d, cap(x, y, z, 0.034, -0.078, 0, 0.0355, -0.128, -0.012, 0.0125, 0.0115), 0.007);
  d = smin(d, cap(x, y, z, -0.036, -0.035, -0.004, -0.074, -0.082, -0.02, 0.0165, 0.013), 0.012);
  return d;
}
function bootSDF(x, y, z) {     // sole on y = 0, toe towards +Z
  let d = cap(x, y, z, 0, 0.05, -0.005, 0, 0.2, -0.015, 0.06, 0.066);
  d = smin(d, ell(x, y, z, 0, 0.048, 0.06, 0.062, 0.05, 0.105), 0.03);
  d = smin(d, sph(x, y, z, 0, 0.058, 0.125, 0.06), 0.03);
  d = smax(d, -y, 0.008);
  return d;
}

// ---------------------------------------------------------------------------------------------
// static set: dais, carpet, throne, footstool, stand
// ---------------------------------------------------------------------------------------------
const P_GOLD = [T_METAL, 0.22, 1, 1], P_VEL = [T_VELVET, 0.9, 0, 1];
const CRIMSON = C(0x9c0f1c), PURPLE = C(0x4a1a86);
function pillowGeo(seg = 32, rows = 12, p = 4, e = 0.55) {
  const prof = []; for (let i = 0; i <= rows; i++) { const ph = -PI / 2 + PI * i / rows; prof.push([Math.pow(mx(Math.cos(ph), 0), e), Math.sin(ph)]); }
  return latheGeo(prof, seg, (th) => Math.pow(Math.pow(ab(Math.cos(th)), p) + Math.pow(ab(Math.sin(th)), p), -1 / p));
}
function rboxGeo(w, h, d, r, bev = 0.008) {   // rounded rectangle slab, thickness h along Y
  const pts = [], n = 6;
  const cs = [[w / 2 - r, d / 2 - r, 0], [-(w / 2 - r), d / 2 - r, 90], [-(w / 2 - r), -(d / 2 - r), 180], [w / 2 - r, -(d / 2 - r), 270]];
  for (const c of cs) for (let i = 0; i <= n; i++) { const a = (c[2] + 90 * i / n) * DEG; pts.push(new THREE.Vector2(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r)); }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: h - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 2, curveSegments: 4, steps: 1 });
  g.translate(0, 0, -h / 2 + bev); g.rotateX(-PI / 2);
  return g;
}
function buildSet() {
  const gb = new GB();
  const MARB = C(0xe6d8c4), GOLD = GOLD_COL;
  const H = DAIS_H, s3 = H / 3;
  // --- dais: three round steps with bullnose edges, gold bead at each nosing
  const R = [1.25, 1.07, 0.89];
  const prof = [];
  for (let i = 0; i < 3; i++) {
    const y0 = i * s3, y1 = (i + 1) * s3, r = R[i];
    prof.push([r, y0, 1], [r, y1 - 0.02], [r - 0.006, y1 - 0.006], [r - 0.02, y1, 1]);
    if (i < 2) prof.push([R[i + 1], y1, 1]);
  }
  prof.push([0, H]);
  gb.add(latheGeo(prof, 72), { col: MARB, par: [T_MARBLE, 0.25, 0, 1] });
  for (let i = 0; i < 3; i++) gb.add(new THREE.TorusGeometry(R[i] - 0.004, 0.011, 5, 72).rotateX(PI / 2), { m: TRS(0, (i + 1) * s3 - 0.032, 0), col: GOLD, par: P_GOLD });
  // --- carpet runner (follows the round steps), from under the footstool down to the floor
  {
    const e = 0.007;
    const path = [[0.34, H + e], [R[2] - 0.03, H + e], [R[2] - 0.004, H + 0.002], [R[2] + e, H - 0.02], [R[2] + e, 2 * s3 + 0.02], [R[2] + 0.02, 2 * s3 + e],
      [R[1] - 0.03, 2 * s3 + e], [R[1] - 0.004, 2 * s3 + 0.002], [R[1] + e, 2 * s3 - 0.02], [R[1] + e, s3 + 0.02], [R[1] + 0.02, s3 + e],
      [R[0] - 0.03, s3 + e], [R[0] - 0.004, s3 + 0.002], [R[0] + e, s3 - 0.02], [R[0] + e, 0.022], [R[0] + 0.022, e], [R[0] + 0.2, e], [R[0] + 0.36, e]];
    const cols = 14, hw = 0.31, pos = [], idx = [], loc = [];
    let along = 0;
    for (let i = 0; i < path.length; i++) {
      if (i > 0) along += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      for (let j = 0; j <= cols; j++) {
        const x = -hw + 2 * hw * j / cols, rho = path[i][0];
        const edge = (j === 0 || j === cols) ? -0.006 : 0;       // tuck the long edges down
        pos.push(x, mx(path[i][1] + edge, 0.001), sq(mx(rho * rho - x * x, 0.0001)));
        loc.push(x, along, 0);
      }
    }
    for (let i = 0; i < path.length - 1; i++) for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    let vi = 0;
    gb.add(g, { col: CRIMSON, par: [T_CARPET, 0.9, 0, 1], loc: () => { const l = [loc[vi * 3], loc[vi * 3 + 1], 0]; vi++; return l; } });
  }
  // --- throne
  const legProf = [[0.0, 0], [0.05, 0.0], [0.056, 0.02], [0.045, 0.045], [0.028, 0.06], [0.03, 0.1], [0.046, 0.16], [0.05, 0.22], [0.04, 0.27], [0.046, 0.3], [0.046, 0.32]];
  for (const lx of [-0.31, 0.31]) for (const lz of [0.2, -0.38]) gb.add(latheGeo(legProf, 16), { m: TRS(lx, H, lz), col: GOLD, par: P_GOLD });
  gb.add(rboxGeo(0.78, 0.1, 0.74, 0.07, 0.012), { m: TRS(0, H + 0.37, -0.085), col: GOLD, par: P_GOLD });
  for (let i = -2; i <= 2; i++) gb.add(new THREE.SphereGeometry(1, 12, 8), { m: TRS(i * 0.13, H + 0.37, 0.287, 0, 0, 0, i === 0 ? 0.034 : 0.024, i === 0 ? 0.034 : 0.024, 0.012), col: GOLD, par: P_GOLD });
  gb.add(pillowGeo(32, 12, 5, 0.5), { m: TRS(0, H + 0.445, -0.07, 0, 0, 0, 0.345, 0.062, 0.33), col: CRIMSON, par: P_VEL });
  // arm rests: front baluster, gold rail with a ball knob, velvet pad
  const balProf = [[0.0, 0], [0.04, 0], [0.045, 0.02], [0.028, 0.05], [0.036, 0.11], [0.044, 0.17], [0.03, 0.215], [0.04, 0.24], [0.04, 0.26]];
  for (const sx of [-1, 1]) {
    gb.add(latheGeo(balProf, 14), { m: TRS(sx * 0.405, H + 0.41, 0.2), col: GOLD, par: P_GOLD });
    gb.add(rboxGeo(0.085, 0.045, 0.68, 0.035, 0.01), { m: TRS(sx * 0.405, H + 0.675, -0.09), col: GOLD, par: P_GOLD });
    gb.add(new THREE.SphereGeometry(0.05, 16, 12), { m: TRS(sx * 0.405, H + 0.685, 0.27), col: GOLD, par: P_GOLD });
    gb.add(pillowGeo(20, 8, 3, 0.6), { m: TRS(sx * 0.405, H + 0.708, -0.07, 0, 0, 0, 0.044, 0.024, 0.27), col: CRIMSON, par: P_VEL });
  }
  // low rounded back: gilded arch frame + upholstered panel + two small finials (top stays below the king's shoulders)
  {
    const tilt = -0.09, zb = -0.43, top = H + 1.045;
    const mB = TRS(0, H + 0.4, zb, tilt, 0, 0);
    const arch = []; const half = [[0.405, 0.0], [0.412, 0.3], [0.405, 0.48], [0.36, 0.585], [0.25, 0.635], [0.12, 0.65], [0, 0.652]];
    for (let i = 0; i < half.length; i++) arch.push([half[i][0], half[i][1], 0]);
    for (let i = half.length - 2; i >= 0; i--) arch.push([-half[i][0], half[i][1], 0]);
    gb.add(tubeGeo(crv(arch, 56), [0.036, 0.042], 10, { cap: true }), { m: mB, col: GOLD, par: P_GOLD });
    // panel (extruded arch, puffy bevel)
    const pp = crv(arch.map((p) => [p[0] * 0.95, p[1] * 0.97, 0]), 40).map((p) => [p.x, p.y]);
    const sh = new THREE.Shape(pp.map((p) => new THREE.Vector2(p[0], p[1])));
    const pg = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.03, bevelOffset: -0.03, bevelSegments: 3, curveSegments: 4 });
    pg.translate(0, 0, -0.012);
    gb.add(pg, { m: mB, col: CRIMSON, par: P_VEL });
    for (const sx of [-1, 1]) {
      gb.add(new THREE.SphereGeometry(0.036, 14, 10), { m: new M4().multiplyMatrices(mB, TRS(sx * 0.392, 0.56, 0)), col: GOLD, par: P_GOLD });
      gb.add(new THREE.SphereGeometry(0.018, 10, 8), { m: new M4().multiplyMatrices(mB, TRS(sx * 0.392, 0.606, 0)), col: GOLD, par: P_GOLD });
    }
    void top;
  }
  // --- footstool
  {
    const fz = 0.63;
    for (const lx of [-0.18, 0.18]) for (const lz of [-0.1, 0.1]) gb.add(new THREE.SphereGeometry(0.032, 12, 8), { m: TRS(lx, H + 0.028, fz + lz, 0, 0, 0, 1, 0.9, 1), col: GOLD, par: P_GOLD });
    gb.add(rboxGeo(0.46, 0.04, 0.3, 0.05, 0.008), { m: TRS(0, H + 0.07, fz), col: GOLD, par: P_GOLD });
    gb.add(pillowGeo(28, 10, 4, 0.5), { m: TRS(0, H + 0.107, fz, 0, 0, 0, 0.215, 0.034, 0.135), col: CRIMSON, par: P_VEL });
  }
  // --- stand for the spare crowns: gilded pedestal + purple cushion
  {
    const m = TRS(STAND[0], H, STAND[2]);
    gb.add(latheGeo([[0.0, 0], [0.15, 0, 1], [0.15, 0.012], [0.13, 0.03], [0.05, 0.045], [0.032, 0.07], [0.045, 0.11], [0.03, 0.15], [0.05, 0.185], [0.14, 0.2], [0.17, 0.205, 1], [0.17, 0.22, 1], [0, 0.22]], 28), { m, col: GOLD, par: P_GOLD });
    gb.add(pillowGeo(28, 10, 2.6, 0.5), { m: TRS(STAND[0], H + 0.248, STAND[2], 0, 0, 0, 0.19, 0.033, 0.19), col: PURPLE, par: P_VEL });
    for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; gb.add(new THREE.SphereGeometry(0.016, 8, 6), { m: TRS(STAND[0] + Math.cos(a) * 0.178, H + 0.243, STAND[2] + Math.sin(a) * 0.178), col: GOLD, par: P_GOLD }); }
  }
  return gb;
}

// ---------------------------------------------------------------------------------------------
// rig
// ---------------------------------------------------------------------------------------------
const BONES = [
  ['root', null, 0, 0, 0], ['hips', 'root', 0, DAIS_H + 0.53, 0], ['spine', 'hips', 0, DAIS_H + 0.58, 0], ['chest', 'spine', 0, DAIS_H + 0.88, 0],
  ['neck', 'chest', 0, DAIS_H + 1.14, 0], ['head', 'neck', 0, DAIS_H + 1.2, 0],
  ['browL', 'head', HC[0] + 0.08, HC[1] + 0.1, HC[2] + 0.15], ['browR', 'head', HC[0] - 0.08, HC[1] + 0.1, HC[2] + 0.15],
  ['lidL', 'head', HC[0] + EX, HC[1] + EY, HC[2] + EZ], ['lidR', 'head', HC[0] - EX, HC[1] + EY, HC[2] + EZ],
  ['lowL', 'head', HC[0] + EX, HC[1] + EY, HC[2] + EZ], ['lowR', 'head', HC[0] - EX, HC[1] + EY, HC[2] + EZ],
  ['eyeL', 'head', HC[0] + EX, HC[1] + EY, HC[2] + EZ], ['eyeR', 'head', HC[0] - EX, HC[1] + EY, HC[2] + EZ],
  ['stL', 'head', HC[0] + 0.015, HC[1] - 0.068, HC[2] + 0.19], ['stR', 'head', HC[0] - 0.015, HC[1] - 0.068, HC[2] + 0.19],
  ['beard', 'head', HC[0], HC[1] - 0.1, HC[2] + 0.06],
  ['clavL', 'chest', 0.14, SH[1] + 0.03, 0], ['uarmL', 'clavL', SH[0], SH[1], SH[2]], ['farmL', 'uarmL', SH[0], SH[1] - L1, SH[2]], ['handL', 'farmL', SH[0], SH[1] - L1 - L2, SH[2]], ['fingL', 'handL', SH[0], SH[1] - L1 - L2 - 0.09, SH[2]],
  ['clavR', 'chest', -0.14, SH[1] + 0.03, 0], ['uarmR', 'clavR', -SH[0], SH[1], SH[2]], ['farmR', 'uarmR', -SH[0], SH[1] - L1, SH[2]], ['handR', 'farmR', -SH[0], SH[1] - L1 - L2, SH[2]], ['fingR', 'handR', -SH[0], SH[1] - L1 - L2 - 0.09, SH[2]],
  ['footL', 'hips', 0.17, DAIS_H + 0.27, 0.53], ['footR', 'hips', -0.17, DAIS_H + 0.27, 0.53],
];
const BI = {}; BONES.forEach((b, i) => { BI[b[0]] = i; });

function buildBody() {
  const gb = new GB(true);
  const SKIN = C(0xf3c8ab), ROSE = C(0xea8378), LIP = C(0xd06a70), HAIRC = C(0xf3efe6), LIDC = C(0xeab596);
  const hm = TRS(HC[0], HC[1], HC[2]);
  // --- distance fields used for ambient occlusion
  const bodyField = (x, y, z) => mn(robeSDF(x, y, z), collarSDF(x, y, z));
  const faceField = (x, y, z) => {
    const ax = ab(x);
    let d = mn(headSDF(x, y, z), beardSDF(x, y, z));
    d = mn(d, stacheSDF(ax, y, z)); d = mn(d, hairSDF(x, y, z)); d = mn(d, browSDF(ax, y, z));
    return mn(d, bodyField(x + HC[0], y + HC[1], z + HC[2]));
  };
  const allField = (x, y, z) => mn(bodyField(x, y, z), mn(headSDF(x - HC[0], y - HC[1], z - HC[2]), beardSDF(x - HC[0], y - HC[1], z - HC[2])));
  const g2 = (x, y, z, cx, cy, cz, r) => { const dx = x - cx, dy = y - cy, dz = z - cz; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (r * r)); };
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // --- head
  gb.add(sculpt(headSDF, [-0.235, -0.3, -0.215], [0.235, 0.215, 0.27], 0.0064), {
    m: hm, bone: BI.head,
    col: (x, y, z) => {
      const ax = ab(x);
      let c = SKIN;
      c = mix3(c, ROSE, 0.8 * g2(ax, y, z, 0.098, -0.042, 0.17, 0.056));         // rosy cheeks
      c = mix3(c, ROSE, 0.5 * g2(x, y, z, 0, -0.02, 0.25, 0.045));              // nose
      c = mix3(c, ROSE, 0.3 * g2(ax, y, z, 0.2, -0.01, -0.02, 0.05));           // ears
      c = mix3(c, LIP, 0.85 * sstep(0.03, 0.012, sq((ax * 0.45) ** 2 + (y + 0.103) ** 2 + ((z - 0.17) * 0.8) ** 2)));
      c = mix3(c, LIDC, 0.5 * g2(ax, y, z, EX, EY + 0.01, EZ + 0.03, 0.04));    // warm eye area
      return c;
    },
    par: (x, y, z, nx, ny, nz) => [T_SKIN, 0.5, 0, aoOf(faceField, x, y, z, nx, ny, nz)],
  });
  // --- eyes: balls, upper lids (with lash line), lower lids
  const IRIS = C(0x4f8fd0);
  for (const s of [1, -1]) {
    const eb = s > 0 ? BI.eyeL : BI.eyeR, ul = s > 0 ? BI.lidL : BI.lidR, ll = s > 0 ? BI.lowL : BI.lowR;
    const em = TRS(HC[0] + s * EX, HC[1] + EY, HC[2] + EZ);
    gb.add(new THREE.SphereGeometry(R_EYE, 24, 16), { m: em, bone: eb, col: IRIS, par: [T_EYE, 0.07, 0, 1], loc: (x, y, z) => [x / R_EYE, y / R_EYE, z / R_EYE] });
    const rl = R_EYE + 0.0017, al = 100 * DEG;
    const um = new M4().multiplyMatrices(em, new M4().makeRotationX(-33 * DEG));
    gb.add(new THREE.SphereGeometry(rl, 24, 10, 0, TAU, 0, al), { m: um, bone: ul, col: LIDC, par: [T_SKIN, 0.5, 0, 0.9] });
    gb.add(new THREE.TorusGeometry(rl * Math.sin(al), 0.0019, 4, 28).rotateX(PI / 2), { m: new M4().multiplyMatrices(um, TRS(0, rl * Math.cos(al), 0)), bone: ul, col: C(0x4a2c1e), par: [T_PLAIN, 0.6, 0, 1] });
    const bl = 80 * DEG;
    const lm = new M4().multiplyMatrices(em, new M4().makeRotationX(23 * DEG));
    gb.add(new THREE.SphereGeometry(rl, 24, 8, 0, TAU, PI - bl, bl), { m: lm, bone: ll, col: LIDC, par: [T_SKIN, 0.5, 0, 0.9] });
  }
  // --- beard, moustache halves, side hair, brows
  const hairPar = (f) => (x, y, z, nx, ny, nz) => [T_HAIR, 0.6, 0, aoOf(f, x, y, z, nx, ny, nz)];
  gb.add(sculpt(beardSDF, [-0.2, -0.41, -0.07], [0.2, 0.03, 0.25], 0.0095), {
    m: hm, col: HAIRC, par: hairPar(faceField),
    bone: (X, Y, Z) => { const w = sstep(HC[1] - 0.11, HC[1] - 0.2, Y); return [BI.head, 1 - w, BI.beard, w]; },
  });
  const stGeo = sculpt(stacheSDF, [-0.012, -0.135, 0.07], [0.195, -0.02, 0.25], 0.006);
  for (const s of [1, -1]) gb.add(stGeo, { m: new M4().multiplyMatrices(hm, new M4().makeScale(s, 1, 1)), col: HAIRC, bone: s > 0 ? BI.stL : BI.stR, par: hairPar((x, y, z) => faceField(x, y, z)), loc: (x, y, z) => [y, x, z] });
  gb.add(sculpt(hairSDF, [-0.235, -0.165, -0.235], [0.235, 0.14, 0.06], 0.011), { m: hm, col: HAIRC, bone: BI.head, par: hairPar(faceField) });
  const brGeo = sculpt(browSDF, [0.0, 0.055, 0.1], [0.15, 0.14, 0.205], 0.006);
  for (const s of [1, -1]) gb.add(brGeo, { m: new M4().multiplyMatrices(hm, new M4().makeScale(s, 1, 1)), col: HAIRC, bone: s > 0 ? BI.browL : BI.browR, par: hairPar(faceField), loc: (x, y, z) => [y, x, z] });

  // --- robe (velvet with ermine strip + hem), skinned hips / spine / chest
  const wRobe = (x, y, z) => {
    const legs = sstep(0.2, 0.34, z) * (1 - sstep(DAIS_H + 0.68, DAIS_H + 0.8, y));
    let wc = sstep(DAIS_H + 0.8, DAIS_H + 0.96, y) * (1 - legs), ws = sstep(DAIS_H + 0.54, DAIS_H + 0.72, y) * (1 - legs) - wc;
    ws = mx(ws, 0);
    return [BI.hips, mx(1 - wc - ws, 0), BI.spine, ws, BI.chest, wc];
  };
  gb.add(sculpt(robeSDF, [-0.42, DAIS_H + 0.2, -0.3], [0.42, DAIS_H + 1.2, 0.68], 0.018), {
    col: CRIMSON, bone: wRobe,
    par: (x, y, z, nx, ny, nz) => [T_ROBE, 0.9, 0, aoOf(allField, x, y, z, nx, ny, nz)],
    loc: (x, y, z) => {
      const ax = ab(x);
      const strip = z > 0 ? 0.06 - ax : -1, hem = DAIS_H + 0.35 - y;
      return [x / 0.075 + 0.5, (y - z * 0.6) / 0.07, mx(strip, hem)];
    },
  });
  // --- ermine collar
  gb.add(sculpt(collarSDF, [-0.36, DAIS_H + 0.9, -0.3], [0.36, DAIS_H + 1.19, 0.33], 0.015), {
    col: [0.9, 0.88, 0.84],
    bone: (X) => { const w = 0.55 * sstep(0.1, 0.3, ab(X)); return X > 0 ? [BI.chest, 1 - w, BI.clavL, w] : [BI.chest, 1 - w, BI.clavR, w]; },
    par: (x, y, z, nx, ny, nz) => [T_FUR, 0.95, 0, aoOf(allField, x, y, z, nx, ny, nz)],
    loc: (x, y, z) => { const q = sq(x * x + z * z / 0.64); return [Math.atan2(x, z) / TAU * 15, (q - 0.235) / 0.085, 1]; },
  });
  // --- arms: puffy velvet sleeves, ermine cuffs, hands
  const handGeo = sculpt(handSDF, [-0.098, -0.172, -0.048], [0.06, 0.075, 0.036], 0.0058);
  for (const s of [1, -1]) {
    const ua = s > 0 ? BI.uarmL : BI.uarmR, fa = s > 0 ? BI.farmL : BI.farmR, hd = s > 0 ? BI.handL : BI.handR, fg = s > 0 ? BI.fingL : BI.fingR;
    const sx = s * SH[0], sy = SH[1];
    const prof = [[0.0, -0.5], [0.097, -0.51, 1], [0.099, -0.47], [0.094, -0.42], [0.091, -0.37], [0.0895, -0.335], [0.089, -0.305], [0.089, -0.28], [0.091, -0.255], [0.094, -0.23], [0.1, -0.2], [0.109, -0.15], [0.118, -0.09], [0.113, -0.045], [0.104, -0.01], [0.07, 0.05], [0.0, 0.075]];
    gb.add(latheGeo(prof, 22), { m: TRS(sx, sy, SH[2]), col: CRIMSON, par: P_VEL, bone: (X, Y) => { const w = sstep(0.17, 0.4, sy - Y); return [ua, 1 - w, fa, w]; } });
    gb.add(lumpyTorus(0.088, 0.03, 0.036, 26, 9, 0.16, 7.0, 3 + s), { m: TRS(sx, sy - 0.5, SH[2]), col: [0.9, 0.88, 0.84], par: [T_FUR, 0.95, 0, 1], bone: fa, loc: (x, y, z) => [Math.atan2(x, z) / TAU * 6, y / 0.06, Math.hypot(x, z) > 0.088 ? 1 : 0] });
    const hmx = new M4().multiplyMatrices(TRS(sx, sy - L1 - L2, SH[2]), new M4().makeScale(s * HAND_S, HAND_S, HAND_S));
    gb.add(handGeo, {
      m: hmx, col: (x, y, z) => mix3(SKIN, ROSE, 0.25 * sstep(-0.1, -0.15, y) + 0.2 * sstep(0.0, -0.02, z)), par: (x, y, z, nx, ny, nz) => [T_SKIN, 0.5, 0, aoOf(handSDF, x, y, z, nx, ny, nz)],
      bone: (X, Y) => { const lx = (X - sx) * s; const w = sstep(-0.07 * HAND_S, -0.098 * HAND_S, Y - (sy - L1 - L2)) * (lx > -0.05 * HAND_S ? 1 : 0); return [hd, 1 - w, fg, w]; },
    });
    // gold ring on the ring finger
    gb.add(new THREE.TorusGeometry(0.0145, 0.0042, 6, 14).rotateX(PI / 2), { m: new M4().multiplyMatrices(hmx, TRS(0.0118, -0.1, -0.004)), col: GOLD_COL, par: P_GOLD, bone: fg });
    gb.add(new THREE.SphereGeometry(0.0075, 8, 6), { m: new M4().multiplyMatrices(hmx, TRS(0.0118, -0.1, 0.012)), col: C(0xc01030), par: [T_PLAIN, 0.08, 0, 1], bone: fg });
    // boots
    const bm = TRS(s * 0.172, DAIS_H + 0.142, 0.535, 0, s * 0.22, 0);
    gb.add(sculpt(bootSDF, [-0.085, -0.01, -0.09], [0.085, 0.27, 0.2], 0.011), {
      m: bm, bone: s > 0 ? BI.footL : BI.footR,
      col: (x, y) => (y < 0.014 ? C(0x1a0f08) : C(0x5a2c12)), par: (x, y, z, nx, ny, nz) => [T_LEATHER, 0.4, 0, aoOf(bootSDF, x, y, z, nx, ny, nz)],
    });
    gb.add(new THREE.TorusGeometry(0.066, 0.012, 6, 18).rotateX(PI / 2), { m: new M4().multiplyMatrices(bm, TRS(0, 0.165, -0.012)), col: GOLD_COL, par: P_GOLD, bone: s > 0 ? BI.footL : BI.footR });
  }
  // --- gold chain + medallion, laid on the surface of collar / robe
  {
    const S = (x, y, z) => mn(robeSDF(x, y, z), collarSDF(x, y, z));
    const raw = []; const n = 120;
    let front = null, frontN = null;
    for (let i = 0; i < n; i++) {
      const ph = i / n * TAU;
      const p = new V3(0.225 * Math.sin(ph), DAIS_H + 1.15 - 0.27 * Math.pow((1 + Math.cos(ph)) / 2, 1.6), 0.02 + 0.21 * Math.cos(ph));
      const nrm = new V3();
      for (let it = 0; it < 8; it++) {
        const e = 0.004, d = S(p.x, p.y, p.z);
        nrm.set(S(p.x + e, p.y, p.z) - S(p.x - e, p.y, p.z), 0.25 * (S(p.x, p.y + e, p.z) - S(p.x, p.y - e, p.z)), S(p.x, p.y, p.z + e) - S(p.x, p.y, p.z - e)).normalize();
        p.addScaledVector(nrm, -(d - 0.011));
      }
      raw.push(p);
      if (i === 0) { front = p.clone(); frontN = nrm.clone(); }
    }
    // smooth the projected loop, then string it with bead-like links
    const pts = [];
    for (let i = 0; i <= n; i++) { const p = new V3(); for (let k = -3; k <= 3; k++) p.addScaledVector(raw[((i + k) % n + n) % n], (4 - Math.abs(k)) / 16); pts.push(p); }
    gb.add(tubeGeo(pts, (t) => 0.0078 + 0.0026 * Math.sin(t * TAU * 34), 6), { col: GOLD_COL, par: P_GOLD, bone: BI.chest });
    // medallion: disc facing along the surface normal
    const zAx = frontN.clone().setY(frontN.y * 0.5).normalize(), xAx = new V3(1, 0, 0), yAx = new V3().crossVectors(zAx, xAx).normalize();
    xAx.crossVectors(yAx, zAx);
    const mm = new M4().makeBasis(xAx, yAx, zAx).setPosition(front.x, front.y - 0.045, front.z + 0.006);
    gb.add(latheGeo([[0, -0.008], [0.05, -0.008, 1], [0.054, 0], [0.05, 0.008, 1], [0.04, 0.011], [0.0, 0.012]], 24).rotateX(PI / 2), { m: mm, col: GOLD_COL, par: P_GOLD, bone: BI.chest });
    gb.add(new THREE.SphereGeometry(1, 14, 10), { m: new M4().multiplyMatrices(mm, TRS(0, 0, 0.012, 0, 0, 0, 0.024, 0.024, 0.012)), col: C(0x1c52d8), par: [T_PLAIN, 0.06, 0, 1], bone: BI.chest });
  }
  return gb;
}

// ---------------------------------------------------------------------------------------------
// arm poses (king-local). p = palm centre, f = finger direction, n = palm normal, e = elbow pole, curl = finger curl (rad)
// ---------------------------------------------------------------------------------------------
function mkPose(px, py, pz, fx, fy, fz, nx, ny, nz, ex, ey, ez, curl = 0) {
  return { p: new V3(px, py, pz), f: new V3(fx, fy, fz).normalize(), n: new V3(nx, ny, nz).normalize(), e: new V3(ex, ey, ez).normalize(), curl };
}
function mirrorPose(a) { const m = (v) => new V3(-v.x, v.y, v.z); return { p: m(a.p), f: m(a.f), n: m(a.n), e: m(a.e), curl: a.curl }; }
function lerpPose(out, a, b, k) {
  out.p.lerpVectors(a.p, b.p, k); out.f.lerpVectors(a.f, b.f, k).normalize(); out.n.lerpVectors(a.n, b.n, k).normalize(); out.e.lerpVectors(a.e, b.e, k).normalize();
  out.curl = lerp(a.curl, b.curl, k); return out;
}
const HEAD_TOP_Y = HC[1] + 0.2;
const POSE = {
  rest: mkPose(0.41, DAIS_H + 0.745, 0.165, 0.02, -0.16, 1, 0, -1, 0.05, 0.45, -0.25, -1, 0.12),
  pat: mkPose(0.062, HEAD_TOP_Y + 0.012, 0.03, -0.85, 0.02, 0.3, 0, -1, 0, 1, 0.1, 0.35, 0.1),
  hover: mkPose(0.27, DAIS_H + 0.95, 0.37, 0.3, 0.25, 0.9, -0.15, 0.75, 0.55, 0.5, -1, -0.2, 0.25),
  shrug: mkPose(0.5, DAIS_H + 1.04, 0.25, 0.8, 0.12, 0.55, 0, 1, 0.1, 0.12, -1, -0.3, 0.05),
  wait: mkPose(0.3, DAIS_H + 0.98, 0.3, 0.1, 0.5, 0.85, -0.6, 0.3, 0.5, 0.5, -1, -0.2, 0.3),
};
const POSE_R = {}; for (const k in POSE) POSE_R[k] = mirrorPose(POSE[k]);

// ---------------------------------------------------------------------------------------------
export async function buildKing(engine) {
  const group = new THREE.Group(); group.name = 'king';
  const kp = polar(LAYOUT.kingAngle, LAYOUT.kingRadius);
  const tick = () => new Promise((r) => setTimeout(r, 0));

  // static set
  const setGB = buildSet();
  const setMesh = mk(setGB.build(), multiMat({ name: 'p06throne', shq: 2, side: THREE.DoubleSide }));
  setMesh.name = 'throne'; group.add(setMesh);
  await tick();
  // skinned king
  const bodyGB = buildBody();
  const kingMat = multiMat({ name: 'p06king', shq: 1, side: THREE.DoubleSide });
  const body = mk(bodyGB.build(), kingMat, { skinned: true });
  body.name = 'kingBody'; body.frustumCulled = false;
  const B = {}, bones = [], bindW = {};
  for (const [name, parent, x, y, z] of BONES) {
    const b = new THREE.Bone(); b.name = name; bindW[name] = new V3(x, y, z);
    if (parent) { B[parent].add(b); b.position.copy(bindW[name]).sub(bindW[parent]); } else b.position.set(x, y, z);
    B[name] = b; bones.push(b);
    b.userData.rest = b.position.clone();
  }
  body.add(B.root);
  body.updateMatrixWorld(true);
  body.bind(new THREE.Skeleton(bones));
  group.add(body);
  // where crowns sit
  const anchor = new THREE.Object3D(); anchor.name = 'crownAnchor';
  anchor.position.set(HC[0] + ANCHOR[0] - bindW.head.x, HC[1] + ANCHOR[1] - bindW.head.y, HC[2] + ANCHOR[2] - bindW.head.z);
  B.head.add(anchor);

  group.position.set(kp[0], 0, kp[2]);
  group.rotation.y = Math.atan2(0 - kp[0], 0.8 - kp[2]);   // faces the dancer, slightly towards the audience
  engine.scene.add(group);
  group.updateMatrixWorld(true);

  // ---------------- headwear: one on the head, a stack of spares on the stand ----------------
  let nextKind = 1;                 // next kind to be put on the stand
  const stack = [];                 // bottom ... top (top = next to be worn)
  let crown = makeHeadwear(0); anchor.add(crown);
  let hasCrown = true, crownKind = 0;
  let carried = null;               // headwear travelling from the stand to the head
  const refill = (pop) => {
    const kinds = [nextKind + 2, nextKind + 1, nextKind]; nextKind += 3;
    for (let i = 0; i < 3; i++) { const h = makeHeadwear(kinds[i]); h.userData.pop = pop ? -0.12 * i : 1; group.add(h); stack.push(h); }
    layoutStack();
  };
  const layoutStack = () => {
    let total = 0; for (let i = 0; i < stack.length; i++) total += i < stack.length - 1 ? stack[i].userData.stack : stack[i].userData.height;
    const k = mn(1, (STACK_MAX_Y - STAND[1]) / mx(total, 1e-3));
    let y = STAND[1] - 0.012;
    for (let i = 0; i < stack.length; i++) {
      const h = stack[i], sgn = i % 2 ? -1 : 1;
      h.position.set(STAND[0] + sgn * 0.008, y, STAND[2] + sgn * 0.006);
      h.rotation.set(sgn * 0.05, 0.5 + i * 1.1 + h.userData.kind, sgn * 0.07);
      h.userData.home = h.position.clone();
      y += h.userData.stack * k;
    }
  };
  refill(false);

  // ---------------- animation state ----------------
  const lookTarget = new V3(0, 1.3, 0);
  let state = 'idle', phase = '';
  let rt = 0;                       // reaction time
  let dozeIn = 14 + Math.random() * 8, dozeT = 0, dozeLen = 0;
  let blinkIn = 2.5, blinkT = 1;
  let headYaw = 0, headPitch = 0, eyeYaw = 0, eyePitch = 0;
  let seatT = 9;                    // time since a crown was seated (for the little bounce)
  let tapIn = 3, tapT = 9;
  const api = {};

  const groupInv = new M4(), _m = new M4(), _m2 = new M4(), _v = new V3(), _v2 = new V3(), _v3 = new V3(), _q = new Q4(), _q2 = new Q4(), _s = new V3();
  const Qp = new Q4(), Qu = new Q4(), Qf = new Q4(), Qh = new Q4(), X = new V3(), Y = new V3(), Z = new V3();
  const S = new V3(), W = new V3(), Ev = new V3(), dir = new V3(), perp = new V3(), nrm = new V3(), uv = new V3(), fv = new V3();
  const poseL = mkPose(0, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1), poseR = mkPose(0, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1), tmpA = mkPose(0, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1), tmpB = mkPose(0, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1);
  const crownPos = new V3(), anchorL = new V3(), anchorQ = new Q4();
  const basisQ = (out, x, y, z) => out.setFromRotationMatrix(_m2.makeBasis(x, y, z));

  function solveArm(side, P) {
    const clav = side > 0 ? B.clavL : B.clavR, ua = side > 0 ? B.uarmL : B.uarmR, fa = side > 0 ? B.farmL : B.farmR, hd = side > 0 ? B.handL : B.handR, fg = side > 0 ? B.fingL : B.fingR;
    clav.updateWorldMatrix(true, false);
    _m.multiplyMatrices(groupInv, clav.matrixWorld); _m.decompose(_v, Qp, _s);
    S.copy(ua.position).applyMatrix4(_m);
    // hand orientation: Y = -fingers, Z = -palm normal
    Y.copy(P.f).negate(); Z.copy(P.n).negate(); X.crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y).normalize();
    basisQ(Qh, X, Y, Z);
    W.copy(PALM); if (side < 0) W.x = -W.x; W.applyQuaternion(Qh); W.subVectors(P.p, W);
    dir.subVectors(W, S); let d = dir.length(); dir.multiplyScalar(1 / mx(d, 1e-5));
    d = clamp(d, 0.08, (L1 + L2) * 0.995);
    const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), sinA = sq(mx(1 - cosA * cosA, 0));
    perp.copy(P.e).addScaledVector(dir, -P.e.dot(dir)); if (perp.lengthSq() < 1e-6) perp.set(0, 0, -1).addScaledVector(dir, dir.z); perp.normalize();
    Ev.copy(S).addScaledVector(dir, L1 * cosA).addScaledVector(perp, L1 * sinA);
    W.copy(S).addScaledVector(dir, d);
    uv.subVectors(Ev, S).normalize(); fv.subVectors(W, Ev).normalize();
    nrm.crossVectors(dir, perp).normalize();
    // upper arm: X = bend axis, Y = -u
    Y.copy(uv).negate(); Z.crossVectors(nrm, Y).normalize(); X.crossVectors(Y, Z).normalize(); basisQ(Qu, X, Y, Z);
    Y.copy(fv).negate(); Z.crossVectors(nrm, Y).normalize(); X.crossVectors(Y, Z).normalize(); basisQ(Qf, X, Y, Z);
    ua.quaternion.copy(Qp).invert().multiply(Qu);
    fa.quaternion.copy(Qu).invert().multiply(Qf);
    hd.quaternion.copy(Qf).invert().multiply(Qh);
    fg.rotation.set(P.curl, 0, 0);
  }
  // keyframed arm track: keys = [[t, pose | fn(out)->pose, arc?], ...]
  const resolve = (k, tmp) => (typeof k === 'function' ? k(tmp) : k);
  function evalTrack(out, keys, t) {
    let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i], b = keys[i + 1];
    const k = sstep(a[0], b[0], t);
    lerpPose(out, resolve(a[1], tmpA), resolve(b[1], tmpB), k);
    if (b[2]) out.p.addScaledVector(b[2], Math.sin(k * PI));
    return out;
  }

  // reaction timeline (seconds after steal())
  const T = { notice: 0.8, up: 1.0, patEnd: 2.45, look: 2.55, shrug: 3.95, shrugEnd: 4.75, grab: 5.3, front: 5.85, above: 6.25, seat: 6.45, end: 7.15 };
  // left hand: takes the top spare by one of its points (back side), then slides round to the left side of the band while carrying it
  const offG = new V3(), offH = new V3(0.128, 0.04, 0), fG = new V3(0.92, -0.3, 0.2).normalize(), nG = new V3(0.1, 0.1, 1).normalize(), eG = new V3(0.2, -1, -0.5).normalize();
  const fH = new V3(-0.1, 0.55, 0.83).normalize(), nH = new V3(-1, 0, 0), eH = new V3(0.8, -0.6, 0.1).normalize();
  const carryL = (o) => {
    const h = carried || stack[stack.length - 1];
    const k = sstep(T.grab + 0.05, T.front, rt);
    offG.set(-0.02, (h ? h.userData.height : 0.26) - 0.075, -0.112);
    o.p.lerpVectors(offG, offH, k).add(crownPos);
    o.f.lerpVectors(fG, fH, k).normalize(); o.n.lerpVectors(nG, nH, k).normalize(); o.e.lerpVectors(eG, eH, k).normalize(); o.curl = 0.5; return o;
  };
  const holdR = (o) => { o.p.set(crownPos.x - 0.128, crownPos.y + 0.04, crownPos.z + 0.0); o.f.set(0.1, 0.55, 0.83).normalize(); o.n.set(1, 0, 0); o.e.set(-0.8, -0.6, 0.1).normalize(); o.curl = 0.45; return o; };
  const arcOut = new V3(0.16, 0.02, 0.2), arcOutR = new V3(-0.16, 0.02, 0.2), arcUp = new V3(0, 0.1, 0.06), arcFwd = new V3(0, 0.02, 0.12);
  const trackL = [[0, POSE.rest], [T.up - 0.05, POSE.rest], [T.up + 0.36, POSE.pat, arcOut], [T.patEnd - 0.1, POSE.pat], [T.look + 0.3, POSE.hover, arcFwd], [T.shrug - 0.05, POSE.hover], [T.shrug + 0.3, POSE.shrug], [T.shrugEnd, POSE.shrug],
    [T.grab, carryL, arcUp], [T.seat + 0.05, carryL], [T.end, POSE.rest, arcOut]];
  const trackR = [[0, POSE_R.rest], [T.up, POSE_R.rest], [T.up + 0.4, POSE_R.pat, arcOutR], [T.patEnd - 0.05, POSE_R.pat], [T.look + 0.35, POSE_R.hover, arcFwd], [T.shrug, POSE_R.hover], [T.shrug + 0.32, POSE_R.shrug], [T.shrugEnd, POSE_R.shrug],
    [T.grab, POSE_R.wait], [T.front - 0.1, POSE_R.wait], [T.front + 0.28, holdR], [T.seat + 0.05, holdR], [T.end - 0.05, POSE_R.rest, arcOutR]];

  function seatCrown() {
    const h = carried; carried = null;
    anchor.add(h); h.position.set(0, 0, 0); h.quaternion.identity(); h.scale.setScalar(1);
    crown = h; hasCrown = true; crownKind = h.userData.kind; seatT = 0;
    if (typeof api.onCrowned === 'function') api.onCrowned(crownKind);
  }

  function update(dt, t) {
    dt = mn(dt, 0.1);
    group.updateWorldMatrix(true, false); body.updateWorldMatrix(false, false);
    groupInv.copy(group.matrixWorld).invert();
    // ---------- state timers ----------
    let wake = 0;                // 0..1 startle
    let doze = 0;                // 0..1 how asleep
    if (state === 'react') {
      rt += dt;
      phase = rt < T.notice ? 'unaware' : rt < T.patEnd ? 'pat' : rt < T.shrug ? 'search' : rt < T.shrugEnd ? 'shrug' : rt < T.front ? 'fetch' : rt < T.seat ? 'crown' : 'settle';
      if (rt >= T.end) { state = 'idle'; phase = ''; dozeIn = 15 + Math.random() * 10; if (!stack.length) refill(true); }
    } else if (state === 'idle') {
      dozeIn -= dt;
      if (dozeIn <= 0) { state = 'doze'; dozeT = 0; dozeLen = 4.2 + Math.random() * 2.2; }
    } else if (state === 'doze') {
      dozeT += dt;
      if (dozeT >= dozeLen) { state = 'startle'; dozeT = 0; }
    } else if (state === 'startle') {
      dozeT += dt;
      if (dozeT >= 1.1) { state = 'idle'; dozeIn = 15 + Math.random() * 10; }
    }
    if (state === 'doze') doze = sstep(0, 2.2, dozeT);
    if (state === 'startle') { doze = 1 - sstep(0, 0.12, dozeT); wake = win(dozeT, 0.0, 0.14, 0.45, 1.05); }
    const R = state === 'react';
    // if robbed while dozing he keeps dozing during the "unaware" beat, then wakes
    if (R && api._dozeAtSteal > 0) { doze = api._dozeAtSteal * (1 - sstep(T.notice - 0.15, T.notice + 0.05, rt)); }

    // ---------- channels ----------
    const br = Math.sin(t * TAU / (3.6 + doze * 1.2));               // breathing
    let nod = 0.018 * Math.sin(t * TAU / 2.4) * (1 - doze);           // keeping time with the music
    let hYawT = 0, hPitchT = 0, eYawT = 0, ePitchT = 0, hRoll = 0, lookW = 1;   // *T: offsets added on top of the look-at
    let lid = 0, lowLid = 0, brow = 0, browIn = 0, shrug = 0, lean = 0, bow = 0, squash = 0, jaw = 0, stTw = 0, twist = 0;
    // idle look at target
    _v.copy(lookTarget).applyMatrix4(groupInv); _v.x -= HC[0]; _v.y -= HC[1]; _v.z -= HC[2];
    const yawT = clamp(Math.atan2(_v.x, _v.z), -25 * DEG, 25 * DEG), pitT = clamp(Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -14 * DEG, 14 * DEG);
    // doze: lids droop, head sinks
    lid = mx(lid, doze * 0.92); hPitchT += doze * (0.14 + 0.02 * br); hRoll += doze * 0.06; lookW *= 1 - doze; lowLid += doze * 0.3;
    stTw += doze * 0.05 * Math.sin(t * TAU / 4.8);
    if (wake > 0) { lid = lerp(lid, -0.3, wake); brow += wake; hPitchT -= 0.07 * wake; jaw += 0.5 * wake; }
    // idle moustache twitch
    const tw = Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1.3); stTw += (tw > 0.72 ? Math.sin(t * 22) * 0.06 : 0) * (1 - doze);
    // reaction acting
    let pat = 0;
    if (R) {
      const surprised = win(rt, T.notice, T.notice + 0.18, T.shrugEnd, T.grab);
      lid = lerp(lid, -0.32, surprised); brow += surprised * (0.75 + 0.25 * Math.sin(rt * 9));
      jaw += win(rt, T.notice, T.notice + 0.2, T.look, T.shrug) * 0.8;
      // head jerk when he notices
      hPitchT -= 0.09 * win(rt, T.notice, T.notice + 0.12, T.notice + 0.3, T.up + 0.3);
      // pats: three, both hands
      for (const tp of [1.5, 1.8, 2.1]) pat += Math.exp(-((rt - tp) * (rt - tp)) / 0.0032);
      const lift = win(rt, T.up + 0.3, T.up + 0.42, T.patEnd - 0.2, T.patEnd) * (1 - mn(pat, 1));
      poseLift = lift * 0.055;
      squash = mn(pat, 1) * 0.035;
      // eyes roll up towards his own forehead while patting
      const upLook = win(rt, T.up, T.up + 0.3, T.patEnd - 0.2, T.patEnd + 0.1);
      // look left, right, up at the ceiling
      const lk = win(rt, T.look, T.look + 0.22, T.look + 0.42, T.look + 0.62), rk = win(rt, T.look + 0.5, T.look + 0.72, T.look + 0.92, T.look + 1.1), ck = win(rt, T.look + 1.0, T.look + 1.2, T.shrug - 0.1, T.shrug + 0.15);
      const searching = win(rt, T.up, T.up + 0.2, T.shrug, T.shrug + 0.2);
      lookW *= 1 - mx(searching, win(rt, T.shrugEnd - 0.1, T.grab - 0.2, T.seat, T.end - 0.2));
      hYawT += (lk - rk) * 0.62; eYawT += (lk - rk) * 0.42;
      hPitchT += -ck * 0.42 - upLook * 0.05; ePitchT += -ck * 0.3 - upLook * 0.2;
      // shrug
      const sh = win(rt, T.shrug, T.shrug + 0.28, T.shrugEnd - 0.2, T.shrugEnd + 0.15);
      shrug += sh + 0.5 * win(rt, T.up, T.up + 0.3, T.patEnd - 0.1, T.patEnd + 0.2) + 0.75 * win(rt, T.front, T.above, T.seat, T.end - 0.2);
      hRoll += sh * 0.16; browIn += sh; brow += sh * 0.3; lowLid += sh * 0.25;
      // fetch the spare: lean to the stand, look at it
      const fetch = win(rt, T.shrugEnd - 0.05, T.grab - 0.08, T.grab + 0.12, T.front + 0.1);
      const topY = stack.length ? stack[stack.length - 1].position.y : STAND[1];
      lean += fetch * clamp(0.2 + (DAIS_H + 0.5 - topY) * 0.45, 0.18, 0.3); twist += fetch * 0.22; hYawT += fetch * 0.75; hPitchT += fetch * 0.22; eYawT += fetch * 0.3; ePitchT += fetch * 0.2;
      // bow a little to put it on, then sit up proudly
      const bw = win(rt, T.front + 0.1, T.above, T.seat + 0.02, T.seat + 0.4);
      hPitchT += bw * 0.2; ePitchT -= bw * 0.4; bow += bw * 0.05;
      const proud = win(rt, T.seat + 0.1, T.seat + 0.35, T.end - 0.25, T.end + 0.3);
      hPitchT -= proud * 0.06; lowLid += proud * 0.75; lid += proud * 0.12; brow += proud * 0.35; stTw += proud * 0.05 * Math.sin(rt * 14);
    } else poseLift = 0;

    // ---------- head / eyes smoothing ----------
    const ks = 1 - Math.exp(-dt * (R || state === 'startle' ? 13 : 2.2)), ke = 1 - Math.exp(-dt * (R ? 18 : 7));
    headYaw += (yawT * 0.65 * lookW + hYawT - headYaw) * ks;
    headPitch += (-pitT * 0.5 * lookW + hPitchT - headPitch) * ks;
    eyeYaw += (clamp(yawT * 0.35 * lookW + eYawT, -0.55, 0.55) - eyeYaw) * ke; eyePitch += (clamp(-pitT * 0.5 * lookW + ePitchT, -0.5, 0.4) - eyePitch) * ke;
    // blink
    blinkIn -= dt; if (blinkIn <= 0) { blinkT = 0; blinkIn = 2.2 + Math.random() * 3.2; }
    blinkT += dt; const blink = blinkT < 0.17 ? Math.sin(blinkT / 0.17 * PI) : 0;
    lid = mx(lid, blink * (lid < 0 ? 0.6 : 1));

    // ---------- spine / chest ----------
    B.spine.rotation.set(bow + 0.012 * br * doze, twist, -lean);
    B.spine.scale.set(1 + 0.008 * br, 1, 1 + 0.014 * br);
    B.chest.scale.set(1 + 0.012 * br, 1 + 0.006 * br, 1 + 0.02 * br);
    B.chest.position.copy(B.chest.userData.rest); B.chest.position.y += 0.003 * br;
    for (const s of [1, -1]) { const c = s > 0 ? B.clavL : B.clavR; c.position.copy(c.userData.rest); c.position.y += shrug * 0.06 + 0.002 * br; }
    // ---------- head ----------
    B.neck.rotation.set(headPitch * 0.4, headYaw * 0.4, 0);
    B.head.rotation.set(headPitch * 0.6 + nod, headYaw * 0.6, -hRoll, 'YXZ');
    B.head.position.copy(B.head.userData.rest); B.head.position.y += 0.0015 * br - squash * 0.6 - doze * 0.012;
    B.head.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
    // lids: upper closes with +X rotation (45 deg = shut); lower lid rises with -X rotation
    const lidA = (lid >= 0 ? lid * 47 : lid * 30) * DEG;
    B.lidL.rotation.x = lidA + eyePitch * 0.5; B.lidR.rotation.x = lidA + eyePitch * 0.5;
    B.lowL.rotation.x = -(lowLid * 16 + (lid > 0 ? lid * 6 : 0)) * DEG + eyePitch * 0.3; B.lowR.rotation.x = B.lowL.rotation.x;
    B.eyeL.rotation.set(eyePitch, eyeYaw, 0, 'YXZ'); B.eyeR.rotation.set(eyePitch, eyeYaw, 0, 'YXZ');
    for (const s of [1, -1]) {
      const b = s > 0 ? B.browL : B.browR; b.position.copy(b.userData.rest); b.position.y += brow * 0.02 - doze * 0.004;
      b.rotation.z = -s * (browIn * 0.3 + brow * 0.06);
      const m = s > 0 ? B.stL : B.stR; m.rotation.set(0, 0, s * (stTw + jaw * 0.1 + 0.02 * br));
    }
    B.beard.position.copy(B.beard.userData.rest); B.beard.position.y -= jaw * 0.012; B.beard.rotation.x = jaw * 0.07 + 0.01 * br;
    // feet: a tiny contented wiggle
    B.footL.rotation.x = 0.05 * Math.sin(t * TAU / 2.4) * (1 - doze); B.footR.rotation.x = 0.05 * Math.sin(t * TAU / 2.4 + 1.9) * (1 - doze);

    // ---------- carried crown path (needs the head pose) ----------
    B.root.updateWorldMatrix(false, true);
    anchor.updateWorldMatrix(true, false);
    _m.multiplyMatrices(groupInv, anchor.matrixWorld); _m.decompose(anchorL, anchorQ, _s);
    if (R && !carried && rt >= T.grab && stack.length && !hasCrown) { carried = stack.pop(); crownKind = carried.userData.kind; carried.userData.from = carried.position.clone(); carried.userData.fromQ = carried.quaternion.clone(); }
    if (!carried && stack.length) crownPos.copy(stack[stack.length - 1].position);
    if (carried) {
      const from = carried.userData.from;
      if (rt < T.front) { const k = sstep(T.grab, T.front, rt); crownPos.set(0.14, DAIS_H + 1.2, 0.36); crownPos.lerpVectors(from, crownPos, k); crownPos.y += 0.1 * Math.sin(k * PI); }
      else if (rt < T.above) { const k = sstep(T.front, T.above, rt); _v.set(0.14, DAIS_H + 1.2, 0.36); _v2.copy(anchorL); _v2.y += 0.085; crownPos.lerpVectors(_v, _v2, k); crownPos.z += 0.1 * Math.sin(k * PI); }
      else { const k = sstep(T.above, T.seat, rt); _v2.copy(anchorL); _v2.y += 0.085; crownPos.lerpVectors(_v2, anchorL, k); }
      carried.position.copy(crownPos);
      _q.identity(); const kq = sstep(T.grab, T.grab + 0.3, rt);
      carried.quaternion.copy(carried.userData.fromQ).slerp(_q, kq);
      _q2.setFromAxisAngle(_v.set(0, 0, 1), -0.2 * win(rt, T.grab, T.front, T.front, T.above)); carried.quaternion.multiply(_q2);
      carried.quaternion.slerp(anchorQ, sstep(T.above - 0.1, T.seat, rt));
      if (rt >= T.seat) seatCrown();
    }
    // spare stack pop-in after a refill
    for (const h of stack) if (h.userData.pop < 1) { h.userData.pop = mn(1, h.userData.pop + dt * 1.8); const k = mx(h.userData.pop, 0); h.scale.setScalar(k <= 0 ? 0.0001 : 1 + 0.25 * Math.sin(k * PI) * (1 - k) - (1 - k) * (1 - k)); }
    // seated crown: settle bounce
    if (crown && hasCrown) { seatT += dt; const k = mn(seatT / 0.45, 1); const bnc = Math.sin(k * PI * 2.5) * (1 - k) * 0.07; crown.scale.set(1 + bnc * 0.5, 1 - bnc, 1 + bnc * 0.5); }

    // ---------- arms ----------
    let fingTap = 0;
    if (R) { evalTrack(poseL, trackL, rt); evalTrack(poseR, trackR, rt); poseL.p.y += poseLift; poseR.p.y += poseLift * 0.9 + 0.012 * mn(pat, 1); }
    else {
      lerpPose(poseL, POSE.rest, POSE.rest, 0); lerpPose(poseR, POSE_R.rest, POSE_R.rest, 0);
      // drumming fingers on the arm rest
      tapIn -= dt; if (tapIn <= 0 && state === 'idle') { tapT = 0; tapIn = 3.5 + Math.random() * 4; }
      tapT += dt; if (tapT < 1.2) fingTap = mx(0, Math.sin(tapT * TAU * 2.5)) * (1 - tapT / 1.2);
      poseL.curl = 0.12 - 0.4 * fingTap; poseR.curl = 0.12 + 0.05 * br;
      if (wake > 0) { poseL.p.y += 0.05 * wake; poseR.p.y += 0.05 * wake; poseL.curl -= 0.3 * wake; poseR.curl -= 0.3 * wake; }
    }
    solveArm(1, poseL); solveArm(-1, poseR);
    group.updateMatrixWorld(true);
  }
  let poseLift = 0;

  function steal() {
    if (!hasCrown || !crown) return null;
    const c = crown;
    c.scale.setScalar(1);
    group.updateMatrixWorld(true);
    engine.scene.attach(c);
    crown = null; hasCrown = false;
    api._dozeAtSteal = state === 'doze' ? sstep(0, 2.2, dozeT) : 0;
    state = 'react'; phase = 'unaware'; rt = 0;
    crownKind = stack.length ? stack[stack.length - 1].userData.kind : crownKind;
    return c;
  }
  function getCrownWorld(out) {
    if (crown && hasCrown) { crown.updateWorldMatrix(true, false); const c = crown.userData.center; return out.set(c[0], c[1], c[2]).applyMatrix4(crown.matrixWorld); }
    anchor.updateWorldMatrix(true, false); return out.set(0, 0.15, 0).applyMatrix4(anchor.matrixWorld);
  }
  function getHeadTopWorld(out) { anchor.updateWorldMatrix(true, false); return out.setFromMatrixPosition(anchor.matrixWorld); }

  Object.assign(api, {
    group, update, steal, getCrownWorld, getHeadTopWorld, lookTarget, onCrowned: null,
    spare: { stack, standTop: new V3(STAND[0], STAND[1], STAND[2]), get count() { return stack.length; }, get nextKinds() { return stack.map((h) => h.userData.kind).reverse(); } },
    bones: B, anchor, body, setMesh,
    tris: { king: bodyGB.tris, set: setGB.tris },
    duration: T.end,
    /** debug: force the doze */
    _doze() { if (state === 'idle') dozeIn = 0; },
    _dozeAtSteal: 0,
  });
  Object.defineProperties(api, {
    hasCrown: { get: () => hasCrown, enumerable: true }, crown: { get: () => (hasCrown ? crown : null), enumerable: true },
    crownKind: { get: () => crownKind, enumerable: true }, state: { get: () => state, enumerable: true }, phase: { get: () => phase, enumerable: true },
  });
  update(1 / 60, 0);
  return api;
}
export const _dbg = { robeSDF, collarSDF, headSDF, beardSDF, aoOf, sculpt, handSDF, bootSDF, hairSDF, stacheSDF, browSDF };
