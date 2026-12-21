// Loader for the baked binary containers written by tools/lib/util.mjs (writeBin)
const TYPES = { Float32Array, Uint16Array, Int16Array, Uint8Array, Int8Array, Uint32Array };
export async function loadBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('load failed ' + url);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  const hl = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl;
  const out = { header };
  for (const [name, c] of Object.entries(header.chunks)) {
    const T = TYPES[c.type];
    out[name] = new T(buf, base + c.off, c.len);
  }
  return out;
}
