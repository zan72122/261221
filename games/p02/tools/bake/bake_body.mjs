// 体の焼き込み: node tools/bake/bake_body.mjs [--preview]  →  assets/body.bin
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { mesh } from './mesher.mjs';
import { aoAndThin } from './head.mjs';
import * as B from './body.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const preview = process.argv.includes('--preview');
const Q = preview ? 1.6 : 1;

// ---------------- 骨の一覧（中央5 + 左25 + 右25）
const SIDE = ['upperArm', 'elbow', 'foreArm', 'foreTwist', 'hand', 'sleeve'];
for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (let k = 1; k <= 3; k++) SIDE.push(f + k);
SIDE.push('thigh', 'knee', 'shin', 'foot');
const CENTER = ['pelvis', 'spine1', 'spine2', 'chest', 'breath'];
const BONES = [...CENTER, ...SIDE.map((n) => n + 'L'), ...SIDE.map((n) => n + 'R')];
const bIndex = new Map(BONES.map((n, i) => [n, i]));
const fr = B.fingerRig();
const toRoot = (p) => [(p[0] + B.ROOT_OFF[0]) / 100, (p[1] + B.ROOT_OFF[1]) / 100, (p[2] + B.ROOT_OFF[2]) / 100];
const pivotL = (n) => {
  const J = B.J;
  if (n === 'upperArm' || n === 'sleeve') return J.shoulder;
  if (n === 'elbow' || n === 'foreArm' || n === 'foreTwist') return J.elbow;
  if (n === 'hand') return J.wrist;
  if (n === 'thigh') return J.hip; if (n === 'knee' || n === 'shin') return J.knee; if (n === 'foot') return J.ankle;
  const f = fr.find((q) => n.startsWith(q.name)); return f.joints[parseInt(n.slice(-1)) - 1];
};
const bones = BONES.map((n) => {
  let p;
  if (CENTER.includes(n)) p = n === 'breath' ? B.J.chest : B.J[n];
  else { p = pivotL(n.slice(0, -1)); if (n.endsWith('R')) p = [-p[0], p[1], p[2]]; }
  return { name: n, p: toRoot(p) };
});

