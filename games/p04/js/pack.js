// Loader for the baked mesh packs written by tools/sdflib.mjs (Pack).
import * as THREE from '../lib/three.module.min.js';

const TYPES = { f32: Float32Array, i8: Int8Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array };
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const S2L = new Float32Array(256);
for (let i = 0; i < 256; i++) S2L[i] = s2l(i / 255);

export async function loadPack(url) {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  const hl = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const base = 4 + hl;
  const out = { extra: header.extra || {}, geo: {}, meta: {} };
  for (const [name, m] of Object.entries(header.meshes)) {
    const g = new THREE.BufferGeometry();
    const nv = m.nv;
    for (const [k, a] of Object.entries(m.attrs)) {
      const src = new TYPES[a.type](buf, base + a.off, a.n);
      if (k === 'color') {
        // sRGB u8 -> linear float; alpha (if any) stays linear (baked AO)
        const size = a.size, dst = new Float32Array(a.n);
        for (let i = 0; i < a.n; i++) dst[i] = i % size === 3 ? src[i] / 255 : S2L[src[i]];
        g.setAttribute('color', new THREE.BufferAttribute(dst, size));
      } else if (k === 'position') {
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(src), 3));
      } else {
        g.setAttribute(k, new THREE.BufferAttribute(src.slice(), a.size, a.norm));
      }
    }
    if (m.index) g.setIndex(new THREE.BufferAttribute(new TYPES[m.index.type](buf, base + m.index.off, m.index.n).slice(), 1));
    if (m.morphs && m.morphs.length) {
      const mp = [], mn = [], names = [];
      for (const mo of m.morphs) {
        const ids = new Uint32Array(buf, base + mo.ids, mo.count);
        const dp = new Float32Array(buf, base + mo.dp, mo.count * 3);
        const dn = new Float32Array(buf, base + mo.dn, mo.count * 3);
        const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
        for (let i = 0; i < mo.count; i++) {
          const v = ids[i] * 3;
          P[v] = dp[i * 3]; P[v + 1] = dp[i * 3 + 1]; P[v + 2] = dp[i * 3 + 2];
          N[v] = dn[i * 3]; N[v + 1] = dn[i * 3 + 1]; N[v + 2] = dn[i * 3 + 2];
        }
        mp.push(new THREE.BufferAttribute(P, 3)); mn.push(new THREE.BufferAttribute(N, 3)); names.push(mo.name);
      }
      g.morphAttributes.position = mp; g.morphAttributes.normal = mn;
      g.morphTargetsRelative = true;
      g.userData.morphNames = names;
    }
    g.computeBoundingSphere(); g.computeBoundingBox();
    out.geo[name] = g; out.meta[name] = m.meta || {};
  }
  return out;
}

// set morph influences by name on a mesh built from a pack geometry
export function setMorph(mesh, name, v) {
  const names = mesh.geometry.userData.morphNames;
  if (!names) return;
  const i = names.indexOf(name);
  if (i >= 0) mesh.morphTargetInfluences[i] = v;
}
