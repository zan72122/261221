// Bake the hair sculpt into assets/princess_hair.bin
//   node tools/princess/bake_hair.mjs [--h=2.4] [--hc=4.5] [--out=path]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshSDF, refine, bakeAO, filterTris, mergeMeshes, octEncode, writeBin } from './mesher.mjs';
import { clamp, hash3 } from './sdf.mjs';
import * as S from './skin_sdf.mjs';
import { initHair, hairSDF, hairInfo, hairBounds, getLocks, HC } from './hair_sdf.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = +arg('h', 2.4), HCo = +arg('hc', 4.5);
const out = arg('out', path.join(here, '../../assets/princess_hair.bin'));
const t0 = Date.now();
initHair();
const bb = hairBounds();
const YS = S.HEAD[1] - 100;   // split height between the fine (head) and coarse (long) parts
const OV = 4;
console.log('locks', getLocks().length, 'bounds', bb.min.map((v) => v | 0), bb.max.map((v) => v | 0));

const sdfAll = (x, y, z) => hairSDF(x, y, z, 15);
const sdfBack = (x, y, z) => hairSDF(x, y, z, 3);       // cap + head locks + long back hair
const sdfFront = (x, y, z) => hairSDF(x, y, z, 12);     // the two face-framing locks
let fine = meshSDF(sdfAll, [-125, YS - 12, -135], [125, S.HEAD[1] + 150, 128], H, { lip: 1.6 });
console.log('fine raw', fine.pos.length / 3, 'evals', fine.evals, ((Date.now() - t0) / 1000).toFixed(1) + 's');
fine = filterTris(fine, (x, y, z) => y > YS - OV && S.skinSDF(x, y, z) > -2.5);
let coarse = meshSDF(sdfBack, [bb.min[0] - 6, bb.min[1] - 6, bb.min[2] - 6], [bb.max[0] + 6, YS + 14, bb.max[2] + 6], HCo, { lip: 1.6 });
console.log('coarse raw', coarse.pos.length / 3, 'evals', coarse.evals, ((Date.now() - t0) / 1000).toFixed(1) + 's');
coarse = filterTris(coarse, (x, y, z) => y < YS + OV && (y < 1240 || S.skinSDF(x, y, z) > -2.5));
let front = meshSDF(sdfFront, [-125, 1050, -20], [125, YS + 14, 125], +arg('hf', 2.6), { lip: 1.6 });
front = filterTris(front, (x, y, z) => y < YS + OV);
console.log('front', front.pos.length / 3);
const nFine = fine.pos.length / 3, nCoarse = coarse.pos.length / 3;
let mesh = mergeMeshes([fine, coarse, front]);
const part = new Uint8Array(mesh.pos.length / 3); part.fill(1, nFine, nFine + nCoarse); part.fill(2, nFine + nCoarse);
const sdfOf = [sdfAll, sdfBack, sdfFront];
let nrm = new Float32Array(mesh.pos.length);
for (let k = 0; k < 3; k++) {
  const ids = []; for (let v = 0; v < part.length; v++) if (part[v] === k) ids.push(v);
  const pp = new Float32Array(ids.length * 3); ids.forEach((v, i) => { pp[i * 3] = mesh.pos[v * 3]; pp[i * 3 + 1] = mesh.pos[v * 3 + 1]; pp[i * 3 + 2] = mesh.pos[v * 3 + 2]; });
  const nn = refine(sdfOf[k], pp, 0.3, 2);
  ids.forEach((v, i) => { for (let c = 0; c < 3; c++) { mesh.pos[v * 3 + c] = pp[i * 3 + c]; nrm[v * 3 + c] = nn[i * 3 + c]; } });
}

