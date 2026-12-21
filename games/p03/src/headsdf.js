// 姫の頭〜胸元の形（頭の高さ=1 の「頭単位」。+Y 上、+Z 顔の正面）
import { smin, smax, sph, ell, cap } from './sdf.js';
const { abs, min, max, sqrt, hypot, atan2, asin, pow, sign, exp, cos, sin } = Math;

export const EYE = { x: 0.166, y: -0.03, z: 0.2, r: 0.16, lid: 0.008, amax: 0.66, a0: 0.12, tilt: 0.085, up: 0.57, low: 0.46, iris: 0.43 };

const spow = (g, e) => sign(g) * pow(abs(g), e);
// まぶたの縁（目の中心から見た仰角。s=-1 目頭 … +1 目尻）
export function lidUp(s) { const g = 1 - s * s; return EYE.tilt * s + EYE.up * spow(g, 0.58) * (1 - 0.10 * s); }
export function lidLow(s) { const g = 1 - s * s; return EYE.tilt * s - EYE.low * spow(g, 0.72) * (1 + 0.16 * s); }

function eyeHole(qx, qy, qz) {
  const r = hypot(qx, qy, qz);
  if (qz < -0.03 || r < 1e-6) return 1;
  const al = atan2(qx, qz), ph = asin(qy / r);
  const s = (al - EYE.a0) / EYE.amax;
  const d = max(ph - lidUp(s), lidLow(s) - ph) * r;
  return max(d, (EYE.r - 0.006) - r);
}

function earSDF(x, y, z) {
  // 耳の局所座標: u=前後, v=上下, w=外向き。少し後ろへ寝かせる
  const ca = 0.951, sa = 0.309;           // 約18°外へ開く
  const lx = x - 0.36, ly = y + 0.035, lz = z + 0.035;
  const u = lz * ca + lx * sa, w = lx * ca - lz * sa;
  const v = ly + u * 0.18;
  // 外形（下すぼまりの卵形の板）
  const ry = v > 0 ? 0.105 : 0.115, rx = 0.062 * (1 - 0.25 * min(1, max(0, -v / 0.115)));
  const e2 = hypot(u / rx, v / ry);
  const d2 = (e2 - 1) * min(rx, ry);
  let d = max(d2, abs(w - 0.012) - 0.012) - 0.008;
  // 耳輪（ふち）
  const rim = hypot(d2 + 0.016, w - 0.026) - 0.011;
  d = smin(d, max(rim, -u - 0.035 + max(0, -v) * 0.5), 0.012);
  // 対輪
  const ah = cap(u, v, w, -0.012, 0.045, 0.022, 0.008, -0.05, 0.022, 0.011, 0.009);
  d = smin(d, ah, 0.012);
  // 耳甲介のくぼみ
  d = smax(d, -ell(u + 0.018, v + 0.012, w - 0.03, 0.024, 0.04, 0.018), 0.012);
  // 耳珠
  d = smin(d, sph(u + 0.052, v + 0.018, w - 0.012, 0.014), 0.012);
  // 耳たぶ
  d = smin(d, sph(u + 0.012, v + 0.098, w - 0.012, 0.022), 0.02);
  return d;
}

// 唇だけの形（色分け用にも使う）
export function lipsSDF(ax, y, z) {
  // 上唇：薄め、左右の山 + 中央の小さなふくらみ
  const up = ell(ax - 0.034, y + 0.2685 - ax * 0.12, z - 0.381 + ax * 0.26, 0.056, 0.0155, 0.024);
  const tub = sph(ax, y + 0.2685, z - 0.392, 0.0135);
  // 下唇：ふっくら
  const low = ell(ax, y + 0.3055 - ax * ax * 2.6, z - 0.381 + ax * ax * 3.4, 0.072, 0.0225, 0.028);
  return min(smin(up, tub, 0.02), low);
}
export const MW = 0.094;                                        // 口の半幅
export const mouthY = (ax) => -0.2885 + ax * ax * 1.5;        // 口の合わせ目（口角が上がる）
export const mouthZ = (ax) => 0.398 - ax * ax * 4.6;

