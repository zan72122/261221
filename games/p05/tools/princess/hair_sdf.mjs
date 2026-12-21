// Hair sculpt: a scalp cap that thins out to nothing at the hairline, plus swept "locks"
// (flattened, grooved ribbons of volume following splines).  Body space, millimetres.
import { clamp, mix, sstep, smin, catmull, hash1, curve1 } from './sdf.mjs';
import * as S from './skin_sdf.mjs';

const HEAD = S.HEAD;
export const HC = [HEAD[0], HEAD[1] + 10, HEAD[2] - 8];   // centre used for az/el coordinates on the head
const DEG = Math.PI / 180;

let READY = false;
const LOCKS = [];           // { id, group, n, P:Float64Array(n*3), T, N, B, w, h, rand, ridges, phase }
const SEGS = [];            // flat list of [lockIndex, segIndex]
let GRID = null;
const CELL = 30, MARGIN = 24;

function headSkin(x, y, z) { return S.headSDF(x - HEAD[0], y - HEAD[1], z - HEAD[2], true); }
function dirAE(az, el) { const a = az * DEG, e = el * DEG; return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; }
// point on the head surface along (az, el), pushed out by `off`
export function onHead(az, el, off) {
  const d = dirAE(az, el);
  let r = 170;
  for (let i = 0; i < 120; i++) { const v = headSkin(HC[0] + d[0] * r, HC[1] + d[1] * r, HC[2] + d[2] * r); if (v < 0.02) break; r -= Math.max(v * 0.7, 0.02); }
  r += off;
  return [HC[0] + d[0] * r, HC[1] + d[1] * r, HC[2] + d[2] * r];
}

// outward direction hint for the lock frames
function outward(p) {
  const hx = p[0] - HC[0], hy = p[1] - HC[1], hz = p[2] - HC[2];
  const hl = Math.hypot(hx, hy, hz) || 1;
  const bx = p[0], bz = p[2] - 25; const bl = Math.hypot(bx, bz) || 1;
  const k = sstep(HEAD[1] - 95, HEAD[1] - 50, p[1]);
  const o = [mix(bx / bl, hx / hl, k), mix(0, hy / hl, k), mix(bz / bl, hz / hl, k)];
  const l = Math.hypot(o[0], o[1], o[2]) || 1; return [o[0] / l, o[1] / l, o[2] / l];
}

// front locks: flat side faces forward (and a little sideways) once they leave the head
function outFront(p) {
  const o = outward(p); const k = sstep(HEAD[1] - 40, HEAD[1] - 95, p[1]);
  const sx = Math.sign(p[0]) * 0.42; const f = [sx, 0.05, 0.9];
  const r = [mix(o[0], f[0], k), mix(o[1], f[1], k), mix(o[2], f[2], k)]; const l = Math.hypot(r[0], r[1], r[2]) || 1;
  return [r[0] / l, r[1] / l, r[2] / l];
}
function addLock(ctrl, group, opt = {}) {
  // ctrl: [[x,y,z,w,h], ...]
  let len = 0; for (let i = 1; i < ctrl.length; i++) len += Math.hypot(ctrl[i][0] - ctrl[i - 1][0], ctrl[i][1] - ctrl[i - 1][1], ctrl[i][2] - ctrl[i - 1][2]);
  const per = Math.max(2, Math.round((len / (ctrl.length - 1)) / (opt.step || 8)));
  const pts = catmull(ctrl, per);
  const n = pts.length;
  const L = { id: LOCKS.length, group, n, P: new Float64Array(n * 3), T: new Float64Array(n * 3), N: new Float64Array(n * 3), B: new Float64Array(n * 3), w: new Float64Array(n), h: new Float64Array(n), s: new Float64Array(n),
    rand: hash1(LOCKS.length * 7.31 + 1.7), ridges: opt.ridges ?? 3, phase: hash1(LOCKS.length * 3.17 + 0.3) * 6.28, groove: opt.groove ?? 0.5, len: 0 };
  for (let i = 0; i < n; i++) { L.P[i * 3] = pts[i][0]; L.P[i * 3 + 1] = pts[i][1]; L.P[i * 3 + 2] = pts[i][2]; L.w[i] = Math.max(pts[i][3], 0.6); L.h[i] = Math.max(pts[i][4], 0.5); }
  for (let i = 0; i < n; i++) {
    const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1);
    let tx = L.P[b * 3] - L.P[a * 3], ty = L.P[b * 3 + 1] - L.P[a * 3 + 1], tz = L.P[b * 3 + 2] - L.P[a * 3 + 2];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const o = opt.out ? opt.out([L.P[i * 3], L.P[i * 3 + 1], L.P[i * 3 + 2]]) : outward([L.P[i * 3], L.P[i * 3 + 1], L.P[i * 3 + 2]]);
    const dt = o[0] * tx + o[1] * ty + o[2] * tz;
    let nx = o[0] - tx * dt, ny = o[1] - ty * dt, nz = o[2] - tz * dt;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    L.T.set([tx, ty, tz], i * 3); L.N.set([nx, ny, nz], i * 3);
    L.B.set([ty * nz - tz * ny, tz * nx - tx * nz, tx * ny - ty * nx], i * 3);
    if (i > 0) L.s[i] = L.s[i - 1] + Math.hypot(L.P[i * 3] - L.P[i * 3 - 3], L.P[i * 3 + 1] - L.P[i * 3 - 2], L.P[i * 3 + 2] - L.P[i * 3 - 1]);
  }
  L.len = L.s[n - 1];
  LOCKS.push(L);
  return L;
}

