// node tools/bake_body.mjs [--cell=4.5] [--hcell=1.4]  -> assets/body.bin
// Implicit body (torso, arms, legs, pointe shoes, puff sleeves) + one articulated hand, meshed with surface nets,
// with analytic skin weights for the skeleton in js/pr/skel.js.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clamp, sstep, smin, smax, writeBin } from './lib/util.mjs';
import { surfaceNets, sdEllipsoid, sdCone, sdSphere } from './lib/mesher.mjs';
import { J, BI, ARM_DIR, FINGERS, FINGER_NAMES, handToWorld, handDirToWorld, UPPER_LEN, FORE_LEN } from '../js/pr/skel.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const CELL = +arg('cell', 6) / 1000, HCELL = +arg('hcell', 1.8);
const S = J.shoulder, E = J.elbow, W = J.wrist;

// ------------------------------------------------------------------ body field (metres)
function torsoD(x, y, z) {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, 0.925, -0.004, 0.140, 0.105, 0.096);                 // pelvis
  d = smin(d, sdEllipsoid(x, y, z, 0, 1.075, 0.002, 0.101, 0.135, 0.075), 0.05);        // waist
  d = smin(d, sdEllipsoid(x, y, z, 0, 1.225, -0.008, 0.124, 0.122, 0.087), 0.04);       // rib cage
  d = smin(d, sdEllipsoid(ax, y, z, 0.050, 1.240, 0.056, 0.045, 0.040, 0.034), 0.035);  // soft bust under the bodice
  d = smin(d, sdCone(ax, y, z, 0.0, 1.298, -0.022, S[0] - 0.004, S[1] - 0.004, S[2], 0.046, 0.0405), 0.035);   // shoulder girdle
  d = smin(d, sdEllipsoid(ax, y, z, 0.062, 0.905, -0.050, 0.074, 0.078, 0.066), 0.03);  // glutes
  // collar bones: a faint ridge
  d = smin(d, sdCone(ax, y, z, 0.018, 1.318, 0.030, 0.125, 1.336, 0.010, 0.0075, 0.007), 0.022);
  let n = sdCone(x, y, z, 0, 1.262, -0.031, 0, 1.345, -0.0205, 0.0500, 0.0295);         // neck stub (crosses the head's neck tube under the choker)
  n = Math.max(n, y - 1.338);
  d = smin(d, n, 0.030);
  return d;
}
function armD(ax, y, z) {
  let d = sdCone(ax, y, z, S[0], S[1], S[2], E[0], E[1], E[2], 0.0390, 0.0300);
  d = smin(d, sdSphere(ax, y, z, S[0] + 0.010, S[1] - 0.006, S[2], 0.0445), 0.02);          // deltoid
  d = smin(d, sdCone(ax, y, z, E[0], E[1], E[2], W[0], W[1], W[2], 0.0295, 0.0200), 0.012);
  // gentle forearm belly
  const m = [E[0] + ARM_DIR[0] * 0.07, E[1] + ARM_DIR[1] * 0.07, E[2] - 0.002];
  d = smin(d, sdEllipsoid(ax, y, z, m[0], m[1], m[2], 0.034, 0.05, 0.031), 0.03);
  return d;
}
// puff sleeve: squashed ellipsoid hugging the top of the upper arm
export const SLEEVE = { c: [S[0] + ARM_DIR[0] * 0.060, S[1] + ARM_DIR[1] * 0.060 + 0.004, S[2]], r: [0.066, 0.058, 0.064] };
function sleeveD(ax, y, z) {
  // rotate into arm frame (arm dir = local "down")
  const px = ax - SLEEVE.c[0], py = y - SLEEVE.c[1], pz = z - SLEEVE.c[2];
  const u = px * ARM_DIR[0] + py * ARM_DIR[1];                 // along the arm
  const v = px * -ARM_DIR[1] + py * ARM_DIR[0];                // across
  let d = sdEllipsoid(v, u, pz, 0, 0, 0, SLEEVE.r[0], SLEEVE.r[1], SLEEVE.r[2]);
  // gathered folds
  const ang = Math.atan2(pz, v);
  d += 0.0022 * Math.sin(ang * 11) * sstep(0.058, 0.0, Math.abs(u) - 0.0);
  return d;
}
function footD(ax, y, z) {
  const x0 = J.ankle[0];
  let d = sdEllipsoid(ax, y, z, x0, 0.040, -0.050, 0.030, 0.036, 0.034);                   // heel
  d = smin(d, sdCone(ax, y, z, x0, 0.046, -0.028, x0, 0.031, 0.096, 0.034, 0.0275), 0.02);    // instep to ball
  d = smin(d, sdCone(ax, y, z, x0, 0.0285, 0.094, x0, 0.0265, 0.150, 0.0270, 0.0238), 0.01);  // toe box
  d = smax(d, z - 0.1655, 0.006);                                                              // flat platform
  d = smax(d, 0.0015 - y, 0.006);                                                              // flat sole
  return d;
}
function legD(ax, y, z) {
  const H = J.hip, K = J.knee, A = J.ankle;
  let d = sdCone(ax, y, z, H[0] + 0.004, H[1], H[2] - 0.004, K[0], K[1], K[2], 0.0745, 0.0465);
  d = smin(d, sdCone(ax, y, z, K[0], K[1], K[2], A[0], A[1], A[2], 0.0450, 0.0262), 0.02);
  d = smin(d, sdEllipsoid(ax, y, z, K[0] - 0.0005, 0.350, -0.022, 0.0395, 0.105, 0.0440), 0.03);   // calf
  d = smin(d, sdEllipsoid(ax, y, z, K[0], 0.497, 0.026, 0.031, 0.036, 0.028), 0.025);             // knee cap
  d = smin(d, footD(ax, y, z), 0.014);
  return d;
}
function bodyD(x, y, z) {
  const ax = Math.abs(x);
  let d = smin(torsoD(x, y, z), armD(ax, y, z), 0.022);
  d = smin(d, legD(ax, y, z), 0.03);
  d = smin(d, sleeveD(ax, y, z), 0.006);
  return d;
}

