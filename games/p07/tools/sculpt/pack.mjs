// バイナリ容器: [u32 ヘッダ長][JSON ヘッダ(4 バイト境界まで空白埋め)][配列の連結(各 4 バイト境界)]
// ヘッダ = { arrays: [{off, len, type}], tree: 任意の JSON（配列参照は {"$a": 番号}） }
import fs from 'node:fs';
const TYPES = { Float32Array: 'f32', Uint32Array: 'u32', Uint16Array: 'u16', Int16Array: 'i16', Uint8Array: 'u8', Int8Array: 'i8' };
export class Packer {
  constructor() { this.arrays = []; this.bufs = []; this.off = 0; }
  arr(ta) {
    const type = TYPES[ta.constructor.name]; if (!type) throw new Error('type ' + ta.constructor.name);
    const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength);
    const pad = (4 - (b.length % 4)) % 4;
    this.arrays.push({ off: this.off, len: ta.length, type });
    this.bufs.push(b); if (pad) this.bufs.push(Buffer.alloc(pad));
    this.off += b.length + pad;
    return { $a: this.arrays.length - 1 };
  }
  write(file, tree) {
    let hs = JSON.stringify({ arrays: this.arrays, tree });
    while (Buffer.byteLength(hs) % 4) hs += ' ';
    const hb = Buffer.from(hs), len = Buffer.alloc(4); len.writeUInt32LE(hb.length, 0);
    fs.writeFileSync(file, Buffer.concat([len, hb, ...this.bufs]));
    return 4 + hb.length + this.off;
  }
}
// 量子化の補助
export function quantPos(pos) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[i + c]); mx[c] = Math.max(mx[c], pos[i + c]); }
  const q = new Uint16Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) q[i + c] = Math.round((pos[i + c] - mn[c]) / Math.max(mx[c] - mn[c], 1e-9) * 65535);
  return { q, min: mn, max: mx };
}
export function quantNor(nor) {
  const q = new Int16Array(nor.length);
  for (let i = 0; i < nor.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, nor[i])) * 32767);
  return q;
}
export function quantU8(a, scale = 1) {
  const q = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) q[i] = Math.round(Math.max(0, Math.min(1, a[i] * scale)) * 255);
  return q;
}
