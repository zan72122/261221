// 焼き込み: node tools/bake/bake.mjs [--preview]  →  assets/princess.bin
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { mesh } from './mesher.mjs';
import * as H from './head.mjs';
import * as HR from './hair.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const preview = process.argv.includes('--preview');
const HF = preview ? 0.16 : 0.08, HC = preview ? 0.34 : 0.2;

const out = { meshes: {}, arrays: {}, params: {} };
const blobs = []; let offset = 0;
function addBlob(typed) { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const off = offset; blobs.push(b); offset += b.length; const pad = (4 - (offset % 4)) % 4; if (pad) { blobs.push(Buffer.alloc(pad)); offset += pad; } return off; }
function addMesh(name, m, attr) {
  const nv = m.nv, mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) { const p = m.pos[v * 3 + k]; if (p < mn[k]) mn[k] = p; if (p > mx[k]) mx[k] = p; }
  const pq = new Uint16Array(nv * 4), nq = new Int16Array(nv * 4);
  for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) { pq[v * 4 + k] = Math.round((m.pos[v * 3 + k] - mn[k]) / (mx[k] - mn[k]) * 65535); nq[v * 4 + k] = Math.round(m.nrm[v * 3 + k] * 32767); }
  out.meshes[name] = { nv, ni: m.idx.length, raw: !!attr.raw, min: mn, max: mx, pos: addBlob(pq), nrm: addBlob(nq), col: addBlob(attr.col), ext: addBlob(attr.ext), idx: addBlob(m.idx) };
  console.log(`  ${name}: ${nv} verts, ${m.idx.length / 3} tris`);
}
function concat(a, b) {
  const pos = new Float32Array(a.pos.length + b.pos.length), nrm = new Float32Array(pos.length), idx = new Uint32Array(a.idx.length + b.idx.length);
  pos.set(a.pos); pos.set(b.pos, a.pos.length); nrm.set(a.nrm); nrm.set(b.nrm, a.nrm.length); idx.set(a.idx);
  for (let i = 0; i < b.idx.length; i++) idx[a.idx.length + i] = b.idx[i] + a.nv;
  return { pos, nrm, idx, nv: a.nv + b.nv };
}

