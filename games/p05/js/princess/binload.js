// Loader for the 'PR05' baked mesh container written by tools/princess/mesher.mjs
const CT = { f32: Float32Array, u32: Uint32Array, i16: Int16Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array };
export async function loadBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('princess asset missing: ' + url);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x35305250) throw new Error('bad princess asset: ' + url);
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen)));
  const base = 8 + hlen;
  const out = { meta: header.meta, sections: {} };
  for (const [name, s] of Object.entries(header.sections)) {
    const sec = { attrs: {}, meta: s.meta, index: null };
    for (const [an, a] of Object.entries(s.attrs)) sec.attrs[an] = { data: new CT[a.type](buf, base + a.offset, a.count), size: a.size, norm: a.norm };
    if (s.index) sec.index = new Uint32Array(buf, base + s.index.offset, s.index.count);
    out.sections[name] = sec;
  }
  return out;
}
// Int16 octahedral -> Float32 unit normals
export function octDecode(oct) {
  const n = oct.length / 2; const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = oct[i * 2] / 32767, y = oct[i * 2 + 1] / 32767;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), oy = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = ox; y = oy; }
    const l = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
  }
  return out;
}
