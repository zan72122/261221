// 頭の髪を焼く: 下地（キャップ: 生え際〜束ねる所）・房（前髪／顔まわり／表面の重なり）・細い後れ毛
// 流れ: 右前の分け目 C から左の首すじの束ね位置 G へ集まる（C–G を軸にした経線）
import { surfaceNets, refine, normals, clip, bakeAO, grad } from './mesher.mjs';
import { figure, scalp } from './figure.mjs';
import { hairH } from './hairdef.mjs';
import { smin, sstep, clamp, capsule, gauss, roundCone } from './sdf.mjs';
import { Packer, quantPos, quantNor } from './pack.mjs';
import { FD } from '../../src/princess/facedef.js';
import { BD, skirtRadius } from '../../src/princess/bodydef.js';

const C = [-0.026, 0.128, 0.032], G = FD.gather;
const AX = (() => { const v = [G[0] - C[0], G[1] - C[1], G[2] - C[2]]; const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l, l]; })();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// 経線の角度の継ぎ目は顔の側（髪のない所）へ
const E1 = (() => { const s = [0.25, -0.55, 0.80], d = dot(s, AX); return norm([-(s[0] - d * AX[0]), -(s[1] - d * AX[1]), -(s[2] - d * AX[2])]); })();
const E2 = cross(AX, E1);
export function polar(x, y, z) {
  const w = [x - C[0], y - C[1], z - C[2]], h = dot(w, AX);
  const px = w[0] - h * AX[0], py = w[1] - h * AX[1], pz = w[2] - h * AX[2];
  const a = px * E1[0] + py * E1[1] + pz * E1[2], b = px * E2[0] + py * E2[1] + pz * E2[2];
  return [Math.atan2(b, a), h / AX[3], Math.hypot(a, b)];
}
function smooth(x, y, z) {
  const hh = hairH(x, y, z);
  let T = 0.0105 + 0.0070 * gauss(x, y, z, 0, 0.105, -0.035, 0.080, 0.050, 0.080) + 0.0080 * gauss(x, y, z, 0.035, -0.045, -0.062, 0.05, 0.05, 0.04);
  T = 0.0012 + (T - 0.0012) * sstep(-0.004, 0.034, hh);
  let d = scalp(x, y, z) - T;
  d = smin(d, roundCone(x, y, z, 0.038, -0.052, -0.062, G[0], G[1], G[2], 0.031, 0.027), 0.024);  // 束ねる所へ集まるかたまり
  d = smin(d, capsule(x, y, z, -0.042, -0.070, -0.052, 0.040, -0.086, -0.054, 0.017), 0.022);     // 右のえりあしから回りこむ分
  return d;
}
export function hairSDF(x, y, z) {
  let d = smooth(x, y, z);
  if (d > 0.012 || d < -0.012) return d;
  const [th, v, rho] = polar(x, y, z);
  const f1 = sstep(0.012, 0.040, rho), f2 = sstep(0.030, 0.065, rho);
  d += f1 * 0.00115 * Math.sin(th * 26 + 2.2 * Math.sin(v * 5.0 + th * 2.0));
  d += f2 * 0.00055 * Math.sin(th * 61 + 1.7 * Math.cos(v * 9.0 + th * 3.0));
  return d;
}
// 流れの向き（面に沿って G の方へ）
function flow(n) {
  const d = dot(AX, n), v = [AX[0] - d * n[0], AX[1] - d * n[1], AX[2] - d * n[2]];
  if (Math.hypot(v[0], v[1], v[2]) < 0.08) { const e = dot(E2, n); return norm([E2[0] - e * n[0], E2[1] - e * n[1], E2[2] - e * n[2]]); }   // 極（法線が軸と平行）では別の向きで代える
  return norm(v);
}

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// 楕円の断面をもつ先細りの房
function addLock(out, pts, nrm, o) {
  const n = pts.length, sides = o.sides, base = out.pos.length / 3;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], c = pts[Math.min(i + 1, n - 1)];
    const T = norm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    let N = nrm[i]; const d = dot(N, T); N = norm([N[0] - d * T[0], N[1] - d * T[1], N[2] - d * T[2]]);
    const B = cross(T, N);
    const u = i / (n - 1), w = o.w(u), th = o.t(u);
    for (let s = 0; s < sides; s++) {
      const ang = s / sides * Math.PI * 2, cs = Math.cos(ang), sn = Math.sin(ang);
      const rip = 1 + (o.rip || 0) * Math.cos(ang * 3 + o.id * 1.7) * Math.abs(cs);
      out.pos.push(p[0] + B[0] * w * cs * rip + N[0] * th * sn, p[1] + B[1] * w * cs * rip + N[1] * th * sn, p[2] + B[2] * w * cs * rip + N[2] * th * sn);
      const nn = norm([B[0] * cs / Math.max(w, 1e-5) + N[0] * sn / Math.max(th, 1e-5), B[1] * cs / Math.max(w, 1e-5) + N[1] * sn / Math.max(th, 1e-5), B[2] * cs / Math.max(w, 1e-5) + N[2] * sn / Math.max(th, 1e-5)]);
      out.nor.push(nn[0], nn[1], nn[2]);
      out.tan.push(T[0], T[1], T[2]);
      // hu = (束の横方向の座標[毛の本数の単位], 通し座標 0..1, ゆれの重み, 明るさ)
      out.hu.push(o.id * 7.3 + cs * w * 900, o.g0 + (o.g1 - o.g0) * u, o.sway(u), o.shade ?? 1);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const a = base + i * sides + s, b = base + i * sides + (s + 1) % sides, c = a + sides, d2 = b + sides;
    out.idx.push(a, b, d2, a, d2, c);
  }
}
const g3 = [0, 0, 0];
function gradN(f, p) { grad(f, p[0], p[1], p[2], 0.0006, g3); return norm(g3); }
// 点を f = iso の面へ寄せる
function snap(f, p, iso, it = 5) {
  for (let k = 0; k < it; k++) { const d = f(p[0], p[1], p[2]) - iso; grad(f, p[0], p[1], p[2], 0.0006, g3); const l2 = dot(g3, g3) || 1; const s = clamp(d / l2, -0.006, 0.006); p[0] -= g3[0] * s; p[1] -= g3[1] * s; p[2] -= g3[2] * s; }
  return p;
}
function catmull(P, n) {
  const out = [], m = P.length - 1;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) * m, k = Math.min(Math.floor(f), m - 1), u = f - k;
    const p0 = P[Math.max(k - 1, 0)], p1 = P[k], p2 = P[k + 1], p3 = P[Math.min(k + 2, m)];
    const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
    out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), cr(p0[2], p1[2], p2[2], p3[2])]);
  }
  return out;
}
// 頭と髪の下地の両方から浮かせる
const both = (x, y, z) => Math.min(figure(x, y, z), hairSDF(x, y, z) + 0.002);

