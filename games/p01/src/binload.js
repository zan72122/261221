// loader for the packed binary format produced by tools/mesher.mjs packBin()
const TYPES = { Float32Array, Uint32Array, Uint16Array, Uint8Array, Int8Array, Int16Array, Int32Array };
export async function loadBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('load failed ' + url);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen)));
  const base = 8 + hlen;
  const out = { meta: header.meta, buffers: {} };
  for (const [name, d] of Object.entries(header.buffers)) {
    const T = TYPES[d.type];
    const raw = new T(buf, base + d.offset, d.length);
    let arr = raw;
    if (d.enc === 'q16') { arr = new Float32Array(d.length); const sc = (d.max - d.min) / 65535; for (let i = 0; i < d.length; i++) arr[i] = d.min + raw[i] * sc; }
    else if (d.enc === 'q16d') { arr = new Float32Array(d.length); const sc = d.max / 32767; for (let i = 0; i < d.length; i++) arr[i] = raw[i] * sc; }
    else if (d.enc === 'vd') { arr = new Uint32Array(d.count); let p = 0, prev = 0; for (let i = 0; i < d.count; i++) { let z = 0, mul = 1, b; do { b = raw[p++]; z += (b & 127) * mul; mul *= 128; } while (b & 128); const dl = (z % 2) ? -(z + 1) / 2 : z / 2; prev += dl; arr[i] = prev; } }
    // 'n8' / 'u8' stay as normalised integer arrays
    out.buffers[name] = arr;
  }
  return out;
}