// ------------------------------------------------------------------ the hairstyle
const zBack = curve1([[560, -232], [640, -212], [720, -186], [820, -150], [920, -113], [1000, -88], [1100, -93], [1250, -102], [1330, -100], [1380, -98], [1430, -98]]);
const wrapAmp = curve1([[560, 30], [1250, 30], [1300, 50], [1390, 84], [1460, 84]]);
const xSpread = curve1([[560, 110], [640, 138], [720, 156], [850, 160], [1000, 145], [1150, 126], [1250, 108], [1320, 99], [1380, 94], [1430, 92]]);

function build() {
  // ---- bangs and side sweeps
  const HL = (list, ws, hs) => list.map((p, i) => { const q = onHead(p[0], p[1], p[2]); return [q[0], q[1], q[2], ws[i], hs[i]]; });
  const HY = HEAD[1];
  // main swoop from the part across the forehead to her right temple, in front of the ear, then down over the
  // collarbone to the chest (group 3: lower part follows the right front chain)
  addLock([...HL([[21, 63, 3], [7, 45, 11], [-11, 30, 15], [-31, 18, 16], [-51, 7, 15], [-69, -7, 13.5], [-82, -23, 12], [-88, -40, 11]],
    [10, 19, 23, 23, 21, 18, 16, 16], [4.5, 7, 8, 8, 7.5, 7, 6.6, 6.6]),
    [-80, HY - 98, 18, 11, 5.5], [-78, HY - 135, 30, 10.5, 5.2], [-83, HY - 175, 47, 9.5, 4.8], [-86, HY - 215, 60, 8, 4.2], [-80, HY - 250, 68, 5.5, 3.2], [-72, HY - 278, 71, 2, 1.2]], 3, { ridges: 3, groove: 0.5, out: outFront });
  addLock(HL([[18, 77, 4], [-7, 59, 12], [-29, 44, 15], [-54, 28, 15.5], [-77, 10, 15], [-95, -9, 13.5], [-106, -28, 11], [-116, -44, 8]],
    [11, 21, 25, 24, 21, 17, 11, 4], [5, 7.5, 8.5, 8.5, 8, 7, 5, 2.5]), 0, { ridges: 3 });
  // her left side: shorter sweep down the temple, then the left face-framing lock (group 2)
  addLock([...HL([[27, 62, 3], [38, 43, 11], [51, 24, 14], [66, 8, 14], [79, -8, 12.5], [87, -24, 12], [90, -40, 11]],
    [9, 17, 21, 20, 18, 16, 16], [4.2, 6.5, 7.6, 7.6, 7, 6.6, 6.6]),
    [81, HY - 98, 18, 11, 5.5], [79, HY - 134, 31, 10.5, 5.2], [83, HY - 172, 47, 9.5, 4.8], [86, HY - 210, 59, 8, 4.2], [81, HY - 244, 67, 5.5, 3.2], [73, HY - 270, 70, 2, 1.2]], 2, { ridges: 3, groove: 0.5, out: outFront });
  addLock(HL([[30, 76, 4], [51, 59, 12], [71, 38, 15], [89, 15, 15], [100, -8, 13.5], [108, -28, 11], [117, -44, 8]],
    [10, 20, 24, 22, 18, 11, 4], [4.8, 7.2, 8.4, 8.2, 7, 5, 2.5]), 0, { ridges: 3 });

  // separate thinner strands beside the face-framing locks
  for (const sx of [-1, 1]) {
    const grp = sx < 0 ? 3 : 2; const k = sx < 0 ? 1 : 0.96;
    const b0 = onHead(sx * 96, -28, 9), b1 = onHead(sx * 93, -42, 10);
    addLock([[b0[0], b0[1], b0[2], 7, 4.5], [b1[0], b1[1], b1[2], 9, 5], [sx * 90, HY - 100 * k, 4, 10, 5], [sx * 92, HY - 140 * k, 14, 10, 5], [sx * 97, HY - 185 * k, 30, 9.5, 4.6], [sx * 101, HY - 230 * k, 44, 8, 4], [sx * 98, HY - 270 * k, 54, 5, 3], [sx * 92, HY - 300 * k, 58, 2, 1.2]], grp, { ridges: 3, groove: 0.5, out: outFront });
    const c0 = onHead(sx * 80, -30, 12);
    addLock([[c0[0], c0[1], c0[2], 5, 3.4], [sx * 75, HY - 96 * k, 25, 6, 3.6], [sx * 70, HY - 128 * k, 38, 5.5, 3.4], [sx * 72, HY - 160 * k, 50, 4.5, 3], [sx * 76, HY - 190 * k, 58, 3, 2.2], [sx * 74, HY - 212 * k, 62, 1.5, 1]], grp, { ridges: 2, groove: 0.4, out: outFront });
  }

  // ---- long back hair (group 1): over the back of the head, then hanging to below the hips
  const NB = 13;
  for (let layer = 0; layer < 2; layer++) {
    const cnt = layer === 0 ? NB : 7;
    for (let j = 0; j < cnt; j++) {
      const u = cnt === 1 ? 0 : -1 + 2 * (j + (layer ? 0.5 : 0)) / (cnt - 1 + (layer ? 1 : 0));
      const th = u * 84;
      const seed = j * 13.7 + layer * 91.3;
      const off = layer === 0 ? 10 : 5;
      const ctrl = [];
      const headPts = [[180 - th * 0.55, 82], [180 - th * 0.82, 58], [180 - th, 32], [180 - th, 10]];
      const wHead = layer === 0 ? [9, 17, 22, 23] : [10, 20, 28, 30];
      headPts.forEach((p, i) => { const q = onHead(p[0], p[1], off + 4 + (i > 2 ? 2 : 0)); ctrl.push([q[0], q[1], q[2], wHead[i], layer === 0 ? 6.5 : 6]); });
      const yEnd = (layer === 0 ? 640 : 655) + (layer === 0 ? 95 : 50) * hash1(seed + 4.2) - 55 * Math.abs(u);
      const yTop = HEAD[1] - 24;
      const ph = hash1(seed) * 6.28, ph2 = hash1(seed + 9.1) * 6.28;
      const steps = Math.ceil((yTop - yEnd) / 62);
      for (let s = 1; s <= steps; s++) {
        const y = yTop - (yTop - yEnd) * (s / steps);
        const depth = (yTop - y);
        const aw = Math.min(depth / 500, 1) * (layer === 0 ? 11 : 6);
        const wave = Math.sin(depth / 215 * 6.283 + ph);
        const uh = Math.sin(th * DEG) / Math.sin(84 * DEG);
        const x = xSpread(y) * mix(u, uh, sstep(1250, 1415, y)) + aw * wave + 3 * Math.sin(depth / 90 + ph2);
        const z = zBack(y) + wrapAmp(y) * u * u + (layer === 0 ? 0 : 7) + 5 * Math.cos(depth / 215 * 6.283 + ph);
        const tipK = sstep(0, layer === 0 ? 190 : 90, y - yEnd);       // 0 at the tip
        const w = (layer === 0 ? 26 : 42) * (0.22 + 0.78 * Math.pow(tipK, 0.7)) * (0.9 + 0.2 * hash1(seed + s));
        const h = (layer === 0 ? 8.5 : 9.5) * (0.3 + 0.7 * tipK);
        ctrl.push([x, y, z, w, h]);
      }
      addLock(ctrl, 1, { ridges: 2, step: 16, groove: layer === 0 ? 0.7 : 0.3 });
    }
  }
}

