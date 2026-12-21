// 髪: 頭を覆うキャップ(下地)と、頭皮からうなじの結び目へ流れる毛の経路
import { smin, smax, sat, mix, sstep, gauss, sphere, ellipsoid, clamp } from './sdf.mjs';
import { scalp, skin } from './head.mjs';

export const GATHER = [0, -5.6, -9.4];     // うなじの結び目（ここから三つ編みが下がる）
const PART_X = 1.7;                         // 分け目（姫の左寄り）
// 生え際の高さ: phi=正面からの方位角(度, 0=正面 180=後ろ)
const HL = [[0, 5.75], [30, 5.6], [52, 4.85], [66, 3.5], [75, 2.1], [80, 1.1], [85, 1.5], [100, 1.8], [108, -1.0], [116, -4.0], [135, -6.2], [180, -7.2]];
export function hairlineY(x, z) {
  const phi = Math.atan2(Math.abs(x), z) * 180 / Math.PI;
  let i = 0; while (i < HL.length - 2 && phi >= HL[i + 1][0]) i++;
  const a = HL[i], b = HL[i + 1]; let f = sat((phi - a[0]) / (b[0] - a[0])); f = f * f * (3 - 2 * f);
  return a[1] + (b[1] - a[1]) * f;
}
// 髪の厚み（頭皮からの高さ）
export function thick(x, y, z) {
  const up = y - hairlineY(x, z);
  let t = 1.15 + 0.85 * gauss(Math.hypot(x - 0.5, y - 9.8, z - 3.6), 5.2) + 0.6 * gauss(Math.hypot(x, y - 6.5, z + 7.5), 5.5);
  return 0.1 + t * sstep(-0.3, 1.5, up);
}
export function cap(x, y, z) {
  const up = y - hairlineY(x, z);
  let d = scalp(x, y, z) - thick(x, y, z) * 0.3;
  d = smax(d, -up * 0.8 - 0.05, 0.5);
  d = smin(d, sphere(x, y, z, GATHER[0], GATHER[1] + 0.2, GATHER[2] + 0.9, 2.5), 1.6);     // 結び目のふくらみ
  d = smax(d, -(skin(x, y, z) + 0.05), 0.15);                                              // 肌の内側へは入らない
  return d;
}
const grad = (f, x, y, z, e = 0.05) => { const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1; return [gx / l, gy / l, gz / l]; };
// 毛流れ: 面に沿ってうなじへ。こめかみは耳の上を回る。前髪は分け目から左右へ流れてから後ろへ
export function flow(x, y, z, age, cur = 0) {
  const n = grad(scalp, x, y, z);
  const side = x < 0 ? -1 : 1, ax = Math.abs(x);
  // 耳の上の経由点
  const wv = sstep(-2.6, 0.5, z) * sstep(3.4, 5.4, ax) * sstep(8.0, 3.0, y);
  const tx = mix(GATHER[0], side * 6.6, wv), ty = mix(GATHER[1], 3.1, wv), tz = mix(GATHER[2], -3.4, wv);
  let gx = tx - x, gy = ty - y, gz = tz - z;
  const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
  // 分け目から外へ払う（頭頂〜前）
  const front = sstep(-1.0, 3.5, z) * sstep(3.5, 6.5, y) * Math.exp(-age / 3.5);
  const ps = x - PART_X < 0 ? -1 : 1;
  gx += ps * 0.95 * front; gy += 0.15 * front;
  // カーテン: 前の生え際の毛は、生え際の少し下をなぞるように外へ流れ、こめかみで後ろへ返る
  if (cur > 0) {
    const phi = Math.atan2(Math.abs(x - PART_X * 0.5), z) * 180 / Math.PI;
    const yc = hairlineY(x, z) - 0.75;
    const k = cur * sstep(88, 62, phi) * sstep(16, 9, age);
    const cp = Math.cos(phi * Math.PI / 180), sp = Math.sin(phi * Math.PI / 180);
    const cy = Math.max(-1.1, Math.min(1.1, (yc - y) * 0.7));
    gx = mix(gx, ps * cp, k); gy = mix(gy, cy, k); gz = mix(gz, -sp * 0.9, k);
  }
  // こめかみの毛は後ろ上へ
  const temple = sstep(4.2, 6.2, ax) * sstep(1.0, 3.0, z) * Math.exp(-age / 6.0) * (1 - cur);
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
    if (!(z > 1.0 && up < 4.2) && rnd() < 0.45) continue;      // 前の生え際は密に
    if (Math.hypot(x - GATHER[0], y - GATHER[1], z - GATHER[2]) < 3.2) continue;
    const cur = 0;
    const jit = rnd(), endJ = [(rnd() - 0.5) * 2.6, (rnd() - 0.5) * 2.2, (rnd() - 0.5) * 1.2];
    const path = [[x, y, z]]; let len = 0; let pf = null;
    for (let k = 0; k < 130; k++) {
      let f = flow(x, y, z, len, cur);
      if (pf) { f = [pf[0] * 0.6 + f[0] * 0.4, pf[1] * 0.6 + f[1] * 0.4, pf[2] * 0.6 + f[2] * 0.4]; const l = Math.hypot(f[0], f[1], f[2]) || 1; f = [f[0] / l, f[1] / l, f[2] / l]; } pf = f;
      const st = 0.42; x += f[0] * st; y += f[1] * st; z += f[2] * st; len += st;
      // 目標の高さ（根元から立ち上がり、キャップの表面付近を流れる）
      const h = Math.min(thick(x, y, z) * (0.72 + jit * 0.42), 0.08 + len * 1.1);
      for (let i = 0; i < 2; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z) - h; x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
      // 生え際より下（顔の上）へは流れ落ちない: 生え際に沿って後ろへ回る
      { const hy = hairlineY(x, z) + 0.25; if (y < hy) { y = hy; for (let i = 0; i < 2; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z) - h; x -= g[0] * d; z -= g[2] * d; } } }
      const dg = Math.hypot(x - GATHER[0], y - GATHER[1], z - GATHER[2]);
      path.push([x, y, z]);
      if (dg < 3.4) break;
    }
    // 結び目へ収束
    path.push([GATHER[0] + endJ[0], GATHER[1] + 0.4 + endJ[1], GATHER[2] + 1.0 + endJ[2] * 0.5 - 0.3]);
    // なめらかに（端は固定）
    for (let it = 0; it < 6; it++) { let prev = path[0]; for (let i = 1; i < path.length - 1; i++) { const c = path[i], nx = path[i + 1]; const q = [(prev[0] + nx[0]) * 0.25 + c[0] * 0.5, (prev[1] + nx[1]) * 0.25 + c[1] * 0.5, (prev[2] + nx[2]) * 0.25 + c[2] * 0.5]; prev = c; path[i] = q; } }
    // 弧長で等間隔に取り直す
    const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]));
    const L = cum[cum.length - 1];
    for (let j = 0; j < pts; j++) {
      const s = Math.pow(j / (pts - 1), 1.6) * L; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6); const o = (made * pts + j) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = path[i - 1][c] + (path[i][c] - path[i - 1][c]) * f;
    }
    made++;
  }
  console.log(`  scalp strands: ${made} (tries ${tries})`);
  return out;
}