// ------------------------------------------------------------------ body skin weights
function bodyWeights(x, y, z) {
  const sfx = x >= 0 ? 'L' : 'R'; const ax = Math.abs(x);
  const w = {};
  const add = (name, v) => { if (v > 1e-4) w[name] = (w[name] || 0) + v; };
  const dT = torsoD(x, y, z), dA = Math.min(armD(ax, y, z), sleeveD(ax, y, z) + 0.01), dL = legD(ax, y, z);
  // --- arm share
  const sArm = (ax - S[0]) * ARM_DIR[0] + (y - S[1]) * ARM_DIR[1];     // metres along the arm from the shoulder
  let aw = clamp(0.5 + (dT - dA) / 0.045, 0, 1) * sstep(-0.045, 0.03, sArm);
  aw = Math.max(aw, sstep(0.06, 0.10, sArm) * (ax > 0.17 ? 1 : 0));
  // --- leg share
  let lw = clamp(0.5 + (dT - dL) / 0.05, 0, 1) * sstep(0.0, 0.022, ax);
  lw = Math.max(lw * sstep(0.99, 0.90, y), sstep(0.845, 0.80, y));
  if (y > 1.02) lw = 0;
  aw *= (1 - lw);
  const tw = Math.max(0, 1 - aw - lw);
  // torso chain
  if (tw > 0) {
    const hip = 1 - sstep(0.975, 1.085, y), ch = sstep(1.125, 1.26, y), sp = Math.max(0, 1 - hip - ch);
    const nk = sstep(1.292, 1.336, y) * (1 - sstep(0.040, 0.075, ax));
    const cl = sstep(0.055, 0.135, ax) * sstep(1.235, 1.300, y) * (1 - nk);
    add('hips', tw * hip); add('spine', tw * sp);
    add('neck', tw * ch * nk); add('clav' + sfx, tw * ch * cl * 0.75); add('chest', tw * ch * (1 - nk) * (1 - cl * 0.75));
  }
  if (aw > 0) {
    const sE = sArm - UPPER_LEN, sW = sE - FORE_LEN;
    const fore = sstep(-0.035, 0.035, sE), hand = sstep(-0.030, 0.004, sW);
    const up = 1 - fore;
    // the very top of the arm still follows the clavicle a little
    const top = 1 - sstep(-0.03, 0.045, sArm);
    add('clav' + sfx, aw * up * top * 0.6); add('upperArm' + sfx, aw * up * (1 - top * 0.6));
    add('foreArm' + sfx, aw * fore * (1 - hand)); add('hand' + sfx, aw * fore * hand);
  }
  if (lw > 0) {
    const shin = sstep(J.knee[1] + 0.04, J.knee[1] - 0.04, y);
    const foot = Math.max(sstep(0.125, 0.065, y), sstep(-0.035, 0.0, z - 0.0) * sstep(0.10, 0.07, y));
    const toe = sstep(0.082, 0.118, z) * (y < 0.09 ? 1 : 0);
    add('thigh' + sfx, lw * (1 - shin));
    add('shin' + sfx, lw * shin * (1 - foot));
    add('foot' + sfx, lw * shin * foot * (1 - toe)); add('toe' + sfx, lw * shin * foot * toe);
  }
  return w;
}