// drop the faces of the long back hair that lie against her back (never seen)
{
  const { pos, idx } = mesh; const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
    if (cy < 1270 && part[a] === 1) {
      const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
      const nx = nrm[a * 3] + nrm[b * 3] + nrm[c * 3], nz = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
      const ix = -cx * 0.35, iz = 30 - cz; const il = Math.hypot(ix, iz) || 1;
      if ((nx * ix + nz * iz) / il / 3 > 0.45) continue;
    }
    keep.push(a, b, c);
  }
  const remap = new Int32Array(pos.length / 3).fill(-1); const np = [], nn = [], npart = []; const ni = new Uint32Array(keep.length);
  for (let t = 0; t < keep.length; t++) { const v = keep[t]; if (remap[v] < 0) { remap[v] = np.length / 3; np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); nn.push(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]); npart.push(part[v]); } ni[t] = remap[v]; }
  mesh = { pos: new Float32Array(np), idx: ni }; nrm = new Float32Array(nn); mesh.part = Uint8Array.from(npart);
}
// soften the stair-steps that surface nets leave along the sharp creases between locks (Taubin smoothing of
// positions, then of normals); border vertices of the open mesh are left alone
{
  const { pos, idx } = mesh; const nv = pos.length / 3;
  const nb = Array.from({ length: nv }, () => new Set()); const ec = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3]; nb[a].add(b); nb[b].add(a);
    const k = a < b ? a * 4194304 + b : b * 4194304 + a; ec.set(k, (ec.get(k) || 0) + 1);
  }
  const border = new Uint8Array(nv);
  for (const [k, c] of ec) if (c === 1) { border[Math.floor(k / 4194304)] = 1; border[k % 4194304] = 1; }
  const pass = (arr, lam, skipBorder) => {
    const out = Float32Array.from(arr);
    for (let v = 0; v < nv; v++) {
      if ((skipBorder && border[v]) || nb[v].size === 0) continue;
      let x = 0, y = 0, z = 0; for (const o of nb[v]) { x += arr[o * 3]; y += arr[o * 3 + 1]; z += arr[o * 3 + 2]; }
      const c = nb[v].size; out[v * 3] += lam * (x / c - arr[v * 3]); out[v * 3 + 1] += lam * (y / c - arr[v * 3 + 1]); out[v * 3 + 2] += lam * (z / c - arr[v * 3 + 2]);
    }
    return out;
  };
  let p2 = mesh.pos;
  for (let it = 0; it < 3; it++) { p2 = pass(p2, 0.55, true); p2 = pass(p2, -0.38, true); }
  mesh.pos = p2;
  let n2 = nrm; for (let it = 0; it < 2; it++) n2 = pass(n2, 0.6, false);
  for (let v = 0; v < nv; v++) { const l = Math.hypot(n2[v * 3], n2[v * 3 + 1], n2[v * 3 + 2]) || 1; n2[v * 3] /= l; n2[v * 3 + 1] /= l; n2[v * 3 + 2] /= l; }
  nrm = n2;
}
const n = mesh.pos.length / 3;
const sdfAO = (x, y, z) => Math.min(hairSDF(x, y, z), S.skinSDF(x, y, z));
const ao = bakeAO(sdfAO, mesh.pos, nrm, [4, 10, 22, 40], 0.95);
const flow = new Float32Array(n * 3);
const hairA = new Int16Array(n * 4), hairB = new Uint8Array(n * 4);
for (let v = 0; v < n; v++) {
  const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
  const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
  const info = hairInfo(x, y, z, [15, 3, 12][mesh.part[v]]);
  let T, across, t, rand, group;
  if (info && info.d < 9) { T = info.T; across = info.across; t = info.t; rand = info.rand; group = info.group; }
  else {
    // scalp cap: flow away from the crown / part, down along the surface
    const hx = x - HC[0], hy = y - HC[1], hz = z - HC[2];
    const cx = 14 - hx, cy = 95 - hy, cz = -30 - hz;      // towards the whorl
    T = [-cx, -cy, -cz]; across = Math.atan2(hx, hz + 20) * 85; t = 0.15; rand = 0.37 + 0.2 * hash3(Math.round(across / 9), 0, 0); group = 0;
    void cy;
  }
  // project the flow on the surface
  const dn = T[0] * nx + T[1] * ny + T[2] * nz;
  let fx = T[0] - nx * dn, fy = T[1] - ny * dn, fz = T[2] - nz * dn; const fl = Math.hypot(fx, fy, fz) || 1;
  flow[v * 3] = fx / fl; flow[v * 3 + 1] = fy / fl; flow[v * 3 + 2] = fz / fl;
  hairA[v * 4] = Math.round(clamp(across / 64, -1, 1) * 32767);
  hairA[v * 4 + 1] = Math.round(clamp(t, 0, 1) * 32767);
  hairA[v * 4 + 2] = Math.round(clamp(ao[v], 0, 1) * 32767);
  hairA[v * 4 + 3] = Math.round(clamp(rand, 0, 1) * 32767);
  hairB[v * 4] = group; hairB[v * 4 + 1] = 0; hairB[v * 4 + 2] = 0; hairB[v * 4 + 3] = 0;
}
// candidate anchor points for flowers: outer surface points, spread over the hair
const anchors = [];
{
  let tries = 0;
  while (anchors.length < 60 && tries < 200000) {
    tries++;
    const v = Math.floor(hash3(tries, 1.3, 7.7) * n);
    const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2];
    const nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    if (ao[v] < 0.8) continue;
    // want points visible from the front/sides around the head and on the outer back
    const frontish = nz > 0.15 || Math.abs(nx) > 0.6;
    if (y > 1330 ? !(frontish && ny > -0.3) : !(nz < -0.3 || Math.abs(nx) > 0.5)) continue;
    if (y > S.HEAD[1] + 80 && Math.abs(x) < 60 && z > -20) continue;   // crown area is taken
    let ok = true; for (const a of anchors) { if (Math.hypot(a[0] - x, a[1] - y, a[2] - z) < (y > 1330 ? 34 : 70)) { ok = false; break; } }
    if (!ok) continue;
    anchors.push([x, y, z, nx, ny, nz, hairB[v * 4]]);
  }
}
const pos = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) pos[i] = mesh.pos[i] * 0.001;
const bytes = writeBin(out, {
  hair: {
    attrs: {
      position: { data: pos, size: 3 }, normalOct: { data: octEncode(nrm), size: 2, norm: true }, flowOct: { data: octEncode(flow), size: 2, norm: true },
      hairA: { data: hairA, size: 4, norm: true }, hairB: { data: hairB, size: 4 },
    },
    index: mesh.idx, meta: { nFine },
  },
}, { anchors: anchors.map((a) => [a[0] * 0.001, a[1] * 0.001, a[2] * 0.001, a[3], a[4], a[5], a[6]].map((v) => +v.toFixed(4))) });
console.log('wrote', out, (bytes / 1e6).toFixed(2) + 'MB', n, 'verts', mesh.idx.length / 3, 'tris', 'anchors', anchors.length, ((Date.now() - t0) / 1000).toFixed(1) + 's');
