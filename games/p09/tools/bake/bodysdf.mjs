// 体の距離関数: 腕と手（腕の座標）、袖、ドレス（肌の座標）
import { smin, smax, sdSphere, sdEllipsoid, sdCapsule, capsuleH, clamp, mix, sstep, DEG } from './sdf.mjs';

// ---------- 腕（左腕。肩が原点、腕は -Y へ、+X が外、+Z が前。手のひらは -X（体の方）） ----------
export const ARM = { upper: 0.205, fore: 0.190, handL: 0.125 };
const WR = -(ARM.upper + ARM.fore);     // 手首の y
// 指: [根もとの位置(z), 長さ3節, 太さ, 曲げ(度) 3節, 横の開き(度)]
const FINGERS = [
  { z: 0.0150, len: [0.0300, 0.0190, 0.0150], r: 0.0058, bend: [12, 18, 12], spread: -4 },   // 人さし指
  { z: 0.0050, len: [0.0330, 0.0210, 0.0160], r: 0.0060, bend: [16, 22, 14], spread: 0 },    // 中指
  { z: -0.0050, len: [0.0310, 0.0195, 0.0150], r: 0.0057, bend: [20, 26, 16], spread: 3 },   // 薬指
  { z: -0.0145, len: [0.0250, 0.0160, 0.0135], r: 0.0050, bend: [24, 30, 18], spread: 8 },   // 小指
];
const fingerSegs = [];
(function buildFingers() {
  // 手のひらの付け根の y（手首から）
  const palmL = 0.066;
  for (const f of FINGERS) {
    let px = -0.0005, py = WR - palmL - 0.004 + Math.abs(f.z) * 0.20, pz = f.z;
    let ang = 0; const spread = f.spread * DEG;
    const segs = [];
    for (let k = 0; k < 3; k++) {
      ang += f.bend[k] * DEG;
      const L = f.len[k];
      // 曲げは手のひら側（-X）へ
      const dx = -Math.sin(ang) * L, dy = -Math.cos(ang) * L * Math.cos(spread), dz = -Math.cos(ang) * L * Math.sin(spread);
      const r0 = f.r * (1 - k * 0.12), r1 = f.r * (1 - (k + 1) * 0.12) * (k === 2 ? 0.92 : 1);
      segs.push([px, py, pz, px + dx, py + dy, pz + dz, r0, r1, k]);
      px += dx; py += dy; pz += dz;
    }
    fingerSegs.push(segs);
  }
  // 親指（手のひらの前のふちから、前・内へ）
  const segs = [];
  let px = -0.006, py = WR - 0.018, pz = 0.020;
  const dirs = [[-0.45, -0.62, 0.64], [-0.55, -0.70, 0.45], [-0.60, -0.74, 0.30]];
  const lens = [0.026, 0.022, 0.018], rs = [0.0085, 0.0068, 0.0062, 0.0058];
  for (let k = 0; k < 3; k++) {
    const d = dirs[k], l = Math.hypot(d[0], d[1], d[2]);
    const dx = d[0] / l * lens[k], dy = d[1] / l * lens[k], dz = d[2] / l * lens[k];
    segs.push([px, py, pz, px + dx, py + dy, pz + dz, rs[k], rs[k + 1], k]);
    px += dx; py += dy; pz += dz;
  }
  fingerSegs.push(segs);
})();

export function armSDF(x, y, z) {
  // 上腕（肩のまるみ → 肘）
  let d = sdCapsule(x, y, z, 0, 0, 0, 0, -ARM.upper, 0.004, 0.030, 0.0215);
  d = smin(d, sdEllipsoid(x, y, z, 0.003, -0.080, 0.0, 0.0275, 0.075, 0.0285), 0.02);   // 力こぶのふくらみ（ひかえめ）
  // 前腕
  d = smin(d, sdCapsule(x, y, z, 0, -ARM.upper, 0.004, 0, WR + 0.012, 0.003, 0.0200, 0.0148), 0.012);
  d = smin(d, sdEllipsoid(x, y, z, 0.002, -ARM.upper - 0.050, 0.004, 0.0225, 0.055, 0.0215), 0.02);
  // ひじの骨のしるし
  d = smin(d, sdSphere(x, y, z, 0.006, -ARM.upper + 0.004, -0.014, 0.010), 0.012);
  // 手首（平たい）
  d = smin(d, sdEllipsoid(x, y, z, -0.001, WR, 0.002, 0.0135, 0.016, 0.020), 0.012);
  // 手のひら・手の甲
  const palm = sdEllipsoid(x, y, z, -0.002, WR - 0.037, 0.0005, 0.0130, 0.036, 0.0265);
  d = smin(d, palm, 0.012);
  // 母指球
  d = smin(d, sdEllipsoid(x, y, z, -0.009, WR - 0.026, 0.013, 0.0105, 0.020, 0.0130), 0.008);
  // 指
  for (const segs of fingerSegs) {
    let fd = 1e9;
    for (const s of segs) fd = smin(fd, sdCapsule(x, y, z, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]), 0.003);
    d = smin(d, fd, 0.0045);
  }
  // 指の間を少し割る
  return d;
}
// 爪のしるし（0..1）
export function nailMask(x, y, z) {
  let m = 0;
  for (const segs of fingerSegs) {
    const s = segs[2];
    const h = capsuleH(x, y, z, s[0], s[1], s[2], s[3], s[4], s[5]);
    const qx = s[0] + (s[3] - s[0]) * h, qy = s[1] + (s[4] - s[1]) * h, qz = s[2] + (s[5] - s[2]) * h;
    // 爪は指の背（+X 寄り）
    const dx = x - qx, dy = y - qy, dz = z - qz, dl = Math.hypot(dx, dy, dz) || 1;
    const back = dx / dl;
    m = Math.max(m, sstep(0.35, 0.95, h) * sstep(0.25, 0.65, back));
  }
  return m;
}
// 骨の重み: [上腕, 前腕, 手]
export function armWeights(x, y, z, out) {
  const e = sstep(-ARM.upper + 0.035, -ARM.upper - 0.035, y);
  const w = sstep(WR + 0.018, WR - 0.012, y);
  out[0] = 1 - e; out[1] = e * (1 - w); out[2] = w;
  return out;
}

