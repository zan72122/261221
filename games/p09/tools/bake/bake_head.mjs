// 顔・首・胸もとのメッシュを焼く: node tools/bake/bake_head.mjs [h=0.0008] [out=assets/head.bin]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, projectDelta, sdfNormal } from './mesher.mjs';
import { writeBin } from './binio.mjs';
import { skinSDF, skinFields, M0, sdFaceBase } from './headsdf.mjs';
import { EYE, LID, lidUpper, lidLower, lidClose, lidPsi, eyeLocal, DEG, browAt, hairRegion, hairFlow } from '../../src/princess/def.js';
import { sstep, clamp } from './sdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1) : d; };
const h = +arg('h', 0.0008);
const out = arg('out', path.join(here, '../../assets/head.bin'));
const SPLIT = -0.128;
const sdf = (x, y, z) => skinSDF(x, y, z, M0);
const tq = [0, 0, 0], tn = [0, 0, 0];

function insideEye(x, y, z) { // 眼球の奥に入った面は要らない
  eyeLocal(Math.abs(x), y, z, 1, tq);
  return Math.hypot(tq[0], tq[1], tq[2]) < EYE.r - 0.0016;
}
// 髪で必ず隠れる頭の後ろ・てっぺんは要らない
function hiddenByHair(x, y, z) {
  if (y > 0.108) return true;
  if (z < -0.045 && y > -0.045) return true;
  if (y > 0.085 && z < 0.045) return true;
  return false;
}