function buildGrid() {
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const L of LOCKS) for (let i = 0; i < L.n; i++) for (let k = 0; k < 3; k++) { const r = L.w[i] + MARGIN; mn[k] = Math.min(mn[k], L.P[i * 3 + k] - r); mx[k] = Math.max(mx[k], L.P[i * 3 + k] + r); }
  const nx = Math.ceil((mx[0] - mn[0]) / CELL), ny = Math.ceil((mx[1] - mn[1]) / CELL), nz = Math.ceil((mx[2] - mn[2]) / CELL);
  const cells = new Array(nx * ny * nz);
  LOCKS.forEach((L, li) => {
    for (let i = 0; i < L.n - 1; i++) {
      const r = Math.max(L.w[i], L.w[i + 1]) + MARGIN;
      const lo = [], hi = [];
      for (let k = 0; k < 3; k++) { lo[k] = Math.floor((Math.min(L.P[i * 3 + k], L.P[i * 3 + 3 + k]) - r - mn[k]) / CELL); hi[k] = Math.floor((Math.max(L.P[i * 3 + k], L.P[i * 3 + 3 + k]) + r - mn[k]) / CELL); }
      const sid = SEGS.length / 2; SEGS.push(li, i);
      for (let c = Math.max(lo[2], 0); c <= Math.min(hi[2], nz - 1); c++) for (let b = Math.max(lo[1], 0); b <= Math.min(hi[1], ny - 1); b++) for (let a = Math.max(lo[0], 0); a <= Math.min(hi[0], nx - 1); a++) {
        const id = a + nx * (b + ny * c); (cells[id] || (cells[id] = [])).push(sid);
      }
    }
  });
  GRID = { mn, mx, nx, ny, nz, cells };
}

