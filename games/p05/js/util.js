// Small shared math helpers (CPU side).
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const saturate = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = saturate((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const TAU = Math.PI * 2;

// Deterministic PRNG (mulberry32).  rng() -> [0,1)
export function makeRng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.sign = () => (f() < 0.5 ? -1 : 1);
  f.int = (n) => Math.floor(f() * n);
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

function ihash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Value noise in [0,1]
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const c000 = ihash(xi, yi, zi), c100 = ihash(xi + 1, yi, zi), c010 = ihash(xi, yi + 1, zi), c110 = ihash(xi + 1, yi + 1, zi);
  const c001 = ihash(xi, yi, zi + 1), c101 = ihash(xi + 1, yi, zi + 1), c011 = ihash(xi, yi + 1, zi + 1), c111 = ihash(xi + 1, yi + 1, zi + 1);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx, x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}
export function fbm(x, y, z, oct = 3) {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, y, z); n += a; x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; z = z * 2.03 + 3.1; a *= 0.5; }
  return s / n;
}

// Growable typed buffer for building geometry without knowing sizes up front.
export class FloatBuf {
  constructor(cap = 1024) { this.a = new Float32Array(cap); this.n = 0; }
  ensure(extra) { if (this.n + extra > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + extra)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  push1(x) { this.ensure(1); this.a[this.n++] = x; }
  push2(x, y) { this.ensure(2); const a = this.a; a[this.n++] = x; a[this.n++] = y; }
  push3(x, y, z) { this.ensure(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  push4(x, y, z, w) { this.ensure(4); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; a[this.n++] = w; }
  done() { return this.a.slice(0, this.n); }
}
export class UintBuf {
  constructor(cap = 1024) { this.a = new Uint32Array(cap); this.n = 0; }
  ensure(extra) { if (this.n + extra > this.a.length) { const b = new Uint32Array(Math.max(this.a.length * 2, this.n + extra)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  push3(x, y, z) { this.ensure(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  done() { return this.a.slice(0, this.n); }
}
