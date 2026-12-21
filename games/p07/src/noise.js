// 起動時に作る手続きノイズのテクスチャ（タイル可能）
import * as THREE from '../lib/three.module.js';

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const rng = mulberry;

// 周期 P の格子値ノイズ（2D）
function valueNoise2(P, seed) {
  const r = mulberry(seed); const g = new Float32Array(P * P);
  for (let i = 0; i < P * P; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y); const fx = x - xi, fy = y - yi;
    const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P, x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = g[y0 * P + x0], b = g[y0 * P + x1], c = g[y1 * P + x0], d = g[y1 * P + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
function valueNoise3(P, seed) {
  const r = mulberry(seed); const g = new Float32Array(P * P * P);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const w = (i) => ((i % P) + P) % P;
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), s = fz * fz * (3 - 2 * fz);
    const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1), z0 = w(zi), z1 = w(zi + 1);
    const L = (a, b, t) => a + (b - a) * t;
    const p = (X, Y, Z) => g[(Z * P + Y) * P + X];
    return L(L(L(p(x0, y0, z0), p(x1, y0, z0), u), L(p(x0, y1, z0), p(x1, y1, z0), u), v),
      L(L(p(x0, y0, z1), p(x1, y0, z1), u), L(p(x0, y1, z1), p(x1, y1, z1), u), v), s);
  };
}

export function makeNoiseTextures() {
  const S = 256;
  // fbm（R）と細かい fbm（B）
  const oct = [4, 8, 16, 32, 64].map((p, i) => valueNoise2(p, 11 + i * 7));
  const octB = [16, 32, 64, 128].map((p, i) => valueNoise2(p, 91 + i * 5));
  const fbm = new Float32Array(S * S), fbmB = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 0, w = 0.5, n = 0;
    for (let o = 0; o < oct.length; o++) { const p = [4, 8, 16, 32, 64][o]; a += oct[o](x / S * p, y / S * p) * w; n += w; w *= 0.5; }
    fbm[y * S + x] = a / n;
    a = 0; w = 0.5; n = 0;
    for (let o = 0; o < octB.length; o++) { const p = [16, 32, 64, 128][o]; a += octB[o](x / S * p, y / S * p) * w; n += w; w *= 0.55; }
    fbmB[y * S + x] = a / n;
  }
  // ウォーリー（G）: 泡の粒。2 スケールを合成
  const worley = (C, seed) => {
    const r = mulberry(seed); const px = new Float32Array(C * C), py = new Float32Array(C * C);
    for (let i = 0; i < C * C; i++) { px[i] = r(); py[i] = r(); }
    const out = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = x / S * C, fy = y / S * C; const cx = Math.floor(fx), cy = Math.floor(fy);
      let d1 = 9, d2 = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const ix = ((cx + i) % C + C) % C, iy = ((cy + j) % C + C) % C;
        const dx = cx + i + px[iy * C + ix] - fx, dy = cy + j + py[iy * C + ix] - fy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      out[y * S + x] = Math.min(1, (d2 - d1) * 1.6); // セルの壁が 0、中心が 1
    }
    return out;
  };
  const w1 = worley(12, 5), w2 = worley(31, 6);
  const r = mulberry(1234);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = Math.max(0, Math.min(255, (fbm[i] - 0.5) * 1.9 * 255 + 128));
    // 泡: 壁が白い網目（1 - cell）
    const cells = 1 - Math.pow(w1[i], 0.55) * 0.75 - Math.pow(w2[i], 0.6) * 0.25;
    data[i * 4 + 1] = Math.max(0, Math.min(255, cells * 255));
    data[i * 4 + 2] = Math.max(0, Math.min(255, (fbmB[i] - 0.5) * 2.2 * 255 + 128));
    data[i * 4 + 3] = (r() * 255) | 0;
  }
  const tex2 = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex2.wrapS = tex2.wrapT = THREE.RepeatWrapping; tex2.magFilter = THREE.LinearFilter; tex2.minFilter = THREE.LinearMipmapLinearFilter;
  tex2.generateMipmaps = true; tex2.anisotropy = 4; tex2.needsUpdate = true;

  // さざ波の勾配（RG）: fbm の差分
  const gd = new Uint8Array(S * S * 4);
  const h = (x, y) => fbmB[((y + S) % S) * S + ((x + S) % S)] * 0.6 + fbm[((y + S) % S) * S + ((x + S) % S)] * 0.4;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 9, dy = (h(x, y + 1) - h(x, y - 1)) * 9;
    const i = (y * S + x) * 4;
    gd[i] = Math.max(0, Math.min(255, dx * 127 + 128)); gd[i + 1] = Math.max(0, Math.min(255, dy * 127 + 128));
    gd[i + 2] = (h(x, y) * 255) | 0; gd[i + 3] = 255;
  }
  const texG = new THREE.DataTexture(gd, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  texG.wrapS = texG.wrapT = THREE.RepeatWrapping; texG.magFilter = THREE.LinearFilter; texG.minFilter = THREE.LinearMipmapLinearFilter;
  texG.generateMipmaps = true; texG.anisotropy = 4; texG.needsUpdate = true;

  // 3D（霧のむら）
  const T = 32; const n3a = valueNoise3(4, 3), n3b = valueNoise3(8, 4), n3c = valueNoise3(16, 5);
  const d3 = new Uint8Array(T * T * T);
  for (let z = 0; z < T; z++) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const v = n3a(x / T * 4, y / T * 4, z / T * 4) * 0.55 + n3b(x / T * 8, y / T * 8, z / T * 8) * 0.3 + n3c(x / T * 16, y / T * 16, z / T * 16) * 0.15;
    d3[(z * T + y) * T + x] = Math.max(0, Math.min(255, (v - 0.5) * 2.2 * 255 + 128));
  }
  const tex3 = new THREE.Data3DTexture(d3, T, T, T);
  tex3.format = THREE.RedFormat; tex3.type = THREE.UnsignedByteType;
  tex3.wrapS = tex3.wrapT = tex3.wrapR = THREE.RepeatWrapping; tex3.magFilter = tex3.minFilter = THREE.LinearFilter;
  tex3.unpackAlignment = 1; tex3.needsUpdate = true;

  return { tex2, texG, tex3 };
}
