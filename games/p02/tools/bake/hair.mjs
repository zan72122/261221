// 髪: 頭を覆うキャップ(下地)と、頭皮からうなじの結び目へ流れる毛の経路
import { smin, smax, sat, mix, sstep, gauss, sphere, ellipsoid, clamp } from './sdf.mjs';
import { scalp, skin } from './head.mjs';

export const GATHER = [0, -5.6, -9.4];     // うなじの結び目（ここから三つ編みが下がる）
const PART_X = 1.7;                         // 分け目（姫の左寄り）
// 生え際の高さ: phi=正面からの方位角(度, 0=正面 180=後ろ)
const HL = [[0, 7.0], [30, 6.7], [52, 5.5], [66, 3.7], [75, 2.1], [80, 1.1], [85, 1.5], [100, 1.8], [108, -1.0], [116, -4.0], [135, -6.2], [180, -7.2]];
export function hairlineY(x, z) {
  const phi = Math.atan2(Math.abs(x), z) * 180 / Math.PI;
  let i = 0; while (i < HL.length - 2 && phi >= HL[i + 1][0]) i++;
  const a = HL[i], b = HL[i + 1]; let f = sat((phi - a[0]) / (b[0] - a[0])); f = f * f * (3 - 2 * f);
  return a[1] + (b[1] - a[1]) * f;
}
// 髪の厚み（頭皮からの高さ）
export function thick(x, y, z) {
  const up = y - hairlineY(x, z);
  let t = 1.15 + 1.25 * gauss(Math.hypot(x - 1.0, y - 9.6, z - 4.2), 4.6) + 0.7 * gauss(Math.hypot(x, y - 6.5, z + 7.5), 5.5);
  return 0.1 + t * sstep(-0.1, 2.4, up);
}
export function cap(x, y, z) {
  const up = y - hairlineY(x, z);
  let d = scalp(x, y, z) - thick(x, y, z);
  d = smax(d, -up * 0.8 - 0.05, 0.5);
  d = smin(d, sphere(x, y, z, GATHER[0], GATHER[1] + 0.2, GATHER[2] + 0.9, 2.5), 1.6);     // 結び目のふくらみ
  d = smax(d, -(skin(x, y, z) + 0.05), 0.15);                                              // 肌の内側へは入らない
  return d;
}
const grad = (f, x, y, z, e = 0.05) => { const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l]; };
// 毛流れ: 面に沿ってうなじへ。こめかみは耳の上を回る。前髪は分け目から左右へ流れてから後ろへ
export function flow(x, y, z, age) {
  const n = grad(scalp, x, y, z);
  const side = x < 0 ? -1 : 1, ax = Math.abs(x);
  // 耳の上の経由点
  const wv = sstep(-2.6, 0.5, z) * sstep(3.8, 5.6, ax) * sstep(6.5, 2.0, y);
  const tx = mix(GATHER[0], side * 6.5, wv), ty = mix(GATHER[1], 2.9, wv), tz = mix(GATHER[2], -3.6, wv);
  let gx = tx - x, gy = ty - y, gz = tz - z;
  const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
  // 分け目から流す
  const front = sstep(0.5, 4.0, z) * sstep(3.5, 6.5, y) * Math.exp(-age / 5.0);
  const ps = x - PART_X < 0 ? -1 : 1;
  gx += ps * 1.5 * front; gy += 0.25 * front; gz -= 0.2 * front;
  // こめかみの毛は後ろ上へ
  const temple = sstep(4.2, 6.2, ax) * sstep(1.0, 3.0, z) * Math.exp(-age / 6.0);
  gy += 0.55 * temple; gz -= 0.5 * temple;
  const dn = gx * n[0] + gy * n[1] + gz * n[2];
  gx -= n[0] * dn; gy -= n[1] * dn; gz -= n[2] * dn;
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
export function capAO(x, y, z) { const up = y - hairlineY(x, z); return 0.55 + 0.45 * sstep(-0.5, 3.0, up); }

// 頭皮の毛: n本 × pts点 (cm)。根元は生え際より上に一様分布
export function strands(n, pts) {
  let seed = 12345; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = new Float32Array(n * pts * 3);
  let made = 0, tries = 0;
  while (made < n && tries < n * 60) {
    tries++;
    // 球面上の一様な方向 → 頭皮へ射影
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    let x = r * Math.cos(a) * 8, y = 2.5 + u * 9, z = -0.9 + r * Math.sin(a) * 9.5;
    for (let i = 0; i < 6; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
    const up = y - hairlineY(x, z);
    // 生え際に近いほど密に（縁を埋める）
    if (up < 0.05) continue;
    if (Math.hypot(x - GATHER[0], y - GATHER[1], z - GATHER[2]) < 3.2) continue;
    const jit = (rnd() - 0.35) * 0.5, endJ = [(rnd() - 0.5) * 2.6, (rnd() - 0.5) * 2.2, (rnd() - 0.5) * 1.2];
    const path = [[x, y, z]]; let len = 0;
    for (let k = 0; k < 60; k++) {
      const f = flow(x, y, z, len);
      const st = 0.9; x += f[0] * st; y += f[1] * st; z += f[2] * st; len += st;
      // 目標の高さ（根元から立ち上がり、キャップの表面付近を流れる）
      const h = Math.min(thick(x, y, z) * (0.86 + jit * 0.3) + jit * 0.25, 0.15 + len * 0.75);
      for (let i = 0; i < 2; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z) - h; x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
      const dg = Math.hypot(x - GATHER[0], y - GATHER[1], z - GATHER[2]);
      path.push([x, y, z]);
      if (dg < 3.4) break;
    }
    // 結び目へ収束
    path.push([GATHER[0] + endJ[0], GATHER[1] + 0.4 + endJ[1], GATHER[2] + 1.0 + endJ[2] * 0.5 - 0.3]);
    // 弧長で等間隔に取り直す
    const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]));
    const L = cum[cum.length - 1];
    for (let j = 0; j < pts; j++) {
      const s = Math.pow(j / (pts - 1), 0.9) * L; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6); const o = (made * pts + j) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = path[i - 1][c] + (path[i][c] - path[i - 1][c]) * f;
    }
    made++;
  }
  console.log(`  scalp strands: ${made} (tries ${tries})`);
  return out;
}