export function headSDF(x, y, z) {
  const ax = abs(x);
  // 頭蓋
  let d = ell(x, y - 0.135, z + 0.05, 0.382, 0.388, 0.43);
  // 顔の上半分（目の高さがいちばん広い）
  d = smin(d, ell(x, y + 0.02, z - 0.07, 0.34, 0.30, 0.30), 0.12);
  // 頬骨のやわらかな張り
  d = smin(d, sph(ax - 0.235, y + 0.085, z - 0.13, 0.115), 0.12);
  // 顔の下半分（あごへ向かってすぼまる）
  d = smin(d, ell(x, y + 0.168, z - 0.115, 0.262, 0.225, 0.25), 0.12);
  // ほお（丸く）
  d = smin(d, sph(ax - 0.186, y + 0.165, z - 0.205, 0.134), 0.11);
  // あご先（小さく丸く）
  d = smin(d, ell(x, y + 0.378, z - 0.3, 0.055, 0.052, 0.068), 0.11);
  d = smin(d, cap(ax, y, z, 0.02, -0.375, 0.215, 0.228, -0.205, -0.03, 0.036, 0.07), 0.1);
  // 眉のひさし（やわらかく）
  d = smin(d, cap(ax, y, z, 0.07, 0.125, 0.33, 0.27, 0.12, 0.262, 0.038, 0.036), 0.12);
  // 口もとのふくらみ
  d = smin(d, ell(x, y + 0.285, z - 0.288, 0.118, 0.08, 0.09), 0.075);
  // 目のまわり：眼球の前の肉を角度の窓＋余白でなめらかに削り、まぶたのドームを足す
  const qx = ax - EYE.x, qy = y - EYE.y, qz = z - EYE.z;
  const qr = hypot(qx, qy, qz);
  const dome = qr - (EYE.r + EYE.lid);
  if (qz > 0.0 && qr < 0.5 && qr > 1e-6) {
    const s = (atan2(qx, qz) - EYE.a0) / EYE.amax, ph = asin(qy / qr);
    const e = max(ph - lidUp(s), lidLow(s) - ph);
    const c = max(-dome, (e - 0.1) * qr, 0.03 - qz);
    d = smax(d, -c, 0.075);
  }
  d = smin(d, dome, 0.02);
  // 鼻根のくぼみ
  d = smax(d, -sph(x, y - 0.015, z - 0.475, 0.09), 0.07);
  // 鼻（小さく、少し上向き）
  d = smin(d, cap(x, y, z, 0, -0.02, 0.345, 0, -0.125, 0.402, 0.02, 0.028), 0.085);
  d = smin(d, sph(x, y + 0.153, z - 0.432, 0.038), 0.045);
  d = smin(d, ell(ax - 0.04, y + 0.186, z - 0.392, 0.028, 0.025, 0.034), 0.03);
  d = smax(d, -ell(ax - 0.026, y + 0.2105, z - 0.405, 0.012, 0.008, 0.018), 0.01);
  // 人中
  d = smax(d, -cap(x, y, z, 0, -0.212, 0.438, 0, -0.243, 0.42, 0.008, 0.011), 0.02);
  // 唇
  d = smin(d, lipsSDF(ax, y, z), 0.016);
  // 口の合わせ目と口角
  {
    const fade = max(0, ax - MW);
    const g = hypot(y - mouthY(ax), z - mouthZ(ax) - 0.003, fade) - 0.003;
    d = smax(d, -g, 0.008);
    d = smax(d, -sph(ax - MW - 0.004, y - mouthY(MW + 0.004), z - mouthZ(MW) + 0.008, 0.0045), 0.012);
  }
  // 耳
  d = smin(d, earSDF(ax, y, z), 0.02);
  // 首
  d = smin(d, cap(x, y, z, 0, -0.22, -0.06, 0, -0.82, -0.12, 0.118, 0.128), 0.07);
  // 僧帽筋〜肩
  let b = cap(ax, y, z, 0.06, -0.66, -0.13, 0.39, -0.845, -0.115, 0.07, 0.09);
  b = smin(b, cap(ax, y, z, 0, -0.875, -0.105, 0.44, -0.89, -0.105, 0.12, 0.112), 0.1);
  // 胸郭
  b = smin(b, ell(x, y + 1.2, z + 0.05, 0.375, 0.43, 0.24), 0.12);
  b = smin(b, sph(ax - 0.16, y + 1.27, z - 0.1, 0.135), 0.11);
  // 鎖骨（うっすら）
  b = smin(b, cap(ax, y, z, 0.045, -0.87, 0.045, 0.35, -0.85, -0.02, 0.018, 0.02), 0.05);
  d = smin(d, b, 0.1);
  d = max(d, -(y + 1.5));
  // 目の開口
  d = smax(d, -eyeHole(qx, qy, qz), 0.006);
  return d;
}