const out = { meshes: {}, arrays: {}, params: {} };
const blobs = []; let offset = 0;
function addBlob(typed) { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const off = offset; blobs.push(b); offset += b.length; const pad = (4 - (offset % 4)) % 4; if (pad) { blobs.push(Buffer.alloc(pad)); offset += pad; } return off; }
const s255 = (v) => Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255);
function concat(a, b) {
  const pos = new Float32Array(a.pos.length + b.pos.length), nrm = new Float32Array(pos.length), idx = new Uint32Array(a.idx.length + b.idx.length);
  pos.set(a.pos); pos.set(b.pos, a.pos.length); nrm.set(a.nrm); nrm.set(b.nrm, a.nrm.length); idx.set(a.idx);
  for (let i = 0; i < b.idx.length; i++) idx[a.idx.length + i] = b.idx[i] + a.nv;
  return { pos, nrm, idx, nv: a.nv + b.nv };
}
// 使われていない頂点を捨てる
function compact(m) {
  const map = new Int32Array(m.nv).fill(-1); let n = 0;
  for (let i = 0; i < m.idx.length; i++) if (map[m.idx[i]] < 0) map[m.idx[i]] = n++;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), idx = new Uint32Array(m.idx.length);
  for (let v = 0; v < m.nv; v++) { const t = map[v]; if (t < 0) continue; for (let k = 0; k < 3; k++) { pos[t * 3 + k] = m.pos[v * 3 + k]; nrm[t * 3 + k] = m.nrm[v * 3 + k]; } }
  for (let i = 0; i < m.idx.length; i++) idx[i] = map[m.idx[i]];
  return { pos, nrm, idx, nv: n };
}
// name, メッシュ, sdf(AO用), shade(x,y,z,nx,ny,nz)->{c,gloss,metal?,mat?}, weights(x,y,z)->[[骨,重み]], {mirror, skin}
function addMesh(name, m0, sdf, shade, weights, opt = {}) {
  const m = compact(m0);
  const nv = m.nv, mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) { const p = m.pos[v * 3 + k]; if (p < mn[k]) mn[k] = p; if (p > mx[k]) mx[k] = p; }
  const pq = new Uint16Array(nv * 4), nq = new Int16Array(nv * 4), col = new Uint8Array(nv * 4), ext = new Uint8Array(nv * 4), bi = new Uint8Array(nv * 4), bw = new Uint8Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const x = m.pos[v * 3], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2], nx = m.nrm[v * 3], ny = m.nrm[v * 3 + 1], nz = m.nrm[v * 3 + 2];
    for (let k = 0; k < 3; k++) { pq[v * 4 + k] = Math.round((m.pos[v * 3 + k] - mn[k]) / (mx[k] - mn[k]) * 65535); nq[v * 4 + k] = Math.round(m.nrm[v * 3 + k] * 32767); }
    const s = shade(x, y, z, nx, ny, nz); const [ao, thin] = aoAndThin(sdf, x, y, z, nx, ny, nz);
    col[v * 4] = s255(s.c[0]); col[v * 4 + 1] = s255(s.c[1]); col[v * 4 + 2] = s255(s.c[2]); col[v * 4 + 3] = s255(s.gloss);
    ext[v * 4] = s255(ao); ext[v * 4 + 1] = s255(opt.skin ? thin : (s.metal || 0)); ext[v * 4 + 2] = s255(opt.skin ? 0 : (s.mat || 0) / 2); ext[v * 4 + 3] = 0;
    // 重み: 上位4つ、合計255
    let w = weights(x, y, z).map(([n, val]) => [n.endsWith('@R') ? n.slice(0, -2) + 'R' : CENTER.includes(n) ? n : n + 'L', val]);
    w.sort((a, b) => b[1] - a[1]); w = w.slice(0, 4);
    const sum = w.reduce((a, b) => a + b[1], 0) || 1; let acc = 0;
    for (let k = 0; k < 4; k++) {
      if (k < w.length) { const id = bIndex.get(w[k][0]); if (id === undefined) throw new Error('bone? ' + w[k][0]); bi[v * 4 + k] = id; const q = k === w.length - 1 ? 255 - acc : Math.round(w[k][1] / sum * 255); bw[v * 4 + k] = Math.max(0, q); acc += Math.max(0, q); }
    }
  }
  out.meshes[name] = { nv, ni: m.idx.length, mirror: !!opt.mirror, skin: !!opt.skin, min: mn, max: mx, pos: addBlob(pq), nrm: addBlob(nq), col: addBlob(col), ext: addBlob(ext), bi: addBlob(bi), bw: addBlob(bw), idx: addBlob(m.idx) };
  console.log(`  ${name}: ${nv} verts, ${m.idx.length / 3} tris${opt.mirror ? ' (x2 鏡映)' : ''}`);
}