export function initHair() {
  if (READY) return;
  S.initProbes();
  build(); buildGrid();
  READY = true;
}
export function hairBounds() { return { min: GRID.mn.slice(), max: GRID.mx.slice() }; }
export function getLocks() { return LOCKS; }

// distance to one segment of a lock; fills `info` when requested
const _i = { a: 0, t: 0, c: 0 };
function segD(L, i, x, y, z) {
  const P = L.P, j = i + 1;
  const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2];
  const bx = P[j * 3] - ax, by = P[j * 3 + 1] - ay, bz = P[j * 3 + 2] - az;
  const px = x - ax, py = y - ay, pz = z - az;
  const l2 = bx * bx + by * by + bz * bz;
  const tr = (px * bx + py * by + pz * bz) / l2;
  const t = tr < 0 ? 0 : tr > 1 ? 1 : tr;
  const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
  const B = L.B, N = L.N;
  const Bx = B[i * 3] + (B[j * 3] - B[i * 3]) * t, By = B[i * 3 + 1] + (B[j * 3 + 1] - B[i * 3 + 1]) * t, Bz = B[i * 3 + 2] + (B[j * 3 + 2] - B[i * 3 + 2]) * t;
  const Nx = N[i * 3] + (N[j * 3] - N[i * 3]) * t, Ny = N[i * 3 + 1] + (N[j * 3 + 1] - N[i * 3 + 1]) * t, Nz = N[i * 3 + 2] + (N[j * 3 + 2] - N[i * 3 + 2]) * t;
  const a = qx * Bx + qy * By + qz * Bz, b = qx * Nx + qy * Ny + qz * Nz;
  const w = L.w[i] + (L.w[j] - L.w[i]) * t, h = L.h[i] + (L.h[j] - L.h[i]) * t;
  let d;
  if (tr < 0 || tr > 1) {
    // past the end of the segment: ellipsoidal cap in the node frame (shared by both segments at the node, so
    // bends are filled without steps)
    const e = tr < 0 ? i : j; const T = L.T;
    const c = qx * T[e * 3] + qy * T[e * 3 + 1] + qz * T[e * 3 + 2];
    const m = Math.min(w, h);
    const k0 = Math.sqrt((a * a) / (w * w) + (b * b) / (h * h) + (c * c) / (m * m));
    const k1 = Math.sqrt((a * a) / (w * w * w * w) + (b * b) / (h * h * h * h) + (c * c) / (m * m * m * m));
    d = k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -m;
  } else {
    const k0 = Math.sqrt((a * a) / (w * w) + (b * b) / (h * h));
    const k1 = Math.sqrt((a * a) / (w * w * w * w) + (b * b) / (h * h * h * h));
    d = k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(w, h);
  }
  // grooves along the lock (only on the outer face)
  if (L.groove > 0 && b > -h * 0.3) {
    const gr = 0.5 - 0.5 * Math.cos(Math.PI * L.ridges * (a / w) + L.phase);
    d += L.groove * Math.min(h / 5, 1) * gr * gr;
  }
  _i.a = a; _i.t = t; _i.c = b;
  return d;
}