// ------------------------------------------------------------------ hand field (hand-local millimetres)
function capD(u, v, w, a, b, ra, rb) { return sdCone(u, v, w, a[0], a[1], a[2], b[0], b[1], b[2], ra, rb); }
function palmD(u, v, w) {
  // rounded slab whose width tapers towards the wrist and thins towards the edges
  const wid = 29.5 * (0.80 + 0.20 * sstep(0, 62, u));
  const thick = 5.2 + 1.6 * sstep(70, 20, u);
  const qx = Math.abs(u - 43) - 32, qy = Math.abs(v + 0.5) - thick, qz = Math.abs(w - 1.0) - wid;
  const r = 7.5;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  let d = Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
  d = smin(d, sdEllipsoid(u, v, w, 30, -6.5, 21, 22, 8.5, 12.5), 6);    // thenar pad
  d = smin(d, sdEllipsoid(u, v, w, 32, -5.5, -21, 27, 7.5, 9.5), 6);    // hypothenar pad
  // wrist stub (elliptic: wider than thick)
  const st = sdCone(u, v * 1.28, w, -34, 0, 0, 10, 0, 0, 20.5, 20.5);
  d = smin(d, st, 9);
  return d;
}
function fingerD(fi, u, v, w) {
  const f = FINGERS[fi]; let d = 1e9;
  for (let k = 0; k < 3; k++) d = smin(d, capD(u, v, w, f.joints[k], f.joints[k + 1], f.radii[k], f.radii[k + 1]), 2.2);
  return d;
}
function handD(u, v, w) {
  let d = palmD(u, v, w);
  for (let fi = 0; fi < 5; fi++) d = smin(d, fingerD(fi, u, v, w), fi === 0 ? 7 : 3.6);
  return d;
}
function handWeights(u, v, w, sfx) {
  const out = {};
  const add = (name, val) => { if (val > 1e-4) out[name] = (out[name] || 0) + val; };
  // nearest finger
  let best = -1, bd = 1e9; const dp = palmD(u, v, w);
  for (let fi = 0; fi < 5; fi++) { const d = fingerD(fi, u, v, w); if (d < bd) { bd = d; best = fi; } }
  const f = FINGERS[best];
  const s = (u - f.joints[0][0]) * f.dir[0] + (v - f.joints[0][1]) * f.dir[1] + (w - f.joints[0][2]) * f.dir[2];   // mm along the finger
  // share of the finger vs the palm
  let fw = clamp(0.5 + (dp - bd) / 9, 0, 1) * sstep(best === 0 ? -14 : -7, best === 0 ? 10 : 6, s);
  if (s > 12) fw = 1;
  const L0 = f.lens[0], L1 = f.lens[1];
  const b1 = sstep(L0 - 5, L0 + 5, s), b2 = sstep(L0 + L1 - 4.5, L0 + L1 + 4.5, s);
  add(`${FINGER_NAMES[best]}0${sfx}`, fw * (1 - b1)); add(`${FINGER_NAMES[best]}1${sfx}`, fw * b1 * (1 - b2)); add(`${FINGER_NAMES[best]}2${sfx}`, fw * b2);
  const pw = 1 - fw;
  const fore = sstep(2, -26, u);
  add('hand' + sfx, pw * (1 - fore)); add('foreArm' + sfx, pw * fore);
  return out;
}

// ------------------------------------------------------------------ meshing helpers
function pack(mesh, weightFn, aoFn) {
  const nv = mesh.pos.length / 3;
  const nrm = new Int8Array(nv * 3), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4), ao = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
    for (let c = 0; c < 3; c++) nrm[v * 3 + c] = Math.round(clamp(mesh.nrm[v * 3 + c], -1, 1) * 127);
    const w = Object.entries(weightFn(v, x, y, z)).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0; for (const e of w) sum += e[1];
    let acc = 0;
    for (let k = 0; k < 4; k++) {
      if (k < w.length) { si[v * 4 + k] = BI[w[k][0]]; const q = Math.round(w[k][1] / sum * 255); sw[v * 4 + k] = q; acc += q; }
    }
    sw[v * 4] += 255 - acc;
    ao[v] = Math.round(clamp(aoFn(v, x, y, z, mesh.nrm[v * 3], mesh.nrm[v * 3 + 1], mesh.nrm[v * 3 + 2]), 0, 1) * 255);
  }
  return { nrm, si, sw, ao };
}