function packLocks(pk, t) {
  const pos = new Float32Array(t.pos), qp = quantPos(pos), nv = pos.length / 3;
  return { n: nv, pos: pk.arr(qp.q), min: qp.min, max: qp.max, nor: pk.arr(quantNor(new Float32Array(t.nor))), tan: pk.arr(quantNor(new Float32Array(t.tan))), hu: pk.arr(new Float32Array(t.hu)), idx: pk.arr(nv > 65535 ? new Uint32Array(t.idx) : new Uint16Array(t.idx)) };
}

export function bakeHair(file, log) {
  const pk = new Packer();
  // ---- 下地
  const h = 0.0016;
  let m = surfaceNets(hairSDF, [-0.112, -0.135, -0.135, 0.112, 0.150, 0.110], h, { lip: 2.4 });
  refine(hairSDF, m.pos, 3);
  m = clip(m, (x, y, z) => (hairH(x, y, z) > -0.003 || scalp(x, y, z) > 0.0050) && figure(x, y, z) > -0.001);
  const nv = m.pos.length / 3;
  log('hair cap', nv, 'verts');
  const nor = normals(hairSDF, m.pos, 0.0005);
  const nsm = normals(smooth, m.pos, 0.0008);
  const ao = bakeAO(hairSDF, m.pos, nor, [0.002, 0.005, 0.011, 0.022]);
  const tan = new Float32Array(nv * 3), hu = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    const t = flow([nsm[i * 3], nsm[i * 3 + 1], nsm[i * 3 + 2]]);
    tan[i * 3] = t[0]; tan[i * 3 + 1] = t[1]; tan[i * 3 + 2] = t[2];
    const [th, v, rho] = polar(x, y, z);
    // 経線の角度を「毛の本数」の単位に（継ぎ目は顔側の見えない所）
    hu[i * 4] = th * 90; hu[i * 4 + 1] = clamp(v, 0, 1) * 0.05; hu[i * 4 + 2] = 0; hu[i * 4 + 3] = clamp(ao[i], 0, 1) * sstep(-0.004, 0.012, hairH(x, y, z) + (scalp(x, y, z) > 0.005 ? 1 : 0));
  }
  const qp = quantPos(m.pos);
  const cap = { n: nv, pos: pk.arr(qp.q), min: qp.min, max: qp.max, nor: pk.arr(quantNor(nor)), tan: pk.arr(quantNor(tan)), hu: pk.arr(hu), idx: pk.arr(nv > 65535 ? m.idx : new Uint16Array(m.idx)) };

  // ---- 房
  const L = { pos: [], nor: [], tan: [], hu: [], idx: [] };
  let id = 0;
  const lockFrom = (ctrl, o) => {
    const pts = catmull(ctrl, o.n || 22), nr = [];
    for (let i = 0; i < pts.length; i++) {
      const u = i / (pts.length - 1), clr = o.clr(u);
      if (u > (o.free ?? 2)) { nr.push(nr[nr.length - 1]); continue; }      // 先のほうは体から離れて自由に垂れる
      snap(both, pts[i], clr, 6); nr.push(gradN(both, pts[i]));
    }
    // 寄せたあとの折れをならす
    for (let it = 0; it < 2; it++) for (let i = 1; i < pts.length - 1; i++) for (let c = 0; c < 3; c++) pts[i][c] = 0.25 * pts[i - 1][c] + 0.5 * pts[i][c] + 0.25 * pts[i + 1][c];
    addLock(L, pts, nr, { sides: o.sides || 6, id: id++, w: o.w, t: o.t, rip: 0, g0: 0.01, g1: 0.05, sway: o.sway, shade: o.shade });
  };
  const zg = (x, y) => 0.090 - 6.5 * x * x - Math.max(y - 0.06, 0) * 0.5;
  // 前髪: 分け目（右上）から額に沿って流す細い毛束を 3 層に重ねる。左へ流す分が多い
  const NB = 84;
  for (let i = 0; i < NB; i++) {
    const e = (i + rnd()) / NB, layer = i % 3, j = () => (rnd() - 0.5);
    let root, A, B, E, T2, q;
    if (e > 0.20) {
      q = (e - 0.20) / 0.80;
      const xe = -0.022 + 0.098 * q + j() * 0.004, ye = 0.052 - 0.070 * Math.pow(q, 1.6) + j() * 0.005;
      root = [-0.040 + 0.022 * q + j() * 0.004, 0.116 + 0.006 * q, 0.056 - 0.030 * q + j() * 0.004];
      A = [root[0] + 0.20 * (xe - root[0]), 0.5 * (root[1] + ye) + 0.028, 0]; B = [root[0] + 0.68 * (xe - root[0]), ye + 0.022 + 0.014 * (1 - q), 0];
      E = [xe, ye, 0]; T2 = [xe + 0.004 + 0.012 * q, ye - 0.012 - 0.012 * q, -0.004 - 0.022 * q];
    } else {
      q = 1 - e / 0.20;
      const xe = -0.040 - 0.034 * q + j() * 0.003, ye = 0.045 - 0.055 * q + j() * 0.005;
      root = [-0.040 - 0.004 * q + j() * 0.003, 0.115, 0.050 - 0.020 * q + j() * 0.004];
      A = [root[0] + 0.30 * (xe - root[0]), 0.5 * (root[1] + ye) + 0.026, 0]; B = [root[0] + 0.75 * (xe - root[0]), ye + 0.020, 0];
      E = [xe, ye, 0]; T2 = [xe - 0.003 - 0.008 * q, ye - 0.014 - 0.006 * q, -0.004 - 0.020 * q];
    }
    A[2] = zg(A[0], A[1]); B[2] = zg(B[0], B[1]); E[2] = zg(E[0], E[1]); T2[2] += E[2];
    const w0 = 0.0030 + rnd() * 0.0020, c0 = 0.0020 + layer * 0.0021 + rnd() * 0.0008;
    const wf = (u) => w0 * Math.min(1, u * 8 + 0.3) * (1 - 0.78 * sstep(0.70, 1.0, u));
    lockFrom([root, A, B, E, T2], { n: 26, sides: 6,
      clr: (u) => c0 + 0.0048 * Math.sin(Math.PI * Math.min(u * 1.08, 1)) * (0.6 + 0.4 * layer / 2),
      w: wf, t: (u) => 0.40 * wf(u) + 0.0003, sway: (u) => u * u * u * 0.22, shade: 0.86 + 0.07 * layer });
  }
  // 顔まわりの長い房（耳の前を通ってあご〜鎖骨へ。細めを数本ずつ）
  const frame = (sx, k, len) => {
    const j = () => (rnd() - 0.5) * 0.005;
    const x0 = sx > 0 ? 0.026 : -0.044;
    const ctrl = [[x0 + j(), 0.114, 0.020 + k * 0.008], [sx * (0.066 + j()), 0.058 + j(), 0.040 + k * 0.005], [sx * (0.0775 + k * 0.0015), -0.004 + j(), 0.030 + k * 0.007],
      [sx * (0.074 + j()), -0.060, 0.030 + k * 0.006], [sx * (0.066 + k * 0.003), -0.060 - len * 0.55, 0.038 + k * 0.004 + j()], [sx * (0.070 + k * 0.004 + j()), -0.060 - len, 0.048 + k * 0.004]];
    const w0 = 0.0042 + rnd() * 0.0016;
    const wf = (u) => w0 * Math.min(1, u * 7 + 0.3) * (1 - 0.80 * sstep(0.62, 1.0, u));
    lockFrom(ctrl, { n: 32, sides: 6, clr: (u) => 0.0028 + 0.0045 * Math.sin(Math.PI * Math.min(u * 1.6, 1)) + 0.003 * u + k * 0.0012, free: 0.80,
      w: wf, t: (u) => 0.45 * wf(u) + 0.0003, sway: (u) => Math.pow(Math.max(u - 0.35, 0) / 0.65, 1.6), shade: 0.9 });
  };
  [0.105, 0.150, 0.075, 0.125, 0.060].forEach((len, k) => frame(1, k, len));
  [0.095, 0.135, 0.070, 0.110].forEach((len, k) => frame(-1, k, len));
  log('bang/frame locks', L.pos.length / 3);
  // 表面に重なる毛束（流れに沿って下地の上をたどる）
  const cand = [];
  for (let i = 0; i < nv; i++) { const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2]; if (hairH(x, y, z) > 0.006) cand.push(i); }
  const trace = (start, len, steps, lift, dev) => {
    const pts = [], nr = []; const p = [m.pos[start * 3], m.pos[start * 3 + 1], m.pos[start * 3 + 2]];
    const ca = Math.cos(dev), sa = Math.sin(dev);
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      snap(smooth, p, lift(u), 3);
      if (hairH(p[0], p[1], p[2]) < -0.004 && scalp(p[0], p[1], p[2]) < 0.006) break;      // 生え際を越えたら止める
      const n = gradN(smooth, p), t = flow(n), b = cross(n, t);
      pts.push([p[0], p[1], p[2]]); nr.push(n);
      const st = len / steps;
      p[0] += (t[0] * ca + b[0] * sa) * st; p[1] += (t[1] * ca + b[1] * sa) * st; p[2] += (t[2] * ca + b[2] * sa) * st;
      if (Math.hypot(p[0] - G[0], p[1] - G[1], p[2] - G[2]) < 0.03) break;
    }
    return pts.length >= 5 ? [pts, nr] : null;
  };
  let nOver = 0;
  for (let i = 0; i < 180; i++) {
    const s = cand[Math.floor(rnd() * cand.length)];
    const len = 0.07 + rnd() * 0.09, l0 = 0.0008 + rnd() * 0.0018;
    const r = trace(s, len, 16, (u) => 0.0005 + l0 * Math.sin(Math.PI * Math.min(u * 1.2, 1)), (rnd() - 0.5) * 0.22);
    if (!r) continue;
    const w0 = 0.0028 + rnd() * 0.0024;
    const wf = (u) => w0 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.7) + 0.0003;
    addLock(L, r[0], r[1], { sides: 6, id: id++, rip: 0, g0: 0.0, g1: 0.05, sway: () => 0, shade: 1, w: wf, t: (u) => 0.40 * wf(u) + 0.0002 });
    nOver++;
  }
  log('overlay locks', nOver, 'total lock verts', L.pos.length / 3);
  // 後れ毛・浮き毛（細い筒）
  const F = { pos: [], nor: [], tan: [], hu: [], idx: [] };
  for (let i = 0; i < 300; i++) {
    const s = cand[Math.floor(rnd() * cand.length)];
    const len = 0.05 + rnd() * 0.09, l0 = 0.0012 + rnd() * rnd() * 0.0060;
    const r = trace(s, len, 12, (u) => 0.0008 + l0 * Math.pow(Math.sin(Math.PI * u * 0.92), 1.0), (rnd() - 0.5) * 0.4);
    if (!r) continue;
    const r0 = 0.00026 + rnd() * 0.00020;
    addLock(F, r[0], r[1], { sides: 3, id: id++, g0: 0.0, g1: 0.05, sway: (u) => u * 0.25, shade: 1.1, w: (u) => r0 * (1 - 0.7 * u), t: (u) => r0 * (1 - 0.7 * u) });
  }
  log('fly strands', F.pos.length / 3);
  // 肩から垂れる房の節（頭ローカル。体と服に沈まないよう押し出す）
  const rope = [[G[0], G[1], G[2], 0.026], [0.079, -0.132, 0.002, 0.028], [0.086, -0.190, 0.046, 0.030], [0.082, -0.265, 0.082, 0.032],
    [0.076, -0.340, 0.094, 0.033], [0.073, -0.415, 0.104, 0.034], [0.072, -0.490, 0.135, 0.035], [0.072, -0.560, 0.165, 0.035], [0.072, -0.630, 0.195, 0.035]];
  const skLen = FD.HEAD_Y + BD.waistY - 0.012;
  for (let i = 1; i < rope.length; i++) {
    const p = rope[i], R = p[3];
    for (let it = 0; it < 30; it++) {
      const d = figure(p[0], p[1], p[2]) - (R * 0.80 + 0.004);
      if (d < 0) { const n = gradN(figure, p); p[0] -= n[0] * d; p[1] -= n[1] * d * 0.3; p[2] -= n[2] * d; }
      if (p[1] < BD.waistY) {
        const v = (BD.waistY - p[1]) / skLen, rr = skirtRadius(v, 0.072) + R * 0.85 + 0.004;
        const dx = p[0] - BD.skirtAxis[0], dz = p[2] - BD.skirtAxis[1], l = Math.hypot(dx, dz);
        if (l < rr) { p[2] = BD.skirtAxis[1] + Math.sqrt(Math.max(rr * rr - dx * dx, 0)); }
      }
    }
  }
  log('rope', rope.map((p) => p.slice(0, 3).map((v) => v.toFixed(3)).join(',')).join(' | '));
  // ティアラの土台の線（髪の上。位置と外向きの法線）
  const tiara = [];
  for (let i = 0; i <= 32; i++) {
    const a = (-66 + 132 * i / 32) * Math.PI / 180, tilt = 24 * Math.PI / 180;
    const p = [0.090 * Math.sin(a), 0.040 + 0.092 * Math.cos(a) * Math.cos(tilt), 0.092 * Math.cos(a) * Math.sin(tilt)];
    snap(smooth, p, 0.0030, 8);
    const n = gradN(smooth, p);
    tiara.push(p[0], p[1], p[2], n[0], n[1], n[2]);
  }
  const tree = { cap, locks: packLocks(pk, L), fly: packLocks(pk, F), C, G, axis: AX.slice(0, 3), rope: pk.arr(new Float32Array(rope.flat())), tiara: pk.arr(new Float32Array(tiara)) };
  return pk.write(file, tree);
}