// ---------------- 肌（顔は細かく、他は粗く）
console.log('skin...');
const FB = { min: [-9.8, -9.9, -4.0], max: [9.8, 5.2, 11.2] };
const inFine = (x, y, z, m = 0) => x > FB.min[0] + m && x < FB.max[0] - m && y > FB.min[1] + m && y < FB.max[1] - m && z > (Math.abs(x) > 6.1 ? FB.min[2] : 1.0) + m && z < FB.max[2] - m && !(Math.abs(x) > 6.1 - m && Math.abs(x) < 6.1 + m && z < 1.0 + m);
const fine = mesh(H.skin, { min: FB.min.map((v) => v - 3 * HF), max: FB.max.map((v) => v + 3 * HF), h: HF }, (x, y, z) => inFine(x, y, z));
const coarse = mesh(H.skin, { min: [-16.4, -34.6, -11.6], max: [16.4, 12.0, 11.6], h: HC }, (x, y, z) => !inFine(x, y, z, HC * 1.3) && y > -33.6);
let sk = concat(fine, coarse);
{ // 髪のキャップに深く隠れる三角形を捨てる
  const hid = new Uint8Array(sk.nv);
  for (let v = 0; v < sk.nv; v++) { const x = sk.pos[v * 3], y = sk.pos[v * 3 + 1], z = sk.pos[v * 3 + 2]; hid[v] = HR.thick(x, y, z) > 0.8 && y - HR.hairlineY(x, z) > 1.6 && H.scalp(x, y, z) < 0.3 ? 1 : 0; }
  const keepI = []; for (let t = 0; t < sk.idx.length; t += 3) { const a = sk.idx[t], b = sk.idx[t + 1], c = sk.idx[t + 2]; if (!(hid[a] && hid[b] && hid[c])) keepI.push(a, b, c); }
  const map = new Int32Array(sk.nv).fill(-1); let nv = 0; for (const i of keepI) if (map[i] < 0) map[i] = nv++;
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
  for (let v = 0; v < sk.nv; v++) if (map[v] >= 0) for (let k = 0; k < 3; k++) { pos[map[v] * 3 + k] = sk.pos[v * 3 + k]; nrm[map[v] * 3 + k] = sk.nrm[v * 3 + k]; }
  console.log(`  culled under hair: ${sk.idx.length / 3 - keepI.length / 3} tris`);
  sk = { pos, nrm, idx: Uint32Array.from(keepI.map((i) => map[i])), nv };
}
{
  const col = new Uint8Array(sk.nv * 4), ext = new Uint8Array(sk.nv * 4);
  for (let v = 0; v < sk.nv; v++) {
    const x = sk.pos[v * 3], y = sk.pos[v * 3 + 1], z = sk.pos[v * 3 + 2], nx = sk.nrm[v * 3], ny = sk.nrm[v * 3 + 1], nz = sk.nrm[v * 3 + 2];
    const s = H.shade(x, y, z, nx, ny, nz); let [ao, thin] = H.aoAndThin(H.skin, x, y, z, nx, ny, nz);
    { // 生え際: 地肌へ髪の根の色がにじむ / 髪の影
      const up = y - HR.hairlineY(x, z);
      if (H.scalp(x, y, z) < 0.35 && up > -1.2) {
        const k = up < 0 ? Math.max(0, 1 + up / 1.2) ** 2 * 0.22 : 0.22 + 0.6 * Math.min(1, up / 0.5);
        s.c[0] += (0.72 - s.c[0]) * k; s.c[1] += (0.52 - s.c[1]) * k; s.c[2] += (0.27 - s.c[2]) * k;
        ao *= 1 - 0.3 * Math.min(1, Math.max(0, up + 0.6));
      }
    }
    col[v * 4] = Math.round(H_sat(s.c[0]) * 255); col[v * 4 + 1] = Math.round(H_sat(s.c[1]) * 255); col[v * 4 + 2] = Math.round(H_sat(s.c[2]) * 255); col[v * 4 + 3] = Math.round(s.gloss * 255);
    ext[v * 4] = Math.round(ao * 255); ext[v * 4 + 1] = Math.round(thin * 255); ext[v * 4 + 2] = Math.round(s.jaw * 255); ext[v * 4 + 3] = s.flag;
  }
  addMesh('skin', sk, { col, ext });
}
function H_sat(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// ---------------- 髪（キャップ・頭皮の毛流れ）
{
  console.log('hair cap...');
  const cap = mesh(HR.cap, { min: [-11, -12, -14], max: [11, 14, 10.5], h: preview ? 0.4 : 0.28 });
  const col = new Uint8Array(cap.nv * 4), ext = new Uint8Array(cap.nv * 4);
  for (let v = 0; v < cap.nv; v++) {
    const x = cap.pos[v * 3], y = cap.pos[v * 3 + 1], z = cap.pos[v * 3 + 2];
    const f = HR.flow(x, y, z, 99);
    col[v * 4] = Math.round((f[0] * 0.5 + 0.5) * 255); col[v * 4 + 1] = Math.round((f[1] * 0.5 + 0.5) * 255); col[v * 4 + 2] = Math.round((f[2] * 0.5 + 0.5) * 255); col[v * 4 + 3] = 255;
    ext[v * 4] = Math.round(HR.capAO(x, y, z) * 255);
  }
  addMesh('haircap', cap, { col, ext, raw: true });
  const st = HR.strands(preview ? 1500 : 3000, 14);
  out.arrays.scalp = { off: addBlob(st), len: st.length, stride: 14 * 3 };
  out.params.GATHER = HR.GATHER;
}
{ const b = H.brows(H.skin, 720); out.arrays.brows = { off: addBlob(b), len: b.length, stride: 8 }; }
Object.assign(out.params, { BUST_DY: H.BUST_DY, EYE: H.EYE, MOUTH: H.MOUTH, JAW_HINGE: H.JAW_HINGE, ALMOND: H.ALMOND, preview });
const json = Buffer.from(JSON.stringify(out)); const jpad = (4 - (json.length % 4)) % 4;
const head = Buffer.alloc(8); head.write('P02B', 0); head.writeUInt32LE(json.length + jpad, 4);
const file = Buffer.concat([head, json, Buffer.alloc(jpad, 0x20), ...blobs]);
const dst = path.resolve(here, '../../assets/princess' + (preview ? '_preview' : '') + '.bin');
fs.writeFileSync(dst, file);
console.log('wrote', dst, (file.length / 1e6).toFixed(2) + ' MB');
