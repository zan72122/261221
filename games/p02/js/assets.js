// assets.js — 焼き込みバイナリ(P02B)の読み込み
import { THREE } from './core.js';

export async function loadBin(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)));
  const base = 8 + jl;
  const meshes = {};
  for (const [name, m] of Object.entries(meta.meshes)) {
    const pq = new Uint16Array(buf, base + m.pos, m.nv * 4), nq = new Int16Array(buf, base + m.nrm, m.nv * 4);
    const cq = new Uint8Array(buf, base + m.col, m.nv * 4), eq = new Uint8Array(buf, base + m.ext, m.nv * 4);
    const pos = new Float32Array(m.nv * 3), nrm = new Float32Array(m.nv * 3), col = new Float32Array(m.nv * 3), ext = new Float32Array(m.nv * 4);
    const S = 0.01;   // cm → m
    for (let v = 0; v < m.nv; v++) {
      for (let k = 0; k < 3; k++) {
        pos[v * 3 + k] = (m.min[k] + pq[v * 4 + k] / 65535 * (m.max[k] - m.min[k])) * S;
        nrm[v * 3 + k] = nq[v * 4 + k] / 32767;
        const c = cq[v * 4 + k] / 255; col[v * 3 + k] = m.raw ? c * 2 - 1 : c < 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);   // sRGB→線形（raw は方向ベクトル）
      }
      ext[v * 4] = eq[v * 4] / 255; ext[v * 4 + 1] = eq[v * 4 + 1] / 255; ext[v * 4 + 2] = eq[v * 4 + 2] / 255; ext[v * 4 + 3] = cq[v * 4 + 3] / 255;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aExt', new THREE.BufferAttribute(ext, 4));   // x=AO y=薄さ z=あごの重み w=つや
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf.slice(base + m.idx, base + m.idx + m.ni * 4)), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    meshes[name] = g;
  }
  const arrays = {};
  for (const [name, a] of Object.entries(meta.arrays || {})) arrays[name] = { data: new Float32Array(buf.slice(base + a.off, base + a.off + a.len * 4)), stride: a.stride, count: a.len / a.stride };
  return { meshes, arrays, params: meta.params };
}