function capD(x, y, z) {
  const hx = x - HEAD[0], hy = y - HEAD[1], hz = z - HEAD[2];
  if (hy < -80 || hy > 135) return 1e3;
  const dh = S.headSDF(hx, hy, hz, true);
  if (dh > 40) return 1e3;
  // hairline: positive inside the hair region
  const f2 = 1 - Math.sqrt((hx * hx) / (66 * 66) + ((hy + 22) * (hy + 22)) / (75 * 75));  // >0 inside the face ellipse (front view)
  const zc = mix(16, 2, sstep(0, -45, hy));
  // a little irregularity so the hairline is not a ruler-drawn ellipse
  const wob = 1.2 * Math.sin(Math.atan2(hx, hy + 22) * 9.0 + 0.7) + 0.6 * Math.sin(Math.atan2(hx, hy + 22) * 23.0);
  let hl = Math.max(-f2 * 62 + wob, zc - hz);
  // nape / behind the ear lower limit
  const nape = mix(-56, -34, sstep(-70, -10, hz));
  hl = Math.min(hl, (hy - nape) * 0.9);
  if (hl < -9) return 1e3;
  const crown = sstep(30, 95, hy) * sstep(60, -40, hz);
  // the cap dives under the skin at the hairline, so the visible edge is a clean intersection
  const t = (8.0 + 4.5 * crown) * sstep(0, 19, hl) + clamp(hl, -9, 4) * 0.55;
  return dh - t;
}

export function hairSDF(x, y, z, mask = 15) {
  let d = 1e3;
  const g = GRID;
  if (x >= g.mn[0] && x < g.mx[0] && y >= g.mn[1] && y < g.mx[1] && z >= g.mn[2] && z < g.mx[2]) {
    const cell = g.cells[Math.floor((x - g.mn[0]) / CELL) + g.nx * (Math.floor((y - g.mn[1]) / CELL) + g.ny * Math.floor((z - g.mn[2]) / CELL))];
    if (cell) {
      let cur = -1, dl = 1e3;
      for (let n = 0; n < cell.length; n++) {
        const li = SEGS[cell[n] * 2], si = SEGS[cell[n] * 2 + 1];
        if (!((mask >> LOCKS[li].group) & 1)) continue;
        if (li !== cur) { if (cur >= 0) d = smin(d, dl, 4.5); cur = li; dl = 1e3; }
        const v = segD(LOCKS[li], si, x, y, z);
        if (v < dl) dl = v;
      }
      if (cur >= 0) d = smin(d, dl, 4.5);
    }
  }
  if ((mask & 1) && y > HEAD[1] - 85) { const c = capD(x, y, z); if (c < 900) d = smin(d, c, 5); }
  return d;
}
export const hairCoverSDF = (x, y, z) => { if (!READY) initHair(); return hairSDF(x, y, z); };

// nearest lock info for attributes: { lock, group, t (0..1 along), across (mm), T:[x,y,z], rand }
export function hairInfo(x, y, z, mask = 15) {
  const g = GRID; let best = 1e9, out = null;
  if (x >= g.mn[0] && x < g.mx[0] && y >= g.mn[1] && y < g.mx[1] && z >= g.mn[2] && z < g.mx[2]) {
    const cell = g.cells[Math.floor((x - g.mn[0]) / CELL) + g.nx * (Math.floor((y - g.mn[1]) / CELL) + g.ny * Math.floor((z - g.mn[2]) / CELL))];
    if (cell) for (let n = 0; n < cell.length; n++) {
      const li = SEGS[cell[n] * 2], si = SEGS[cell[n] * 2 + 1]; const L = LOCKS[li];
      if (!((mask >> L.group) & 1)) continue;
      const v = segD(L, si, x, y, z);
      if (v < best) {
        best = v; const t = _i.t, j = si + 1;
        const T = [L.T[si * 3] + (L.T[j * 3] - L.T[si * 3]) * t, L.T[si * 3 + 1] + (L.T[j * 3 + 1] - L.T[si * 3 + 1]) * t, L.T[si * 3 + 2] + (L.T[j * 3 + 2] - L.T[si * 3 + 2]) * t];
        out = { lock: li, group: L.group, t: (L.s[si] + (L.s[j] - L.s[si]) * t) / L.len, across: _i.a, T, rand: L.rand, d: v, len: L.len };
      }
    }
  }
  return out;
}
