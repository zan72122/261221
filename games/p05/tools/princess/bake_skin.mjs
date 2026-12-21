// Bake the skin sculpt (head fine + neck/torso coarse) into assets/princess_skin.bin
//   node tools/princess/bake_skin.mjs [--h=0.8] [--hc=2.6] [--out=path]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, refine, bakeAO, filterTris, mergeMeshes, octEncode, writeBin } from './mesher.mjs';
import { clamp, sstep, gauss, mix } from './sdf.mjs';
import * as S from './skin_sdf.mjs';
import { hairCoverSDF } from './hair_sdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = +arg('h', 0.8), HC = +arg('hc', 2.6);
const out = arg('out', path.join(here, '../../assets/princess_skin.bin'));
const t0 = Date.now();
const probe = S.initProbes();
console.log('probe', probe);
const { HEAD, EYE } = S;

// fine region (positive inside), body mm
const gFine = (x, y, z) => {
  const hy = y - HEAD[1], hz = z - HEAD[2];
  return Math.min(hz + 22, 84 - hy, hy + 117);
};
const OV = 1.6;
const sdf = S.skinSDF;
// hair-covered skin is dropped (kept with a margin so the hairline never shows a hole)
const covered = (x, y, z) => hairCoverSDF(x, y, z) < -4.0;

