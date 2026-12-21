// まとめて1つのバイナリに書く: [magic 'P09B'][jsonLen u32][json][payload]
import fs from 'node:fs';
const TYPES = [[Float32Array, 'f32'], [Int16Array, 'i16'], [Uint16Array, 'u16'], [Int8Array, 'i8'], [Uint8Array, 'u8'], [Uint32Array, 'u32'], [Int32Array, 'i32']];
const typeOf = (a) => { for (const [C, n] of TYPES) if (a instanceof C) return n; throw new Error('type?'); };
export function writeBin(file, meshes) {
  const chunks = []; let off = 0;
  const put = (arr) => { const o = off; const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(buf); off += buf.length; const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } return o; };
  const head = { meshes: {} };
  for (const name of Object.keys(meshes)) {
    const m = meshes[name], hm = { attrs: {}, extra: m.extra || {} };
    for (const an of Object.keys(m.attrs)) { const a = m.attrs[an]; hm.attrs[an] = { type: typeOf(a.array), itemSize: a.itemSize, normalized: !!a.normalized, offset: put(a.array), count: a.array.length }; }
    if (m.index) hm.index = { type: typeOf(m.index), offset: put(m.index), count: m.index.length };
    head.meshes[name] = hm;
  }
  let json = Buffer.from(JSON.stringify(head), 'utf8');
  const pad = (4 - (json.length % 4)) % 4; if (pad) json = Buffer.concat([json, Buffer.alloc(pad, 32)]);
  const pre = Buffer.alloc(8); pre.write('P09B', 0, 'latin1'); pre.writeUInt32LE(json.length, 4);
  fs.writeFileSync(file, Buffer.concat([pre, json, ...chunks]));
  return 8 + json.length + off;
}