// 腕に沿った箱（ta0..ta1, 親指方向 ±rt, 手のひら方向 ±rn）を囲む範囲
function armBox(ta0, ta1, rt, rn) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const a of [ta0, ta1]) for (const t of [-rt, rt]) for (const n of [-rn, rn]) { const p = B.armWorld(a, t, n); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } }
  return { min: mn.map((v) => v - 0.6), max: mx.map((v) => v + 0.6) };
}
// ---------------- 腕と手
console.log('arm...');
{
  const WR = B.LEN.upper + B.LEN.fore, HF = 0.23 * Q, HC = 0.4 * Q;
  const ta = (x, y, z) => B.armLocal(x, y, z)[0];
  const fine = mesh(B.arm, { ...armBox(WR - 2.5, WR + 13.5, 6.2, 3.6), h: HF }, (x, y, z) => ta(x, y, z) > WR - 1.5);
  const coarse = mesh(B.arm, { ...armBox(0.5, WR + 0.5, 4.6, 4.6), h: HC }, (x, y, z) => { const t = ta(x, y, z); return t > 2.0 && t < WR - 1.5 + HC * 1.3; });
  addMesh('arm', concat(fine, coarse), B.arm, B.armShade, B.armWeights, { mirror: true, skin: true });
}
console.log('sleeve...');
addMesh('sleeve', mesh(B.sleeve, { ...armBox(-3.8, 12.2, 7.4, 7.9), h: 0.42 * Q }), B.sleeve, B.sleeveShade, B.sleeveWeights, { mirror: true });
console.log('bodice...');
addMesh('bodice', mesh(B.bodice, { min: [-17.6, -48.8, -14.4], max: [17.6, -15.7, 8.4], h: 0.48 * Q }), B.bodice, B.bodiceShade, B.bodiceWeights, {});
console.log('bloomers...');
addMesh('bloomers', mesh(B.bloomers, { min: [-19.5, -67.5, -11.8], max: [19.5, -45.2, 7.8], h: 0.8 * Q }), B.bloomers, B.bloomersShade, B.bloomersWeights, {});
console.log('leg...');
{
  const HF = 0.33 * Q, HC = 0.75 * Q, yF = B.J.ankle[1] + 4.5;
  const fine = mesh(B.leg, { min: [0.2, -122.8, -8.4], max: [12.2, yF + 1.5, 13.0], h: HF }, (x, y, z) => y < yF);
  const coarse = mesh(B.leg, { min: [-1.8, yF - 2, -9.4], max: [14.2, -60.0, 6.4], h: HC }, (x, y, z) => y < B.J.hip[1] - 7.5 && y > yF - HC * 1.3);
  addMesh('leg', concat(fine, coarse), B.leg, B.legShade, B.legWeights, { mirror: true });
}

// ---------------- リグの寸法
const J = B.J;
out.params = {
  preview, eyeH: B.EYE_H / 100, rootOff: B.ROOT_OFF.map((v) => v / 100),
  headScale: B.HEAD_S, headOffset: B.HEAD_T.map((v) => v / 100), neck: { yF: B.NECK.yF / 100, yB: B.NECK.yB / 100, xs: B.NECK.xs / 100 },
  bones,
  joints: Object.fromEntries(Object.entries(J).map(([k, v]) => [k, toRoot(v)])),
  dA: B.dA, nA: B.nA, palm: toRoot(B.PALM),
  len: { upper: B.LEN.upper / 100, fore: B.LEN.fore / 100, thigh: B.LEN.thigh / 100, shin: B.LEN.shin / 100 },
  fingers: fr.map((f) => ({ name: f.name, joints: f.joints.map(toRoot), axis: f.axis, dir: f.dir })),
  skirt: { y: (B.SKIRT_Y + B.ROOT_OFF[1]) / 100, c: toRoot(B.SKIRT_C), ring: B.skirtRing(64).map((v) => v / 100) },
  bowKnot: toRoot([0, -43.1, -10.4]),
  buttons: B.BUTTONS.map(toRoot), neckline: B.necklinePath().map(toRoot),
};
const json = Buffer.from(JSON.stringify(out)); const jpad = (4 - (json.length % 4)) % 4;
const head = Buffer.alloc(8); head.write('P02B', 0); head.writeUInt32LE(json.length + jpad, 4);
const file = Buffer.concat([head, json, Buffer.alloc(jpad, 0x20), ...blobs]);
const dst = path.resolve(here, '../../assets/body' + (preview ? '_preview' : '') + '.bin');
fs.writeFileSync(dst, file);
let tris = 0; for (const m of Object.values(out.meshes)) tris += m.ni / 3 * (m.mirror ? 2 : 1);
console.log('wrote', dst, (file.length / 1e6).toFixed(2) + ' MB', 'tris(両側)', tris);
