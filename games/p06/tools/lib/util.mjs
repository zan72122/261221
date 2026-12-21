export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const g1 = (d, s) => Math.exp(-(d * d) / (s * s));
export const g2 = (dx, dy, sx, sy) => Math.exp(-(dx * dx) / (sx * sx) - (dy * dy) / (sy * sy));
// C1 cubic Hermite spline through sorted [x,y] points (finite-difference tangents), linear extrapolation outside
export function spline(pts0) {
  const pts = pts0.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length; const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const m = new Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) m[i] = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    else if (i === n - 1) m[i] = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]);
    else { const a = (ys[i] - ys[i - 1]) / (xs[i] - xs[i - 1]), b = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]); m[i] = (a * (xs[i + 1] - xs[i]) + b * (xs[i] - xs[i - 1])) / (xs[i + 1] - xs[i - 1]); }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const h = xs[hi] - xs[lo], t = (x - xs[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h * m[lo] + (-2 * t3 + 3 * t2) * ys[hi] + (t3 - t2) * h * m[hi];
  };
}
// write a container: 4 bytes magic 'P06B', uint32 header length, JSON header (utf8, padded to 4), then raw chunks
import fs from 'node:fs';
export function writeBin(file, header, chunks) {
  let off = 0; header.chunks = {};
  const bufs = [];
  for (const [name, arr] of Object.entries(chunks)) {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (b.length % 4)) % 4;
    header.chunks[name] = { off, len: arr.length, type: arr.constructor.name };
    bufs.push(b); if (pad) bufs.push(Buffer.alloc(pad));
    off += b.length + pad;
  }
  let hj = Buffer.from(JSON.stringify(header), 'utf8');
  const hpad = (4 - (hj.length % 4)) % 4; if (hpad) hj = Buffer.concat([hj, Buffer.alloc(hpad, 0x20)]);
  const pre = Buffer.alloc(8); pre.write('P06B', 0, 'ascii'); pre.writeUInt32LE(hj.length, 4);
  fs.writeFileSync(file, Buffer.concat([pre, hj, ...bufs]));
  return off + hj.length + 8;
}
