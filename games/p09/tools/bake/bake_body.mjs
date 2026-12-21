// 腕・手・袖・ドレスを焼く: node tools/bake/bake_body.mjs [h=0.0011] [out=assets/body.bin]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF } from './mesher.mjs';
import { writeBin } from './binio.mjs';
import { armSDF, nailMask, armWeights, sleeveSDF, dressSDF, dressKind, skirtFold, necklineY } from './bodysdf.mjs';
import { clamp, sstep } from './sdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1) : d; };
const h = +arg('h', 0.0011);
const out = arg('out', path.join(here, '../../assets/body.bin'));

function packNormals(N) { const nv = N.length / 3, o = new Int16Array(nv * 4); for (let v = 0; v < nv; v++) { o[v * 4] = Math.round(N[v * 3] * 32767); o[v * 4 + 1] = Math.round(N[v * 3 + 1] * 32767); o[v * 4 + 2] = Math.round(N[v * 3 + 2] * 32767); } return o; }
function occlusion(sdf, P, N, step, n = 5) {
  const nv = P.length / 3, o = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let occ = 0, ws = 0;
    for (let i = 1; i <= n; i++) { const t = i * step, w = 1 / (1 << (i - 1)); const d = sdf(x + nx * t, y + ny * t, z + nz * t); occ += w * clamp((t - d) / t, 0, 1); ws += w; }
    o[v] = Math.round(clamp(1 - occ / ws, 0, 1) * 255);
  }
  return o;
}
const t0 = Date.now();
const meshes = {};
// 腕
{
  const m = meshSDF(armSDF, { min: [-0.055, -0.55, -0.055], max: [0.055, 0.045, 0.06], h: h, keep: (x, y, z) => y < 0.012 });
  const nv = m.position.length / 3, bone = new Uint8Array(nv * 4), aux = new Uint8Array(nv * 4), w = [0, 0, 0];
  const ao = occlusion(armSDF, m.position, m.normal, 0.003);
  for (let v = 0; v < nv; v++) {
    const x = m.position[v * 3], y = m.position[v * 3 + 1], z = m.position[v * 3 + 2];
    armWeights(x, y, z, w);
    bone[v * 4] = Math.round(w[0] * 255); bone[v * 4 + 1] = Math.round(w[1] * 255); bone[v * 4 + 2] = 255 - bone[v * 4] - bone[v * 4 + 1];
    aux[v * 4] = ao[v]; aux[v * 4 + 1] = 255; aux[v * 4 + 2] = Math.round(nailMask(x, y, z) * 255);
  }
  meshes.arm = { attrs: { position: { array: m.position, itemSize: 3 }, normal: { array: packNormals(m.normal), itemSize: 4, normalized: true }, aBone: { array: bone, itemSize: 4, normalized: true }, aAux: { array: aux, itemSize: 4, normalized: true } }, index: m.index };
  console.log('arm', nv, 'verts', ((Date.now() - t0) / 1000).toFixed(1), 's');
}
// 袖
{
  const m = meshSDF(sleeveSDF, { min: [-0.065, -0.115, -0.07], max: [0.08, 0.05, 0.07], h: h * 1.3 });
  const nv = m.position.length / 3, aux = new Uint8Array(nv * 4);
  const ao = occlusion(sleeveSDF, m.position, m.normal, 0.004);
  for (let v = 0; v < nv; v++) { aux[v * 4] = ao[v]; const y = m.position[v * 3 + 1]; aux[v * 4 + 1] = Math.round(sstep(-0.084, -0.090, y) * 255); }
  meshes.sleeve = { attrs: { position: { array: m.position, itemSize: 3 }, normal: { array: packNormals(m.normal), itemSize: 4, normalized: true }, aAux: { array: aux, itemSize: 4, normalized: true } }, index: m.index };
  console.log('sleeve', nv, 'verts');
}
// ドレス
{
  const t1 = Date.now();
  const hd = h * 3.2;
  const m = meshSDF(dressSDF, { min: [-0.40, -1.085, -0.30], max: [0.40, -0.20, 0.66], h: hd, keep: (x, y, z) => y > -1.07 });
  const nv = m.position.length / 3, aux = new Uint8Array(nv * 4);
  const ao = occlusion(dressSDF, m.position, m.normal, 0.012);
  for (let v = 0; v < nv; v++) {
    const x = m.position[v * 3], y = m.position[v * 3 + 1], z = m.position[v * 3 + 2];
    aux[v * 4] = ao[v];
    aux[v * 4 + 1] = Math.round(dressKind(x, y, z) * 255);
    aux[v * 4 + 2] = Math.round(clamp(skirtFold(x, y, z) * 0.5 + 0.5, 0, 1) * 255);
    aux[v * 4 + 3] = Math.round(sstep(0.012, 0.0, necklineY(x, z) - y) * 255);   // えりぐりのふち
  }
  meshes.dress = { attrs: { position: { array: m.position, itemSize: 3 }, normal: { array: packNormals(m.normal), itemSize: 4, normalized: true }, aAux: { array: aux, itemSize: 4, normalized: true } }, index: m.index };
  console.log('dress', nv, 'verts', ((Date.now() - t1) / 1000).toFixed(1), 's');
}
const size = writeBin(out, meshes);
console.log('wrote', out, (size / 1e6).toFixed(2), 'MB', ((Date.now() - t0) / 1000).toFixed(1), 's');