// ------------------------------------------------------------------ run
let t0 = Date.now();
const body = surfaceNets(bodyD, [-0.56, -0.012, -0.17], [0.56, 1.40, 0.19], CELL, { block: 4 });
console.log('body', body.stats, ((Date.now() - t0) / 1000).toFixed(1), 's');
const bp = pack(body, (v, x, y, z) => bodyWeights(x, y, z), (v, x, y, z, nx, ny, nz) => {
  let occ = 0;
  for (const [h, wt] of [[0.008, 0.3], [0.025, 0.35], [0.06, 0.35]]) { const d = bodyD(x + nx * h, y + ny * h, z + nz * h); occ += wt * clamp((h - d) / h, 0, 1); }
  return 1 - occ * 1.15;
});

t0 = Date.now();
const hand = surfaceNets(handD, [-36, -34, -40], [170, 18, 78], HCELL, { block: 4 });
console.log('hand', hand.stats, ((Date.now() - t0) / 1000).toFixed(1), 's');
const hLocal = hand.pos.slice();
// to world (+X side)
const tmp = [0, 0, 0];
for (let v = 0; v < hand.pos.length / 3; v++) {
  handToWorld([hLocal[v * 3], hLocal[v * 3 + 1], hLocal[v * 3 + 2]], 1, tmp);
  hand.pos[v * 3] = tmp[0]; hand.pos[v * 3 + 1] = tmp[1]; hand.pos[v * 3 + 2] = tmp[2];
  const n = handDirToWorld([hand.nrm[v * 3], hand.nrm[v * 3 + 1], hand.nrm[v * 3 + 2]], 1);
  hand.nrm[v * 3] = n[0]; hand.nrm[v * 3 + 1] = n[1]; hand.nrm[v * 3 + 2] = n[2];
}
// the hand frame is right-handed for +X?  (u, v, w) = (arm, dorsal, +Z): u x v = +Z = w -> yes, no winding flip needed.
const hp = pack(hand, (v) => handWeights(hLocal[v * 3], hLocal[v * 3 + 1], hLocal[v * 3 + 2], 'L'), (v) => {
  const u = hLocal[v * 3], vv = hLocal[v * 3 + 1], w = hLocal[v * 3 + 2];
  // cheap occlusion: probe the field along the local gradient
  const e = 0.7; const gx = handD(u + e, vv, w) - handD(u - e, vv, w), gy = handD(u, vv + e, w) - handD(u, vv - e, w), gz = handD(u, vv, w + e) - handD(u, vv, w - e);
  const gl = Math.hypot(gx, gy, gz) || 1; let occ = 0;
  for (const [h, wt] of [[2.5, 0.5], [7, 0.5]]) { const d = handD(u + gx / gl * h, vv + gy / gl * h, w + gz / gl * h); occ += wt * clamp((h - d) / h, 0, 1); }
  return 1 - occ * 1.2;
});
// fingernail mask (0..255): on the dorsal side of the last phalanx
const nail = new Uint8Array(hLocal.length / 3);
for (let v = 0; v < nail.length; v++) {
  const u = hLocal[v * 3], vv = hLocal[v * 3 + 1], w = hLocal[v * 3 + 2]; let m = 0;
  for (let fi = 0; fi < 5; fi++) {
    const f = FINGERS[fi]; const a = f.joints[2], b = f.joints[3];
    const L = f.lens[2]; const s = ((u - a[0]) * f.dir[0] + (vv - a[1]) * f.dir[1] + (w - a[2]) * f.dir[2]) / L;
    const cx = a[0] + f.dir[0] * s * L, cy = a[1] + f.dir[1] * s * L, cz = a[2] + f.dir[2] * s * L;
    const rx = u - cx, ry = vv - cy, rz = w - cz; const rl = Math.hypot(rx, ry, rz) || 1;
    // dorsal direction for the thumb is rotated; approximate with +v for the fingers and the (v,-w) mix for the thumb
    const dn = fi === 0 ? (ry * 0.55 + rz * 0.83) / rl : ry / rl;
    if (rl < f.radii[2] + 2) m = Math.max(m, sstep(0.36, 0.50, s) * sstep(1.06, 0.94, s) * sstep(0.60, 0.74, dn));
  }
  nail[v] = Math.round(m * 255);
}

const out = path.join(here, '..', 'assets', 'body.bin');
const bytes = writeBin(out, { kind: 'body', cell: CELL }, {
  pos: body.pos, nrm: bp.nrm, idx: body.idx, si: bp.si, sw: bp.sw, ao: bp.ao,
  hpos: hand.pos, hnrm: hp.nrm, hidx: hand.idx, hsi: hp.si, hsw: hp.sw, hao: hp.ao, hnail: nail,
});
console.log('wrote', out, (bytes / 1e6).toFixed(2), 'MB');
