// node tools/bake_head.mjs [--q=1.0]   -> assets/head.bin
// Radial ray-cast remesh of the implicit head into a fixed, face-dense grid (rows x cols).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headDist, Zf } from './head_shape.mjs';
import { clamp, sstep, g2, spline, writeBin } from './lib/util.mjs';
import { surfaceNets } from './lib/mesher.mjs';
import { earDist, EAR_BOUNDS } from './ear_shape.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const Q = +arg('q', 1);
const DEG = Math.PI / 180;

// ---- row schedule: {oy, oz, phi} ----
const C0 = [0, -8, 0], C1 = [0, -196, -30];
const PHI_MAX = 118, PHI_END = 97;
function buildRows() {
  // segments: [kind, from, to, spacing]  kind A: phi degrees at C0 ; kind B: slide parameter in mm of origin y
  const segs = [
    ['A', 0, 34, 2.2], ['A', 34, 52, 0.9], ['A', 52, PHI_MAX, 0.33],
    ['B', C0[1], -62, 0.52], ['B', -62, -100, 0.8], ['B', -100, C1[1], 2.3],
  ];
  const rows = [];
  for (const [kind, a, b, sp0] of segs) {
    const sp = sp0 / Q; const n = Math.max(2, Math.round(Math.abs(b - a) / sp));
    for (let i = 0; i < n; i++) {
      const v = a + (b - a) * (i / n);
      if (kind === 'A') rows.push({ o: C0, phi: v * DEG });
      else { const t = (v - C0[1]) / (C1[1] - C0[1]); rows.push({ o: [0, v, C0[2] + (C1[2] - C0[2]) * t], phi: (PHI_MAX + (PHI_END - PHI_MAX) * Math.pow(t, 0.8)) * DEG }); }
    }
  }
  rows.push({ o: C1, phi: PHI_END * DEG });
  return rows;
}
// ---- column schedule: theta (0 = front, + towards +x), symmetric ----
function buildCols() {
  const dens = (deg) => { const a = Math.abs(deg); return a < 44 ? 1 / 0.31 : a < 84 ? 1 / (0.31 + (a - 44) / 40 * 1.5) : a < 120 ? 1 / (1.81 + (a - 84) / 36 * 0.9) : 1 / 2.7; };
  // integrate density from 0..180
  const cum = [0]; const N = 3600;
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + dens((i - 0.5) * 180 / N) * (180 / N));
  const half = Math.round(cum[N] * Q);
  const th = [];
  for (let k = 0; k <= half; k++) {
    const target = cum[N] * k / half; let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= target) lo = m; else hi = m; }
    const f = (target - cum[lo]) / Math.max(cum[hi] - cum[lo], 1e-9);
    th.push((lo + f) * 180 / N);
  }
  // full ring: -180 .. 180 (seam duplicated at the back)
  const cols = [];
  for (let k = half; k >= 1; k--) cols.push(-th[k]);
  for (let k = 0; k <= half; k++) cols.push(th[k]);
  return cols.map((d) => d * DEG);
}

const rows = buildRows(), cols = buildCols();
const NV = rows.length, NU = cols.length;
console.log(`grid ${NU} x ${NV} = ${NU * NV} verts (q=${Q})`);
const pos = new Float32Array(NU * NV * 3);
const t0 = Date.now();
for (let i = 0; i < NV; i++) {
  const { o, phi } = rows[i]; const sp = Math.sin(phi), cp = Math.cos(phi);
  for (let j = 0; j < NU; j++) {
    const th = cols[j]; const dx = sp * Math.sin(th), dy = cp, dz = sp * Math.cos(th);
    let lo = 4, hi = 175;
    if (headDist(o[0] + dx * hi, o[1] + dy * hi, o[2] + dz * hi) < 0) lo = hi;
    else {
      // coarse march from outside to find the outermost crossing, then bisect
      let r = hi; const step = 3.0;
      while (r > lo && headDist(o[0] + dx * (r - step), o[1] + dy * (r - step), o[2] + dz * (r - step)) > 0) r -= step;
      hi = r; lo = Math.max(lo, r - step);
      for (let k = 0; k < 16; k++) { const m = 0.5 * (lo + hi); if (headDist(o[0] + dx * m, o[1] + dy * m, o[2] + dz * m) < 0) lo = m; else hi = m; }
    }
    const r = 0.5 * (lo + hi); const a = (i * NU + j) * 3;
    pos[a] = o[0] + dx * r; pos[a + 1] = o[1] + dy * r; pos[a + 2] = o[2] + dz * r;
  }
}
// seam: force last column = first column
for (let i = 0; i < NV; i++) for (let c = 0; c < 3; c++) pos[(i * NU + NU - 1) * 3 + c] = pos[(i * NU) * 3 + c];
console.log('raycast', ((Date.now() - t0) / 1000).toFixed(1), 's');