// 肌の色分け用マスク [唇, 紅潮, まぶたの影色, くぼみの暗さ]
export function skinMasks(x, y, z, out) {
  const ax = abs(x);
  const lip = lipsSDF(ax, y, z);
  out[0] = 1 - smoothstep(-0.0015, 0.0035, lip);
  const g = (cx, cy, cz, s) => exp(-((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (s * s));
  out[1] = min(1, g(0.2, -0.165, 0.25, 0.1) * 1.0 + g(0, -0.165, 0.46, 0.05) * 0.55 + g(0, -0.38, 0.32, 0.07) * 0.25
    + g(0.42, -0.02, -0.05, 0.07) * 0.5 + g(0.44, -0.95, -0.1, 0.12) * 0.25);
  const qx = ax - EYE.x, qy = y - EYE.y, qz = z - EYE.z;
  const r = hypot(qx, qy, qz);
  let lid = 0, cav = 0;
  if (qz > 0 && r < EYE.r + 0.06) {
    const s = (atan2(qx, qz) - EYE.a0) / EYE.amax, ph = asin(qy / r);
    const up = ph - lidUp(s), lo = lidLow(s) - ph;
    if (abs(s) < 1.25) {
      lid = (1 - smoothstep(0.04, 0.3, up)) * smoothstep(-0.02, 0.03, up) * smoothstep(1.2, 0.85, abs(s));
      const edge = max(up, lo);
      cav = 0;
    }
  }
  out[2] = lid;
  // 鼻の穴・口の合わせ目・耳の奥
  const nost = 1 - smoothstep(0.0, 0.01, ell(ax - 0.026, y + 0.2105, z - 0.405, 0.012, 0.008, 0.018));
  const seam = (1 - smoothstep(0.0, 0.006, hypot(y - mouthY(ax), z - mouthZ(ax) - 0.003, max(0, ax - MW)) - 0.003));
  const corner = 1 - smoothstep(0.0, 0.008, sph(ax - MW - 0.006, y - mouthY(MW + 0.006), z - mouthZ(MW) + 0.01, 0.007));
  out[3] = min(1, max(cav, nost * 0.42, seam * 0.5, corner * 0.06));
  return out;
}
function smoothstep(a, b, x) { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

// 上まぶた／下まぶたの回転量（閉じる角度）。out=[上の閉じ角, 左右(-1/1), 下の持ち上げ角]
export function lidWeights(x, y, z, out) {
  out[0] = out[1] = out[2] = 0;
  const side = x < 0 ? -1 : 1, ax = abs(x);
  const qx = ax - EYE.x, qy = y - EYE.y, qz = z - EYE.z;
  const r = hypot(qx, qy, qz);
  if (qz <= 0 || r > EYE.r + 0.1 || r < EYE.r - 0.03) return out;
  const s = (atan2(qx, qz) - EYE.a0) / EYE.amax, ph = asin(qy / r);
  if (abs(s) > 1.3) return out;
  const up = ph - lidUp(s), lo = lidLow(s) - ph;
  const cf = smoothstep(1.22, 0.8, abs(s));
  const gap = max(0, lidUp(s) - lidLow(s));
  const rf = smoothstep(EYE.r + 0.1, EYE.r + 0.05, r);
  if (up > -0.035) {
    const w = (1 - smoothstep(0.0, 0.46, up)) * cf * rf;
    out[0] = w * (gap + 0.012); out[1] = side;
  } else if (lo > -0.035) {
    const w = (1 - smoothstep(0.0, 0.34, lo)) * cf * rf;
    out[2] = w * 0.16; out[1] = side;
  }
  return out;
}

// 笑顔の変形（全開時の変位）
export function smileDelta(x, y, z, out) {
  const sx = x < 0 ? -1 : 1, ax = abs(x);
  const g = (cx, cy, cz, s) => exp(-((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (s * s));
  const c = g(MW + 0.008, mouthY(MW), mouthZ(MW), 0.07), m = g(0, -0.288, 0.385, 0.1), k = g(0.2, -0.16, 0.26, 0.115);
  let dx = c * 0.015 + m * ax * 0.11 + k * 0.006;
  let dy = c * 0.03 + k * 0.02 + m * (ax * 0.1 - 0.004);
  let dz = -c * 0.016 + k * 0.012 - m * 0.006 * (1 - ax * 8 > 0 ? 1 - ax * 8 : 0);
  out[0] = dx * sx; out[1] = dy; out[2] = dz;
  return out;
}
