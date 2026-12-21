import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeAxis, surfaceNets, filterMesh, removeSmallComponents, packBin } from './mesher.mjs';
import { dressSDF, sleeveSDF, necklineY, SLEEVE_C } from './dress_sdf.mjs';
import { sdBody } from './head_sdf.mjs';
import { breathDeform } from './head_attrs.mjs';
import { smoothstep, clamp, v3 } from './sdf.mjs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(__dirname, '../assets/dress.bin');
const sp = parseFloat(process.argv[3] || '0.018');
const xs = makeAxis(-2.0, 2.0, () => sp), ys = makeAxis(-3.6, -1.7, () => sp), zs = makeAxis(-1.35, 0.75, () => sp);
let m = surfaceNets(dressSDF, xs, ys, zs, { lipschitz: 2.2, block: 6, gradEps: 0.004, maxMove: sp * 0.6 });
{ const P_ = m.position, N = m.normal, I = m.index;
  for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P_[b] - P_[a], uy = P_[b + 1] - P_[a + 1], uz = P_[b + 2] - P_[a + 2], vx = P_[c] - P_[a], vy = P_[c + 1] - P_[a + 1], vz = P_[c + 2] - P_[a + 2];
    if ((uy * vz - uz * vy) * N[a] + (uz * vx - ux * vz) * N[a + 1] + (ux * vy - uy * vx) * N[a + 2] < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; } } }
m = filterMesh(m, (cx, cy, cz) => cy > -3.45 && sdBody(cx, cy, cz) > -0.012);
m = removeSmallComponents(m, 200);
const nv = m.position.length / 3;
// attributes: dmask = (sleeve, trim, ao, _)
const dmask = new Uint8Array(nv * 4);
const bdp = new Float32Array(nv * 3);
const tmp = [0, 0, 0];
for (let v = 0; v < nv; v++) {
  const x = m.position[v * 3], y = m.position[v * 3 + 1], z = m.position[v * 3 + 2];
  const ax = Math.abs(x);
  const sl = smoothstep(0.03, -0.01, sleeveSDF(x, y, z));
  const edge = y - necklineY(ax, z);
  const trim = smoothstep(-0.105, -0.085, edge) * (1 - sl);
  const nx = m.normal[v * 3], ny = m.normal[v * 3 + 1], nz = m.normal[v * 3 + 2];
  let ao = 0; for (const h of [0.03, 0.08, 0.16]) ao += clamp(Math.min(dressSDF(x + nx * h, y + ny * h, z + nz * h)) / h, 0, 1); ao /= 3;
  dmask[v * 4] = Math.round(sl * 255); dmask[v * 4 + 1] = Math.round(trim * 255); dmask[v * 4 + 2] = Math.round(ao * 255); dmask[v * 4 + 3] = 255;
  breathDeform(x, y, z, 1, tmp);
  bdp[v * 3] = tmp[0] - x; bdp[v * 3 + 1] = tmp[1] - y; bdp[v * 3 + 2] = tmp[2] - z;
}
// corset lacing: crossing ribbons down the front centre (true tubes)
const lace = { pos: [], nrm: [], idx: [] };
function grad(f, x, y, z, h = 0.006) { return v3.norm([f(x + h, y, z) - f(x - h, y, z), f(x, y + h, z) - f(x, y - h, z), f(x, y, z + h) - f(x, y, z - h)]); }
function surfZ(x, y) { let lo = -0.2, hi = 1.2; for (let i = 0; i < 26; i++) { const mid = 0.5 * (lo + hi); if (dressSDF(x, y, mid) < 0) lo = mid; else hi = mid; } return lo; }
function tubeSeg(a, b, r) {
  const base = lace.pos.length / 3, SEG = 8, SIDES = 6;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG; const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; const z = surfZ(x, y) + r * 0.7 + 0.012 * Math.sin(t * Math.PI);
    const T = v3.norm([b[0] - a[0], b[1] - a[1], 0]); const up = [0, 0, 1]; const side = v3.norm(v3.cross(T, up));
    for (let k = 0; k < SIDES; k++) { const an = k / SIDES * Math.PI * 2, ca = Math.cos(an), sa = Math.sin(an);
      lace.pos.push(x + side[0] * ca * r * 1.6, y + side[1] * ca * r * 1.6, z + sa * r * 0.6);
      const n = v3.norm([side[0] * ca * 0.6, side[1] * ca * 0.6, sa * 1.6]); lace.nrm.push(n[0], n[1], n[2]); }
  }
  for (let i = 0; i < SEG; i++) for (let k = 0; k < SIDES; k++) { const a0 = base + i * SIDES + k, a1 = base + i * SIDES + (k + 1) % SIDES, b0 = a0 + SIDES, b1 = a1 + SIDES; lace.idx.push(a0, a1, b0, a1, b1, b0); }
}
for (let i = 0; i < 6; i++) { const y0 = -2.52 - i * 0.165, y1 = y0 - 0.165, w = 0.135 - i * 0.004; tubeSeg([-w, y0], [w, y1], 0.012); tubeSeg([w, y0], [-w, y1], 0.012); }
const lacePos = Float32Array.from(lace.pos), laceBdp = new Float32Array(lacePos.length);
for (let v = 0; v < lacePos.length / 3; v++) { breathDeform(lacePos[v * 3], lacePos[v * 3 + 1], lacePos[v * 3 + 2], 1, tmp); laceBdp[v * 3] = tmp[0] - lacePos[v * 3]; laceBdp[v * 3 + 1] = tmp[1] - lacePos[v * 3 + 1]; laceBdp[v * 3 + 2] = tmp[2] - lacePos[v * 3 + 2]; }
const bin = packBin({ meta: { SLEEVE_C }, buffers: { position: m.position, normal: m.normal, index: m.index, dmask, lace_position: lacePos, lace_normal: Float32Array.from(lace.nrm), lace_index: Uint32Array.from(lace.idx) }, enc: { position: 'q16', normal: 'n8', index: 'vd', lace_normal: 'n8', lace_index: 'vd' } });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, bin);
console.log('dress verts', nv, 'tris', m.index.length / 3, 'lace verts', lacePos.length / 3, (bin.length / 1e6).toFixed(2), 'MB');