function attrsFor(mesh, hh, morphs) {
  const P = mesh.position, N = mesh.normal, nv = P.length / 3;
  const nrm = new Int16Array(nv * 4), mask = new Uint8Array(nv * 4), aux = new Uint8Array(nv * 4), lid = new Int16Array(nv * 2);
  const f = {};
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    nrm[v * 4] = Math.round(nx * 32767); nrm[v * 4 + 1] = Math.round(ny * 32767); nrm[v * 4 + 2] = Math.round(nz * 32767);
    skinFields(x, y, z, f);
    mask[v * 4] = Math.round(clamp(f.lips, 0, 1) * 255); mask[v * 4 + 1] = Math.round(clamp(f.blush, 0, 1) * 255);
    mask[v * 4 + 2] = Math.round(clamp(f.warm, 0, 1) * 255); mask[v * 4 + 3] = Math.round(clamp(f.thin, 0, 1) * 255);
    // 遮蔽（距離関数を法線方向に見る）
    let occ = 0, wsum = 0;
    for (let i = 1; i <= 5; i++) { const t = i * 0.0045, w = 1 / (1 << (i - 1)); const d = sdf(x + nx * t, y + ny * t, z + nz * t); occ += w * clamp((t - d) / t, 0, 1); wsum += w; }
    let wide = 0; // 広い範囲の遮蔽（あごの下・首）
    for (let i = 1; i <= 3; i++) { const t = i * 0.018; const d = sdf(x + nx * t, y + ny * t, z + nz * t); wide += clamp((t - d) / t, 0, 1) / 3; }
    aux[v * 4] = Math.round(clamp(1 - occ / wsum, 0, 1) * 255);
    aux[v * 4 + 1] = Math.round(clamp(1 - wide, 0, 1) * 255);
    aux[v * 4 + 2] = Math.round(sstep(-7, 2, hairRegion(x, y, z)) * 255);
    // まぶたの回転量
    const ax = Math.abs(x);
    eyeLocal(ax, y, z, 1, tq);
    const rq = Math.hypot(tq[0], tq[1], tq[2]);
    if (tq[2] > 0 && rq < EYE.r + 0.022 && rq > EYE.r - 0.003) {
      const th = Math.atan2(tq[0], tq[2]), ph = Math.asin(clamp(tq[1] / rq, -1, 1));
      const t = (th - LID.thIn) / (LID.thOut - LID.thIn);
      const pu = lidUpper(th), pl = lidLower(th), pc = lidClose(th);
      const side = sstep(-0.10, 0.03, t) * sstep(1.10, 0.97, t);
      const near = 1 - sstep(EYE.r + 0.004, EYE.r + 0.020, rq);
      const mid = (pu + pl) * 0.5;
      if (ph >= mid) {
        const w = (1 - sstep(2 * DEG, 30 * DEG, ph - pu)) * side * near;
        const dpsi = lidPsi(th, pc) - lidPsi(th, pu);
        lid[v * 2] = Math.round(clamp(dpsi * w / 1.2, -1, 1) * 32767);
      } else {
        const w = (1 - sstep(1 * DEG, 18 * DEG, pl - ph)) * side * near;
        const dpsi = lidPsi(th, pc) - lidPsi(th, pl);
        lid[v * 2 + 1] = Math.round(clamp(dpsi * w / 1.2, -1, 1) * 32767);
      }
    }
  }
  const attrs = {
    position: { array: P, itemSize: 3 }, normal: { array: nrm, itemSize: 4, normalized: true },
    aMask: { array: mask, itemSize: 4, normalized: true }, aAux: { array: aux, itemSize: 4, normalized: true },
    aLid: { array: lid, itemSize: 2, normalized: true },
  };
  const extra = { lidScale: 1.2, morphScale: {} };
  for (const [name, M] of morphs) {
    const ms = (x, y, z) => skinSDF(x, y, z, M);
    const D = projectDelta(ms, P, N, hh);
    let mx = 1e-6; for (let i = 0; i < D.length; i++) mx = Math.max(mx, Math.abs(D[i]));
    const dp = new Int8Array(nv * 4), dn = new Int8Array(nv * 4);
    for (let v = 0; v < nv; v++) {
      const dx = D[v * 3], dy = D[v * 3 + 1], dz = D[v * 3 + 2];
      if (dx === 0 && dy === 0 && dz === 0) continue;
      dp[v * 4] = Math.round(dx / mx * 127); dp[v * 4 + 1] = Math.round(dy / mx * 127); dp[v * 4 + 2] = Math.round(dz / mx * 127);
      sdfNormal(ms, P[v * 3] + dx, P[v * 3 + 1] + dy, P[v * 3 + 2] + dz, hh * 0.35, tn);
      dn[v * 4] = Math.round(clamp((tn[0] - N[v * 3]) * 0.5, -1, 1) * 127); dn[v * 4 + 1] = Math.round(clamp((tn[1] - N[v * 3 + 1]) * 0.5, -1, 1) * 127); dn[v * 4 + 2] = Math.round(clamp((tn[2] - N[v * 3 + 2]) * 0.5, -1, 1) * 127);
    }
    attrs['aD_' + name] = { array: dp, itemSize: 4, normalized: true };
    attrs['aN_' + name] = { array: dn, itemSize: 4, normalized: true };
    extra.morphScale[name] = mx;
  }
  return { attrs, index: mesh.index, extra };
}