// ---------- 袖（パフスリーブ。腕の座標で、上腕にくっつく） ----------
export function sleeveSDF(x, y, z) {
  // ふくらみ（上が大きく、下でしぼる）
  let d = sdEllipsoid(x, y, z, 0.009, -0.040, 0.0, 0.054, 0.058, 0.054);
  // ひだ（縦のふくらみ）
  const a = Math.atan2(z, x - 0.01);
  const pleat = Math.sin(a * 9) * 0.0035 * sstep(-0.002, -0.05, y) ;
  d -= pleat;
  // すそのしぼり（帯）
  const band = sdCapsule(x, y, z, 0, -0.090, 0, 0, -0.096, 0, 0.0300, 0.0295);
  d = smin(d, band, 0.016);
  d = smax(d, -(y + 0.104), 0.004) ;   // 帯より下は切る
  d = smax(d, y - 0.032, 0.012);       // 上は肩に入る
  return d;
}

// ---------- ドレス（肌の座標） ----------
// 胴（肌の bust と同じ形を少しふくらませる）
export const BODY_SHIFT = 0.018;
function torso(x, y0, z) {
  const y = y0 - BODY_SHIFT;
  let d = sdEllipsoid(x, y, z, 0, -0.305, -0.018, 0.102, 0.105, 0.066);
  const bu = (sx) => sdEllipsoid(x, y, z, sx * 0.045, -0.322, 0.034, 0.040, 0.037, 0.033);
  d = smin(d, smin(bu(1), bu(-1), 0.03), 0.03);
  d = smin(d, sdCapsule(x * 0.80, y, z, 0, -0.36, -0.016, 0, -0.50, -0.012, 0.070, 0.058), 0.04);
  d = smin(d, sdEllipsoid(x, y, z, 0, -0.585, -0.020, 0.105, 0.075, 0.085), 0.06);
  const tr = (sx) => sdCapsule(x, y, z, sx * 0.026, -0.172, -0.036, sx * 0.117, -0.218, -0.030, 0.024, 0.028);
  d = smin(d, smin(tr(1), tr(-1), 0.03), 0.034);
  d = smin(d, sdSphere(Math.abs(x), y, z, 0.124, -0.236, -0.028, 0.0330), 0.03);
  return d;
}
// えりぐり（この高さより下が布）
export function necklineY(x, z) {
  const u = clamp(Math.abs(x) / 0.115, 0, 1);
  const front = -0.300 + 0.070 * Math.pow(u, 1.6);   // 前: まるく深め
  const back = -0.250 + 0.020 * u;
  const t = sstep(-0.02, 0.03, z);
  return mix(back, front, t) + BODY_SHIFT;
}
// スカートの断面（高さ y ごとの楕円）
function skirtSection(y) {
  // [y, rx, rz, zc]
  const K = [[-0.46, 0.108, 0.080, -0.012], [-0.52, 0.140, 0.140, 0.020], [-0.58, 0.190, 0.265, 0.110], [-0.66, 0.220, 0.315, 0.140], [-0.85, 0.255, 0.335, 0.150], [-1.08, 0.310, 0.375, 0.155]];
  if (y >= K[0][0]) return K[0];
  for (let i = 0; i < K.length - 1; i++) if (y >= K[i + 1][0]) { const t = (y - K[i][0]) / (K[i + 1][0] - K[i][0]); const s = t * t * (3 - 2 * t); return [y, mix(K[i][1], K[i + 1][1], s), mix(K[i][2], K[i + 1][2], s), mix(K[i][3], K[i + 1][3], s)]; }
  return K[K.length - 1];
}
export function skirtFold(x, y, z) {
  const S = skirtSection(y);
  const a = Math.atan2(x / S[1], (z - S[3]) / S[2]);
  const deep = sstep(-0.60, -1.02, y);
  return (Math.sin(a * 11 + Math.sin(a * 3) * 1.2) * 0.6 + Math.sin(a * 23 + 1.3) * 0.25) * deep;
}
function skirt(x, y, z) {
  const S = skirtSection(y);
  const fold = skirtFold(x, y, z);
  const rx = S[1] * (1 + 0.040 * fold), rz = S[2] * (1 + 0.040 * fold);
  const px = x / rx, pz = (z - S[3]) / rz;
  const k = Math.hypot(px, pz);
  let d = (k - 1) * Math.min(rx, rz) * 0.9;
  // ひざの上のふくらみ（太もも）
  const th = (sx) => sdCapsule(x, y, z, sx * 0.058, -0.585, -0.02, sx * 0.066, -0.592, 0.320, 0.074, 0.064);
  d = smin(d, smin(th(1), th(-1), 0.08), 0.06);
  d = smax(d, -(y + 1.075), 0.006);       // すそ
  d = smax(d, y + 0.44, 0.02);            // 上は胴に入る
  return d;
}
export function dressSDF(x, y, z) {
  // ボディス
  let b = torso(x, y, z) - 0.0055;
  const nl = necklineY(x, z);
  b = smax(b, y - nl, 0.004);
  // ウエストの切りかえを少し段にする
  let d = smin(b, skirt(x, y, z), 0.015);
  return d;
}
// 布の種類（0 = ボディス, 1 = スカート）
export function dressKind(x, y, z) { return sstep(-0.47, -0.50, y); }