// ---- 前髪（分け目から斜めに流れておでこに掛かり、こめかみで後ろへ返る）
function fringeFlow(x, y, z, len, side, drop) {
  const n = grad(scalp, x, y, z);
  // 下りる区間 → こめかみで後ろへ
  const yEnd = drop;                                     // この高さまで下りる
  const k = sstep(yEnd + 1.6, yEnd - 0.2, y);            // 0=下降中 1=返し
  let gx = mix(side * 0.95, side * 0.75, k), gy = mix(-1.0, -0.12, k), gz = mix(0.45, -1.25, k);
  gx += side * 0.5 * Math.exp(-len / 2.5);               // 分け目から外へ払う
  const dn = gx * n[0] + gy * n[1] + gz * n[2];
  gx -= n[0] * dn; gy -= n[1] * dn; gz -= n[2] * dn;
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
export function fringe(n, pts) {
  let seed = 777; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const out = new Float32Array(n * pts * 3);
  let made = 0, tries = 0;
  while (made < n && tries < n * 80) {
    tries++;
    // 根元: 前の生え際の帯（幅3cm）
    const xr = (rnd() * 2 - 1) * 6.2, zr = 2.5 + rnd() * 6.5;
    let x = xr, y = 9, z = zr;
    y = hairlineY(x, z) + 0.2 + rnd() * rnd() * 3.2;
    for (let i = 0; i < 6; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
    const up = y - hairlineY(x, z);
    if (up < 0.1 || up > 3.6 || z < 1.5) continue;
    const side = x - PART_X < 0 ? -1 : 1;
    const far = Math.abs(x - PART_X);
    // 分け目に近い毛ほど長く、額を斜めに横切る
    const drop = 3.6 + (rnd() - 0.5) * 0.7 - sstep(2.5, 7.5, far) * 1.4 + (side > 0 ? 0.5 : 0);
    const L = 6.5 + rnd() * 3.5 + (side < 0 ? 2.0 : 0) - far * 0.25, lift = 0.75 + rnd() * 0.5;
    const path = [[x, y, z]]; let len = 0;
    const st = 0.55;
    while (len < L) {
      const f = fringeFlow(x, y, z, len, side, drop);
      x += f[0] * st; y += f[1] * st; z += f[2] * st; len += st;
      const h = (0.15 + 0.95 * sstep(0, 2.2, len) - 0.25 * sstep(L * 0.55, L, len)) * lift;
      for (let i = 0; i < 2; i++) { const g = grad(scalp, x, y, z), d = scalp(x, y, z) - h; x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
      // 肌に埋まらない
      { const d = skin(x, y, z); if (d < 0.18) { const g = grad(skin, x, y, z); x += g[0] * (0.18 - d); y += g[1] * (0.18 - d); z += g[2] * (0.18 - d); } }
      path.push([x, y, z]);
    }
    const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]));
    const TL = cum[cum.length - 1];
    for (let j = 0; j < pts; j++) {
      const s = j / (pts - 1) * TL; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6); const o = (made * pts + j) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = path[i - 1][c] + (path[i][c] - path[i - 1][c]) * f;
    }
    made++;
  }
  console.log(`  fringe strands: ${made} (tries ${tries})`);
  return out;
}