// ---- normals from the grid ----
const nrm = new Float32Array(NU * NV * 3);
const P3 = (i, j, c) => pos[(i * NU + j) * 3 + c];
for (let i = 0; i < NV; i++) for (let j = 0; j < NU; j++) {
  const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, NV - 1);
  let j0 = j - 1, j1 = j + 1; if (j0 < 0) j0 = NU - 2; if (j1 > NU - 1) j1 = 1;
  const ux = P3(i, j1, 0) - P3(i, j0, 0), uy = P3(i, j1, 1) - P3(i, j0, 1), uz = P3(i, j1, 2) - P3(i, j0, 2);
  const vx = P3(i1, j, 0) - P3(i0, j, 0), vy = P3(i1, j, 1) - P3(i0, j, 1), vz = P3(i1, j, 2) - P3(i0, j, 2);
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  let l = Math.hypot(nx, ny, nz);
  const a = (i * NU + j) * 3;
  if (l < 1e-9) { nx = pos[a]; ny = pos[a + 1] - 10; nz = pos[a + 2]; l = Math.hypot(nx, ny, nz); }
  nx /= l; ny /= l; nz /= l;
  // orient outward (away from the row origin)
  const o = rows[i].o;
  if (nx * (pos[a] - o[0]) + ny * (pos[a + 1] - o[1]) + nz * (pos[a + 2] - o[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
  nrm[a] = nx; nrm[a + 1] = ny; nrm[a + 2] = nz;
}
// top pole: straight up
for (let j = 0; j < NU; j++) { nrm[j * 3] = 0; nrm[j * 3 + 1] = 1; nrm[j * 3 + 2] = 0; }

// ---- paint: lip, blush, scalp, thickness, AO ; skin weights ----
const hairlineY = spline([[0, 71], [20, 70], [38, 64], [52, 50], [62, 30], [70, 8], [76, -14], [84, -22], [92, -8], [100, 6], [112, -6], [125, -38], [140, -60], [160, -72], [180, -76]]);
const paint = new Uint8Array(NU * NV * 4), paint2 = new Uint8Array(NU * NV * 4);
const info = {}; const lineA = new Uint8Array(NU * NV);
for (let v = 0; v < NU * NV; v++) {
  const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
  const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
  info.lip = 0; info.lid = 0; info.line = 0;
  let lip = 0, lid = 0;
  if (z > 40) { const zf = Zf(x, y, info); if (Math.abs(z - zf) < 6) { lip = info.lip; lid = info.lid; lineA[v] = Math.round(clamp(info.line, 0, 1) * 255); } }
  const ax = Math.abs(x);
  let blush = 0;
  if (z > 30) blush = 0.95 * g2(ax - 40, y + 45, 19, 13) + 0.5 * g2(ax, y + 49, 9, 8) + 0.3 * g2(ax, y + 98, 12, 8);
  // AO from the implicit field
  let occ = 0; const hs = [1.5, 4, 9, 18]; const ws = [0.35, 0.3, 0.2, 0.15];
  for (let k = 0; k < 4; k++) { const h = hs[k]; const d = headDist(x + nx * h, y + ny * h, z + nz * h); occ += ws[k] * clamp((h - d) / h, 0, 1); }
  const ao = clamp(1 - occ * 1.25, 0, 1);
  // scalp
  const th = Math.abs(Math.atan2(x, z)) / DEG;
  const scalp = sstep(-3, 3, y - hairlineY(th));
  // thin, light-transmitting parts
  let thick = 0;
  if (z > 60) thick = 0.8 * g2(ax, y + 50, 12, 9) + 0.5 * lid;
  paint[v * 4] = Math.round(clamp(lip, 0, 1) * 255);
  paint[v * 4 + 1] = Math.round(clamp(blush, 0, 1) * 255);
  paint[v * 4 + 2] = Math.round(scalp * 255);
  paint[v * 4 + 3] = Math.round(clamp(thick, 0, 1) * 255);
  const wHead = sstep(-128, -84, y + 0.55 * Math.max(z - 5, 0));
  const wChest = 1 - sstep(-196, -150, y);
  const wNeck = clamp(1 - wHead - wChest, 0, 1);
  paint2[v * 4] = Math.round(ao * 255);
  paint2[v * 4 + 1] = Math.round(wHead * 255);
  paint2[v * 4 + 2] = Math.round(wNeck * 255);
  paint2[v * 4 + 3] = Math.round(clamp(lid, 0, 1) * 255);
}
console.log('paint', ((Date.now() - t0) / 1000).toFixed(1), 's');

// ---- quantise & write (metres) ----
const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
for (let v = 0; v < NU * NV; v++) for (let c = 0; c < 3; c++) { const q = pos[v * 3 + c]; if (q < mn[c]) mn[c] = q; if (q > mx[c]) mx[c] = q; }
const qp = new Uint16Array(NU * NV * 3), qn = new Int8Array(NU * NV * 3);
for (let v = 0; v < NU * NV; v++) for (let c = 0; c < 3; c++) {
  qp[v * 3 + c] = Math.round((pos[v * 3 + c] - mn[c]) / (mx[c] - mn[c]) * 65535);
  qn[v * 3 + c] = Math.round(clamp(nrm[v * 3 + c], -1, 1) * 127);
}
const out = path.join(here, '..', 'assets', arg('out', 'head.bin'));
// ---- ear (one side, head space metres) ----
const ear = surfaceNets((x, y, z) => Math.max(earDist(x, y, z), -headDist(x, y, z) - 2.0), EAR_BOUNDS.min, EAR_BOUNDS.max, 0.55 / Math.min(Q, 1));
console.log('ear', ear.stats);
const earPos = new Float32Array(ear.pos.length); for (let i = 0; i < earPos.length; i++) earPos[i] = ear.pos[i] / 1000;
const earNrm = new Int8Array(ear.nrm.length); for (let i = 0; i < earNrm.length; i++) earNrm[i] = Math.round(clamp(ear.nrm[i], -1, 1) * 127);
const earAO = new Uint8Array(ear.pos.length / 3);
for (let v = 0; v < earAO.length; v++) {
  const x = ear.pos[v * 3], y = ear.pos[v * 3 + 1], z = ear.pos[v * 3 + 2], nx = ear.nrm[v * 3], ny = ear.nrm[v * 3 + 1], nz = ear.nrm[v * 3 + 2];
  let occ = 0; for (const [h, w] of [[1.2, 0.4], [3, 0.35], [6, 0.25]]) { const d = Math.min(earDist(x + nx * h, y + ny * h, z + nz * h), headDist(x + nx * h, y + ny * h, z + nz * h)); occ += w * clamp((h - d) / h, 0, 1); }
  earAO[v] = Math.round(clamp(1 - occ * 1.2, 0, 1) * 255);
}
const bytes = writeBin(out, { kind: 'head', NU, NV, min: mn.map((v) => v / 1000), max: mx.map((v) => v / 1000) }, { pos: qp, nrm: qn, paint, paint2, line: lineA, earPos, earNrm, earIdx: ear.idx, earAO });
console.log('wrote', out, (bytes / 1e6).toFixed(2), 'MB', 'bbox', mn.map((v) => v.toFixed(1)), mx.map((v) => v.toFixed(1)));
