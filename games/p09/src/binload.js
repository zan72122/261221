// まとめバイナリ（tools/bake/binio.mjs の形式）を読んで BufferGeometry にする
import { THREE } from './gl.js';
const CT = { f32: Float32Array, i16: Int16Array, u16: Uint16Array, i8: Int8Array, u8: Uint8Array, u32: Uint32Array, i32: Int32Array };
export async function loadBin(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf);
  const jl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)));
  const base = 8 + jl;
  const out = {};
  for (const name of Object.keys(head.meshes)) {
    const m = head.meshes[name];
    const geo = new THREE.BufferGeometry();
    const raw = {};
    for (const an of Object.keys(m.attrs)) {
      const a = m.attrs[an];
      const arr = new CT[a.type](buf, base + a.offset, a.count);
      raw[an] = arr;
      geo.setAttribute(an, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
    }
    if (m.index) geo.setIndex(new THREE.BufferAttribute(new CT[m.index.type](buf, base + m.index.offset, m.index.count), 1));
    out[name] = { geo, extra: m.extra || {}, raw };
  }
  return out;
}