let fine = meshSDF(sdf, [-96, HEAD[1] - 130, HEAD[2] - 44], [96, HEAD[1] + 92, HEAD[2] + 112], H, { region: gFine, regionPad: 6 });
console.log('fine raw', fine.pos.length / 3, 'verts', fine.idx.length / 3, 'tris', 'evals', fine.evals, ((Date.now() - t0) / 1000).toFixed(1) + 's');
fine = filterTris(fine, (x, y, z) => gFine(x, y, z) > -OV && !covered(x, y, z));
let coarse = meshSDF(sdf, [-190, S.TORSO_CUT_Y - 12, -130], [190, 1580, 125], HC, {});
coarse = filterTris(coarse, (x, y, z) => gFine(x, y, z) < OV && y > S.TORSO_CUT_Y && !covered(x, y, z));
console.log('fine', fine.pos.length / 3, 'coarse', coarse.pos.length / 3);
const nFine = fine.pos.length / 3;
const mesh = mergeMeshes([fine, coarse]);
const nrm = refine(sdf, mesh.pos, 0.12, 2);
console.log('refined', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const ao1 = bakeAO(sdf, mesh.pos, nrm, [1.5, 4, 9, 18], 1.25);
// soft occlusion from the hair (bangs, hairline), and no grey rings around the eyes
{
  const aoH = bakeAO((x, y, z) => (y > 1370 ? Math.min(sdf(x, y, z), hairCoverSDF(x, y, z)) : sdf(x, y, z)), mesh.pos, nrm, [6, 14], 1.0);
  for (let v = 0; v < ao1.length; v++) {
    const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
    if (y > 1370) ao1[v] = Math.min(ao1[v], mix(1, aoH[v], 0.55));
    const q = S.eyeCoords(Math.abs(x - HEAD[0]), y - HEAD[1], z - HEAD[2]); const rho = Math.hypot(q[0], q[1], q[2]);
    if (rho < 40 && q[2] > 0) ao1[v] = mix(ao1[v], 1, 0.8 * sstep(38, 27, rho));
  }
}
const n = mesh.pos.length / 3;

const maskA = new Uint8Array(n * 4), maskB = new Uint8Array(n * 4);
const morphA = new Int16Array(n * 4), morphB = new Uint8Array(n * 4);
const u8 = (v) => Math.round(clamp(v, 0, 1) * 255);
const zm = S.MOUTH.z, hw = S.MOUTH.hw;
const LID_SCALE = 1.2; // radians mapped to int16 range
// signed lid rotation (radians at full blink) for a point given in eye coordinates
function lidAngleAt(q) {
  const rho = Math.hypot(q[0], q[1], q[2]);
  if (!(rho < EYE.R + EYE.lid + 16 && q[2] > -6)) return 0;
  const cx = clamp(q[0], EYE.xin, EYE.xout);
  const ryz = Math.max(Math.hypot(q[1], q[2]), 6);
  const phiU = Math.asin(clamp(S.lidUp(cx) / ryz, -1, 1)), phiL = Math.asin(clamp(S.lidLo(cx) / ryz, -1, 1));
  const phi = Math.atan2(q[1], Math.max(q[2], 0.001));
  const span = Math.max(phiU - phiL, 0);
  const radial = sstep(EYE.R + EYE.lid + 13, EYE.R + EYE.lid + 4.5, rho);
  const lat = sstep(EYE.xin - 7, EYE.xin - 1, q[0]) * sstep(EYE.xout + 7, EYE.xout + 1, q[0]);
  if (phi >= (phiU + phiL) * 0.5) {
    const w = 1 - sstep(phiU + 0.03, phiU + 0.52, phi);
    return (span - 0.035 * sstep(0, 0.2, span)) * 0.93 * w * radial * lat;
  }
  const w = 1 - sstep(0.03, 0.36, phiL - phi);
  return -span * 0.07 * w * radial * lat;
}
function browWeightsAt(ax, hy, hz) {
  if (!(ax > 5 && ax < 60 && hy > -8 && hy < 45)) return [0, 0];
  const browW = gauss(hy - (S.browY(ax) + 1.5), 9.5) * sstep(4, 12, ax) * sstep(60, 50, ax) * sstep(25, 45, hz);
  return [browW, browW * sstep(31, 13, ax)];
}
function browPaint(ax, hy, hz) {
  if (ax < 9 || ax > 54) return 0;
  const half = S.browHalf(ax);
  return sstep(half + 1.1, half - 0.7, Math.abs(hy - S.browY(ax))) * sstep(11.2, 14.5, ax) * sstep(52.5, 47.5, ax) * sstep(25, 40, hz);
}
for (let v = 0; v < n; v++) {
  const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
  const hx = x - HEAD[0], hy = y - HEAD[1], hz = z - HEAD[2];
  const ax = Math.abs(hx);
  const isHead = y > 1300;
  let blush = 0, lip = 0, thin = 0, dark = 0, lash = 0, fabric = 0, trim = 0;
  let lidA = 0, jawW = 0, cornerW = 0, cheekW = 0, browW = 0, browIn = 0, browP = 0;
  if (isHead) {
    const front = sstep(20, 48, hz);
    // ---- colour masks
    blush = 0.95 * gauss(ax - 39, 13.5) * gauss(hy + 41, 10) * front;
    blush += 0.42 * gauss(ax, 7) * gauss(hy + 44, 6) * sstep(zm + 2, zm + 10, hz);    // nose tip
    blush += 0.22 * gauss(ax, 13) * gauss(hy + 88, 8) * front;                         // chin
    if (ax > 62 && hz < 25) { blush += 0.5 * sstep(66, 76, ax); thin = sstep(70, 79, ax); }   // ears
    thin = Math.max(thin, 0.6 * gauss(ax - 9, 3.5) * gauss(hy + 48, 4) * sstep(zm, zm + 6, hz));
    const ym = S.mouthLine(hx);
    if (hz > zm - 22 && ax < hw + 3 && hy < -50 && hy > -86) {
      lip = S.lipMask(hx, hy) * sstep(zm - 13.5, zm - 9.5, hz);
      // inside of the mouth
      if (Math.abs(hy - ym) < 3.5) dark = sstep(zm - 4.2, zm - 8.5, hz) * sstep(hw + 1.5, hw - 1, ax);
      lip = Math.max(lip, 0.55 * dark);
    }
    // ---- eyelids
    const q = S.eyeCoords(ax, hy, hz);
    const rho = Math.hypot(q[0], q[1], q[2]);
    if (rho < EYE.R + EYE.lid + 16 && q[2] > -6) {
      const cx = clamp(q[0], EYE.xin, EYE.xout);
      const ryz = Math.max(Math.hypot(q[1], q[2]), 6);
      const phiU = Math.asin(clamp(S.lidUp(cx) / ryz, -1, 1)), phiL = Math.asin(clamp(S.lidLo(cx) / ryz, -1, 1));
      const phi = Math.atan2(q[1], Math.max(q[2], 0.001));
      lidA = lidAngleAt(q);
      const d2 = S.eyeOpening2D(q[0], q[1]);
      if (rho > EYE.R - 2.5 && rho < EYE.R + EYE.lid + 2.5) {
        const upper = phi >= (phiU + phiL) * 0.5;
        const edge = sstep(1.25, 0.15, d2) * sstep(EYE.R + EYE.lid + 2.4, EYE.R + EYE.lid + 0.6, rho);
        lash = edge * (upper ? 1 : 0.0) * sstep(EYE.xin - 0.5, EYE.xin + 3.5, q[0]);
        if (!upper) blush = Math.max(blush, 0.5 * sstep(0.6, -0.4, d2));   // waterline
        // inner corner flesh
        blush = Math.max(blush, 0.6 * sstep(EYE.xin + 3.5, EYE.xin, q[0]) * sstep(0.8, -0.5, d2));
      }
    }
    // ---- expression weights
    const wide = 0.3 + 24 * sstep(hw - 1.5, hw + 24, ax) + 10 * sstep(zm - 10, zm - 30, hz);
    const lower = sstep(wide, -wide, hy - ym);
    const back = sstep(-12, 26, hz);
    const under = sstep(-122, -92, hy);
    jawW = lower * back * under * sstep(74, 52, ax);
    const yc = S.mouthLine(hw);
    cornerW = Math.exp(-((ax - hw) * (ax - hw) + (hy - yc) * (hy - yc)) / (2 * 8.5 * 8.5)) * sstep(zm - 42, zm - 16, hz);
    cheekW = gauss(ax - 37, 15) * gauss(hy + 39, 13) * front;
    [browW, browIn] = browWeightsAt(ax, hy, hz);
    browP = browPaint(ax, hy, hz);
  } else {
    fabric = S.fabricMask(x, y, z);
    trim = clamp(S.trimMask(x, y, z) * 1.15, 0, 1);
    blush = 0.18 * gauss(Math.abs(x) - 138, 22) * gauss(y - 1262, 18);   // shoulders
  }
  // neck follow weight
  let neckW;
  if (y > 1300) {
    const dh = S.headSDF(hx, hy, hz);
    neckW = Math.max(sstep(9, 2, dh) * sstep(1322, 1340, y), sstep(1286, 1356, y));
  } else neckW = sstep(1286, 1356, y);
  maskA[v * 4] = u8(ao1[v]); maskA[v * 4 + 1] = u8(blush); maskA[v * 4 + 2] = u8(lip); maskA[v * 4 + 3] = u8(thin);
  maskB[v * 4] = u8(dark); maskB[v * 4 + 1] = u8(fabric); maskB[v * 4 + 2] = u8(trim); maskB[v * 4 + 3] = u8(lash);
  morphA[v * 4] = Math.round(clamp(lidA / LID_SCALE, -1, 1) * 32767);
  morphA[v * 4 + 1] = Math.round(clamp(jawW, 0, 1) * 32767);
  morphA[v * 4 + 2] = Math.round(clamp(cornerW, 0, 1) * 32767);
  morphA[v * 4 + 3] = Math.round(clamp(cheekW, 0, 1) * 32767);
  morphB[v * 4] = u8(browW); morphB[v * 4 + 1] = u8(browIn); morphB[v * 4 + 2] = u8(neckW); morphB[v * 4 + 3] = u8(browP);
}
// ---------------------------------------------------------------- lashes, brows, tear line (ribbons)
const FH = { pos: [], nrm: [], mA: [], mB: [], fh: [], idx: [] };
{
  const rnd = (i, k) => { const t = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return t - Math.floor(t); };
  const { EYE_R, EYE_U, EYE_F } = S;
  const e2h = (q, side) => [side * (EYE.x + q[0] * EYE_R[0] + q[2] * EYE_F[0]), EYE.y + q[1], EYE.z + q[0] * EYE_R[2] + q[2] * EYE_F[2]];
  const e2hDir = (q, side) => [side * (q[0] * EYE_R[0] + q[2] * EYE_F[0]), q[1], q[0] * EYE_R[2] + q[2] * EYE_F[2]];
  const add = (hp, nn, lid, bw, bi, type, tip) => {
    FH.pos.push((hp[0] + HEAD[0]) * 0.001, (hp[1] + HEAD[1]) * 0.001, (hp[2] + HEAD[2]) * 0.001); FH.nrm.push(nn[0], nn[1], nn[2]);
    FH.mA.push(Math.round(clamp(lid / LID_SCALE, -1, 1) * 32767), 0, 0, 0); FH.mB.push(u8(bw), u8(bi), 0, 0); FH.fh.push(type, u8(tip), 0, 0);
    return FH.pos.length / 3 - 1;
  };
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const Rl = EYE.R + EYE.lid;
  const onLid = (qx, qy, r) => [qx, qy, Math.sqrt(Math.max(r * r - qx * qx - qy * qy, 1))];
  // a tapered ribbon along points (head-local), with a side vector per point
  const ribbon = (pts, sides, w0, w1, nn, lid, bw, bi, type, flip) => {
    const ids = [];
    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1), w = w0 + (w1 - w0) * Math.pow(t, 0.8);
      for (const sg of [-1, 1]) ids.push(add([pts[i][0] + sides[i][0] * w * sg, pts[i][1] + sides[i][1] * w * sg, pts[i][2] + sides[i][2] * w * sg], nn, lid, bw, bi, type, t));
    }
    for (let i = 0; i < pts.length - 1; i++) { const a = ids[i * 2], b = ids[i * 2 + 1], c = ids[i * 2 + 2], d = ids[i * 2 + 3]; if (flip) FH.idx.push(a, c, b, b, c, d); else FH.idx.push(a, b, c, b, d, c); }
  };
  for (const side of [1, -1]) {
    // ---- upper lash band: a bold dark line with real thickness, flicking up at the outer corner
    {
      const NB = 30; const rows = [[], [], []];
      for (let i = 0; i <= NB; i++) {
        const qx = mix(EYE.xin + 1.2, EYE.xout + 2.6, i / NB);
        const cx = Math.min(qx, EYE.xout), over = Math.max(qx - EYE.xout, 0);
        const qy = S.lidUp(cx) + over * 0.75;
        const thick = (0.50 + 1.05 * sstep(-13, 8, qx)) * (1 - 0.75 * sstep(EYE.xout, EYE.xout + 2.6, qx));
        const q1 = onLid(qx, qy + thick * 0.85, Rl + 0.16), q2 = onLid(qx, qy - 0.18, Rl + 0.22);
        const nr = norm(q2); const q3 = [q2[0] + nr[0] * thick * 0.95, q2[1] + nr[1] * thick * 0.95 - thick * 0.30, q2[2] + nr[2] * thick * 0.95];
        const lid = lidAngleAt(onLid(cx, S.lidUp(cx), Rl));
        const nh = norm(e2hDir(nr, side));
        rows[0].push(add(e2h(q1, side), nh, lid, 0, 0, 0, 0)); rows[1].push(add(e2h(q2, side), nh, lid, 0, 0, 0, 0)); rows[2].push(add(e2h(q3, side), nh, lid, 0, 0, 0, 0.4));
      }
      for (let r = 0; r < 2; r++) for (let i = 0; i < NB; i++) { const a = rows[r][i], b = rows[r][i + 1], c = rows[r + 1][i], d = rows[r + 1][i + 1]; FH.idx.push(a, b, c, b, d, c); }
    }
    // ---- upper lashes
    const NL = 30;
    for (let i = 0; i < NL; i++) {
      const u = (i + 0.5 + (rnd(i, 1) - 0.5) * 0.7) / NL;
      const qx = mix(EYE.xin + 3.5, EYE.xout + 1.0, Math.pow(u, 0.85)); const cx = Math.min(qx, EYE.xout);
      const root = onLid(qx, S.lidUp(cx) - 0.1 + Math.max(qx - EYE.xout, 0) * 0.6, Rl + 0.1);
      const nr = norm(root);
      const L = (5.6 + 3.8 * sstep(-10, 10, qx) - 1.2 * sstep(13, 18, qx)) * (0.85 + 0.3 * rnd(i, 2));
      const fan = 0.75 * (qx / 17) + (rnd(i, 3) - 0.5) * 0.25;
      const d0 = norm([nr[0] + fan * 0.25, nr[1] - 0.20, nr[2]]), d1 = norm([nr[0] * 0.5 + fan, nr[1] * 0.5 + 0.95, nr[2] * 0.5]);
      const p1 = [root[0] + d0[0] * L * 0.5, root[1] + d0[1] * L * 0.5, root[2] + d0[2] * L * 0.5];
      const p2 = [p1[0] + d1[0] * L * 0.62, p1[1] + d1[1] * L * 0.62, p1[2] + d1[2] * L * 0.62];
      const pts = [], sides = []; const lid = lidAngleAt(onLid(cx, S.lidUp(cx), Rl));
      const sd = norm(e2hDir([1, (S.lidUp(cx + 0.5) - S.lidUp(cx - 0.5)), -cx / Math.max(root[2], 1)], side));
      for (let k = 0; k <= 4; k++) { const t = k / 4, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; pts.push(e2h([a * root[0] + b * p1[0] + c * p2[0], a * root[1] + b * p1[1] + c * p2[1], a * root[2] + b * p1[2] + c * p2[2]], side)); sides.push(sd); }
      ribbon(pts, sides, 0.62, 0.07, norm(e2hDir(nr, side)), lid, 0, 0, 0, side < 0);
    }
    // ---- a few short lower lashes at the outer half
    for (let i = 0; i < 7; i++) {
      const qx = mix(1.5, 15.2, (i + 0.5) / 7) + (rnd(i, 5) - 0.5);
      const root = onLid(qx, S.lidLo(qx) + 0.1, Rl + 0.05); const nr = norm(root);
      const L = 2.4 + 1.2 * rnd(i, 6);
      const d0 = norm([nr[0] + 0.25 * qx / 17, nr[1] - 0.75, nr[2] * 0.9]);
      const pts = [], sides = []; const lid = lidAngleAt(root);
      const sd = norm(e2hDir([1, 0, -qx / Math.max(root[2], 1)], side));
      for (let k = 0; k <= 2; k++) { const t = k / 2; pts.push(e2h([root[0] + d0[0] * L * t, root[1] + d0[1] * L * t + 0.25 * t * t, root[2] + d0[2] * L * t], side)); sides.push(sd); }
      ribbon(pts, sides, 0.26, 0.03, norm(e2hDir(nr, side)), lid, 0, 0, 0, side < 0);
    }
    // ---- tear line: a thin wet bead where the lower lid meets the eye
    {
      const NT = 22; const ring = [];
      for (let i = 0; i <= NT; i++) {
        const qx = mix(EYE.xin + 3.0, EYE.xout - 1.0, i / NT);
        const c = onLid(qx, S.lidLo(qx) + 0.22, EYE.R + 0.42); const nr = norm(c); const lid = lidAngleAt(onLid(qx, S.lidLo(qx), Rl));
        const rr = 0.30 * Math.sin(Math.PI * i / NT) + 0.05;
        for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; const off = [nr[0] * Math.cos(a) * rr, nr[1] * Math.cos(a) * rr + Math.sin(a) * rr, nr[2] * Math.cos(a) * rr]; const dn = norm(off); ring.push(add(e2h([c[0] + off[0], c[1] + off[1], c[2] + off[2]], side), norm(e2hDir(dn, side)), lid, 0, 0, 2, 0)); }
      }
      for (let i = 0; i < NT; i++) for (let k = 0; k < 3; k++) { const a = ring[i * 3 + k], b = ring[i * 3 + (k + 1) % 3], c = ring[(i + 1) * 3 + k], d = ring[(i + 1) * 3 + (k + 1) % 3]; FH.idx.push(a, b, c, b, d, c); }
    }
    // ---- brow hairs
    const NBH = 270; const hsdf = (x, y, z) => S.headSDF(x, y, z);
    for (let i = 0; i < NBH; i++) {
      const ax = mix(S.BROW.x0 + 0.3, S.BROW.x1 - 0.5, Math.pow((i + rnd(i, 7)) / NBH, 0.92));
      const half = S.browHalf(ax); const off = (rnd(i, 8) - 0.5) * 2 * half * 0.95;
      const y0 = S.browY(ax) + off;
      const z0 = S.probeZ(hsdf, ax, y0);
      const e = 0.3; const g = norm([hsdf(ax + e, y0, z0) - hsdf(ax - e, y0, z0), hsdf(ax, y0 + e, z0) - hsdf(ax, y0 - e, z0), hsdf(ax, y0, z0 + e) - hsdf(ax, y0, z0 - e)]);
      let ang = mix(72, 16, sstep(12.5, 23, ax)); ang = mix(ang, -14, sstep(29, 50, ax)); ang += -(off / Math.max(half, 0.4)) * 13 + (rnd(i, 9) - 0.5) * 10;
      const ar = ang * Math.PI / 180; let dir = [Math.cos(ar), Math.sin(ar), 0];
      const dn = dir[0] * g[0] + dir[1] * g[1] + dir[2] * g[2]; dir = norm([dir[0] - g[0] * dn + g[0] * 0.14, dir[1] - g[1] * dn + g[1] * 0.14, dir[2] - g[2] * dn + g[2] * 0.14]);
      const L = (4.4 + 2.4 * rnd(i, 10)) * (0.8 + 0.3 * sstep(12.5, 22, ax)) * (1 - 0.3 * sstep(42, 50.5, ax));
      const sdv = norm(cross(dir, g));
      const [bw, bi] = browWeightsAt(ax, y0, z0); const lid = lidAngleAt(S.eyeCoords(ax, y0, z0));
      const pts = [], sides = [];
      for (let k = 0; k <= 3; k++) { const t = k / 3; const lift = 0.28 + 0.5 * Math.sin(Math.PI * t) * 0.8; pts.push([side * (ax + dir[0] * L * t + g[0] * lift), y0 + dir[1] * L * t + g[1] * lift, z0 + dir[2] * L * t + g[2] * lift]); sides.push([side * sdv[0], sdv[1], sdv[2]]); }
      ribbon(pts, sides, 0.17, 0.03, [side * g[0], g[1], g[2]], lid, bw, bi, 1, side < 0);
    }
  }
  console.log('facehair', FH.pos.length / 3, 'verts', FH.idx.length / 3, 'tris');
}
// to metres
const pos = new Float32Array(n * 3);
for (let i = 0; i < n * 3; i++) pos[i] = mesh.pos[i] * 0.001;
const bytes = writeBin(out, {
  skin: {
    attrs: {
      position: { data: pos, size: 3 }, normalOct: { data: octEncode(nrm), size: 2, norm: true },
      maskA: { data: maskA, size: 4, norm: true }, maskB: { data: maskB, size: 4, norm: true },
      morphA: { data: morphA, size: 4, norm: true }, morphB: { data: morphB, size: 4, norm: true },
    },
    index: mesh.idx,
    meta: { nFine },
  },
  facehair: {
    attrs: {
      position: { data: new Float32Array(FH.pos), size: 3 }, normalOct: { data: octEncode(new Float32Array(FH.nrm)), size: 2, norm: true },
      morphA: { data: new Int16Array(FH.mA), size: 4, norm: true }, morphB: { data: new Uint8Array(FH.mB), size: 4, norm: true },
      fh: { data: new Uint8Array(FH.fh), size: 4 },
    },
    index: new Uint32Array(FH.idx), meta: {},
  },
}, {
  head: HEAD.map((v) => v * 0.001), lidScale: LID_SCALE,
  eye: { ...EYE, x: EYE.x * 0.001, y: EYE.y * 0.001, z: EYE.z * 0.001, R: EYE.R * 0.001, lid: EYE.lid * 0.001, iris: EYE.iris * 0.001, pupil: EYE.pupil * 0.001 },
  mouth: { y: S.MOUTH.y * 0.001, hw: hw * 0.001, z: zm * 0.001, cornerY: S.mouthLine(hw) * 0.001 },
  probe,
});
console.log('wrote', out, (bytes / 1e6).toFixed(2) + 'MB', n, 'verts', mesh.idx.length / 3, 'tris', ((Date.now() - t0) / 1000).toFixed(1) + 's');
