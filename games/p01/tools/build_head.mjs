// node build_head.mjs [fineSpacing] [outFile]
// Builds the skin mesh (head + neck + shoulders) from the implicit model.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeAxis, surfaceNets, filterMesh, removeSmallComponents, packBin } from './mesher.mjs';
import { skinSDF, P, earAnchor, eyeFrame, lidUpper, lidLower } from './head_sdf.mjs';
import { smoothstep, clamp } from './sdf.mjs';
import { computeSkinAttributes } from './head_attrs.mjs';
import { buildLashes } from './lashes.mjs';
import { hairCull } from './hair_sdf.mjs';
import { dressCull } from './dress_sdf.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fine = parseFloat(process.argv[2] || '0.0075');
const out = process.argv[3] || path.join(__dirname, '../assets/head.bin');
const coarse = 0.03;

const t0 = Date.now();
// spacing functions: fine inside the face box, coarse elsewhere, smooth transition
const sp = (lo, hi, w) => (x) => { const o = Math.max(lo - x, x - hi, 0); return fine + (coarse - fine) * smoothstep(0, w, o); };
const xs = makeAxis(-2.25, 2.25, sp(-0.92, 0.92, 0.25));
const ys = makeAxis(-3.6, 1.25, sp(-1.22, 0.50, 0.25));
const zs = makeAxis(-1.75, 1.35, sp(-0.50, 1.2, 0.25));
console.log('grid', xs.length, ys.length, zs.length, 'fine', fine, 'coarse', coarse);

let mesh = surfaceNets(skinSDF, xs, ys, zs, { lipschitz: 2.2, block: 6, gradEps: 0.002, maxMove: fine * 0.6 });
console.log('raw verts', mesh.position.length / 3, 'tris', mesh.index.length / 3, 'evals', mesh.evals, 'ms', Date.now() - t0);

// fix winding against gradient normals
{
  const P_ = mesh.position, N = mesh.normal, I = mesh.index; let flipped = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P_[b] - P_[a], uy = P_[b + 1] - P_[a + 1], uz = P_[b + 2] - P_[a + 2];
    const vx = P_[c] - P_[a], vy = P_[c + 1] - P_[a + 1], vz = P_[c + 2] - P_[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const d = nx * (N[a] + N[b] + N[c]) + ny * (N[a + 1] + N[b + 1] + N[c + 1]) + nz * (N[a + 2] + N[b + 2] + N[c + 2]);
    if (d < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; flipped++; }
  }
  console.log('flipped', flipped);
}

// --- culling: bottom cut, inner eye cavity far from the opening, parts hidden under dress handled at runtime by the dress mesh
const e = P.eye;
mesh = filterMesh(mesh, (cx, cy, cz) => {
  if (cy < -3.45) return false;
  if (hairCull(cx, cy, cz)) return false;
  if (cy < -1.9 && dressCull(cx, cy, cz)) return false;
  // eye cavity: drop the socket surface that is always hidden behind the eyeball
  const ax = Math.abs(cx);
  const rho = Math.hypot(ax - e.x, cy - e.y, cz - e.z);
  if (rho < e.R + e.gap + 0.006) {
    // keep only near the lid opening
    const fwd = cz - e.z;
    if (fwd < 0.10) return false;
  }
  return true;
});
mesh = removeSmallComponents(mesh, 400);
console.log('filtered verts', mesh.position.length / 3, 'tris', mesh.index.length / 3);

const attrs = computeSkinAttributes(mesh, skinSDF);
const buffers = { position: mesh.position, normal: mesh.normal, index: mesh.index, ...attrs.buffers, ...buildLashes() };
const meta = { fine, P, ear: earAnchor(), eyeL: eyeFrame(1), eyeR: eyeFrame(-1), lid: { up0: lidUpper(0), lo0: lidLower(0) }, ...attrs.meta };
fs.mkdirSync(path.dirname(out), { recursive: true });
const enc = { position: 'q16', normal: 'n8', index: 'vd', skinWeight: 'u8', lash_position: 'q16', lash_normal: 'n8', lash_dp: 'q16d', lash_index: 'vd' };
for (const k of Object.keys(buffers)) { if (k.endsWith('_dp') && k.startsWith('m_')) enc[k] = 'q16d'; if (k.endsWith('_dn')) enc[k] = 'n8half'; if (k.endsWith('_idx')) enc[k] = 'vd'; }
for (const k of Object.keys(buffers)) if (enc[k] === 'n8half') { const a = buffers[k]; const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * 0.5; buffers[k] = o; enc[k] = 'n8'; }
const bin = packBin({ meta, buffers, enc });
fs.writeFileSync(out, bin);
console.log('wrote', out, (bin.length / 1e6).toFixed(2), 'MB', 'total ms', Date.now() - t0);
