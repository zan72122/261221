// Bake the left arm + hand into assets/princess_arm.bin (the right one is mirrored at load time)
//   node tools/princess/bake_arm.mjs [--h=2.2] [--hc=5]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, refine, bakeAO, filterTris, mergeMeshes, octEncode, writeBin } from './mesher.mjs';
import { clamp } from './sdf.mjs';
import { armSDF, armMasks, toLocal, toBody, U0, L1, L2, SH, DIR, YL, PALM } from './arm_sdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = +arg('h', 2.2), HCo = +arg('hc', 5);
const out = arg('out', path.join(here, '../../assets/princess_arm.bin'));
const t0 = Date.now();
const US = U0 - 22, OV = 2.5;
const uOf = (x, y, z) => toLocal(x, y, z)[0];
// bounds from the local box
const box = (u0, u1, r) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const u of [u0, u1]) for (const v of [-r, r]) for (const w of [-r, r]) { const p = toBody(u, v, w); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } } return [mn, mx]; };
const [fmn, fmx] = box(US - 10, U0 + 190, 62);
let fine = meshSDF(armSDF, fmn, fmx, H, { lip: 1.6 });
fine = filterTris(fine, (x, y, z) => uOf(x, y, z) > US - OV);
const [cmn, cmx] = box(-40, US + 12, 40);
let coarse = meshSDF(armSDF, cmn, cmx, HCo, { lip: 1.6 });
coarse = filterTris(coarse, (x, y, z) => uOf(x, y, z) < US + OV);
const mesh = mergeMeshes([fine, coarse]);
const nrm = refine(armSDF, mesh.pos, 0.25, 2);
const n = mesh.pos.length / 3;
const ao = bakeAO(armSDF, mesh.pos, nrm, [2, 5, 11, 22], 1.1);
const maskA = new Uint8Array(n * 4), pos = new Float32Array(n * 3);
for (let v = 0; v < n; v++) {
  const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
  const [blush, thin] = armMasks(x, y, z);
  maskA[v * 4] = Math.round(clamp(ao[v], 0, 1) * 255); maskA[v * 4 + 1] = Math.round(clamp(blush, 0, 1) * 255); maskA[v * 4 + 2] = 0; maskA[v * 4 + 3] = Math.round(clamp(thin, 0, 1) * 255);
  pos[v * 3] = x * 0.001; pos[v * 3 + 1] = y * 0.001; pos[v * 3 + 2] = z * 0.001;
}
const palm = toBody(PALM[0], PALM[1], PALM[2]).map((v) => +(v * 0.001).toFixed(5));
const bytes = writeBin(out, {
  arm: { attrs: { position: { data: pos, size: 3 }, normalOct: { data: octEncode(nrm), size: 2, norm: true }, maskA: { data: maskA, size: 4, norm: true } }, index: mesh.idx, meta: {} },
}, { shoulder: SH.map((v) => v * 0.001), dir: DIR, yL: YL, upper: L1 * 0.001, fore: L2 * 0.001, palm });
console.log('wrote', out, (bytes / 1e6).toFixed(2) + 'MB', n, 'verts', mesh.idx.length / 3, 'tris', ((Date.now() - t0) / 1000).toFixed(1) + 's');