const t0 = Date.now();
const head = meshSDF(sdf, { min: [-0.104, SPLIT - 0.004, -0.12], max: [0.104, 0.128, 0.116], h, keep: (x, y, z) => y > SPLIT && !insideEye(x, y, z) && !hiddenByHair(x, y, z) });
console.log('head', head.position.length / 3, 'verts', head.index.length / 3, 'tris', head.evals, 'evals', ((Date.now() - t0) / 1000).toFixed(1), 's');
const t1 = Date.now();
const hb = h * 2.2;
const bust = meshSDF(sdf, { min: [-0.21, -0.66, -0.13], max: [0.21, SPLIT + 0.012, 0.10], h: hb, keep: (x, y, z) => y < SPLIT + 0.002 });
console.log('bust', bust.position.length / 3, 'verts', bust.index.length / 3, 'tris', ((Date.now() - t1) / 1000).toFixed(1), 's');
// 眉の毛を生やす場所（肌の表面の点と法線の格子）
function surfaceZ(x, y) { let a = 0.03, b = 0.13; for (let i = 0; i < 40; i++) { const m = (a + b) * 0.5; if (sdf(x, y, m) < 0) a = m; else b = m; } return (a + b) * 0.5; }
function browGrid() {
  const nu = 30, nvv = 7, pos = [], nrm = [], bo = [0, 0, 0], n3 = [0, 0, 0];
  for (let j = 0; j < nvv; j++) for (let i = 0; i < nu; i++) {
    const u = i / (nu - 1), v = (j / (nvv - 1)) * 2 - 1;
    browAt(u, bo);
    const x = bo[0], y = bo[1] + v * bo[2] * 1.25, z = surfaceZ(x, y);
    sdfNormal(sdf, x, y, z, 0.0004, n3);
    pos.push(+x.toFixed(5), +y.toFixed(5), +z.toFixed(5)); nrm.push(+n3[0].toFixed(4), +n3[1].toFixed(4), +n3[2].toFixed(4));
  }
  return { nu, nv: nvv, pos, nrm };
}
const morphs = [['smile', { ...M0, smile: 1 }], ['oh', { ...M0, oh: 1 }]];
const meshes = { head: attrsFor(head, h, morphs), bust: attrsFor(bust, hb, []) };
meshes.head.extra.brow = browGrid();
// 髪の下地（地肌をおおう層）: 生えぎわでは肌の中へもぐり、上ほどふくらむ
const capOff = (x, y, z) => { const r = hairRegion(x, y, z); return -0.0022 + 0.0062 * sstep(-1, 9, r) + 0.0060 * sstep(0.04, 0.115, y) + 0.0030 * sstep(0.0, -0.06, z) * sstep(-0.06, 0.02, y); };
const capSDF = (x, y, z) => sdFaceBase(x, y, z, M0) - capOff(x, y, z);
const t2 = Date.now();
const cap = meshSDF(capSDF, { min: [-0.105, -0.10, -0.125], max: [0.105, 0.135, 0.11], h: h * 1.6, keep: (x, y, z) => hairRegion(x, y, z) > -1.5 });
{
  const P = cap.position, N = cap.normal, nv = P.length / 3, tan = new Int8Array(nv * 4), aux = new Uint8Array(nv * 4), fl = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    hairFlow(x, y, z, fl);
    const d = fl[0] * nx + fl[1] * ny + fl[2] * nz; let tx = fl[0] - d * nx, ty = fl[1] - d * ny, tz = fl[2] - d * nz; const tl = Math.hypot(tx, ty, tz) || 1;
    tan[v * 4] = Math.round(tx / tl * 127); tan[v * 4 + 1] = Math.round(ty / tl * 127); tan[v * 4 + 2] = Math.round(tz / tl * 127);
    aux[v * 4] = Math.round(clamp(hairRegion(x, y, z) / 12, 0, 1) * 255);
  }
  const nrm = new Int16Array(nv * 4); for (let v = 0; v < nv; v++) { nrm[v * 4] = Math.round(N[v * 3] * 32767); nrm[v * 4 + 1] = Math.round(N[v * 3 + 1] * 32767); nrm[v * 4 + 2] = Math.round(N[v * 3 + 2] * 32767); }
  meshes.cap = { attrs: { position: { array: P, itemSize: 3 }, normal: { array: nrm, itemSize: 4, normalized: true }, aTan: { array: tan, itemSize: 4, normalized: true }, aAux: { array: aux, itemSize: 4, normalized: true } }, index: cap.index, extra: {} };
  console.log('cap', nv, 'verts', ((Date.now() - t2) / 1000).toFixed(1), 's');
}
const size = writeBin(out, meshes);
console.log('wrote', out, (size / 1e6).toFixed(2), 'MB', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(meshes.head.extra.morphScale));
