// tools/sculpt/pack.mjs の容器を読む
const CT = { f32: Float32Array, u32: Uint32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array, i8: Int8Array };
export async function loadBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('load failed ' + url);
  const buf = await res.arrayBuffer();
  const hl = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const base = 4 + hl;
  const arrays = head.arrays.map((a) => new CT[a.type](buf, base + a.off, a.len));
  const resolve = (o) => {
    if (o && typeof o === 'object') {
      if ('$a' in o) return arrays[o.$a];
      if (Array.isArray(o)) return o.map(resolve);
      const r = {}; for (const k in o) r[k] = resolve(o[k]); return r;
    }
    return o;
  };
  return resolve(head.tree);
}
export function decodePos(q, min, max) {
  const out = new Float32Array(q.length);
  const s = [(max[0] - min[0]) / 65535, (max[1] - min[1]) / 65535, (max[2] - min[2]) / 65535];
  for (let i = 0; i < q.length; i += 3) { out[i] = min[0] + q[i] * s[0]; out[i + 1] = min[1] + q[i + 1] * s[1]; out[i + 2] = min[2] + q[i + 2] * s[2]; }
  return out;
}
